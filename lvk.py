#!/usr/bin/env python3
"""ЛВК и КВ (Clash of Clans): сбор данных, рейтинг игроков и выгрузка в Excel.

  python3 lvk.py collect     скачать свежие данные: ЛВК, текущую КВ, журнал войн
  python3 lvk.py build       посчитать таблицы для страницы (out/*.json)
  python3 lvk.py excel       сделать Excel с рейтингом за месяц (нужен openpyxl)
  python3 lvk.py install     собирать данные сами каждые 30 минут (macOS)
  python3 lvk.py uninstall   выключить автосбор
  python3 lvk.py static DIR  собрать сайт для GitHub Pages в папку DIR (по странице на каждый месяц)
  python3 lvk.py set-bonus N задать число бонусов лиги ("-" убирает)
  python3 lvk.py pack-data F / unpack-data F   история data/ в зашифрованный файл и обратно (для GitHub)

Если задан SITE_PASSWORD, сайт и история шифруются этим паролем (AES-256-GCM, ключ из пароля через
PBKDF2), а страница сама спрашивает пароль. Для шифрования нужен пакет cryptography.

Данные идут из официального API Clash of Clans и хранятся в data/, так что история
копится месяц за месяцем. Ключ API читается из secrets/coc_token.txt (на GitHub: секрет COC_TOKEN)
и никуда не пишется. На GitHub запросы идут через сервер RoyaleAPI (COC_API), потому что у GitHub нет
постоянного IP, а ключ игры привязан к IP.
"""
import base64
import glob
import hashlib
import io
import json
import os
import re
import shutil
import ssl
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, "data")
WARS = os.path.join(DATA, "wars")
OUT = os.path.join(ROOT, "out")


def norm_tag(tag):
    t = tag.strip().upper().replace("O", "0").replace(" ", "")
    return t if t.startswith("#") else "#" + t


CFG = json.load(open(os.path.join(ROOT, "config.json"), encoding="utf-8"))
BASE = (os.environ.get("COC_API") or CFG.get("base") or "https://api.clashofclans.com/v1").rstrip("/")
ON_GITHUB = bool(os.environ.get("GITHUB_ACTIONS"))
CLAN = norm_tag(CFG["clan_tag"])
_USE_CURL = [False]

# Веса рейтинга. Их можно поменять в config.json ("rating": {...}) или на листе «Настройки» в Excel.
# Главная идея: каждая звезда войны либо принесена атакой, либо отдана на базе. Поэтому вклад игрока
# = звёзды, которые он принёс, минус звёзды, которые соперник взял на его базе. Сумма по составу = счёт войны.
DEFAULT_WEIGHTS = {
    "star": 1.0,              # за звезду, которую игрок принёс атакой (новые звёзды)
    "def_star": 1.0,          # минус за звезду, которую соперник взял на базе игрока
    "destruction_pct": 0.01,  # плюс за 1% разрушения в атаке, минус за 1% разрушения своей базы
    "miss_cwl": 1.0,          # штраф за пропущенную атаку в ЛВК (сверх звёзд, которые игрок не принёс)
    "miss_war": 1.0,          # штраф за пропущенную атаку в КВ
    "kv_defense": 0.0,        # защита в КВ: 0 = не считается (только атаки), 1 = как в ЛВК
}
TIMEOUT_S = 179     # атака дошла до конца таймера (3:00)
SHORT_PCT = 90      # «не хватило времени»: шла все 3:00 и снесла 90% или больше, но не всё
# Атака, которая дошла до 3:00 с меньшим процентом, это просто неудачная атака (добивали остатками),
# её видно по звёздам, и к нехватке времени она не относится.
FAST_FALL_S = 150   # базу снесли на 3 звезды за 2:30 или быстрее
W = dict(DEFAULT_WEIGHTS)
W.update(CFG.get("rating") or {})

# Рейтинг месяца: шкала 0-100, у ЛВК и КВ свои потолки. Каждая часть это доля от максимума за месяц: сколько звёзд
# игрок принёс из всех, что один игрок мог взять. Раньше очки просто складывались, и это было нечестно: в ЛВК из звёзд
# вычитались отданные на базе (у лучшего выходило около нуля), в КВ не вычиталось ничего, и две трёшки в одной КВ
# давали больше, чем вся ЛВК.
MONTH = {"cwl": 60.0,      # потолок за ЛВК, в 1,5 раза больше КВ
         "cwl_def": 10.0,  # сколько из них за оборону: звёзды, которые база сохранила клану
         "kv": 40.0}       # потолок за КВ: только атаки
MONTH.update(CFG.get("month") or {})

# Рейтинговые бои (лиги игрока). Атаки за месяц умножаются на коэффициент лиги: в легендарных лигах есть
# модификаторы (оборона сильнее, атакующие герои слабее), поэтому их атаки весят больше.
RANKED = {"coef": {"Legend League I": 2.0, "Legend League II": 1.6, "Legend League III": 1.3}, "other": 1.0}
RANKED["coef"].update((CFG.get("ranked") or {}).get("coef") or {})
RANKED["other"] = float((CFG.get("ranked") or {}).get("other", RANKED["other"]))
CWL_SIZE = int(CFG.get("cwl_size", 15))   # сколько игроков берём в состав ЛВК
_GROUPS = [("Skeleton", "Скелеты", 6), ("Barbarian", "Варвары", 6), ("Archer", "Лучницы", 8),
           ("Wizard", "Колдуны", 8), ("Valkyrie", "Валькирии", 10), ("Witch", "Ведьмы", 10),
           ("Golem", "Големы", 12), ("P.E.K.K.A", "П.Е.К.К.А", 12), ("Titan", "Титаны", 12),
           ("Dragon", "Драконы", 14), ("Electro", "Электро", 18)]
TIERS = {}   # id лиги -> имя, имя по-русски, атак в неделю (по правилам игры с ноября 2026), уровень
for _n in range(1, 34):
    _en, _ru, _att = _GROUPS[(_n - 1) // 3]
    TIERS[105000000 + _n] = {"name": "%s League %d" % (_en, _n), "ru": "%s %d" % (_ru, _n), "max": _att, "level": _n}
for _n, (_r, _att) in enumerate([("III", 24), ("II", 30), ("I", 56)], 34):  # Легенда I: 8 атак в день
    TIERS[105000000 + _n] = {"name": "Legend League " + _r, "ru": "Легенда " + _r, "max": _att, "level": _n}
TIER_BY_NAME = {t["name"]: dict(t, id=i) for i, t in TIERS.items()}


def tier_info(tid=None, name=None):
    t = TIERS.get(tid) if tid else TIER_BY_NAME.get(name or "")
    if t:
        return t
    return {"name": name or "", "ru": "без лиги" if not name or name == "Unranked" else name, "max": 0, "level": 0}


def tier_coef(t):
    return RANKED["coef"].get(t.get("name"), RANKED["other"]) if t.get("level") else 0.0


def q(tag):
    return urllib.parse.quote(tag, safe="")


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False)
    os.replace(tmp, path)


def _curl(url, token):
    r = subprocess.run(["curl", "-sS", "-m", "40", "-H", "Authorization: Bearer " + token,
                        "-H", "Accept: application/json", "-w", "\n%{http_code}", url],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise urllib.error.URLError(r.stderr.strip())
    body, _, code = r.stdout.rpartition("\n")
    return int(code), body


def coc_token():
    token = (os.environ.get("COC_TOKEN") or "").strip()
    path = os.path.join(ROOT, "secrets", "coc_token.txt")
    if not token and os.path.exists(path):
        token = open(path, encoding="utf-8").read().strip()
    if not token:
        raise SystemExit("Нет ключа API: на GitHub добавь секрет COC_TOKEN, на Маке положи ключ в secrets/coc_token.txt")
    return token


def api(path, soft403=False):
    token = coc_token()
    url = BASE + path
    attempt = 0
    while True:
        attempt += 1
        try:
            if _USE_CURL[0]:
                code, body = _curl(url, token)
            else:
                req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token,
                                                           "Accept": "application/json"})
                try:
                    with urllib.request.urlopen(req, timeout=40) as r:
                        code, body = r.status, r.read().decode("utf-8")
                except urllib.error.HTTPError as e:
                    code, body = e.code, e.read().decode("utf-8", "replace")
        except urllib.error.URLError as e:
            if isinstance(getattr(e, "reason", None), ssl.SSLError) and not _USE_CURL[0]:
                _USE_CURL[0] = True  # у Python на Маке бывает нет сертификатов, тогда через curl
                continue
            if attempt < 4:
                time.sleep(2 * attempt)
                continue
            raise SystemExit("Нет связи с API Clash of Clans: %s" % e)
        if code == 200:
            return json.loads(body)
        if code == 404:
            return {"_status": 404}
        if code == 403:
            ip = re.search(r"from IP ([0-9a-fA-F.:]+)", body)
            if ip and ON_GITHUB:
                raise SystemExit("Ключ не пускает с IP %s. Создай на developer.clashofclans.com ключ с этим IP "
                                 "и положи его в секрет COC_TOKEN (Settings, Secrets and variables, Actions)." % ip.group(1))
            if ip:
                raise SystemExit("Ключ не пускает с этого IP. Создай новый ключ на developer.clashofclans.com "
                                 "с IP %s и пришли его Claude." % ip.group(1))
            if soft403:
                return {"_status": 403}
            raise SystemExit("API отказал в доступе (403)%s: %s" % (", проверь секрет COC_TOKEN" if ON_GITHUB else "", body[:200]))
        if code in (429, 500, 502, 503, 504) and attempt < 4:
            time.sleep(2 * attempt)
            continue
        raise SystemExit("Ошибка API %s на %s: %s" % (code, path, body[:200]))


PLAYER_KEYS = ("tag", "name", "townHallLevel", "expLevel", "role", "warPreference", "warStars",
               "trophies", "attackWins", "defenseWins", "donations", "donationsReceived")


def trim_player(p):
    t = {k: p.get(k) for k in PLAYER_KEYS if k in p}
    t["heroes"] = [{k: h.get(k) for k in ("name", "level", "maxLevel", "village")}
                   for h in p.get("heroes", [])]
    return t


def parse_t(s):
    return datetime.strptime(s, "%Y%m%dT%H%M%S.%fZ").replace(tzinfo=timezone.utc) if s else None


def t_iso(s):
    t = parse_t(s)
    return t.strftime("%Y-%m-%dT%H:%M:%SZ") if t else None


def war_over(w, after_min=0):
    """Время войны вышло (after_min: и прошло ещё столько минут)."""
    e = parse_t(w.get("endTime"))
    return bool(e and (datetime.now(timezone.utc) - e).total_seconds() >= after_min * 60)


def war_state(w):
    """Состояние войны с поправкой на часы: время вышло, значит закончена, даже если последний снимок снят раньше."""
    st = w.get("state")
    return "warEnded" if st == "inWar" and war_over(w) else st


def hours_since(iso):
    t = datetime.strptime(iso, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - t).total_seconds() / 3600.0


# ---------------------------------------------------------------- сбор

def collect():
    os.makedirs(WARS, exist_ok=True)
    fetched = now_iso()
    clan = api("/clans/%s" % q(CLAN))
    if clan.get("_status") == 404:
        raise SystemExit("Клан %s не найден, проверь тег" % CLAN)
    msgs = []
    season = collect_cwl(clan, fetched, msgs)
    collect_kv(fetched, season, msgs)
    finish_wars(fetched, msgs)
    save_json(os.path.join(DATA, "clan.json"), {"fetched_at": fetched, "clan": clan})
    track_members(clan, fetched, msgs)
    collect_member_battles(clan, fetched, msgs)
    print("%s %s: %s" % (fetched, clan.get("name"), "; ".join(msgs)))


def track_members(clan, fetched, msgs):
    """Клан за месяц по снимкам состава: сколько войск отдали и получили, кто вступил и кто ушёл.
    Игра не даёт ни даты вступления, ни истории доната: только счётчики сезона у каждого, поэтому
    между снимками берётся прирост (счётчик сбросился в новом сезоне: прирост равен новому значению).
    Новичку прошлый счётчик не засчитывается: он мог набрать его в другом клане."""
    path = os.path.join(DATA, "members.json")
    st = load_json(path) or {}
    first = "last" not in st
    last = st.get("last") or {}
    month = fetched[:7]
    M = st.setdefault("months", {}).setdefault(month, {"don": 0, "rec": 0, "players": {}, "joins": [], "leaves": [],
                                                      "start_members": None, "start_at": fetched})
    cur = {m["tag"]: m for m in clan.get("memberList", []) if m.get("tag")}
    if not cur:
        return
    if M.get("start_members") is None:
        M["start_members"], M["start_at"] = len(cur), fetched
    joined = 0
    for tag, m in cur.items():
        d, r = int(m.get("donations") or 0), int(m.get("donationsReceived") or 0)
        p = M["players"].setdefault(tag, {"name": m.get("name"), "don": 0, "rec": 0})
        p["name"] = m.get("name")
        if tag in last:
            ld, lr = last[tag].get("d", 0), last[tag].get("r", 0)
            dd, dr = (d - ld if d >= ld else d), (r - lr if r >= lr else r)
        elif first:
            dd, dr = d, r  # первый снимок учёта: счётчик игры с начала сезона
        else:
            dd = dr = 0
            M["joins"].append({"tag": tag, "name": m.get("name"), "at": fetched})
            joined += 1
        p["don"] += dd
        p["rec"] += dr
        M["don"] += dd
        M["rec"] += dr
    for tag, l in last.items():
        if tag not in cur:
            M["leaves"].append({"tag": tag, "name": l.get("name"), "at": fetched})
    st["last"] = {tag: {"d": int(m.get("donations") or 0), "r": int(m.get("donationsReceived") or 0),
                        "name": m.get("name")} for tag, m in cur.items()}
    st.setdefault("since", fetched)
    M["end_members"], M["end_at"], M["end_tags"] = len(cur), fetched, sorted(cur)
    save_json(path, st)
    if joined:
        msgs.append("вступили: %d" % joined)


def clan_month_table(month):
    """Строка «Клан за месяц» для сайта."""
    st = load_json(os.path.join(DATA, "members.json")) or {}
    M = (st.get("months") or {}).get(month)
    if not M:
        return []
    at_end = set(M.get("end_tags") or [])
    joins, seen = [], set()
    for j in M.get("joins", []):
        if j["tag"] not in seen:
            seen.add(j["tag"])
            joins.append({"name": j.get("name"), "at": j.get("at"), "in_clan": j["tag"] in at_end})
    left = {l["tag"]: l for l in M.get("leaves", [])}
    donors = sorted(M.get("players", {}).values(), key=lambda p: -p.get("don", 0))
    return [{"since": st.get("since"), "start_at": M.get("start_at"), "end_at": M.get("end_at"),
             "donated": M.get("don", 0), "received": M.get("rec", 0),
             "joins": len(joins), "stayed": sum(1 for j in joins if j["in_clan"]), "left": len(left),
             "members_start": M.get("start_members"), "members_end": M.get("end_members"),
             "joins_list": joins, "left_list": [{"name": l.get("name"), "at": l.get("at")} for l in left.values()],
             "top_donor": donors[0]["name"] if donors and donors[0].get("don") else None,
             "top_donor_don": donors[0].get("don") if donors else None}]


MEMBER_BATTLES_EVERY_H = 2    # журнал боёв своих игроков: в нём ~50 последних боёв, у Легенды I это около 3 дней
LEAGUE_HISTORY_EVERY_H = 12
SKIP_LOOT = ("availableLoot", "extraLootedResources", "lootedResources")


def _battle_key(b):
    return "%s|%s|%d" % (b.get("battleTimestamp"), b.get("opponentPlayerTag"), int(bool(b.get("attack"))))


def collect_member_battles(clan, fetched, msgs):
    """Журнал боёв своих игроков (обычные, рейтинговые и легендарные бои) копится в data/ranked без повторов,
    потому что API отдаёт только последние бои. Плюс история лиг по неделям."""
    rdir = os.path.join(DATA, "ranked")
    os.makedirs(rdir, exist_ok=True)
    probe = os.path.join(rdir, "_probe_player.json")
    n_new = 0
    for m in clan.get("memberList", []):
        tag = m["tag"]
        path = os.path.join(rdir, tag.lstrip("#") + ".json")
        rec = load_json(path, {"tag": tag, "battles": {}})
        rec.update({"name": m.get("name"), "league_tier": (m.get("leagueTier") or {}).get("name"),
                    "trophies": m.get("trophies"), "seen_at": fetched})
        try:
            if not os.path.exists(probe):
                save_json(probe, api("/players/%s" % q(tag)))  # один полный профиль, чтобы видеть все поля API
            if not rec.get("battles_at") or hours_since(rec["battles_at"]) >= MEMBER_BATTLES_EVERY_H:
                b = api("/players/%s/battlelog" % q(tag), soft403=True)
                items = b if isinstance(b, list) else (None if "_status" in b else b.get("items", []))
                if items is not None:
                    for e in items:
                        k = _battle_key(e)
                        if k not in rec["battles"]:
                            e = {kk: vv for kk, vv in e.items() if kk not in SKIP_LOOT}
                            e["seen_at"] = fetched
                            rec["battles"][k] = e
                            n_new += 1
                    rec["battles_at"] = fetched
                time.sleep(0.05)
            if not rec.get("history_at") or hours_since(rec["history_at"]) >= LEAGUE_HISTORY_EVERY_H:
                h = api("/players/%s/leaguehistory" % q(tag), soft403=True)
                rec["league_history"] = h
                for it in (h.get("items") or []) if isinstance(h, dict) else []:
                    rec.setdefault("weeks", {})[str(it.get("leagueSeasonId"))] = it  # API помнит только 4 недели
                rec["history_at"] = fetched
                time.sleep(0.05)
        except (Exception, SystemExit) as e:  # журнал боёв не главное, сбор войн из-за него не падает
            msgs.append("журнал боёв игроков не скачался: %s" % e)
            break
        save_json(path, rec)
    msgs.append("журнал боёв: новых боёв %d" % n_new)


def collect_cwl(clan, fetched, msgs):
    group = api("/clans/%s/currentwar/leaguegroup" % q(CLAN))
    if group.get("_status") == 404 or "season" not in group:
        msgs.append("ЛВК сейчас нет")
        return None
    season = group["season"]
    spath = os.path.join(DATA, "season_%s.json" % season)
    merged = load_json(spath, {"wars": {}, "players": {}})
    n = 0
    for rnd in group.get("rounds", []):
        for wt in rnd.get("warTags", []):
            if not wt or wt == "#0":
                continue
            old = merged["wars"].get(wt)
            if old and old.get("state") == "warEnded":
                continue  # завершённая война уже не изменится
            w = api("/clanwarleagues/wars/%s" % q(wt))
            n += 1
            if w.get("_status") != 404:
                merged["wars"][wt] = w
            time.sleep(0.05)
    if not merged.get("players_at") or hours_since(merged["players_at"]) >= 12:
        ours = next((c for c in group.get("clans", []) if c.get("tag") == CLAN), None)
        tags = set(m["tag"] for m in (ours or {}).get("members", []))
        tags |= set(m["tag"] for m in clan.get("memberList", []))
        for t in sorted(tags):
            p = api("/players/%s" % q(t))
            if p.get("_status") != 404:
                merged["players"][t] = trim_player(p)
            time.sleep(0.05)
        merged["players_at"] = fetched
    collect_opponents(merged, season, fetched)
    if group.get("state") in ("preparation", "inWar") or not merged.get("league"):
        merged["league"] = (clan.get("warLeague") or {}).get("name")  # лига, в которой идёт этот сезон
    merged.update({"fetched_at": fetched, "clan_tag": CLAN, "clan": clan, "group": group, "season": season})
    save_json(spath, merged)
    sdir = os.path.join(DATA, "raw", season)
    os.makedirs(sdir, exist_ok=True)
    day = os.path.join(sdir, "day_%s.json" % fetched[:10])
    if not os.path.exists(day):
        save_json(day, merged)  # один снимок в день про запас
    msgs.append("ЛВК %s: обновлено войн %d" % (season, n))
    return season



def trim_opponent(p):
    t = {k: p.get(k) for k in ("tag", "name", "townHallLevel", "warStars", "attackWins", "trophies", "expLevel")}
    t["clan"] = (p.get("clan") or {}).get("name")
    t["heroes"] = [{"name": h.get("name"), "level": h.get("level"), "maxLevel": h.get("maxLevel"),
                    "equipment": [{"name": e.get("name"), "level": e.get("level")} for e in h.get("equipment", [])]}
                   for h in p.get("heroes", []) if h.get("village") == "home"]
    t["troops"] = [{"name": x.get("name"), "level": x.get("level"), "maxLevel": x.get("maxLevel"),
                    "super": bool(x.get("superTroopIsActive"))} for x in p.get("troops", []) if x.get("village") == "home"]
    t["spells"] = [{"name": x.get("name"), "level": x.get("level"), "maxLevel": x.get("maxLevel")} for x in p.get("spells", [])]
    return t


BATTLES_EVERY_H = 6  # журнал боёв соперника в войне, которая ещё не закончилась


def collect_opponents(merged, season, fetched):
    """Профили соперников по нашим войнам ЛВК (раз в 12 часов на игрока): герои, снаряжение, супер-войска.
    Для войн, которые ещё не закончились, ещё и журнал боёв: последние атаки игрока и армии, которыми он бил."""
    odir = os.path.join(DATA, "opponents", season)
    os.makedirs(odir, exist_ok=True)
    for w in merged["wars"].values():
        us, them = our_side(w)
        if not us:
            continue
        live = w.get("state") != "warEnded"
        for m in them.get("members", []):
            path = os.path.join(odir, m["tag"].lstrip("#") + ".json")
            old = load_json(path)
            if not old or hours_since(old.get("fetched_at", "2000-01-01T00:00:00Z")) >= 12:
                p = api("/players/%s" % q(m["tag"]))
                if p.get("_status") != 404:
                    t = trim_opponent(p)
                    t["fetched_at"] = fetched
                    if old and "battles" in old:  # журнал боёв живёт по своему расписанию
                        t["battles"], t["battles_at"] = old["battles"], old.get("battles_at")
                    old = t
                    save_json(path, t)
                time.sleep(0.05)
            if live and old and (not old.get("battles_at") or hours_since(old["battles_at"]) >= BATTLES_EVERY_H):
                try:
                    b = api("/players/%s/battlelog" % q(m["tag"]), soft403=True)
                except (Exception, SystemExit) as e:  # журнал боёв не главное, сбор войн из-за него не падает
                    print("журнал боёв %s не скачался: %s" % (m["tag"], e))
                    live = False  # остальных в этой войне тоже не трогаем
                    continue
                if isinstance(b, list) or "_status" not in b:
                    old["battles"] = b if isinstance(b, list) else b.get("items", [])
                    old["battles_at"] = fetched
                    save_json(path, old)
                time.sleep(0.05)

def is_cwl_war(w, season):
    if "attacksPerMember" not in w:
        return True  # у войн ЛВК этого поля нет, у обычных и дружеских есть
    S = load_json(os.path.join(DATA, "season_%s.json" % season)) if season else None
    for x in (S or {}).get("wars", {}).values():
        if x.get("startTime") == w.get("startTime") and \
                {x["clan"]["tag"], x["opponent"]["tag"]} == {w["clan"]["tag"], w["opponent"]["tag"]}:
            return True
    return False


def collect_kv(fetched, season, msgs):
    cw = api("/clans/%s/currentwar" % q(CLAN), soft403=True)
    if cw.get("_status") == 403:
        msgs.append("КВ: журнал войн клана закрыт, открой его в настройках клана")
        return
    st = cw.get("state")
    if st in ("preparation", "inWar", "warEnded") and not is_cwl_war(cw, season):
        key = "%s_%s" % ((cw.get("preparationStartTime") or "x")[:15], cw["opponent"].get("tag", "x").lstrip("#"))
        cw["fetched_at"] = fetched
        save_json(os.path.join(WARS, "war_%s.json" % key), cw)
        msgs.append("КВ против %s: %s" % (cw["opponent"].get("name"), STATE_RU.get(st, st)))
    else:
        msgs.append("КВ сейчас нет")
    wl = api("/clans/%s/warlog?limit=60" % q(CLAN), soft403=True)
    if "items" in wl:
        save_json(os.path.join(DATA, "warlog.json"), {"fetched_at": fetched, "items": wl["items"]})


ARCHIVE = "https://api.clashk.ing"   # ClashKing: открытый архив войн Clash of Clans, ключ не нужен


def archive_war(w):
    """Полный итог войны из архива: точный счёт и все атаки до последней секунды. None, если его там нет."""
    try:
        req = urllib.request.Request("%s/v2/war/%s/previous/%s" % (ARCHIVE, q(CLAN), w["endTime"]),
                                     headers={"Accept": "application/json", "User-Agent": "scarlet-agony-stats"})
        with urllib.request.urlopen(req, timeout=30) as r:
            full = json.loads(r.read().decode("utf-8"))
        us, them = our_side(full)
        mine, foe = our_side(w)
        same = us and them.get("tag") == foe.get("tag") and \
            abs((parse_t(full["endTime"]) - parse_t(w["endTime"])).total_seconds()) < 3600
        # архив не должен знать меньше, чем наш последний снимок
        if same and full.get("state") == "warEnded" and them.get("members") and count_attacks(us) >= count_attacks(mine):
            return full
    except Exception as e:
        print("Архив войн не ответил: %s" % e)
    return None


def count_attacks(side):
    return sum(len(m.get("attacks") or []) for m in side.get("members", []))


def finish_wars(fetched, msgs):
    """Закрыть КВ, конец которых мы не застали. Клан сразу начинает следующую войну, игра отдаёт уже её, а у прошлой
    остаётся снимок «идёт» без последних атак. Итог берём из архива ClashKing; если там войны нет, то счёт из журнала
    войн игры, тогда известны не все атаки (partial) и пропуски за эту войну никому не ставим."""
    log = (load_json(os.path.join(DATA, "warlog.json")) or {}).get("items", [])
    for f in sorted(glob.glob(os.path.join(WARS, "war_*.json"))):
        w = load_json(f, {})
        us, them = our_side(w)
        if not us or is_friendly(w) or not war_over(w, 10) or (w.get("state") == "warEnded" and not w.get("partial")):
            continue
        if w.get("final_try") and hours_since(w["final_try"]) < 1:
            continue  # только что пробовали
        full = archive_war(w)
        if full:
            full.update({"fetched_at": fetched, "final_from": "clashking"})
            save_json(f, full)
            msgs.append("закрыта КВ против %s" % them.get("name"))
            continue
        w["final_try"] = fetched
        x = next((x for x in log if (x.get("opponent") or {}).get("tag") == them.get("tag") and x.get("endTime") and
                  abs((parse_t(x["endTime"]) - parse_t(w["endTime"])).total_seconds()) < 6 * 3600), None)
        if x and w.get("state") == "inWar":
            for side, src in ((us, x["clan"]), (them, x["opponent"])):
                side["stars"] = src.get("stars", side.get("stars", 0))
                side["destructionPercentage"] = src.get("destructionPercentage", side.get("destructionPercentage", 0.0))
            known = count_attacks(us)
            us["attacks"] = max(known, x["clan"].get("attacks") or 0)
            w.update({"state": "warEnded", "partial": us["attacks"] > known})
            msgs.append("итог КВ против %s взят из журнала войн" % them.get("name"))
        save_json(f, w)


# ---------------------------------------------------------------- общие правила

LEAGUE_RU = {"Bronze League": "Бронзовая лига", "Silver League": "Серебряная лига",
             "Gold League": "Золотая лига", "Crystal League": "Кристальная лига",
             "Master League": "Лига мастеров", "Champion League": "Лига чемпионов",
             "Titan League": "Лига титанов", "Legend League": "Лига легенд", "Legend": "Лига легенд",
             "Unranked": "Без лиги"}
STATE_RU = {"preparation": "Подготовка", "inWar": "Идёт", "warEnded": "Завершена"}
GROUP_STATE_RU = {"preparation": "Подготовка", "inWar": "Идёт", "ended": "Завершена"}
ROLE_RU = {"leader": "Глава", "coLeader": "Соруководитель", "admin": "Старейшина", "member": "Участник"}
MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август",
          "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"]


LEAGUE_TIERS = ("Бронзовая лига", "Серебряная лига", "Золотая лига", "Кристальная лига", "Лига мастеров",
                "Лига чемпионов", "Лига титанов", "Лига легенд")


def league_rank(name_ru):
    """Высота лиги для сравнения: Бронза III ниже всех, внутри одной лиги III < II < I."""
    for i, tier in enumerate(LEAGUE_TIERS):
        if name_ru and name_ru.startswith(tier):
            return i * 3 + {"III": 0, "II": 1, "I": 2}.get(name_ru[len(tier):].strip(), 0)
    return None


def league_at(rank):
    """Название лиги по высоте (обратно к league_rank)."""
    if rank is None or rank < 0:
        return None
    tier = min(rank // 3, len(LEAGUE_TIERS) - 1)
    return LEAGUE_TIERS[tier] if tier == len(LEAGUE_TIERS) - 1 else "%s %s" % (LEAGUE_TIERS[tier], ("III", "II", "I")[rank % 3])


def league_moves(rank):
    """Сколько кланов группы поднимаются и сколько вылетают (группа из 8; таблица Supercell по данным сообщества, декабрь 2026)."""
    if rank is None:
        return 0, 0
    if rank == 0:
        return 3, 0          # Бронза III
    if rank <= 2:
        return 3, 1          # Бронза II, I
    if rank == 3:
        return 2, 1          # Серебро III
    if rank <= 13:
        return 2, 2          # Серебро II ... Мастер II
    if rank <= 20:
        return 1, 2          # Мастер I, Чемпионы, Титаны
    return 0, 2              # Лига легенд


def league_after(S, place=None, size=None, was=None):
    """Лига клана после сезона S. Порядок: лига следующего сезона из наших данных; лига клана из игры, если она уже сменилась;
    иначе по месту в группе и правилам подъёма и вылета (игра обновляет лигу клана не сразу)."""
    later = []
    for f in glob.glob(os.path.join(DATA, "season_*.json")):
        x = load_json(f) or {}
        if str(x.get("season", "")) > str(S.get("season", "")) and x.get("league"):
            later.append((str(x.get("season")), x.get("league")))
    if later:
        return league_ru(min(later)[1])
    now = league_ru(((load_json(os.path.join(DATA, "clan.json")) or {}).get("clan") or {}).get("warLeague", {}).get("name"))
    was = was or league_ru(S.get("league"))
    if now and was and league_rank(now) is not None and league_rank(now) != league_rank(was):
        return now
    r = league_rank(was)
    if r is not None and place and size:
        up, down = league_moves(r)
        if size < 8:  # короткий месяц: в группе меньше кланов, вылетает столько же снизу
            up = min(up, size - 1)
        if place <= up:
            return league_at(min(r + 1, 21))
        if place > size - down:
            return league_at(r - 1)
        return was
    return now or was


def league_ru(name):
    if not name:
        return None
    for en, ru in LEAGUE_RU.items():
        if name.startswith(en):
            return (ru + name[len(en):]).strip()
    return name


def month_ru(month):
    parts = month.split("-")  # "2026-12" или "2026-12-03"
    return "%s %s" % (MONTHS[int(parts[1]) - 1], parts[0])


def bonus_base():
    b = CFG.get("bonus_base")
    return int(b) if isinstance(b, (int, float)) else None


def outcome(x, y):
    if x.get("stars", 0) != y.get("stars", 0):
        return "W" if x.get("stars", 0) > y.get("stars", 0) else "L"
    dx, dy = x.get("destructionPercentage", 0.0), y.get("destructionPercentage", 0.0)
    if dx != dy:
        return "W" if dx > dy else "L"
    return "D"


RESULT_RU = {"W": "Победа", "L": "Поражение", "D": "Ничья"}


def r1(x):
    return None if x is None else round(x, 1)


def lineup_pos(members):
    order = sorted(members, key=lambda m: m.get("mapPosition", 0))
    return {m["tag"]: i + 1 for i, m in enumerate(order)}


def our_side(w):
    if w.get("clan", {}).get("tag") == CLAN:
        return w["clan"], w["opponent"]
    if w.get("opponent", {}).get("tag") == CLAN:
        return w["opponent"], w["clan"]
    return None, None


def war_month(w):
    t = w.get("endTime") or w.get("startTime") or ""
    return "%s-%s" % (t[:4], t[4:6])


def is_friendly(w):
    s, e = parse_t(w.get("startTime")), parse_t(w.get("endTime"))
    return bool(s and e and abs((e - s).total_seconds() / 3600.0 - 24) > 1)  # у обычной КВ день битвы 24 часа


def mmss(sec):
    return "%d:%02d" % (int(sec) // 60, int(sec) % 60) if sec is not None else ""


def date_ru(iso):
    return "%s.%s" % (iso[8:10], iso[5:7]) if iso else ""


def member_war(m, mine, apm, ended):
    """Вклад одного игрока в одну войну: что принёс атаками и что отдал на своей базе."""
    bo = m.get("bestOpponentAttack") or {}
    dur = bo.get("duration") if bo else None
    left = max(0, apm - len(mine))
    return {
        "attacks": len(mine), "missed": left if ended else 0, "pending": 0 if ended else left,
        "stars": sum(a["stars"] for a in mine),
        "new": sum(a["new_stars"] for a in mine),
        "threes": sum(1 for a in mine if a["stars"] == 3),
        "atk_destr": sum(a["destruction"] for a in mine),
        "timeouts": sum(1 for a in mine if (a.get("duration") or 0) >= TIMEOUT_S
                        and SHORT_PCT <= a["destruction"] < 100),
        "def_hit": 1 if bo else 0,
        "def_stars": bo.get("stars", 0) if bo else 0,
        "def_destr": bo.get("destructionPercentage", 0) if bo else 0,
        "def_time": dur, "def_time_v": dur or 0,
        "fast_fall": 1 if bo and bo.get("stars") == 3 and dur is not None and dur <= FAST_FALL_S else 0,
    }


MW_SUMS = ("attacks", "missed", "pending", "stars", "new", "threes", "atk_destr", "timeouts",
           "def_hit", "def_stars", "def_destr", "fast_fall", "def_time_v")


def war_points(x):
    """Очки за одну войну: принёс звёзд минус отдал звёзд; разрушение различает равных по звёздам."""
    return (x["new"] * W["star"] - x["def_stars"] * W["def_star"]
            + (x["atk_destr"] - x["def_destr"]) * W["destruction_pct"])


def war_points_kv(x):
    """Очки за КВ: в КВ защита по умолчанию не считается (kv_defense = 0), только атаки."""
    return (x["new"] * W["star"] + x["atk_destr"] * W["destruction_pct"]
            - W["kv_defense"] * (x["def_stars"] * W["def_star"] + x["def_destr"] * W["destruction_pct"]))


def defense_verdict(stars, destr, dur, hit, ended):
    if not hit:
        return "Не атаковали" if ended else "Пока не атаковали"
    if stars == 3:
        if dur is not None and dur <= FAST_FALL_S:
            return "Снесли быстро"
        return "Снесли на таймере" if dur is not None and dur >= 170 else "Снесли"
    if stars == 2:
        return "2 ★, на грани" if (destr or 0) >= 90 else "Устояла на 2 ★"
    return "Устояла"


def defense_rows(w, us, them, typ, label, rnd=None):
    """Как держалась каждая наша база в одной войне (по лучшей атаке соперника)."""
    names = {m["tag"]: m["name"] for m in them.get("members", [])}
    pos_us, pos_them = lineup_pos(us.get("members", [])), lineup_pos(them.get("members", []))
    ended = war_state(w) == "warEnded"
    end = t_iso(w.get("endTime"))
    rows = []
    for m in us.get("members", []):
        bo = m.get("bestOpponentAttack") or {}
        dur = bo.get("duration") if bo else None
        st, de = (bo.get("stars"), bo.get("destructionPercentage")) if bo else (None, None)
        rows.append({"key": "%s|%s|%s" % (typ, end or "", m["tag"]), "type": typ, "round": rnd, "war": label,
                     "end": end, "opponent": them.get("name"), "player": m["name"], "player_tag": m["tag"],
                     "pos": pos_us.get(m["tag"]), "hits": m.get("opponentAttacks", 0),
                     "attacker": names.get(bo.get("attackerTag")) if bo else None,
                     "attacker_pos": pos_them.get(bo.get("attackerTag")) if bo else None,
                     "stars": st, "destruction": de, "duration": dur, "time": mmss(dur),
                     "verdict": defense_verdict(st, de, dur, bool(bo), ended)})
    rows.sort(key=lambda r: (r["stars"] is None, -(r["stars"] or 0),
                             r["duration"] if r["duration"] is not None else 999, -(r["destruction"] or 0)))
    return rows


def war_attacks(us, them):
    """Атаки клана в одной войне по порядку, с «новыми звёздами» (сколько атака реально добавила)."""
    defs = {m["tag"]: m for m in them.get("members", [])}
    pos_us, pos_them = lineup_pos(us.get("members", [])), lineup_pos(them.get("members", []))
    atks = sorted(((a, m) for m in us.get("members", []) for a in (m.get("attacks") or [])),
                  key=lambda t: t[0].get("order", 0))
    best, rows = {}, []
    for a, m in atks:
        d = defs.get(a["defenderTag"], {})
        prev = best.get(a["defenderTag"], 0)
        best[a["defenderTag"]] = max(prev, a["stars"])
        ath, dth = m.get("townhallLevel"), d.get("townhallLevel")
        rows.append({"order": a.get("order"), "attacker": m["name"], "attacker_tag": m["tag"],
                     "attacker_th": ath, "attacker_pos": pos_us.get(m["tag"]), "defender": d.get("name"),
                     "defender_tag": a["defenderTag"], "defender_th": dth,
                     "defender_pos": pos_them.get(a["defenderTag"]),
                     "th_diff": (dth - ath) if (dth and ath) else 0, "stars": a["stars"],
                     "new_stars": max(0, a["stars"] - prev), "destruction": a.get("destructionPercentage") or 0,
                     "duration": a.get("duration"), "time": mmss(a.get("duration")),
                     "timeout": bool((a.get("duration") or 0) >= TIMEOUT_S
                                     and SHORT_PCT <= (a.get("destructionPercentage") or 0) < 100)})
    return rows


# ---------------------------------------------------------------- сезон ЛВК (для страницы и листа «ЛВК сезон»)

def season_tables(S):
    group, wars, players, clan = S["group"], S["wars"], S["players"], S["clan"]
    season = S["season"]
    rounds = []
    for i, rnd in enumerate(group.get("rounds", []), 1):
        ws = [wars[t] for t in rnd.get("warTags", []) if t != "#0" and t in wars]
        if ws:
            rounds.append((i, ws))

    # таблица группы: звёзды + 10 за победу, при равенстве выше тот, у кого больше разрушение
    tab = {c["tag"]: {"tag": c["tag"], "clan": c["name"], "stars": 0, "bonus": 0, "wins": 0, "losses": 0,
                      "draws": 0, "wars": 0, "destr_sum": 0.0, "attacks": 0, "clan_level": c.get("clanLevel")}
           for c in group.get("clans", [])}
    for r, ws in rounds:
        for w in ws:
            if w.get("state") not in ("inWar", "warEnded"):
                continue
            for x, y in ((w["clan"], w["opponent"]), (w["opponent"], w["clan"])):
                c = tab.get(x["tag"])
                if not c:
                    continue
                c["stars"] += x.get("stars", 0)
                c["destr_sum"] += x.get("destructionPercentage", 0.0)
                c["wars"] += 1
                c["attacks"] += x.get("attacks", 0)
                if w["state"] == "warEnded":
                    res = outcome(x, y)
                    c["wins" if res == "W" else "losses" if res == "L" else "draws"] += 1
                    c["bonus"] += 10 if res == "W" else 0
    started = any(c["wars"] for c in tab.values())
    standings = sorted(tab.values(), key=lambda c: (-(c["stars"] + c["bonus"]), -c["destr_sum"]))
    standings_rows = [{
        "place": i if started else None, "clan": c["clan"], "tag": c["tag"], "is_us": c["tag"] == CLAN,
        "league_stars": c["stars"] + c["bonus"], "stars": c["stars"], "bonus": c["bonus"], "wins": c["wins"],
        "losses": c["losses"], "draws": c["draws"], "wars": c["wars"],
        "avg_destruction": r1(c["destr_sum"] / c["wars"]) if c["wars"] else None,
        "attacks": c["attacks"], "clan_level": c["clan_level"]} for i, c in enumerate(standings, 1)]

    round_rows, attack_rows, our_wars = [], [], []
    for r, ws in rounds:
        found = [(w,) + our_side(w) for w in ws if our_side(w)[0]]
        if not found:
            continue
        w, us, them = found[0]
        st = w.get("state")
        res = RESULT_RU[outcome(us, them)] if st == "warEnded" else STATE_RU.get(st, st)
        round_rows.append({
            "round": r, "state": STATE_RU.get(st, st), "opponent": them["name"], "opponent_tag": them["tag"],
            "our_stars": us.get("stars", 0), "their_stars": them.get("stars", 0),
            "our_destruction": r1(us.get("destructionPercentage", 0.0)),
            "their_destruction": r1(them.get("destructionPercentage", 0.0)),
            "our_attacks": us.get("attacks", 0), "their_attacks": them.get("attacks", 0),
            "team_size": w.get("teamSize"), "result": res,
            "start": t_iso(w.get("startTime")), "end": t_iso(w.get("endTime"))})
        if st not in ("inWar", "warEnded"):
            continue
        our_wars.append((r, w, us, them))
        for a in war_attacks(us, them):
            a.update({"key": "%d-%s" % (r, a["order"]), "round": r, "opponent": them["name"]})
            attack_rows.append(a)

    roster = {}
    for c in group.get("clans", []):
        if c["tag"] == CLAN:
            roster = {m["tag"]: m for m in c.get("members", [])}
    st = {}

    def ps(tag, name, th):
        if tag not in st:
            st[tag] = dict({k: 0 for k in MW_SUMS}, tag=tag, name=name, th=th, wars=0, def_times=[], points=0.0)
        return st[tag]

    by_attacker = {}
    for a in attack_rows:
        by_attacker.setdefault((a["round"], a["attacker_tag"]), []).append(a)
    defense = []
    for r, w, us, them in our_wars:
        ended = w.get("state") == "warEnded"
        defense += defense_rows(w, us, them, "ЛВК", "Раунд %d" % r, r)
        for m in us["members"]:
            s = ps(m["tag"], m["name"], m.get("townhallLevel"))
            s["name"], s["th"] = m["name"], m.get("townhallLevel") or s["th"]
            x = member_war(m, by_attacker.get((r, m["tag"]), []), 1, ended)
            if not ended and x["pending"]:
                # война идёт, а игрок ещё не атаковал: не штрафуем за оборону раньше, чем он сходил
                s["pending"] += x["pending"]
                continue
            s["wars"] += 1
            for k in MW_SUMS:
                s[k] += x[k]
            if x["def_time"] is not None:
                s["def_times"].append(x["def_time"])
            s["points"] += war_points(x)
    for tag, m in roster.items():
        ps(tag, m.get("name"), m.get("townHallLevel"))

    in_clan = set(x.get("tag") for x in clan.get("memberList", []))
    player_rows = []
    for s in st.values():
        p = players.get(s["tag"], {})
        n, dh = s["attacks"], s["def_hit"]
        contrib = s["new"] - s["def_stars"]
        rating = (s["points"] - s["missed"] * W["miss_cwl"]) if s["wars"] else None
        player_rows.append({
            "tag": s["tag"], "name": s["name"] or p.get("name"), "th": s["th"] or p.get("townHallLevel"),
            "role": ROLE_RU.get(p.get("role"), p.get("role")) if s["tag"] in in_clan else "Вышел из клана",
            "wars": s["wars"], "attacks": n, "missed": s["missed"], "pending": s["pending"],
            "stars": s["stars"], "new_stars": s["new"], "threes": s["threes"],
            "destr_sum": s["atk_destr"], "def_destr_sum": s["def_destr"],
            "def_stars": s["def_stars"], "defenses": dh,
            "contribution": contrib if s["wars"] else None,
            "avg_contribution": round(contrib / float(s["wars"]), 2) if s["wars"] else None,
            "avg_stars": round(s["stars"] / float(n), 2) if n else None,
            "three_rate": round(100.0 * s["threes"] / n) if n else None,
            "avg_destruction": r1(s["atk_destr"] / float(n)) if n else None,
            "avg_conceded": round(s["def_stars"] / float(dh), 2) if dh else None,
            "avg_def_destruction": r1(s["def_destr"] / float(dh)) if dh else None,
            "timeouts": s["timeouts"], "fast_falls": s["fast_fall"], "def_time_sum": sum(s["def_times"]),
            "rating": round(rating, 2) if rating is not None else None})

    # в рейтинг ЛВК входят только те, кто сделал хотя бы одну атаку
    ranked = sorted([r for r in player_rows if r["attacks"]],
                    key=lambda r: (-(r["rating"] or 0), -(r["contribution"] or 0), r["fast_falls"],
                                   -r["def_time_sum"], -r["new_stars"]))
    for i, r in enumerate(ranked, 1):
        r["rank"] = i
    top_rating = ranked[0]["rating"] if ranked else None

    ours_row = next((r for r in standings_rows if r["is_us"]), {})
    league_name = S.get("league") or (clan.get("warLeague") or {}).get("name")
    base = bonus_base()
    bonus_total = (base + (ours_row.get("wins") or 0)) if base is not None else None
    for i, r in enumerate(ranked):
        if bonus_total and i < bonus_total:
            r["bonus"] = "да"
    for r in player_rows:
        r.setdefault("rank", None)
        r.setdefault("bonus", "")
        r["verdict"], r["notes"] = characterize(r, top_rating, group.get("state") == "ended")
    player_rows.sort(key=lambda r: (r["rank"] is None, r["rank"] or 0, -(r["th"] or 0), r["name"] or ""))

    done = [r for r in round_rows if r["state"] in ("Идёт", "Завершена")]
    attacks_possible = sum((r["team_size"] or 0) for r in done)
    attacks_used = sum(r["our_attacks"] for r in done)
    season_league = league_ru(league_name)
    league_next = league_after(S, ours_row.get("place"), len(standings_rows), season_league) if group.get("state") == "ended" else None
    league_result = None
    if league_next and season_league:
        a, b = league_rank(season_league), league_rank(league_next)
        if a is not None and b is not None:
            league_result = "вылет" if b < a else "повышение" if b > a else "остались"
    clan_row = {
        "tag": CLAN, "name": clan.get("name"), "level": clan.get("clanLevel"),
        "war_league": season_league, "league_after": league_next, "league_result": league_result,
        "members": clan.get("members"),
        "war_wins": clan.get("warWins"), "win_streak": clan.get("warWinStreak"),
        "war_log_public": bool(clan.get("isWarLogPublic")),
        "season": season, "season_name": month_ru(season),
        "group_state": GROUP_STATE_RU.get(group.get("state"), group.get("state")),
        "rounds_started": len(done), "rounds_total": len(group.get("rounds", [])) or 7,
        "place": ours_row.get("place"), "group_size": len(standings_rows),
        "league_stars": ours_row.get("league_stars"), "wins": ours_row.get("wins"),
        "losses": ours_row.get("losses"), "draws": ours_row.get("draws"),
        "attacks_used": attacks_used, "attacks_possible": attacks_possible,
        "attack_use_rate": round(100.0 * attacks_used / attacks_possible) if attacks_possible else None,
        "avg_stars_per_attack": round(sum(a["stars"] for a in attack_rows) / float(len(attack_rows)), 2)
        if attack_rows else None,
        "three_rate": round(100.0 * sum(1 for a in attack_rows if a["stars"] == 3) / len(attack_rows))
        if attack_rows else None,
        "players_used": len(ranked),
        "missed_total": sum(r["missed"] for r in player_rows),
        "bonus_base": base, "bonus_total": bonus_total,
        "data_at": S["fetched_at"]}
    return {"clan": [clan_row], "standings": standings_rows, "rounds": round_rows,
            "players": player_rows, "attacks": attack_rows, "defenses": defense}


def characterize(r, top_rating, ended=False):
    """Оценка игрока по правилам ниже (без ручных оценок). Главное мерило: вклад в счёт войны."""
    if not r["wars"]:
        return ("Не играл", "не попадал в состав войн этого сезона") if ended else ("Пока не играл", "")
    if not r["attacks"]:
        return "Без атак", "в составе, но не атаковал"
    notes = []
    if r.get("pending"):
        notes.append("в текущей войне ещё не атаковал, она пока не засчитана")
    if r["missed"]:
        notes.append("пропустил атак: %d" % r["missed"])
    if r["attacks"] >= 2 and (r["three_rate"] or 0) >= 70:
        notes.append("трёшки в %d%% атак" % r["three_rate"])
    if r["fast_falls"]:
        notes.append("базу снесли быстро: %d, сменить базу" % r["fast_falls"])
    elif r["defenses"] >= 2 and (r["avg_conceded"] or 0) <= 1.5:
        notes.append("база держит")
    avg = r["avg_contribution"] or 0
    if r["wars"] <= 1 and not r["missed"]:
        verdict = "Мало данных"
    elif r["missed"] >= 2 or (r["missed"] and r["missed"] * 2 >= r["wars"]):
        verdict = "Ненадёжный"
    elif r["missed"]:
        verdict = "Под вопросом"
    elif top_rating is not None and r["rating"] == top_rating and r["attacks"] >= 2:
        verdict = "Лидер сезона"
    elif avg >= 1:
        verdict = "Опора клана"
    elif avg >= 0:
        verdict = "Надёжный"
    elif avg > -1:
        verdict = "В минусе"
    else:
        verdict = "Слабое звено"
    return verdict, "; ".join(notes)


# ---------------------------------------------------------------- месяц: ЛВК + КВ

def month_wars(month):
    out = []
    for f in sorted(glob.glob(os.path.join(DATA, "season_*.json"))):
        S = load_json(f, {})
        for w in S.get("wars", {}).values():
            us, them = our_side(w)
            if us and w.get("state") in ("inWar", "warEnded") and war_month(w) == month:
                out.append(("ЛВК", w, us, them))
    for f in sorted(glob.glob(os.path.join(WARS, "war_*.json"))):
        w = load_json(f, {})
        us, them = our_side(w)
        if us and w.get("state") in ("inWar", "warEnded") and war_month(w) == month and not is_friendly(w):
            out.append(("КВ", w, us, them))
    out.sort(key=lambda t: t[1].get("endTime", ""))
    return out


def month_tables(month):
    P, war_rows, attack_rows, kv_defense = {}, [], [], []
    top = {"cwl": 0, "kv": 0}   # сколько звёзд один игрок мог взять за месяц: по 3 за каждую положенную атаку
    for typ, w, us, them in month_wars(month):
        cwl = typ == "ЛВК"
        k = "cwl" if cwl else "kv"
        ended = war_state(w) == "warEnded"
        final = w.get("state") == "warEnded"   # итог точный, а не по последнему снимку
        apm = 1 if cwl else (w.get("attacksPerMember") or 2)
        if ended:
            top[k] += 3 * apm
        end = t_iso(w.get("endTime"))
        mine = {}
        for a in war_attacks(us, them):
            a.update({"type": typ, "end": end, "opponent": them.get("name")})
            attack_rows.append(a)
            mine.setdefault(a["attacker_tag"], []).append(a)
        if not cwl:
            kv_defense += defense_rows(w, us, them, "КВ", "КВ %s" % date_ru(end))
        for m in us.get("members", []):
            s = P.setdefault(m["tag"], {"tag": m["tag"], "name": m["name"], "th": m.get("townhallLevel")})
            s["name"], s["th"] = m["name"], m.get("townhallLevel") or s.get("th")
            for kk in ("cwl", "kv"):
                for f in MW_SUMS + ("wars", "points", "live"):
                    s.setdefault(f + "_" + kk, 0)
            x = member_war(m, mine.get(m["tag"], []), apm, ended)
            if ended and (not final or w.get("partial")):
                x["missed"] = 0   # последние атаки этой войны неизвестны, пропуск не ставим
            if not ended and x["pending"]:
                s["pending_" + k] += x["pending"]
                continue
            s["wars_" + k] += 1
            if not ended:
                s["live_" + k] += 3 * apm   # идущая война засчитывается тому, кто в ней уже всё отатаковал
            for f in MW_SUMS:
                s[f + "_" + k] += x[f]
            s["points_" + k] += war_points(x) if cwl else war_points_kv(x)
        war_rows.append({
            "type": typ, "end": end, "state": STATE_RU.get(war_state(w)), "opponent": them.get("name"),
            "our_stars": us.get("stars", 0), "their_stars": them.get("stars", 0),
            "our_destruction": r1(us.get("destructionPercentage", 0.0)),
            "their_destruction": r1(them.get("destructionPercentage", 0.0)),
            "our_attacks": us.get("attacks", 0), "attacks_possible": (w.get("teamSize") or 0) * apm,
            "per_member": apm,
            "result": RESULT_RU[outcome(us, them)] if final else STATE_RU.get(war_state(w))})

    def month_points(s):
        """Очки месяца: за ЛВК (атака и оборона) и за КВ (атака). Каждая часть от нуля до своего потолка."""
        def part(k, stars):
            mx = top[k] + s["live_" + k]
            return max(0.0, stars / float(mx)) if mx else 0.0
        cwl = (MONTH["cwl"] - MONTH["cwl_def"]) * part("cwl", s["new_cwl"] - s["missed_cwl"] * W["miss_cwl"]) + \
            MONTH["cwl_def"] * part("cwl", 3 * s["def_hit_cwl"] - s["def_stars_cwl"])
        kv = MONTH["kv"] * part("kv", s["new_kv"] - s["missed_kv"] * W["miss_war"])
        return round(cwl, 1), round(kv, 1)

    def both(s, f):
        return s[f + "_cwl"] + s[f + "_kv"]

    kvd = W["kv_defense"]
    monthly, kv = [], []
    for s in P.values():
        n = both(s, "attacks")
        if n:  # в рейтинг входят только те, кто сделал хотя бы одну атаку
            pc, pk = month_points(s)
            monthly.append(dict(s, pts_cwl=pc, pts_kv=pk, att_cwl=s["attacks_cwl"], att_kv=s["attacks_kv"], attacks=n,
                                missed=both(s, "missed"), stars=both(s, "stars"), new_stars=both(s, "new"),
                                def_stars=round(s["def_stars_cwl"] + kvd * s["def_stars_kv"]),
                                contribution=round(both(s, "new") - s["def_stars_cwl"] - kvd * s["def_stars_kv"]),
                                threes=both(s, "threes"), timeouts=both(s, "timeouts"),
                                fast_falls=s["fast_fall_cwl"] + (s["fast_fall_kv"] if kvd else 0),
                                avg_stars=round(both(s, "stars") / float(n), 2),
                                three_rate=round(100.0 * both(s, "threes") / n),
                                avg_destruction=r1(both(s, "atk_destr") / float(n)),
                                rating=round(pc + pk, 1)))
        if s["attacks_kv"]:
            kv.append(dict(s, contribution_kv=round(s["new_kv"] - kvd * s["def_stars_kv"]),
                           rating_kv=round(s["points_kv"] - s["missed_kv"] * W["miss_war"], 2),
                           avg_stars_kv=round(s["stars_kv"] / float(s["attacks_kv"]), 2),
                           three_rate_kv=round(100.0 * s["threes_kv"] / s["attacks_kv"]),
                           avg_destruction_kv=r1(s["atk_destr_kv"] / float(s["attacks_kv"]))))
    # при равных очках выше тот, кто больше принёс в ЛВК, потом всего, потом у кого больше разрушение
    monthly.sort(key=lambda r: (-r["rating"], -r["new_cwl"], -r["new_stars"],
                                -(r["atk_destr_cwl"] + r["atk_destr_kv"]), r["fast_falls"]))
    for i, r in enumerate(monthly, 1):
        r["place"] = i
    kv.sort(key=lambda r: (-r["rating_kv"], -r["contribution_kv"], r["fast_fall_kv"],
                           -r["def_time_v_kv"], -r["new_kv"]))
    for i, r in enumerate(kv, 1):
        r["place"] = i
    return {"monthly": monthly, "kv": kv, "wars": war_rows, "month_attacks": attack_rows,
            "kv_defenses": kv_defense}


WEEK0 = datetime(2026, 11, 30, 5, tzinfo=timezone.utc)   # неделя рейтинговых боёв начинается в понедельник 05:00 UTC


def week_start(dt):
    return WEEK0 + timedelta(weeks=int((dt - WEEK0).total_seconds() // 604800))


def week_month(ws):
    """Неделя засчитывается в тот месяц, на который приходится её середина (четверг)."""
    return (ws + timedelta(days=3.5)).strftime("%Y-%m")


def month_window(month):
    y, m = int(month[:4]), int(month[5:7])
    start = datetime(y, m, 1, tzinfo=timezone.utc)
    return start, datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=timezone.utc)


def ranked_tables(month):
    """Рейтинговые бои за месяц: сколько атак, в какой лиге, сколько из лимита и приоритет на ЛВК."""
    clan = (load_json(os.path.join(DATA, "clan.json")) or {}).get("clan") or {}
    now = datetime.now(timezone.utc)
    cur = week_start(now)
    m0, m1 = month_window(month)
    rows = []
    for m in clan.get("memberList", []):
        rec = load_json(os.path.join(DATA, "ranked", m["tag"].lstrip("#") + ".json"), {}) or {}
        weeks = dict(rec.get("weeks") or {})
        for it in ((rec.get("league_history") or {}).get("items") or []):
            weeks.setdefault(str(it.get("leagueSeasonId")), it)
        per = []
        for sid, it in weeks.items():
            ws = datetime.fromtimestamp(int(sid), timezone.utc)
            if ws >= cur or week_month(ws) != month:
                continue
            t = tier_info(it.get("leagueTierId"))
            per.append({"start": ws, "tier": t, "done": True, "max": it.get("maxBattles") or t["max"],
                        "attacks": (it.get("attackWins") or 0) + (it.get("attackLosses") or 0)})
        ranked_attacks = [b for b in (rec.get("battles") or {}).values()
                          if b.get("attack") and b.get("battleType") in ("ranked", "legend")]
        if week_month(cur) == month:  # неделя ещё идёт: атаки считаем по журналу боёв
            t = tier_info(name=(m.get("leagueTier") or {}).get("name"))
            n_cur = sum(1 for b in ranked_attacks if (parse_t(b.get("battleTimestamp")) or m0) >= cur)
            per.append({"start": cur, "tier": t, "done": False, "max": t["max"], "attacks": n_cur})
        per.sort(key=lambda w: w["start"])
        att = sum(w["attacks"] for w in per)
        mx = sum(w["max"] for w in per)
        seen = [b for b in ranked_attacks if m0 <= (parse_t(b.get("battleTimestamp")) or m0) < m1]
        now_t = tier_info(name=(m.get("leagueTier") or {}).get("name"))
        best = max([w["tier"] for w in per], key=lambda t: t.get("level", 0), default=now_t)
        use = round(100.0 * att / mx) if mx else None
        rows.append({
            "tag": m["tag"], "name": m.get("name"), "league_now": now_t["ru"], "best_league": best["ru"],
            "legend_now": now_t.get("level", 0) >= 34, "weeks": len(per),
            "legend_weeks": sum(1 for w in per if w["tier"].get("level", 0) >= 34),
            "attacks": att, "max": mx, "use_rate": use,
            "priority": round(sum(w["attacks"] * tier_coef(w["tier"]) for w in per), 1),
            "weeks_text": ", ".join("%s %d/%d%s" % (w["tier"]["ru"], w["attacks"], w["max"],
                                                     "" if w["done"] else " (идёт)") for w in per),
            "ranked_seen": len(seen),
            "ranked_avg_stars": round(sum(b.get("stars", 0) for b in seen) / float(len(seen)), 2) if seen else None,
            "ranked_avg_pct": r1(sum(b.get("destructionPercentage", 0) for b in seen) / float(len(seen))) if seen else None,
            "ranked_three_rate": round(100.0 * sum(1 for b in seen if b.get("stars") == 3) / len(seen)) if seen else None,
            "activity": ("Не играет" if not att else "Активный" if (use or 0) >= 80 else
                         "Средне" if (use or 0) >= 40 else "Мало играет")})
    rows.sort(key=lambda r: (-r["priority"], -(r["use_rate"] or 0), r["name"] or ""))
    for i, r in enumerate(rows, 1):
        r["place"] = i
        r["candidate"] = "да" if i <= CWL_SIZE and r["attacks"] else ""
    return rows


def available_months():
    ms = set([current_month()])
    for f in glob.glob(os.path.join(DATA, "season_*.json")):
        S = load_json(f, {})
        for w in S.get("wars", {}).values():
            if w.get("state") in ("inWar", "warEnded"):
                ms.add(war_month(w))
    for f in glob.glob(os.path.join(WARS, "war_*.json")):
        w = load_json(f, {})
        if w.get("state") in ("inWar", "warEnded"):
            ms.add(war_month(w))
    for f in glob.glob(os.path.join(DATA, "ranked", "*.json")):
        rec = load_json(f, {}) or {}
        sids = list(rec.get("weeks", {})) + [str(it.get("leagueSeasonId")) for it in
                                              ((rec.get("league_history") or {}).get("items") or [])]
        for sid in sids:
            if sid and sid.isdigit():
                ms.add(week_month(datetime.fromtimestamp(int(sid), timezone.utc)))
    return sorted((m for m in ms if re.match(r"^\d{4}-\d{2}$", m)), reverse=True)


def latest_season():
    files = sorted(glob.glob(os.path.join(DATA, "season_*.json")))
    return load_json(files[-1]) if files else None


def current_month():
    return datetime.now(timezone.utc).strftime("%Y-%m")


HISTORY_KEYS = ("season", "season_name", "war_league", "group_state", "place", "group_size", "league_stars",
                "wins", "losses", "draws", "attacks_used", "attacks_possible", "attack_use_rate",
                "avg_stars_per_attack", "three_rate", "missed_total", "bonus_total", "players_used")


EMPTY_SEASON = ("clan", "standings", "rounds", "players", "attacks", "defenses")


def compute_tables(month=None):
    """Все таблицы для страницы и Excel за месяц. ЛВК берётся та, что проходила в этом месяце."""
    month = month or current_month()
    seasons = [load_json(f) for f in sorted(glob.glob(os.path.join(DATA, "season_*.json")))]
    pick = [S for S in seasons if str(S.get("season", "")).startswith(month)]
    S = pick[-1] if pick else (seasons[-1] if seasons and month == current_month() else None)
    tables = season_tables(S) if S else {k: [] for k in EMPTY_SEASON}
    tables["history"] = [{k: season_tables(x)["clan"][0].get(k) for k in HISTORY_KEYS} for x in seasons]
    mt = month_tables(month)
    defense = tables.get("defenses", []) + mt.pop("kv_defenses")
    defense.sort(key=lambda r: r["end"] or "", reverse=True)  # свежая война первой, порядок внутри войны сохраняется
    tables.update(mt)
    tables["defenses"] = defense
    tables["ranked"] = ranked_tables(month)
    tables["clan_month"] = clan_month_table(month)
    tour = tournament_data()
    tables["tournament"] = [tour] if tour else []
    best = (tables["monthly"] or [None])[0]
    m0, m1 = month_window(month)
    tables["month"] = [{
        "month": month, "month_name": month_ru(month),
        "window": "%s - %s" % (m0.strftime("%d.%m.%Y"), (m1 - timedelta(days=1)).strftime("%d.%m.%Y")),
        "best_name": best["name"] if best else None, "best_rating": best["rating"] if best else None,
        "best_contribution": best["contribution"] if best else None,
        "best_attacks": best["attacks"] if best else None,
        "players": len(tables["monthly"]), "wars_cwl": sum(1 for w in tables["wars"] if w["type"] == "ЛВК"),
        "wars_kv": sum(1 for w in tables["wars"] if w["type"] == "КВ"),
        "kv_defense": W["kv_defense"], "points": MONTH, "cwl_size": CWL_SIZE,
        "ranked_coef": RANKED["coef"], "ranked_other": RANKED["other"]}]
    fetched = max([x["fetched_at"] for x in seasons] + [(load_json(os.path.join(DATA, "clan.json")) or {})
                                                         .get("fetched_at", "")])
    return tables, month, fetched


def build(month=None):
    tables, month, fetched = compute_tables(month)
    os.makedirs(OUT, exist_ok=True)
    code = open(os.path.abspath(__file__), encoding="utf-8").read()
    meta = [{"label": "lvk.py", "value": code, "type": "code", "lang": "python"},
            {"label": "Источник", "value": "Официальный API Clash of Clans (клан, ЛВК, КВ, игроки, рейтинговые бои)"},
            {"label": "Клан", "value": CLAN},
            {"label": "Месяц рейтинга", "value": month},
            {"label": "Данные сняты", "value": fetched}]
    for name, rows in tables.items():
        save_json(os.path.join(OUT, name + ".json"), {"rows": rows, "meta": meta})
    print("Посчитано за %s: в рейтинге месяца %d, атак %d, войн %d, в рейтинговых боях %d" % (
        month, len(tables["monthly"]), len(tables["month_attacks"]), len(tables["wars"]), len(tables["ranked"])))
    return tables, month, fetched


# ---------------------------------------------------------------- Excel

def excel(month=None, path=None, sample=False):
    from openpyxl import Workbook
    from openpyxl.formatting.rule import CellIsRule, DataBarRule, FormulaRule
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter as CL

    tables, month, fetched = build(month)
    S = latest_season()
    clan = (load_json(os.path.join(DATA, "clan.json")) or {}).get("clan") or (S or {}).get("clan", {})
    name = clan.get("name") or CLAN
    safe = re.sub(r"[^\w .-]", "", name).strip() or "clan"
    path = path or os.path.join(ROOT, "Рейтинг %s %s.xlsx" % (safe, month))
    cl = (tables.get("clan") or [{}])[0]
    when = datetime.strptime(fetched, "%Y-%m-%dT%H:%M:%SZ").strftime("%d.%m.%Y %H:%M") if fetched else ""

    # --- палитра и стили
    NAVY, INK, GRAY, LINE = "1F2A44", "1F2937", "6B7280", "E3E7EE"
    BAND, CARD, ACCENT, BAR = "F6F8FB", "F1F4F9", "2F6FD1", "9DBCF0"
    GOLD, SILVER, BRONZE, US = "F6D77A", "D9DEE5", "EBC097", "E6EEFC"
    GOOD, BAD, WARN = "1E7B34", "B42318", "B45309"
    A = "Arial"

    def font(size=10, bold=False, color=INK, italic=False):
        return Font(name=A, size=size, bold=bold, color=color, italic=italic)

    def fill(c):
        return PatternFill("solid", fgColor=c)

    thin, white = Side(style="thin", color=LINE), Side(style="thick", color="FFFFFF")
    accent_line = Side(style="medium", color=ACCENT)
    wb = Workbook()
    wb.remove(wb.active)
    SET = "'Настройки'!"
    ref = {}

    def new_sheet(title, heading, sub, width_cols, tab=NAVY):
        ws = wb.create_sheet(title)
        ws.sheet_view.showGridLines = False
        ws.sheet_properties.tabColor = tab
        ws.page_setup.orientation = "landscape"
        ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.page_margins.left = ws.page_margins.right = 0.4
        ws["A1"] = heading
        ws["A1"].font = font(18, True, NAVY)
        ws["A1"].alignment = Alignment(vertical="center")
        ws.row_dimensions[1].height = 32
        ws["A2"] = sub
        ws["A2"].font = font(10, color=GRAY)
        for c in range(1, width_cols + 1):
            ws.cell(row=2, column=c).border = Border(bottom=accent_line)
        ws.row_dimensions[2].height = 20
        ws.row_dimensions[3].height = 10
        if sample:
            ws["A3"] = "ПРИМЕР ОФОРМЛЕНИЯ: все имена и цифры здесь вымышленные"
            ws["A3"].font = font(9, True, BAD)
            ws.row_dimensions[3].height = 16
        return ws

    def cards(ws, items, row=4):
        """Карточки с главными цифрами: (первая колонка, последняя колонка, подпись, значение, формат)."""
        for c1, c2, label, value, fmt in items:
            for r in (row, row + 1):
                for c in range(c1, c2 + 1):
                    cell = ws.cell(row=r, column=c)
                    cell.fill = fill(CARD)
                    cell.border = Border(left=white if c == c1 else None, right=white if c == c2 else None,
                                         top=accent_line if r == row else None, bottom=white if r == row + 1 else None)
            lab = ws.cell(row=row, column=c1, value=label)
            lab.font, lab.alignment = font(9, color=GRAY), Alignment(vertical="bottom", indent=1)
            val = ws.cell(row=row + 1, column=c1, value=value)
            val.font, val.alignment = font(18, True, NAVY), Alignment(horizontal="left", vertical="center", indent=1)
            if fmt:
                val.number_format = fmt
        ws.row_dimensions[row].height = 20
        ws.row_dimensions[row + 1].height = 34

    def note(ws, row, text):
        ws.cell(row=row, column=1, value=text).font = font(9, color=GRAY, italic=True)
        ws.row_dimensions[row].height = 18

    def header(ws, row, cols, widths):
        for j, (h, w) in enumerate(zip(cols, widths), 1):
            if w:
                ws.column_dimensions[CL(j)].width = w
            if h is None:
                continue
            c = ws.cell(row=row, column=j, value=h)
            c.font, c.fill = font(10, True, "FFFFFF"), fill(NAVY)
            c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.row_dimensions[row].height = 32

    ALIGN = {"place": "center", "name": "left", "text": "left", "date": "center", "tag": "center"}
    FMT = {"int": "0", "dec1": "0.0", "dec2": "0.00", "pct": "0%", "pct1": "0.0%", "date": "dd.mm.yyyy hh:mm",
           "place": "0", "sign": "+0;-0;0"}

    def put(ws, r, c, value, kind="int", bold=False, color=INK):
        cell = ws.cell(row=r, column=c, value=value)
        cell.font = font(10, bold or kind == "place", color)
        cell.alignment = Alignment(horizontal=ALIGN.get(kind, "right"), vertical="center",
                                   indent=1 if kind in ("name", "text") else 0)
        cell.border = Border(bottom=thin)
        if kind in FMT:
            cell.number_format = FMT[kind]
        ws.row_dimensions[r].height = 20
        return cell

    def table_look(ws, first, last, lastcol, place_col="A", bar_col=None, medals=True, autofilter_row=None):
        rng = "A%d:%s%d" % (first, lastcol, last)
        if medals:
            for n, colr in ((1, GOLD), (2, SILVER), (3, BRONZE)):
                ws.conditional_formatting.add("%s%d:%s%d" % (place_col, first, place_col, last), FormulaRule(
                    formula=["$%s%d=%d" % (place_col, first, n)], fill=fill(colr), stopIfTrue=True))
        ws.conditional_formatting.add(rng, FormulaRule(formula=["MOD(ROW(),2)=0"], fill=fill(BAND)))
        if bar_col:
            ws.conditional_formatting.add("%s%d:%s%d" % (bar_col, first, bar_col, last),
                                          DataBarRule(start_type="min", end_type="max", color=BAR, showValue=True))
        if autofilter_row:
            ws.auto_filter.ref = "A%d:%s%d" % (autofilter_row, lastcol, last)

    def sign_colors(ws, col, first, last):
        rng = "%s%d:%s%d" % (col, first, col, last)
        ws.conditional_formatting.add(rng, CellIsRule(operator="greaterThan", formula=["0"], font=font(10, True, GOOD)))
        ws.conditional_formatting.add(rng, CellIsRule(operator="lessThan", formula=["0"], font=font(10, True, BAD)))

    def hide_calc(ws, c1, c2, label_row):
        ws.cell(row=label_row, column=c1, value="Данные для расчёта").font = font(9, True, GRAY)
        for c in range(c1, c2 + 1):
            ws.column_dimensions[CL(c)].width = 12
        ws.column_dimensions.group(CL(c1), CL(c2), hidden=True, outline_level=1)

    def empty_state(ws, row, lastcol, text):
        for c in range(1, lastcol + 1):
            ws.cell(row=row, column=c).fill = fill(BAND)
        cell = ws.cell(row=row, column=1, value=text)
        cell.font, cell.alignment = font(10, color=GRAY, italic=True), Alignment(vertical="center", indent=1)
        ws.row_dimensions[row].height = 28

    def place_formula(col, r, first, last):
        rng = "$%s$%d:$%s$%d" % (col, first, col, last)
        return "=RANK(%s%d,%s)+COUNTIF($%s$%d:%s%d,%s%d)-1" % (col, r, rng, col, first, col, r, col, r)

    sub_base = "%s  ·  %s" % (name, month_ru(month))

    # =============================================================== Настройки (веса нужны формулам)
    ws = new_sheet("Настройки", "Настройки рейтинга", "Меняй только ячейки на жёлтом фоне, всё остальное пересчитается само",
                   3, tab="A0AEC0")
    header(ws, 5, ["Параметр", "Значение", "Что значит"], [40, 12, 78])
    weights = [("star", "За звезду, которую игрок принёс", "новые звёзды: сколько его атаки добавили к счёту войны"),
               ("def_star", "Минус за звезду, отданную на своей базе",
                "по лучшей атаке соперника по базе игрока; звезда в защите весит столько же, сколько в атаке"),
               ("destruction_pct", "За 1% разрушения",
                "плюс за разрушение в атаке, минус за разрушение своей базы; различает равных по звёздам"),
               ("miss_cwl", "Штраф за пропуск атаки в ЛВК", "сверх звёзд, которые игрок не принёс"),
               ("miss_war", "Штраф за пропуск атаки в КВ", "за каждую несделанную атаку из положенных"),
               ("kv_defense", "Защита в КВ", "0 = в КВ считаются только атаки, 1 = защита считается как в ЛВК")]
    for i, (key, label, expl) in enumerate(weights, 6):
        put(ws, i, 1, label, "text")
        c = put(ws, i, 2, W[key], "dec2", bold=True, color="0000FF")
        c.fill = fill("FFF4CC")
        put(ws, i, 3, expl, "text", color=GRAY)
        ref[key] = "%s$B$%d" % (SET, i)
    r0 = 6 + len(weights) + 1
    ws.cell(row=r0, column=1, value="Бонусы ЛВК").font = font(12, True, NAVY)
    ws.row_dimensions[r0].height = 24
    put(ws, r0 + 1, 1, "База бонусов лиги (без учёта побед)", "text")
    c = put(ws, r0 + 1, 2, cl.get("bonus_base"), "int", bold=True, color="0000FF")
    c.fill = fill("FFF4CC")
    put(ws, r0 + 1, 3, "сколько бонусов игра даёт вашей лиге; для лиг титанов и легенд число берём из игры", "text",
        color=GRAY)
    put(ws, r0 + 2, 1, "Победы клана в этом сезоне ЛВК", "text")
    put(ws, r0 + 2, 2, cl.get("wins") or 0, "int")
    put(ws, r0 + 2, 3, "из данных игры", "text", color=GRAY)
    put(ws, r0 + 3, 1, "Бонусов всего", "text", bold=True)
    put(ws, r0 + 3, 2, '=IF(B%d="","",B%d+B%d)' % (r0 + 1, r0 + 1, r0 + 2), "int", bold=True)
    put(ws, r0 + 3, 3, "база лиги плюс 1 за каждую победу", "text", color=GRAY)
    ref["bonus_total"] = "%s$B$%d" % (SET, r0 + 3)
    ws.freeze_panes = "A6"

    # =============================================================== Рейтинг месяца
    mon = tables["monthly"]
    ws = new_sheet("Рейтинг месяца", "Рейтинг игроков", "%s  ·  ЛВК и КВ  ·  данные на %s UTC" % (sub_base, when), 12)
    first, n = 8, len(mon)
    last = first + max(n, 1) - 1
    cards(ws, [(1, 2, "Игроков в рейтинге", "=COUNTA(B%d:B%d)" % (first, last), "0"),
               (3, 5, "Лидер месяца", '=IFERROR(INDEX($B$%d:$B$%d,MATCH(1,$A$%d:$A$%d,0)),"пока нет")' % (
                   first, last, first, last), None),
               (6, 7, "Атак за месяц", "=SUM(C%d:D%d)" % (first, last), "0"),
               (8, 10, "Звёзд принесли : отдали", '=SUM(F%d:F%d)&" : "&SUM(G%d:G%d)' % (first, last, first, last),
                None),
               (11, 12, "Пропущено атак", "=SUM(E%d:E%d)" % (first, last), "0")])
    note(ws, 6, "Вклад = звёзды, которые игрок принёс атаками, минус звёзды, которые соперник взял на его базе "
                "(в КВ защита не считается). Только те, кто сделал хотя бы одну атаку.")
    header(ws, 7, ["Место", "Игрок", "Атак ЛВК", "Атак КВ", "Пропущено", "★ принёс", "★ отдал", "Вклад",
                   "Трёшки", "Не хватило времени", "Базу снесли быстро", "Рейтинг", None],
           [8, 28, 10, 10, 11, 10, 10, 9, 9, 10, 12, 11, 3])
    # скрытые данные для расчёта: N..X
    for i, p in enumerate(mon):
        r = first + i
        put(ws, r, 1, place_formula("L", r, first, last), "place")
        put(ws, r, 2, p["name"], "name", bold=True)
        put(ws, r, 3, p["att_cwl"])
        put(ws, r, 4, p["att_kv"])
        put(ws, r, 5, "=N{r}+O{r}".format(r=r), color=BAD if p["missed"] else INK)
        put(ws, r, 6, "=P{r}+Q{r}".format(r=r))
        put(ws, r, 7, "=R{r}+S{r}*{k}".format(r=r, k=ref["kv_defense"]))
        put(ws, r, 8, "=F{r}-G{r}".format(r=r), "sign", bold=True)
        put(ws, r, 9, '=IF(C{r}+D{r}=0,"",X{r}/(C{r}+D{r}))'.format(r=r), "pct")
        put(ws, r, 10, p["timeouts"], color=WARN if p["timeouts"] else INK)
        put(ws, r, 11, p["fast_falls"], color=BAD if p["fast_falls"] else INK)
        put(ws, r, 12, p["rating"], "dec2", bold=True)   # шкала 0-100, считает month_points
        for c, v in enumerate((p["missed_cwl"], p["missed_kv"], p["new_cwl"], p["new_kv"], p["def_stars_cwl"],
                               p["def_stars_kv"], p["atk_destr_cwl"], p["atk_destr_kv"], p["def_destr_cwl"],
                               p["def_destr_kv"], p["threes"]), 14):
            put(ws, r, c, v)
    if n:
        table_look(ws, first, last, "L", bar_col="L", autofilter_row=7)
        sign_colors(ws, "H", first, last)
    else:
        empty_state(ws, first, 12, "Пока никто не атаковал в этом месяце.")
    hide_calc(ws, 14, 24, 7)
    ws.freeze_panes = "C8"
    ws.print_title_rows = "7:7"

    # =============================================================== ЛВК сезон / КВ месяц
    def players_sheet(title, heading, sub, kpis, rows_, kind):
        cwl = kind == "cwl"
        ncol = 17 if cwl else 14
        lastcol = CL(ncol)
        ws = new_sheet(title, heading, sub, ncol)
        first, n = 8, len(rows_)
        last = first + max(n, 1) - 1
        cards(ws, kpis(first, last))
        note(ws, 6, "Вклад = звёзды, которые игрок принёс атаками, минус звёзды, которые соперник взял на его базе. "
                    "Только те, кто сделал хотя бы одну атаку." +
             ("  «Бонус: Да» у первых по рейтингу." if cwl else
              "  В КВ защита в рейтинг не входит (это меняется на листе «Настройки»). Дружеские войны не считаются."))
        cols = ["Место", "Игрок", "Войн", "Атак", "Пропущено", "★ принёс", "★ отдал", "Вклад", "Трёшки",
                "Разрушение в атаке", "Разрушение своей базы", "Не хватило времени", "Базу снесли быстро",
                "Рейтинг"]
        widths = [8, 26, 7, 7, 11, 9, 9, 8, 9, 12, 12, 10, 11, 11]
        if cwl:
            cols += ["Бонус", "Оценка", "Заметки"]
            widths += [8, 18, 50]
        cols += [None] * (18 - len(cols))
        widths += [3] * (18 - len(widths))
        header(ws, 7, cols, widths)
        pen = ref["miss_cwl"] if cwl else ref["miss_war"]
        verdict_color = {"Лидер сезона": GOOD, "Опора клана": GOOD, "Под вопросом": WARN, "В минусе": WARN,
                         "Ненадёжный": BAD, "Слабое звено": BAD}
        for i, p in enumerate(rows_):
            r = first + i
            put(ws, r, 1, place_formula("N", r, first, last), "place")
            put(ws, r, 2, p["name"], "name", bold=True)
            put(ws, r, 3, p["wars"])
            put(ws, r, 4, p["attacks"])
            put(ws, r, 5, p["missed"], color=BAD if p["missed"] else INK)
            put(ws, r, 6, p["new"])
            put(ws, r, 7, p["def_stars"])
            put(ws, r, 8, ("=F{r}-G{r}" if cwl else "=F{r}-G{r}*{k}").format(r=r, k=ref["kv_defense"]), "sign",
                bold=True)
            put(ws, r, 9, '=IF(D{r}=0,"",S{r}/D{r})'.format(r=r), "pct")
            put(ws, r, 10, '=IF(D{r}=0,"",T{r}/D{r}/100)'.format(r=r), "pct1")
            put(ws, r, 11, '=IF(V{r}=0,"",U{r}/V{r}/100)'.format(r=r), "pct1")
            put(ws, r, 12, p["timeouts"], color=WARN if p["timeouts"] else INK)
            put(ws, r, 13, p["fast_falls"], color=BAD if p["fast_falls"] else INK)
            put(ws, r, 14, ("=F{r}*{s}-G{r}*{d}+(T{r}-U{r})*{x}-E{r}*{p}" if cwl else
                            "=F{r}*{s}-G{r}*{d}*{k}+(T{r}-U{r}*{k})*{x}-E{r}*{p}").format(
                r=r, s=ref["star"], d=ref["def_star"], x=ref["destruction_pct"], p=pen, k=ref["kv_defense"]),
                "dec2", bold=True)
            if cwl:
                put(ws, r, 15, '=IF({b}="","",IF(A{r}<={b},"Да",""))'.format(r=r, b=ref["bonus_total"]),
                    "tag", bold=True, color=GOOD)
                put(ws, r, 16, p["verdict"], "text", bold=True, color=verdict_color.get(p["verdict"], INK))
                put(ws, r, 17, p["notes"], "text", color=GRAY)
            for c, v in enumerate((p["threes"], p["destr"], p["def_destr"], p["defenses"]), 19):
                put(ws, r, c, v)
        if n:
            table_look(ws, first, last, lastcol, bar_col="N", autofilter_row=7)
            sign_colors(ws, "H", first, last)
        else:
            empty_state(ws, first, ncol, "Пока никто не атаковал." if cwl else
                        "КВ пока нет. Если журнал войн клана закрыт, игра их не отдаёт: открой его в настройках клана.")
        hide_calc(ws, 19, 22, 7)
        ws.freeze_panes = "C8"
        ws.print_title_rows = "7:7"

    cwl_rows = sorted([dict(r, new=r["new_stars"], destr=r["destr_sum"], def_destr=r["def_destr_sum"])
                       for r in tables.get("players", []) if r["attacks"]], key=lambda r: r["rank"])
    place_txt = cl.get("place") if cl.get("place") is not None else "ещё нет"
    wl_txt = "%s : %s" % (cl.get("wins") or 0, cl.get("losses") or 0)
    players_sheet("ЛВК сезон", "ЛВК: игроки сезона",
                  "%s  ·  %s  ·  %s  ·  данные на %s UTC" % (name, cl.get("war_league") or "", cl.get("season_name") or "",
                                                            when),
                  lambda f, l: [(1, 2, "Место в группе", place_txt, "0"),
                                (3, 4, "Звёзды лиги", cl.get("league_stars") or 0, "0"),
                                (5, 7, "Победы : поражения", wl_txt, None),
                                (8, 9, "Бонусов за сезон", '=IF(%s="","не задано",%s)' % (ref["bonus_total"],
                                                                                        ref["bonus_total"]), "0"),
                                (10, 11, "Игроков с атаками", "=COUNTA(B%d:B%d)" % (f, l), "0"),
                                (12, 14, "Лига", cl.get("war_league") or "", None)],
                  cwl_rows, "cwl")
    kv_rows = [dict(r, wars=r["wars_kv"], attacks=r["attacks_kv"], missed=r["missed_kv"], new=r["new_kv"],
                    def_stars=r["def_stars_kv"], threes=r["threes_kv"], destr=r["atk_destr_kv"],
                    def_destr=r["def_destr_kv"], defenses=r["def_hit_kv"], timeouts=r["timeouts_kv"],
                    fast_falls=r["fast_fall_kv"]) for r in tables["kv"]]
    players_sheet("КВ месяц", "Клановые войны", "%s  ·  данные на %s UTC" % (sub_base, when),
                  lambda f, l: [(1, 2, "Войн КВ", "=COUNTIF('Войны'!$A:$A,\"КВ\")", "0"),
                                (3, 4, "Игроков с атаками", "=COUNTA(B%d:B%d)" % (f, l), "0"),
                                (5, 7, "Атак", "=SUM(D%d:D%d)" % (f, l), "0"),
                                (8, 10, "Звёзд принесли : отдали", '=SUM(F%d:F%d)&" : "&SUM(G%d:G%d)' % (f, l, f, l),
                                 None),
                                (11, 12, "Пропущено", "=SUM(E%d:E%d)" % (f, l), "0")],
                  kv_rows, "kv")

    # =============================================================== Рейтинговые бои
    rk = tables.get("ranked", [])
    ws = new_sheet("Рейтинговые бои", "Рейтинговые бои: кто тренируется",
                   "%s  ·  атаки в лигах за месяц  ·  данные на %s UTC" % (sub_base, when), 12)
    first = 8
    last = first + max(len(rk), 1) - 1
    cards(ws, [(1, 2, "Игроков", len(rk), "0"),
               (3, 4, "Играли в этом месяце", sum(1 for x in rk if x["attacks"]), "0"),
               (5, 6, "Сейчас в легендах", sum(1 for x in rk if x["legend_now"]), "0"),
               (7, 9, "Атак за месяц", sum(x["attacks"] for x in rk), "0"),
               (10, 12, "Кандидатов в ЛВК", sum(1 for x in rk if x["candidate"]), "0")])
    note(ws, 6, "Приоритет = атаки за месяц × коэффициент лиги (Легенда I ×%s, II ×%s, III ×%s, остальные ×%s). "
                "Неделя засчитывается в месяц, на который приходится её середина. В общий рейтинг месяца не входит." % (
                    RANKED["coef"]["Legend League I"], RANKED["coef"]["Legend League II"],
                    RANKED["coef"]["Legend League III"], RANKED["other"]))
    header(ws, 7, ["Место", "Игрок", "Лига сейчас", "Атак", "Из лимита", "% лимита", "Недель в легендах",
                   "Приоритет", "★ за атаку", "Трёшки", "Активность", "Кандидат в ЛВК", "По неделям"],
           [8, 26, 13, 8, 10, 9, 10, 10, 10, 9, 13, 12, 60])
    for i, x in enumerate(rk):
        r = first + i
        put(ws, r, 1, x["place"], "place")
        put(ws, r, 2, x["name"], "name", bold=True)
        put(ws, r, 3, x["league_now"], "text")
        put(ws, r, 4, x["attacks"])
        put(ws, r, 5, x["max"])
        put(ws, r, 6, (x["use_rate"] / 100.0) if x["use_rate"] is not None else None, "pct")
        put(ws, r, 7, x["legend_weeks"])
        put(ws, r, 8, x["priority"], "dec1", bold=True)
        put(ws, r, 9, x["ranked_avg_stars"], "dec2")
        put(ws, r, 10, (x["ranked_three_rate"] / 100.0) if x["ranked_three_rate"] is not None else None, "pct")
        put(ws, r, 11, x["activity"], "text", color=GOOD if x["activity"] == "Активный" else
            BAD if x["activity"] in ("Не играет", "Мало играет") else INK)
        put(ws, r, 12, "Да" if x["candidate"] else "", "tag", bold=True, color=GOOD)
        put(ws, r, 13, x["weeks_text"], "text", color=GRAY)
    if rk:
        table_look(ws, first, last, "M", bar_col="H", autofilter_row=7)
    else:
        empty_state(ws, first, 13, "Данных о рейтинговых боях пока нет.")
    ws.freeze_panes = "C8"
    ws.print_title_rows = "7:7"

    # =============================================================== Оборона
    dfs = tables.get("defenses", [])
    ws = new_sheet("Оборона", "Оборона: как держались базы",
                   "%s  ·  ЛВК сезона и КВ месяца  ·  свежая война сверху" % name, 9)
    first = 8
    last = first + max(len(dfs), 1) - 1
    fresh = [d for d in dfs if dfs and d["key"].split("|")[:2] == dfs[0]["key"].split("|")[:2]]
    cards(ws, [(1, 2, "Последняя война", fresh[0]["war"] if fresh else "нет", None),
               (3, 4, "Снесли быстро", sum(1 for d in fresh if d["verdict"] == "Снесли быстро"), "0"),
               (5, 6, "Снесли на 3", sum(1 for d in fresh if d["stars"] == 3), "0"),
               (7, 9, "Устояли", sum(1 for d in fresh if d["stars"] is not None and d["stars"] < 3), "0")])
    note(ws, 6, "Лучшая атака соперника по каждой нашей базе. «Снесли быстро»: 3 звезды за 2:30 или быстрее, "
                "такую базу пора менять.")
    header(ws, 7, ["Война", "Соперник", "Наша база", "№", "Кто атаковал", "★ отдали", "Разрушение", "Время", "Вывод"],
           [11, 22, 24, 6, 24, 10, 12, 9, 20])
    vcol = {"Снесли быстро": BAD, "Снесли": WARN, "Снесли на таймере": WARN, "2 ★, на грани": WARN,
            "Устояла на 2 ★": GOOD, "Устояла": GOOD}
    for i, d in enumerate(dfs):
        r = first + i
        put(ws, r, 1, d["war"], "text", bold=True)
        put(ws, r, 2, d["opponent"], "name")
        put(ws, r, 3, d["player"], "name", bold=True)
        put(ws, r, 4, d["pos"], "place")
        put(ws, r, 5, d["attacker"] or "", "name")
        put(ws, r, 6, d["stars"])
        put(ws, r, 7, (d["destruction"] / 100.0) if d["destruction"] is not None else None, "pct")
        put(ws, r, 8, d["time"], "tag")
        put(ws, r, 9, d["verdict"], "text", bold=True, color=vcol.get(d["verdict"], GRAY))
    if dfs:
        table_look(ws, first, last, "I", medals=False, autofilter_row=7)
    else:
        empty_state(ws, first, 9, "Войн с атаками по нашим базам пока нет.")
    ws.freeze_panes = "A8"
    ws.print_title_rows = "7:7"

    # =============================================================== Войны
    wars = tables["wars"]
    ws = new_sheet("Войны", "Войны месяца", "%s  ·  ЛВК и КВ  ·  время UTC" % sub_base, 9, tab="A0AEC0")
    first = 8
    last = first + max(len(wars), 1) - 1
    cards(ws, [(1, 2, "Войн", "=COUNTA(C%d:C%d)" % (first, last), "0"),
               (3, 3, "Побед", '=COUNTIF(I%d:I%d,"Победа")' % (first, last), "0"),
               (4, 6, "Поражений", '=COUNTIF(I%d:I%d,"Поражение")' % (first, last), "0"),
               (7, 9, "Ничьих", '=COUNTIF(I%d:I%d,"Ничья")' % (first, last), "0")])
    header(ws, 7, ["Тип", "Окончание", "Соперник", "Наши звёзды", "Их звёзды", "Наше разрушение",
                   "Их разрушение", "Атак сделано", "Итог"], [9, 17, 28, 11, 11, 12, 12, 11, 13])
    res_color = {"Победа": GOOD, "Поражение": BAD, "Ничья": WARN}
    for i, w in enumerate(wars):
        r = first + i
        put(ws, r, 1, w["type"], "tag", bold=True, color=ACCENT if w["type"] == "ЛВК" else NAVY)
        put(ws, r, 2, datetime.strptime(w["end"], "%Y-%m-%dT%H:%M:%SZ") if w["end"] else None, "date")
        put(ws, r, 3, w["opponent"], "name")
        put(ws, r, 4, w["our_stars"], bold=True)
        put(ws, r, 5, w["their_stars"])
        put(ws, r, 6, (w["our_destruction"] or 0) / 100.0, "pct1")
        put(ws, r, 7, (w["their_destruction"] or 0) / 100.0, "pct1")
        put(ws, r, 8, w["our_attacks"])
        put(ws, r, 9, w["result"], "tag", bold=True, color=res_color.get(w["result"], GRAY))
    if wars:
        table_look(ws, first, last, "I", medals=False, autofilter_row=7)
    else:
        empty_state(ws, first, 9, "Войн в этом месяце пока нет.")
    ws.freeze_panes = "A8"
    ws.print_title_rows = "7:7"

    # =============================================================== Группа ЛВК
    st = tables.get("standings", [])
    rounds = tables.get("rounds", [])
    ws = new_sheet("Группа ЛВК", "Группа ЛВК", "%s  ·  %s  ·  раундов начато %s из %s" % (
        cl.get("war_league") or "", cl.get("season_name") or "", cl.get("rounds_started") or 0,
        cl.get("rounds_total") or 7), 9, tab=NAVY)
    first = 8
    last = first + max(len(st), 1) - 1
    our_r = next((first + i for i, s in enumerate(st) if s["is_us"]), None)
    cards(ws, [(1, 2, "Наше место", place_txt, "0"),
               (3, 4, "Звёзды лиги", "=C%d" % our_r if our_r else 0, "0"),
               (5, 6, "До первого места", "=I%d" % our_r if our_r else 0, "0"),
               (7, 9, "Победы : поражения", wl_txt, None)])
    header(ws, 7, ["Место", "Клан", "Звёзды лиги", "Победы", "Поражения", "Ничьи", "Среднее разрушение", "Атак",
                   "Отставание от первого"], [8, 30, 12, 10, 14, 14, 13, 13, 13])
    for i, s in enumerate(st):
        r = first + i
        us = s["is_us"]
        put(ws, r, 1, s["place"], "place")
        put(ws, r, 2, s["clan"], "name", bold=True)
        put(ws, r, 3, s["league_stars"], bold=True)
        put(ws, r, 4, s["wins"], color=GOOD if s["wins"] else INK)
        put(ws, r, 5, s["losses"], color=BAD if s["losses"] else INK)
        put(ws, r, 6, s["draws"])
        put(ws, r, 7, (s["avg_destruction"] / 100.0) if s["avg_destruction"] is not None else None, "pct1")
        put(ws, r, 8, s["attacks"])
        put(ws, r, 9, "=MAX($C$%d:$C$%d)-C%d" % (first, last, r))
        if us:
            for c in range(1, 10):
                cell = ws.cell(row=r, column=c)
                cell.fill = fill(US)
                cell.font = font(10, True, NAVY)
                cell.border = Border(bottom=thin, left=Side(style="thick", color=ACCENT) if c == 1 else None)
    if st:
        if any(s["place"] for s in st):
            for nmb, colr in ((1, GOLD), (2, SILVER), (3, BRONZE)):
                ws.conditional_formatting.add("A%d:A%d" % (first, last), FormulaRule(
                    formula=["$A%d=%d" % (first, nmb)], fill=fill(colr), stopIfTrue=True))
        ws.conditional_formatting.add("A%d:I%d" % (first, last), FormulaRule(
            formula=["AND(MOD(ROW(),2)=0,$B%d<>\"%s\")" % (first, name.replace('"', ""))], fill=fill(BAND)))
        ws.conditional_formatting.add("C%d:C%d" % (first, last),
                                      DataBarRule(start_type="num", start_value=0, end_type="max", color=BAR,
                                                  showValue=True))
    # наши раунды под таблицей
    r0 = last + 2
    ws.cell(row=r0, column=1, value="Наши раунды").font = font(13, True, NAVY)
    ws.row_dimensions[r0].height = 26
    hr = r0 + 1
    for j, h in enumerate(["Раунд", "Соперник", "Наши звёзды", "Их звёзды", "Наше разрушение", "Их разрушение",
                           "Атак", "Итог"], 1):
        c = ws.cell(row=hr, column=j, value=h)
        c.font, c.fill = font(10, True, "FFFFFF"), fill(NAVY)
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[hr].height = 30
    res_color = {"Победа": GOOD, "Поражение": BAD, "Ничья": WARN}
    for i, rd in enumerate(rounds):
        r = hr + 1 + i
        put(ws, r, 1, rd["round"], "place")
        put(ws, r, 2, rd["opponent"], "name", bold=True)
        put(ws, r, 3, rd["our_stars"], bold=True)
        put(ws, r, 4, rd["their_stars"])
        put(ws, r, 5, (rd["our_destruction"] or 0) / 100.0, "pct1")
        put(ws, r, 6, (rd["their_destruction"] or 0) / 100.0, "pct1")
        put(ws, r, 7, rd["our_attacks"])
        put(ws, r, 8, rd["result"], "tag", bold=True, color=res_color.get(rd["result"], GRAY))
    if rounds:
        ws.conditional_formatting.add("A%d:H%d" % (hr + 1, hr + len(rounds)),
                                      FormulaRule(formula=["MOD(ROW(),2)=0"], fill=fill(BAND)))
    else:
        empty_state(ws, hr + 1, 8, "Раунды ещё не начались.")
    ws.freeze_panes = "A8"

    # =============================================================== Как считается
    ws = new_sheet("Как считается", "Как считаются рейтинг и оценка", "Правила одинаковые для всех игроков", 1,
                   tab="A0AEC0")
    ws.column_dimensions["A"].width = 112
    blocks = [
        ("Главное: вклад в счёт войны", [
            "Каждая звезда в войне либо принесена атакой, либо отдана на базе. Поэтому вклад игрока = звёзды, которые он "
            "принёс, минус звёзды, которые соперник взял на его базе.",
            "Сумма вкладов всего состава равна счёту войны. Например, проиграли 36:38, значит вклады игроков в сумме дают −2.",
            "Звезда, отданная в защите, весит столько же, сколько звезда в атаке: на счёт войны они влияют одинаково."]),
        ("Рейтинг", [
            "Рейтинг = принёс звёзд − отдал звёзд + (разрушение в атаке − разрушение своей базы) / 100 − штрафы за пропуски.",
            "Принёс: новые звёзды, то есть сколько атака добавила к счёту. Повторная тройка по уже снесённой базе даёт 0.",
            "Отдал: звёзды лучшей атаки соперника по базе игрока. Если базу не атаковали, игрок ничего не отдал.",
            "Война, которая ещё идёт, засчитывается игроку только после его атаки, чтобы не ставить минус за оборону "
            "тому, кто ещё не успел сходить.",
            "Разрушение нужно, чтобы различать игроков с одинаковыми звёздами. При полном равенстве выше тот, чью базу "
            "сносили дольше.",
            "Штраф: 1 за каждую пропущенную атаку, сверх звёзд, которые игрок не принёс.",
            "В рейтинге месяца войны ЛВК весят в 1,5 раза больше КВ. Все числа можно менять на листе «Настройки»."]),
        ("Время (в рейтинг не входит, но показано)", [
            "Время не меняет счёт войны, поэтому в очки не идёт. Но оно показывает, где проблема:",
            "«Не хватило времени»: атака шла все 3:00 и снесла 90% или больше, но не всё. Если атака дошла до 3:00 "
            "с меньшим процентом, это просто неудачная атака (добивали остатками), её видно по звёздам.",
            "«Базу снесли быстро»: соперник взял 3 звезды за 2:30 или быстрее. Такую базу пора менять, список на листе «Оборона»."]),
        ("КВ", [
            "В КВ считаются только атаки: принесённые звёзды, разрушение и пропуски. Защита в КВ в рейтинг не входит "
            "(на листе «Настройки» её можно включить: «Защита в КВ» = 1)."]),
        ("Рейтинговые бои (в рейтинг месяца не входят)", [
            "Показывают, кто тренируется: сколько атак игрок сделал в своей лиге за месяц и сколько из лимита.",
            "Приоритет на ЛВК = атаки × коэффициент лиги: Легенда I ×2, Легенда II ×1,6, Легенда III ×1,3, остальные ×1. "
            "В легендах есть модификаторы (оборона сильнее, атакующие герои слабее), поэтому там атаки весят больше.",
            "Кандидаты в ЛВК: первые 15 по приоритету среди тех, кто играл. Неделя засчитывается в месяц, на который "
            "приходится её середина."]),
        ("Кто попадает в таблицы", [
            "Только игроки, которые сделали хотя бы одну атаку. Первый в таблице занимает первое место.",
            "Дружеские войны не считаются."]),
        ("Оценка игрока в ЛВК", [
            "Лидер сезона: самый высокий рейтинг, от 2 атак, без пропусков.",
            "Опора клана: в среднем +1 и больше за войну.  Надёжный: от 0 до +1.  В минусе: от 0 до −1.  "
            "Слабое звено: −1 и хуже.",
            "Мало данных: одна война.  Под вопросом: один пропуск.  Ненадёжный: два пропуска и больше или пропущена "
            "половина войн."]),
        ("Бонусы ЛВК", [
            "Бонусов столько, сколько даёт лига, плюс 1 за каждую выигранную войну. Базу лиги впиши на листе «Настройки».",
            "«Бонус: Да» получают первые по рейтингу ЛВК, столько игроков, сколько бонусов."]),
    ]
    r = 4
    for title_, lines in blocks:
        ws.cell(row=r, column=1, value=title_).font = font(12, True, NAVY)
        ws.cell(row=r, column=1).border = Border(bottom=Side(style="thin", color=ACCENT))
        ws.row_dimensions[r].height = 24
        r += 1
        for t in lines:
            c = ws.cell(row=r, column=1, value="•  " + t)
            c.font, c.alignment = font(10), Alignment(wrap_text=True, vertical="top", indent=1)
            ws.row_dimensions[r].height = 18
            r += 1
        r += 1

    order = ["Рейтинг месяца", "ЛВК сезон", "Оборона", "КВ месяц", "Рейтинговые бои", "Группа ЛВК", "Войны",
             "Как считается", "Настройки"]
    wb._sheets = [wb[t] for t in order]
    wb.active = 0
    wb.save(path)
    print("Excel: %s" % path)
    return path


# ---------------------------------------------------------------- сайт на Маке
# python3 lvk.py serve: страница со статистикой на http://localhost:8765 (кнопки «Обновить» и «Экспорт в PDF»).
# python3 lvk.py site: включить автозапуск сайта и открыть его в браузере.

SITE = os.path.join(ROOT, "site")
PDF_DIR = os.path.join(ROOT, "PDF")
SITE_PORT = int(CFG.get("site_port", 8765))
SITE_LABEL = "com.claude.lvk.site"
SITE_PLIST = os.path.expanduser("~/Library/LaunchAgents/%s.plist" % SITE_LABEL)
CHROMES = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
           os.path.expanduser("~/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
           "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
           "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"]
SITE_SETS = ("clan", "standings", "rounds", "players", "attacks", "history", "monthly", "kv", "wars", "ranked",
             "month", "defenses", "month_attacks", "clan_month", "tournament")
_REFRESH_LOCK = __import__("threading").Lock()


def chrome_path():
    return next((c for c in [CFG.get("chrome")] + CHROMES if c and os.path.exists(c)), None)


def lan_url():
    """Адрес сайта для телефона в той же Wi-Fi сети."""
    import socket
    try:
        sk = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sk.connect(("10.255.255.255", 1))  # ничего не отправляется, так просто узнаём свой адрес в сети
        ip = sk.getsockname()[0]
        sk.close()
        return "http://%s:%d" % (ip, SITE_PORT) if not ip.startswith("127.") else None
    except Exception:
        return None


def site_log(text):
    try:
        with open(os.path.join(DATA, "site.log"), "a", encoding="utf-8") as f:
            f.write("%s %s\n" % (now_iso(), text))
    except Exception:
        pass


_LEAGUE_NOW = {}


def site_bundle(month=None):
    tables, month, fetched = compute_tables(month)
    data = {k: tables.get(k, []) for k in SITE_SETS}
    months = available_months()
    cl = (tables.get("clan") or [{}])[0] or {}
    if months and month == max(months) and cl:
        # лига клана сейчас: после завершённого сезона его итог (игра меняет лигу клана не сразу), иначе лига идущего сезона
        _LEAGUE_NOW["v"] = cl.get("league_after") or cl.get("war_league")
    data["defenses"] = [d for d in data["defenses"] if d.get("type") == "ЛВК"]  # оборона в КВ не важна
    data["month_attacks"] = [a for a in data["month_attacks"] if a.get("type") == "КВ"]  # атаки ЛВК уже есть в attacks
    clan = (load_json(os.path.join(DATA, "clan.json")) or {}).get("clan") or {}
    return {"tables": data, "meta": {"month": month, "months": available_months(), "fetched_at": fetched,
                                     "chrome": bool(chrome_path()), "clan": CLAN, "clan_name": clan.get("name"),
                                     "league_now": _LEAGUE_NOW.get("v") or league_ru((clan.get("warLeague") or {}).get("name")),
                                     "lan_url": lan_url(), "badge": bool((clan.get("badgeUrls") or {}).get("medium"))}}


def badge_png():
    """Значок клана: скачивается один раз с серверов игры и дальше берётся из data/badge.png."""
    path = os.path.join(DATA, "badge.png")
    if not os.path.exists(path):
        clan = (load_json(os.path.join(DATA, "clan.json")) or {}).get("clan") or {}
        url = (clan.get("badgeUrls") or {}).get("medium")
        if not url:
            return None
        try:
            with urllib.request.urlopen(url, timeout=15) as r:
                open(path, "wb").write(r.read())
        except Exception:
            r = subprocess.run(["curl", "-sSL", "-m", "15", "-o", path, url], capture_output=True)
            if r.returncode != 0 or not os.path.exists(path):
                return None
    return open(path, "rb").read()


def save_settings(upd):
    """Настройки, которые можно менять прямо на сайте (пока только число бонусов лиги)."""
    path = os.path.join(ROOT, "config.json")
    cfg = load_json(path, {}) or {}
    if "bonus_base" in upd:
        v = upd["bonus_base"]
        if v in (None, ""):
            cfg.pop("bonus_base", None)
            CFG.pop("bonus_base", None)
        else:
            v = int(v)
            if not 0 <= v <= 100:
                raise ValueError("число бонусов должно быть от 0 до 100")
            cfg["bonus_base"] = CFG["bonus_base"] = v
    save_json(path, cfg)


def run_collect():
    """Скачать свежие данные (как «Обновить ЛВК»): отдельным процессом, чтобы сайт не падал от ошибок сбора."""
    with _REFRESH_LOCK:
        r = subprocess.run([sys.executable, os.path.abspath(__file__), "collect"], cwd=ROOT,
                           capture_output=True, text=True, timeout=900)
        out = ((r.stdout or "") + (r.stderr or "")).strip()
        with open(os.path.join(DATA, "collect.log"), "a", encoding="utf-8") as f:
            f.write(out + "\n")
        return r.returncode == 0, out.splitlines()[-1] if out else ""


def make_pdf(month=None, port=None):
    """PDF одним длинным листом: Chrome без окна открывает страницу в режиме печати и сохраняет её."""
    import tempfile
    chrome = chrome_path()
    if not chrome:
        return None, "Chrome не найден"
    b = site_bundle(month)
    t = datetime.strptime(b["meta"]["fetched_at"] or now_iso(), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    when = t.astimezone().strftime("%Y-%m-%d %H-%M")  # местное время Мака
    os.makedirs(PDF_DIR, exist_ok=True)
    path = os.path.join(PDF_DIR, "ЛВК %s %s.pdf" % (CFG.get("pdf_name", "Scarlet Agony"), when))
    url = "http://127.0.0.1:%d/?print=1&month=%s" % (port or SITE_PORT, b["meta"]["month"])
    if os.path.exists(path):
        os.remove(path)
    with tempfile.TemporaryDirectory() as prof:
        root = ["--no-sandbox"] if hasattr(os, "geteuid") and os.geteuid() == 0 else []
        r = subprocess.run([chrome] + root + ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
                            "--user-data-dir=" + prof, "--no-pdf-header-footer", "--hide-scrollbars",
                            "--window-size=1400,1000", "--virtual-time-budget=15000", "--print-to-pdf=" + path, url],
                           capture_output=True, text=True, timeout=180)
    if not os.path.exists(path):
        return None, (r.stderr or r.stdout or "Chrome не сделал PDF")[-300:]
    return path, ""


def serve(port=None):
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    import threading
    port = int(port or SITE_PORT)
    me = os.path.abspath(__file__)
    born = os.path.getmtime(me)

    busy, pending, lock = [0], [False], threading.Lock()

    def restart_if_updated():  # новая версия lvk.py: перезапуск, когда закончатся текущие запросы (PDF не оборвётся)
        if not pending[0] and os.path.getmtime(me) != born:
            pending[0] = True
            site_log("lvk.py обновился, сайт перезапустится после текущих запросов")

    def maybe_exit():
        with lock:
            if busy[0] <= 0:
                site_log("перезапуск сайта с новой версией")
                os._exit(0)

    def enter():
        with lock:
            busy[0] += 1

    def leave():
        with lock:
            busy[0] -= 1
            idle = busy[0] <= 0
        if pending[0] and idle:
            threading.Timer(1.0, maybe_exit).start()

    class H(BaseHTTPRequestHandler):
        def log_message(self, fmt, *a):
            pass

        def send(self, code, body, ctype="application/json; charset=utf-8", extra=None):
            if isinstance(body, (dict, list)):
                body = json.dumps(body, ensure_ascii=False)
            if isinstance(body, str):
                body = body.encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            if "Cache-Control" not in (extra or {}):
                self.send_header("Cache-Control", "no-store")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def route(self):
            u = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(u.query)
            month = (qs.get("month") or [None])[0]
            if month and not re.match(r"^\d{4}-\d{2}$", month):
                month = None
            return u.path, month

        def do_GET(self):
            enter()
            try:
                self.get()
            finally:
                leave()

        def do_POST(self):
            enter()
            try:
                self.post()
            finally:
                leave()

        def get(self):
            try:
                path, month = self.route()
                if path in ("/", "/api/pdf", "/api/data"):
                    site_log("GET " + path + ("?month=" + month if month else ""))
                    restart_if_updated()
                if path == "/":
                    page = page_template()
                    data = json.dumps(site_bundle(month), ensure_ascii=False).replace("<", "\\u003c")
                    self.send(200, page.replace("__LVK_DATA__", data), "text/html; charset=utf-8")
                elif path in ("/badge.png", "/favicon.ico"):
                    png = badge_png()
                    if png:
                        self.send(200, png, "image/png", {"Cache-Control": "max-age=86400"})
                    else:
                        self.send(204, b"", "image/png")
                elif path == "/d3.min.js":
                    self.send(200, open(os.path.join(SITE, "d3.min.js"), "rb").read(),
                              "application/javascript; charset=utf-8")
                elif path == "/api/data":
                    self.send(200, site_bundle(month))
                elif path == "/api/pdf":
                    pdf, err = make_pdf(month, self.server.server_address[1])
                    if not pdf:
                        self.send(501, {"error": err})
                        return
                    name = os.path.basename(pdf)
                    self.send(200, open(pdf, "rb").read(), "application/pdf", {
                        "Content-Disposition": "attachment; filename=\"lvk.pdf\"; filename*=UTF-8''%s"
                                               % urllib.parse.quote(name)})
                else:
                    self.send(404, {"error": "not found"})
            except Exception as e:  # сайт не должен падать из-за одной ошибки
                self.send(500, {"error": str(e)})

        def post(self):
            try:
                path, month = self.route()
                if path == "/api/settings":
                    n = int(self.headers.get("Content-Length") or 0)
                    upd = json.loads(self.rfile.read(n).decode("utf-8") or "{}") if n else {}
                    save_settings(upd)
                    site_log("настройки: %s" % json.dumps(upd, ensure_ascii=False))
                    b = site_bundle(month)
                    b.update({"ok": True})
                    self.send(200, b)
                    return
                if path != "/api/refresh":
                    self.send(404, {"error": "not found"})
                    return
                if _REFRESH_LOCK.locked():
                    self.send(409, {"ok": False, "error": "Обновление уже идёт"})
                    return
                site_log("POST /api/refresh")
                ok, last = run_collect()
                site_log("refresh " + ("ok" if ok else "error") + ": " + last[-200:])
                b = site_bundle(month)
                b.update({"ok": ok, "message": last})
                self.send(200 if ok else 502, b)
            except Exception as e:
                self.send(500, {"ok": False, "error": str(e)})

    srv = ThreadingHTTPServer((CFG.get("site_host", "0.0.0.0"), port), H)
    site_log("сайт запущен на порту %d" % port)
    print("Сайт ЛВК: http://localhost:%d (остановить: Ctrl+C)" % port)
    srv.serve_forever()


def site():
    """Включить автозапуск сайта (он живёт в фоне, пока Мак включён) и открыть его в браузере."""
    import plistlib
    os.makedirs(os.path.dirname(SITE_PLIST), exist_ok=True)
    with open(SITE_PLIST, "wb") as f:
        plistlib.dump({"Label": SITE_LABEL,
                       "ProgramArguments": [sys.executable, os.path.abspath(__file__), "serve"],
                       "WorkingDirectory": ROOT, "RunAtLoad": True, "KeepAlive": True,
                       "StandardOutPath": os.path.join(DATA, "site.log"),
                       "StandardErrorPath": os.path.join(DATA, "site.log")}, f)
    subprocess.run(["launchctl", "unload", SITE_PLIST], capture_output=True)
    r = subprocess.run(["launchctl", "load", "-w", SITE_PLIST], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit("Не получилось включить сайт: %s" % (r.stderr or r.stdout))
    url = "http://localhost:%d" % SITE_PORT
    for _ in range(40):  # ждём, пока сайт поднимется
        try:
            urllib.request.urlopen(url + "/api/data", timeout=2).read(1)
            break
        except Exception:
            time.sleep(0.5)
    subprocess.run(["open", url])
    print("Сайт включён: %s. Он сам запускается вместе с Маком." % url)
    try:  # проверка кнопки «Экспорт в PDF»
        urllib.request.urlopen(url + "/api/pdf", timeout=120).read()
        print("Проверка PDF: работает, файлы складываются в папку PDF.")
        site_log("проверка PDF: ок")
    except Exception as e:
        print("Проверка PDF не прошла: %s" % e)
        site_log("проверка PDF: ошибка %s" % e)


# ---------------------------------------------------------------- шифрование (сайт и история на GitHub)

ENC_ITER = 600000  # PBKDF2-SHA256: столько же делает страница в браузере


def enc_salt():
    return hashlib.sha256(("lvk-salt:" + CLAN).encode("utf-8")).digest()[:16]


def site_key():
    """Ключ из пароля SITE_PASSWORD, или None, если пароля нет (тогда всё без шифрования)."""
    pw = os.environ.get("SITE_PASSWORD") or ""
    if not pw:
        return None
    return hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), enc_salt(), ENC_ITER, 32)


def encrypt_bytes(key, data):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    iv = os.urandom(12)
    return iv + AESGCM(key).encrypt(iv, data, None)


def decrypt_bytes(key, blob):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    return AESGCM(key).decrypt(blob[:12], blob[12:], None)


def encrypted_payload(key, obj):
    blob = encrypt_bytes(key, json.dumps(obj, ensure_ascii=False).encode("utf-8"))
    b64 = lambda b: base64.b64encode(b).decode("ascii")
    return {"enc": {"v": 1, "salt": b64(enc_salt()), "iter": ENC_ITER, "iv": b64(blob[:12]), "ct": b64(blob[12:])}}


def pack_data(path):
    """Вся история data/ одним зашифрованным файлом (на GitHub она лежит в ветке data)."""
    key = site_key()
    if not key:
        raise SystemExit("Нет пароля SITE_PASSWORD: историю не во что шифровать")
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for name in sorted(os.listdir(DATA)):
            if name.endswith((".log", ".tmp")):
                continue
            tar.add(os.path.join(DATA, name), arcname=name)
    with open(path, "wb") as f:
        f.write(encrypt_bytes(key, buf.getvalue()))
    print("История упакована: %d КБ" % (os.path.getsize(path) // 1024))


def unpack_data(path):
    key = site_key()
    if not key:
        raise SystemExit("Нет пароля SITE_PASSWORD: историю нечем расшифровать")
    try:
        raw = decrypt_bytes(key, open(path, "rb").read())
    except Exception:
        raise SystemExit("Историю не удалось расшифровать: пароль SITE_PASSWORD поменялся?")
    os.makedirs(DATA, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as tar:
        members = [m for m in tar.getmembers() if not (m.name.startswith("/") or ".." in m.name.split("/"))]
        try:
            tar.extractall(DATA, members=members, filter="data")
        except TypeError:  # старый Python без filter
            tar.extractall(DATA, members=members)
    print("История восстановлена: %d файлов" % len(members))


def page_template():
    """index.html сайта со встроенным кодом вкладки «Турнир» (site/tournament.js)."""
    page = open(os.path.join(SITE, "index.html"), encoding="utf-8").read()
    js_path = os.path.join(SITE, "tournament.js")
    js = open(js_path, encoding="utf-8").read().replace("</", "<\\/") if os.path.exists(js_path) else ""
    return page.replace("/*__TOURNAMENT_JS__*/", js, 1)


TOURNAMENT_FILE = os.path.join(ROOT, "tournament", "data.json")


def tournament_data():
    """Турнир из репозитория: его пишет организатор прямо с сайта, файл зашифрован ключом сайта.
    Для сборки без пароля (страницы для PDF) ключ берётся из TOUR_PASSWORD."""
    env = load_json(TOURNAMENT_FILE)
    if not env:
        return None
    if env.get("plain"):
        return env["plain"]
    pw = os.environ.get("TOUR_PASSWORD") or os.environ.get("SITE_PASSWORD") or ""
    if not pw or not env.get("ct"):
        return None
    try:
        key = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), enc_salt(), ENC_ITER, 32)
        blob = base64.b64decode(env["iv"]) + base64.b64decode(env["ct"])
        return json.loads(decrypt_bytes(key, blob).decode("utf-8"))
    except Exception as e:
        print("Турнир не расшифровался: %s" % e)
        return None


def static(out_dir=None):
    """Сайт для GitHub Pages: index.html с текущим месяцем и страница YYYY-MM.html на каждый месяц.
    Данные вшиты в страницы, сервер не нужен. PDF делает сам браузер (кнопка «Экспорт в PDF»)."""
    out_dir = os.path.abspath(out_dir or os.path.join(ROOT, "_site"))
    os.makedirs(out_dir, exist_ok=True)
    page = page_template()
    repo = os.environ.get("GITHUB_REPOSITORY") or CFG.get("github_repo")
    server = os.environ.get("GITHUB_SERVER_URL", "https://github.com")
    repo_url = "%s/%s" % (server, repo) if repo else None
    latest = site_bundle(None)["meta"]["month"]
    months = available_months()
    key = site_key()
    page = page.replace("<head>", '<head><meta name="robots" content="noindex, nofollow">', 1)

    def render(month):
        b = site_bundle(month)
        b["meta"].update({"static": True, "latest": latest, "lan_url": None, "chrome": False, "repo_url": repo_url,
                          "actions_url": repo_url + "/actions/workflows/update.yml" if repo_url else None})
        if key:
            b = encrypted_payload(key, b)
        return page.replace("__LVK_DATA__", json.dumps(b, ensure_ascii=False).replace("<", "\\u003c"))

    for m in months:
        with open(os.path.join(out_dir, m + ".html"), "w", encoding="utf-8") as f:
            f.write(render(m))
    with open(os.path.join(out_dir, "index.html"), "w", encoding="utf-8") as f:
        f.write(render(latest))
    png = badge_png()
    if png:
        open(os.path.join(out_dir, "badge.png"), "wb").write(png)
    img = os.path.join(SITE, "img")  # фото для топ-3 и обложки PDF
    if os.path.isdir(img):
        shutil.copytree(img, os.path.join(out_dir, "img"), dirs_exist_ok=True)
    print("Сайт собран: %s (месяцев: %d%s)" % (out_dir, len(months), ", зашифрован паролем" if key else ""))


def static_pdfs(site_dir, plain_dir):
    """PDF для кнопок «Экспорт»: Chromium без окна открывает страницы без пароля (plain_dir, их собирает
    static без SITE_PASSWORD) и печатает обложку и каждую вкладку отдельным длинным листом.
    На сайт (site_dir/pdf) кладутся копии, зашифрованные паролем сайта: без пароля PDF не открыть."""
    from playwright.sync_api import sync_playwright
    from pypdf import PdfReader, PdfWriter
    key = site_key()
    out = os.path.join(os.path.abspath(site_dir), "pdf")
    os.makedirs(out, exist_ok=True)
    plain = os.path.abspath(plain_dir)
    made = []
    with sync_playwright() as pw:
        try:
            browser = pw.chromium.launch()
        except Exception:
            browser = pw.chromium.launch(channel="chrome")  # свой Chromium не скачался: Chrome, который уже стоит на раннере GitHub
        page = browser.new_page(viewport={"width": 1200, "height": 900})
        page.emulate_media(media="print")  # мерить высоту листов в том же виде, в каком Chromium их напечатает
        for month in available_months():
            src = os.path.join(plain, month + ".html")
            if not os.path.exists(src):
                continue
            for kind in ("all", "cwl"):  # PDF турнира рисует сам сайт по кнопке, из свежего файла турнира
                try:
                    page.goto("file://%s?pdf=%s" % (src, kind))
                    page.wait_for_function("window.__pdfReady === true", timeout=60000)
                    sections = page.evaluate("window.__pdfSections()")
                    if not sections:
                        continue  # в этом месяце не было ЛВК (или турнира)
                    if not page.evaluate("window.__pdfInfo.fontsOk"):
                        print("PDF %s %s: шрифты Sofia Sans не загрузились, будут запасные" % (month, kind))
                    writer = PdfWriter()
                    for sec in sections:
                        d = page.evaluate("(id) => window.__pdfShow(id)", sec)
                        tall = d["h"] > 18000  # выше 18000 px (13500 pt) режем на листы: больше 14400 pt не все программы откроют
                        pdf = page.pdf(width="%dpx" % d["w"], height="%dpx" % (18000 if tall else d["h"]),
                                       print_background=True, margin={"top": "0", "right": "0", "bottom": "0", "left": "0"},
                                       page_ranges=None if tall else "1")
                        for p in PdfReader(io.BytesIO(pdf)).pages:
                            writer.add_page(p)
                    writer.add_metadata({"/Title": "Scarlet Agony", "/Author": "Scarlet Agony"})
                    buf = io.BytesIO()
                    writer.write(buf)
                    name = os.path.join(out, "%s-%s.pdf" % (month, kind))
                    if key:
                        open(name + ".enc", "wb").write(encrypt_bytes(key, buf.getvalue()))
                    else:
                        open(name, "wb").write(buf.getvalue())
                    made.append("%s-%s" % (month, kind))
                except Exception as e:
                    print("PDF %s %s не получился: %s" % (month, kind, e))
        browser.close()
    print("PDF собраны: %s" % (", ".join(made) or "ни одного"))


def site_off():
    subprocess.run(["launchctl", "unload", "-w", SITE_PLIST], capture_output=True)
    if os.path.exists(SITE_PLIST):
        os.remove(SITE_PLIST)
    print("Сайт выключен.")


# ---------------------------------------------------------------- автосбор на Маке

PLIST = os.path.expanduser("~/Library/LaunchAgents/com.claude.lvk.plist")


def install(minutes=30):
    import plistlib
    os.makedirs(os.path.dirname(PLIST), exist_ok=True)
    os.makedirs(DATA, exist_ok=True)
    with open(PLIST, "wb") as f:
        plistlib.dump({"Label": "com.claude.lvk",
                       "ProgramArguments": [sys.executable, os.path.abspath(__file__), "collect"],
                       "WorkingDirectory": ROOT, "StartInterval": minutes * 60, "RunAtLoad": True,
                       "StandardOutPath": os.path.join(DATA, "collect.log"),
                       "StandardErrorPath": os.path.join(DATA, "collect.log")}, f)
    subprocess.run(["launchctl", "unload", PLIST], capture_output=True)
    r = subprocess.run(["launchctl", "load", "-w", PLIST], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit("Не получилось включить автосбор: %s" % (r.stderr or r.stdout))
    print("Готово: данные будут собираться сами каждые %d минут, пока Мак включён. "
          "Выключить: python3 %s uninstall" % (minutes, os.path.abspath(__file__)))


def uninstall():
    subprocess.run(["launchctl", "unload", "-w", PLIST], capture_output=True)
    if os.path.exists(PLIST):
        os.remove(PLIST)
    print("Автосбор выключен.")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "collect"
    arg = sys.argv[2] if len(sys.argv) > 2 else None
    if cmd == "collect":
        collect()
    elif cmd == "build":
        build(arg)
    elif cmd == "excel":
        excel(arg)
    elif cmd == "install":
        install()
    elif cmd == "uninstall":
        uninstall()
    elif cmd == "serve":
        serve(arg)
    elif cmd == "site":
        site()
    elif cmd == "site-off":
        site_off()
    elif cmd == "pdf":
        print(make_pdf(arg))
    elif cmd == "static":
        static(arg)
    elif cmd == "pdfs":
        static_pdfs(arg or "_site", sys.argv[3] if len(sys.argv) > 3 else "_plain")
    elif cmd == "pack-data":
        pack_data(arg)
    elif cmd == "unpack-data":
        unpack_data(arg)
    elif cmd == "set-bonus":
        save_settings({"bonus_base": None if (arg or "").strip() in ("", "-") else arg.strip()})
        print("Бонусов у лиги: %s" % (CFG.get("bonus_base", "не задано")))
    else:
        raise SystemExit("Команды: collect, build, excel, install, uninstall, serve, site, site-off, pdf, static, pdfs, set-bonus, pack-data, unpack-data")
