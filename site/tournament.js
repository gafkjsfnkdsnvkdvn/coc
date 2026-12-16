/* Турнир клана: колесо форматов, жеребьёвка одним нажатием с шоу «кто против кого», группы, переигровки, плей-офф, результаты боёв 1 на 1.
   Результаты вносит организатор, сайт сам считает места, кто проходит дальше и кто чемпион.
   Случай честный: выбор делает crypto.getRandomValues, колесо и шоу жеребьёвки только показывают его.
   Данные лежат в репозитории сайта (tournament/data.json) и зашифрованы тем же ключом, что и сайт.
   Записывать может только организатор: на его устройстве сохранён ключ доступа GitHub.
   Подключается из index.html: window.LVKTournament(api) возвращает {render, onShow, hasFor, coverInfo}. */
window.LVKTournament = function (api) {
  'use strict';
  const {h, num, chip, medal, secHead, when, plural, T, b64e, b64d} = api;
  const FILE = 'tournament/data.json';
  const TOKEN_KEY = 'lvk-gh-token', SOUND_KEY = 'lvk-wheel-sound', SHOW_KEY = 'lvk-tour-show', REV_KEY = 'lvk-tour-rev';
  const LETTERS = 'ABCDEFGHIJKLMNOP';

  // ---------- форматы турниров (тексты организатора)
  const FORMATS = [
    {id: 'pure', name: 'Pure Skill Challenge', text: 'Классический формат: мастерство без искусственных ограничений на состав армии и снаряжение. Главное: идеальное исполнение атаки.'},
    {id: 'pro', name: 'Pure Skill Challenge PRO', mod: 'Л1', text: 'Мастерство в усложнителе Л1 без ограничений на состав армии и снаряжение.'},
    {id: 'ground', name: 'Ground Dominance', mod: 'Л1', text: 'Только наземные атаки: стратегия и исполнение без воздушных юнитов.'},
    {id: 'air', name: 'Air Superiority', mod: 'Л1', text: 'Только воздушные атаки.'},
    {id: 'equip', name: 'Limited Equipment', mod: 'Л1', extra: 'equip', text: 'Часть снаряжения героев заблокирована на весь турнир. Что блокировать, решает колесо, сколько, выбирает организатор.'},
    {id: 'mono', name: 'Mono-Troop Challenge', mod: 'Л1', extra: 'troop', text: 'Атака одним типом юнитов, плюс несколько юнитов для зачистки или поддержки. Юнита выбирает организатор, это метовые юниты.'},
    {id: 'team', name: 'Team Work', mod: 'Л1', extra: 'teams', text: 'Команды 2 на 2 собирает жеребьёвка. Турнир без ограничений.'},
    {id: 'esport', name: 'E-Sport Competition', text: 'Только модификатор Esport, без ограничений.'},
    {id: 'fox', name: 'Sly Fox', mod: 'Л1', extra: 'bans', text: 'Перед каждым боем игроки выбирают 3 снаряжения, которые сопернику нельзя использовать в атаке на них.'},
    {id: 'afox', name: 'Absolute Sly Fox', mod: 'Л1', extra: 'bans', text: 'Игроки запрещают друг другу до 2 юнитов, до 3 зелий и 3 снаряжения.'},
    {id: 'any', name: 'Any Choice', extra: 'any', text: 'Игроки сами выбирают любой из турниров.'},
  ];
  // списки для колёс; организатор может поменять их в «Управлении турниром», если в игре что-то добавят
  const DEF = {
    equip: {
      'Barbarian King': ['Barbarian Puppet', 'Rage Vial', 'Earthquake Boots', 'Vampstache', 'Giant Gauntlet', 'Spiky Ball', 'Snake Bracelet', 'Stick Horse'],
      'Archer Queen': ['Archer Puppet', 'Invisibility Vial', 'Giant Arrow', 'Healer Puppet', 'Frozen Arrow', 'Magic Mirror', 'Action Figure', 'Monolith Arrow'],
      'Minion Prince': ['Henchmen Puppet', 'Dark Orb', 'Metal Pants', 'Noble Iron', 'Dark Crown', 'Meteor Staff', 'Portal Pendant'],
      'Grand Warden': ['Eternal Tome', 'Life Gem', 'Rage Gem', 'Healing Tome', 'Fireball', 'Lavaloon Puppet', 'Heroic Torch'],
      'Royal Champion': ['Royal Gem', 'Seeking Shield', 'Hog Rider Puppet', 'Haste Vial', 'Rocket Spear', 'Electro Boots', 'Frost Flake'],
      'Dragon Duke': ['Fire Heart', 'Flame Blower', 'Stun Blaster', 'Electro Fangs', 'Rocket Backpack', 'Revenge Deck'],
    },
    meta: ['Root Rider', 'Electro Titan', 'Yeti', 'Dragon', 'Electro Dragon', 'Dragon Rider', 'Baby Dragon', 'Balloon', 'Miner', 'Hog Rider',
      'Bowler', 'Valkyrie', 'Lava Hound', 'Druid', 'Thrower', 'Meteor Golem'],
    troops: ['Barbarian', 'Archer', 'Giant', 'Goblin', 'Wall Breaker', 'Balloon', 'Wizard', 'Healer', 'Dragon', 'P.E.K.K.A', 'Baby Dragon', 'Miner',
      'Electro Dragon', 'Yeti', 'Dragon Rider', 'Electro Titan', 'Root Rider', 'Thrower', 'Meteor Golem', 'Minion', 'Hog Rider', 'Valkyrie', 'Golem',
      'Witch', 'Lava Hound', 'Bowler', 'Ice Golem', 'Headhunter', 'Apprentice Warden', 'Druid', 'Furnace', 'Ruin Witch', 'Super Barbarian',
      'Super Archer', 'Super Giant', 'Sneaky Goblin', 'Super Wall Breaker', 'Rocket Balloon', 'Super Wizard', 'Super Dragon', 'Inferno Dragon',
      'Super Miner', 'Super Yeti', 'Super Minion', 'Super Hog Rider', 'Super Valkyrie', 'Super Witch', 'Ice Hound', 'Super Bowler'],
    spells: ['Lightning', 'Healing', 'Rage', 'Jump', 'Freeze', 'Clone', 'Invisibility', 'Recall', 'Revive', 'Totem', 'Poison', 'Earthquake', 'Haste',
      'Skeleton', 'Bat', 'Overgrowth', 'Ice Block', 'Angry'],
  };

  // ---------- мелочи
  const nowIso = () => new Date().toISOString();
  function rnd(n) {  // честный случай 0..n-1
    const a = new Uint32Array(1), lim = Math.floor(0x100000000 / n) * n;
    do { crypto.getRandomValues(a); } while (a[0] >= lim);
    return a[0] % n;
  }
  const shuffle = (arr) => { const x = arr.slice(); for (let i = x.length - 1; i > 0; i--) { const j = rnd(i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; };
  const pow2 = (n) => { let p = 1; while (p < n) p *= 2; return p; };
  const fmt = (id) => FORMATS.find((f) => f.id === id) || null;
  const store = (kind) => { try { return window[kind]; } catch (e) { return null; } };
  const lsGet = (k, kind) => { const s = store(kind || 'localStorage'); try { return s ? s.getItem(k) : null; } catch (e) { return null; } };
  const lsSet = (k, v, kind) => { const s = store(kind || 'localStorage'); try { if (s) { if (v === null) s.removeItem(k); else s.setItem(k, v); } } catch (e) {} };
  const token = () => lsGet(TOKEN_KEY) || '';
  const showMode = () => lsGet(SHOW_KEY, 'sessionStorage') === '1';
  const live = () => !api.pdfMode() && !api.print();
  const org = () => !!token() && live() && !showMode();
  function btn(text, onclick, cls, attrs) {  // кнопка, которая сохраняет, на время сохранения неактивна: второе нажатие ничего не ломает
    const b = h('button', Object.assign({class: 'btn ' + (cls || ''), type: 'button'}, attrs || {}), text);
    b.addEventListener('click', (e) => {
      if (b.getAttribute('aria-busy') === 'true') return;
      const r = onclick ? onclick(e) : null;
      if (r && typeof r.then === 'function') {
        b.setAttribute('aria-busy', 'true'); b.disabled = true;
        r.catch(() => {}).then(() => { b.removeAttribute('aria-busy'); b.disabled = false; });
      }
    });
    return b;
  }
  let TOAST = null, toastTimer = 0;
  function toast(text, kind) {  // строка над вкладкой, плашка внизу экрана и, если открыто окно, сообщение прямо в окне
    api.setMsg(text, kind);
    const dlgs = document.querySelectorAll('dialog.tr-dlg[open]'), dlg = dlgs[dlgs.length - 1];
    if (dlg) {
      let m = dlg.querySelector('.tr-dlg-msg');
      if (!m) { m = h('p', {class: 'tr-dlg-msg', role: 'alert'}); const b = dlg.querySelector('.tr-dlg-b'); if (b) b.prepend(m); }
      m.className = 'tr-dlg-msg ' + (kind || '');
      m.textContent = text;
    }
    if (!TOAST || !TOAST.isConnected) { TOAST = h('div', {class: 'tr-toast', role: 'status', 'aria-live': 'polite'}); document.body.appendChild(TOAST); }
    TOAST.className = 'tr-toast on ' + (kind || '');
    TOAST.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => TOAST.classList.remove('on'), kind === 'err' ? 9000 : kind === 'busy' ? 20000 : 3200);
  }
  const dl = (iso) => iso ? new Date(iso).toLocaleString('ru-RU', {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'}) : '';

  // ---------- данные
  let DATA = null, SHA = null, LAST = 0, FETCHING = null, ERR = '', NOTE = '', ROOT = null, BUSY = false;
  const ui = {editPlayers: false, sel: null, extra: []};
  const emptyData = () => ({v: 1, tournaments: [], settings: {}});
  function normalize(d) {
    d = d && typeof d === 'object' && !Array.isArray(d) ? d : emptyData();
    d.tournaments = Array.isArray(d.tournaments) ? d.tournaments : [];
    d.settings = d.settings && typeof d.settings === 'object' ? d.settings : {};
    d.tournaments.forEach((t) => {
      ['players', 'entrants', 'groups', 'matches', 'dq', 'log', 'exclude'].forEach((k) => { if (!Array.isArray(t[k])) t[k] = []; });
      t.extras = t.extras || {};
      t.deadlines = t.deadlines || {};
    });
    return d;
  }
  const findT = (d, id) => d.tournaments.find((t) => t.id === id) || null;
  function logTo(t, text) { t.log.push({t: nowIso(), x: text}); if (t.log.length > 400) t.log.splice(0, t.log.length - 400); }
  function lists() {
    const s = (DATA && DATA.settings) || {};
    return {equip: s.equip || DEF.equip, meta: s.meta || DEF.meta, troops: s.troops || DEF.troops, spells: s.spells || DEF.spells};
  }
  const equipFlat = () => Object.entries(lists().equip).flatMap(([hero, items]) => items.map((n) => ({name: n, hero})));
  const heroOf = (name) => (equipFlat().find((x) => x.name === name) || {}).hero || '';
  function embedded() { const x = T('tournament')[0]; return x && Array.isArray(x.tournaments) ? normalize(JSON.parse(JSON.stringify(x))) : null; }
  const selMonth = () => (api.meta().month || api.currentMonth());
  const toursOf = (month) => ((DATA && DATA.tournaments) || []).filter((t) => t.month === month);
  function tourOf(month) { const list = toursOf(month); return list.find((t) => t.id === ui.pickId) || list[list.length - 1] || null; }
  function tourSwitch(month, t) {  // если в месяце несколько турниров: переключатель над шапкой
    const list = toursOf(month);
    if (list.length < 2 || printing()) return null;
    return h('div', {class: 'tr-rsw tr-tsw no-print', role: 'group', 'aria-label': 'Турниры месяца'}, list.map((x, i) =>
      h('button', {class: 'tr-chipbtn', type: 'button', 'aria-pressed': x === t ? 'true' : 'false', onclick: () => { ui.pickId = x.id; ui.view = 'overview'; rerender(); }},
        '№' + (i + 1) + (x.stage === 'done' && x.champion ? ', чемпион ' + nameOf(x, x.champion) : x.stage === 'setup' ? ', готовится' : ', идёт'))));
  }

  // ---------- участники и форматы турнира
  const effFormat = (t) => t.format === 'any' ? (t.formatPick || null) : t.format;
  const isTeam = (t) => effFormat(t) === 'team';
  const pname = (t, pid) => (t.players.find((p) => p.id === pid) || {}).name || '?';
  const ent = (t, id) => t.entrants.find((e) => e.id === id) || null;
  const nameOf = (t, id) => { const e = ent(t, id); return e ? e.name : '?'; };
  const isDq = (t, id) => t.dq.includes(id);
  const outWhy = (t, id) => ((t.dqWhy || {})[id] === 'w' ? 'снялся' : 'дисквалифицирован');
  function buildEntrants(t) {  // игроки или команды 2 на 2
    if (isTeam(t)) return (t.extras.teams || []).map((pair, i) => ({id: 'team' + (i + 1), name: pair.map((pid) => pname(t, pid)).join(' + '), members: pair}));
    return t.players.map((p) => ({id: p.id, name: p.name}));
  }
  function formatReady(t) {  // формат выбран и всё, что ему нужно, разыграно
    const f = fmt(effFormat(t));
    if (!t.format || !f) return false;
    if (f.extra === 'equip') return (t.extras.locked || []).length > 0;
    if (f.extra === 'troop') return !!t.extras.troop;
    if (f.extra === 'teams') return (t.extras.teams || []).length * 2 === t.players.length && t.players.length >= 4;
    return true;
  }
  const entrantCount = (t) => isTeam(t) ? Math.floor(t.players.length / 2) : t.players.length;

  // ---------- схемы турнира под любое число участников: группы по 3-5 (лучше по 4) или сразу плей-офф
  const MAX_PLAYERS = 64;
  function layoutOptions(n) {
    const sizes = (g) => { const b = Math.floor(n / g), r = n % g; return Array.from({length: g}, (_, i) => b + (i < r ? 1 : 0)); };
    const cands = [];
    for (let g = 1; g <= Math.min(LETTERS.length, Math.floor(n / 3)); g++) {
      const sz = sizes(g);
      if (Math.min(...sz) < 3 || Math.max(...sz) > 5) continue;
      const adv = g * 2, size = pow2(adv), d4 = Math.abs(n / g - 4);
      cands.push({kind: 'groups', sizes: sz, adv, size, byes: size - adv, games: sz.reduce((a, k) => a + k * (k - 1) / 2, 0), po: adv - 1, d4, score: (size - adv) + d4 * 2});
    }
    const byScore = cands.slice().sort((a, b) => a.score - b.score || a.d4 - b.d4);
    const by4 = cands.slice().sort((a, b) => a.d4 - b.d4 || a.byes - b.byes)[0];
    const pick = byScore.slice(0, 1);
    if (by4 && !pick.includes(by4)) pick.push(by4);
    byScore.forEach((c) => { if (pick.length < 3 && !pick.includes(c)) pick.push(c); });
    const out = pick.map((c, i) => ({kind: c.kind, sizes: c.sizes, adv: c.adv, size: c.size, byes: c.byes, games: c.games, po: c.po, rec: i === 0}));
    if (n >= 2) { const size = pow2(n); out.push({kind: 'ko', sizes: [], adv: n, size, byes: size - n, games: 0, po: n - 1, rec: !out.length}); }
    return out;
  }
  function layoutLabel(o) {
    if (o.kind === 'ko') return 'Без групп, сразу плей-офф';
    const g = o.sizes.length, same = o.sizes.every((x) => x === o.sizes[0]);
    if (g === 1) return '1 группа из ' + o.sizes[0];
    return g + ' ' + plural(g, 'группа', 'группы', 'групп') + (same ? ' по ' + o.sizes[0] : ': ' + o.sizes.join(', '));
  }
  const byeText = (L) => L.byes === 1 ? 'лучший победитель групп сразу проходит во второй раунд'
    : L.byes <= L.sizes.length ? L.byes + ' ' + plural(L.byes, 'лучший победитель', 'лучших победителя', 'лучших победителей') + ' групп сразу проходят во второй раунд'
    : 'сразу во второй раунд проходят ' + L.byes + ' лучших: все победители групп и лучшие из вторых мест';
  function layoutDesc(o) {
    const parts = [];
    if (o.kind === 'ko') {
      parts.push('пары определяет жеребьёвка');
      if (o.byes) parts.push(o.byes + ' ' + plural(o.byes, 'участник', 'участника', 'участников') + ' сразу во втором раунде, кого именно, решает жеребьёвка');
    } else if (o.sizes.length === 1) {
      parts.push('все играют со всеми, двое лучших выходят в финал');
    } else {
      parts.push('в группе каждый играет с каждым, двое лучших проходят дальше');
      parts.push('в плей-офф ' + o.adv);
      if (o.byes) parts.push(byeText(o));
    }
    const rounds = Math.round(Math.log2(o.size));
    parts.push('боёв: ' + (o.games ? o.games + ' в ' + (o.sizes.length === 1 ? 'группе' : 'группах') + ' и ' : '') + o.po + ' в плей-офф');
    if (o.kind === 'groups') parts.push('каждый сыграет в группе ' + (Math.min(...o.sizes) - 1 === Math.max(...o.sizes) - 1 ? Math.min(...o.sizes) - 1 : (Math.min(...o.sizes) - 1) + '-' + (Math.max(...o.sizes) - 1)) + ' ' + plural(Math.max(...o.sizes) - 1, 'бой', 'боя', 'боёв'));
    parts.push('раундов плей-офф: ' + rounds);
    return parts.join(', ') + '.';
  }

  // ---------- бои
  const sideNum = (x) => ({s: Number(x && x.s) || 0, p: Number(x && x.p) || 0});
  function gameWinner(g) {
    const a = sideNum(g.a), b = sideNum(g.b);
    if (a.s !== b.s) return a.s > b.s ? 'a' : 'b';
    if (a.p !== b.p) return a.p > b.p ? 'a' : 'b';
    return null;
  }
  function mWinner(m) {
    if (!m) return null;
    if (m.tech) return m.tech;
    const g = (m.games || [])[(m.games || []).length - 1];
    return g ? gameWinner(g) : null;
  }
  function mScore(t, m, side) {  // звёзды и % стороны в решающем бою; техническая победа = максимум
    const k = isTeam(t) ? 2 : 1;
    if (m.tech) return m.tech === side ? {s: 3 * k, p: 100 * k} : {s: 0, p: 0};
    const g = (m.games || [])[(m.games || []).length - 1];
    return g && gameWinner(g) ? sideNum(g[side]) : null;
  }
  const fmtScore = (sc) => sc ? sc.s + '★ ' + sc.p + '%' : '';

  // ---------- группы
  function rr(ids) {  // каждый с каждым: туры по методу «карусели»
    const list = ids.slice();
    if (list.length % 2) list.push(null);
    const n = list.length, tours = [];
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) { const a = list[i], b = list[n - 1 - i]; if (a && b) pairs.push(r % 2 ? [b, a] : [a, b]); }
      tours.push(pairs);
      list.splice(1, 0, list.pop());
    }
    return tours;
  }
  function makeGroupMatches(t) {
    const ms = [];
    t.groups.forEach((g) => rr(g.ids).forEach((pairs, ti) => pairs.forEach(([a, b], k) =>
      ms.push({id: 'g' + g.id + (ti + 1) + '-' + (k + 1), st: 'g', grp: g.id, tour: ti + 1, a, b, games: [], tech: null}))));
    return ms;
  }
  const same3 = (x, y) => x.w === y.w && x.s === y.s && x.p === y.p;
  const cmpRow = (a, b) => (a.dq - b.dq) || (b.w - a.w) || (b.s - a.s) || (b.p - a.p) || (b.tb - a.tb) || a.name.localeCompare(b.name, 'ru');
  function groupRows(t, g) {
    const rows = g.ids.map((id) => ({id, name: nameOf(t, id), pl: 0, w: 0, l: 0, s: 0, p: 0, tb: 0, dq: isDq(t, id) ? 1 : 0}));
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    t.matches.filter((m) => m.grp === g.id && (m.st === 'g' || m.st === 'tb')).forEach((m) => {
      const w = mWinner(m), A = by[m.a], Bx = by[m.b];
      if (!w || !A || !Bx) return;
      if (m.st === 'tb') { (w === 'a' ? A : Bx).tb++; return; }
      const sa = mScore(t, m, 'a'), sb = mScore(t, m, 'b');
      A.pl++; Bx.pl++;
      A.s += sa.s; A.p += sa.p; Bx.s += sb.s; Bx.p += sb.p;
      if (w === 'a') { A.w++; Bx.l++; } else { Bx.w++; A.l++; }
    });
    return rows.sort(cmpRow);
  }
  const byesMatter = (t) => !!(t.layout && t.layout.kind !== 'ko' && t.layout.byes);
  function staleTb(t, m) {  // несыгранная переигровка, у участников которой больше нет равенства (результат группы поправили)
    if (!m || m.st !== 'tb' || mWinner(m) || m.tech) return false;
    const g = t.groups.find((x) => x.id === m.grp);
    if (!g) return true;
    const by = Object.fromEntries(groupRows(t, g).map((r) => [r.id, r]));
    const ids = [...new Set(t.matches.filter((x) => x.st === 'tb' && x.grp === m.grp && (x.tbr || 1) === (m.tbr || 1)).flatMap((x) => [x.a, x.b]))];
    const r0 = by[ids[0]];
    return !ids.every((id) => by[id] && r0 && !by[id].dq && same3(by[id], r0));
  }
  const liveMatch = (t, m) => !staleTb(t, m);
  function groupInfo(t, g) {
    const rows = groupRows(t, g);
    const gm = t.matches.filter((m) => m.st === 'g' && m.grp === g.id);
    const played = gm.filter((m) => mWinner(m)).length, done = played === gm.length;
    const tbOpen = t.matches.some((m) => m.st === 'tb' && m.grp === g.id && !mWinner(m) && !staleTb(t, m));
    const need = [];  // равенства, которые решает переигровка: граница 2 и 3 места, а если есть пропуски раунда, ещё и 1 и 2 места
    if (done) {
      const alive = rows.filter((r) => !r.dq);
      (byesMatter(t) ? [1, 2] : [2]).forEach((L) => {
        const a = alive[L - 1], b = alive[L];
        if (!a || !b || !same3(a, b) || a.tb !== b.tb) return;
        const ids = alive.filter((r) => same3(r, a) && r.tb === a.tb).map((r) => r.id);
        if (!need.some((x) => x.join() === ids.join())) need.push(ids);
      });
    }
    return {rows, played, total: gm.length, done, tbOpen, need, complete: done && !tbOpen && !need.length};
  }
  const groupsComplete = (t) => t.groups.length > 0 && t.groups.every((g) => groupInfo(t, g).complete);
  function addTiebreak(t, g, ids) {
    const r = 1 + Math.max(0, ...t.matches.filter((m) => m.st === 'tb' && m.grp === g.id).map((m) => m.tbr || 1));
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++)
      t.matches.push({id: 't' + g.id + r + '-' + i + j, st: 'tb', grp: g.id, tbr: r, a: ids[i], b: ids[j], games: [], tech: null});
  }
  function qualifiers(t) {
    const q = [];
    t.groups.forEach((g) => groupInfo(t, g).rows.filter((r) => !r.dq).slice(0, 2).forEach((r, i) => q.push(Object.assign({}, r, {grp: g.id, place: i + 1}))));
    return q;
  }
  const avg = (r, k) => r.pl ? r[k] / r.pl : 0;  // группы бывают разного размера, поэтому между группами сравниваем средние за бой
  const sameAvg = (a, b) => avg(a, 'w') === avg(b, 'w') && avg(a, 's') === avg(b, 's') && avg(a, 'p') === avg(b, 'p');
  const seedCmp = (a, b) => (a.place - b.place) || (avg(b, 'w') - avg(a, 'w')) || (avg(b, 's') - avg(a, 's')) || (avg(b, 'p') - avg(a, 'p')) || a.name.localeCompare(b.name, 'ru');

  // ---------- плей-офф
  function seedPositions(size) {  // посев 1 и 2 в разных половинах сетки и так далее
    let pos = [1];
    while (pos.length < size) { const n = pos.length * 2; pos = pos.flatMap((x) => [x, n + 1 - x]); }
    return pos;
  }
  function roundName(size, r) {
    const left = size / Math.pow(2, r - 1);
    return left === 2 ? 'Финал' : left === 4 ? 'Полуфинал' : left === 8 ? '1/4 финала' : left === 16 ? '1/8 финала' : '1/' + (left / 2) + ' финала';
  }
  function poPlan(t) {
    if (t.layout.kind === 'ko') {
      const ids = t.entrants.filter((e) => !isDq(t, e.id)).map((e) => e.id), size = pow2(ids.length);
      return {ids, size, byes: size - ids.length, byeIds: [], tie: null, grp: {}};
    }
    const q = qualifiers(t).sort(seedCmp), size = pow2(q.length), byes = size - q.length;
    let sure = q.slice(0, byes), tie = null;
    if (byes && byes < q.length && q[byes - 1].place === q[byes].place && sameAvg(q[byes - 1], q[byes])) {  // полное равенство на границе пропуска: решает жеребьёвка
      const blk = q.filter((x) => x.place === q[byes - 1].place && sameAvg(x, q[byes - 1]));
      sure = sure.filter((x) => !blk.includes(x));
      tie = {ids: blk.map((x) => x.id), count: byes - sure.length};
    }
    return {ids: q.map((x) => x.id), size, byes, byeIds: sure.map((x) => x.id), tie, grp: Object.fromEntries(q.map((x) => [x.id, x.grp])), q};
  }
  function clash(slots, i, c, grp) {  // c на месте i встретит своего из группы в первом же бою?
    if (!grp[c]) return false;
    const pj = slots[i ^ 1];
    if (pj && pj !== 'BYE' && grp[pj] === grp[c]) return true;
    const sp = ((i >> 1) ^ 1) * 2, s1 = slots[sp], s2 = slots[sp + 1];  // соседняя пара: если там пропуск, её игрок и есть первый соперник
    const byeP = s1 === 'BYE' ? s2 : s2 === 'BYE' ? s1 : '';
    return !!(byeP && grp[byeP] === grp[c]);
  }
  function feasible(slots, cand, grp, budget) {  // можно ли расставить остальных без встреч своих из группы в первом бою
    budget = budget || {n: 20000};
    if (--budget.n < 0) return true;  // слишком долго считать: не мешаем жеребьёвке
    const i = slots.indexOf('');
    if (i < 0) return true;
    for (let k = 0; k < cand.length; k++) {
      const c = cand[k];
      if (clash(slots, i, c, grp)) continue;
      slots[i] = c;
      const ok = feasible(slots, cand.filter((_, x) => x !== k), grp, budget);
      slots[i] = '';
      if (ok) return true;
    }
    return false;
  }
  function placeByes(slots, byeAt, ids, grp) {  // по порядку посева, но двое из одной группы с пропусками не встречаются во втором раунде
    let budget = 20000;
    const go = (k, left) => {
      if (k >= byeAt.length) return true;
      if (--budget < 0) return false;
      const i = byeAt[k];
      for (let j = 0; j < left.length; j++) {
        if (clash(slots, i, left[j], grp)) continue;
        slots[i] = left[j];
        if (go(k + 1, left.filter((_, x) => x !== j))) return true;
        slots[i] = '';
      }
      return false;
    };
    if (!go(0, ids.slice())) byeAt.forEach((i, k) => { slots[i] = ids[k]; });  // по-другому никак: строго по посеву
  }
  function allowedFor(slots, i, cand, grp) {
    const ok = cand.filter((c) => {
      if (clash(slots, i, c, grp)) return false;
      slots[i] = c;
      const f = feasible(slots, cand.filter((x) => x !== c), grp);
      slots[i] = '';
      return f;
    });
    return ok.length ? ok : cand;  // по-другому никак: тогда встреча своих из группы разрешена
  }
  function poMatch(t, r, i) {
    const id = 'p' + r + '-' + i, m = t.matches.find((x) => x.id === id);
    const a = r === 1 ? t.playoff.slots[2 * i] : poWinner(t, r - 1, 2 * i);
    const b = r === 1 ? t.playoff.slots[2 * i + 1] : poWinner(t, r - 1, 2 * i + 1);
    return Object.assign({id, st: 'po', rnd: r, pos: i, games: [], tech: null}, m || {}, {a, b});
  }
  function poWinner(t, r, i) {  // id победителя, 'BYE' если пары не было, '' если ещё не решено
    const m = poMatch(t, r, i);
    if (m.a === 'BYE' && m.b === 'BYE') return 'BYE';
    if (m.a === 'BYE') return m.b || '';
    if (m.b === 'BYE') return m.a || '';
    if (!m.a || !m.b) return '';
    const w = mWinner(m);
    if (w) return m[w];  // сыгранный бой остаётся как сыгран, даже если игрок потом выбыл
    const da = isDq(t, m.a), db = isDq(t, m.b);
    if (da && db) return 'BYE';  // выбыли оба: дальше без боя проходит соперник по следующему раунду
    if (da !== db) return da ? m.b : m.a;  // выбывший отдаёт оставшиеся бои
    return '';
  }
  const poRounds = (t) => Math.round(Math.log2(t.playoff.size));
  function poChampion(t) {
    if (!t.playoff) return null;
    const w = poWinner(t, poRounds(t), 0);
    return w && w !== 'BYE' ? w : null;
  }
  function finalize(t) {  // после каждого результата: есть ли чемпион
    const c = poChampion(t);
    if (c) {
      const f = poMatch(t, poRounds(t), 0);
      if (t.stage !== 'done') { t.finished_at = nowIso(); logTo(t, 'Чемпион турнира: ' + nameOf(t, c)); }
      t.stage = 'done'; t.champion = c; t.finalist = f.a === c ? f.b : f.a;
    } else if (t.stage === 'done') { t.stage = 'playoff'; t.champion = null; t.finalist = null; }
  }
  function currentRound(t) {
    if (!t.playoff) return 0;
    for (let r = 1; r <= poRounds(t); r++) for (let i = 0; i < t.playoff.size / Math.pow(2, r); i++) if (!poWinner(t, r, i)) return r;
    return poRounds(t);
  }
  const champKey = (t) => { const e = ent(t, t.champion); return e && e.members ? e.members.slice().sort().join('+') : t.champion; };
  function streaks(d) {  // победы подряд у одного чемпиона, по порядку турниров
    let prev = null, run = 0;
    const out = {};
    d.tournaments.filter((t) => t.stage === 'done' && t.champion).forEach((t) => { const k = champKey(t); run = k && k === prev ? run + 1 : 1; prev = k; out[t.id] = run; });
    return out;
  }
  const streakChip = (run) => run >= 2 ? chip(run + ' ' + plural(run, 'победа', 'победы', 'побед') + ' подряд, приз 50$', 'gold') : null;

  // ---------- шифрование и GitHub
  async function aesKey(usage) {
    const raw = api.getRaw();
    if (!raw) throw new Error('нет ключа сайта, открой сайт с паролем заново');
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [usage]);
  }
  async function seal(obj) {
    if (!api.getRaw()) return {v: 1, plain: obj};  // сайт без пароля
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await aesKey('encrypt'), new TextEncoder().encode(JSON.stringify(obj))));
    return {v: 1, iv: b64e(iv), ct: b64e(ct), saved_at: nowIso()};
  }
  async function unseal(env) {
    if (!env) return null;
    if (env.plain) return env.plain;
    const pt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: b64d(env.iv)}, await aesKey('decrypt'), b64d(env.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }
  function repo() {
    const m = String(api.meta().repo_url || '').match(/github\.com\/([^/]+)\/([^/#?]+)/);
    return m ? {o: m[1], r: m[2].replace(/\.git$/, '')} : null;
  }
  async function gh(path, opts) {
    opts = opts || {};
    const rp = repo();
    if (!rp) throw new Error('не знаю адрес репозитория сайта');
    const headers = {'Accept': 'application/vnd.github+json'};
    if (opts.auth !== false && token()) headers.Authorization = 'Bearer ' + token();
    if (opts.body) headers['Content-Type'] = 'application/json';
    return fetch('https://api.github.com/repos/' + rp.o + '/' + rp.r + path, {method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store'});
  }
  function httpErr(st, what) {
    return new Error(st === 401 ? 'ключ GitHub не подходит или истёк, подключи запись заново'
      : st === 403 ? (what === 'write' ? 'у ключа нет права записи: при создании выбери «Contents: Read and write» для репозитория coc' : 'GitHub временно ограничил запросы, попробуй через минуту')
      : st === 404 ? 'ключ не видит репозиторий сайта' : 'GitHub ответил ' + st);
  }
  async function pull(auth) {
    const r = await gh('/contents/' + FILE + '?ref=main&_=' + Date.now(), {auth});  // метка времени: никакой кэш по дороге не отдаст старую версию
    if (r.status === 404) return {data: emptyData(), sha: null};
    if (!r.ok) throw httpErr(r.status, 'read');
    const j = await r.json();
    const env = JSON.parse(new TextDecoder().decode(b64d(String(j.content || '').replace(/\s/g, ''))));
    return {data: normalize(await unseal(env)), sha: j.sha};
  }
  async function push(data, sha, message) {
    const body = {message, content: b64e(new TextEncoder().encode(JSON.stringify(await seal(data)))), branch: 'main'};
    if (sha) body.sha = sha;
    const r = await gh('/contents/' + FILE, {method: 'PUT', body});
    if (r.status === 409 || r.status === 422) { const e = new Error('файл поменялся'); e.conflict = true; throw e; }
    if (!r.ok) throw httpErr(r.status, 'write');
    return ((await r.json()).content || {}).sha || null;
  }
  let QUEUE = Promise.resolve();
  const PENDING = new Map();  // двойное нажатие на ту же кнопку не сохраняет второй раз
  function commit(message, mutate) {
    if (PENDING.has(message)) return PENDING.get(message);
    const p = QUEUE.then(() => doCommit(message, mutate));
    QUEUE = p.catch(() => {});
    PENDING.set(message, p);
    p.catch(() => {}).then(() => PENDING.delete(message));
    return p;
  }
  let LAST_FAIL = '';
  const clone = (x) => JSON.parse(JSON.stringify(x));
  async function doCommit(message, mutate) {
    LAST_FAIL = '';
    if (!token()) { LAST_FAIL = 'Сначала подключи запись: «Вход для организатора» во вкладке «Турнир».'; toast(LAST_FAIL, 'err'); return false; }
    if (STALE) { LAST_FAIL = 'Подожди пару секунд: загружаю свежую версию турнира.'; toast(LAST_FAIL, 'err'); return false; }
    BUSY = true;
    toast('Сохраняю: ' + message + '…', 'busy');
    let ok = false;
    try {
      // сначала от версии, которую мы сами только что сохранили или скачали (её sha известен): одна запись, без лишнего чтения.
      // Если файл успели поменять (другое устройство, GitHub ещё отдаёт старое), читаем свежий и повторяем с паузой.
      let cur = DATA && SHA ? {data: clone(DATA), sha: SHA} : await pull(true);
      for (let attempt = 0; attempt < 5 && !ok; attempt++) {
        if (mutate(cur.data) === false) { LAST_FAIL = 'Не сохранено: турнир уже поменялся. Обнови страницу и проверь.'; toast(LAST_FAIL, 'err'); return false; }
        cur.data.updated_at = nowIso();
        cur.data.rev = (Number(cur.data.rev) || 0) + 1;  // номер версии: старое чтение не затрёт новое
        try {
          SHA = await push(cur.data, cur.sha, 'Турнир: ' + message);
          DATA = cur.data; LAST = Date.now(); ERR = ''; NOTE = '';
          lsSet(REV_KEY, String(DATA.rev));
          ok = true;
        } catch (e) {
          if (!e.conflict || attempt === 4) throw e;
          await wait(700 * (attempt + 1));
          cur = await pull(true);
        }
      }
    } catch (e) {
      ERR = LAST_FAIL = 'Не сохранилось: ' + e.message;
      toast(ERR, 'err');
    } finally { BUSY = false; }
    if (ok) toast('Сохранено: ' + message + '.', 'ok');
    rerender();  // сбой отрисовки больше не выглядит как несохранённый результат: rerender ловит его сам
    return ok;
  }
  let STALE_TRIES = 0, STALE = false, FETCHED = false;  // STALE: на руках версия старше той, что это устройство само сохранило
  function maybeFetch(force) {
    if (!live() || FETCHING || !repo()) return;
    if (!force && Date.now() - LAST < 60000) return;
    LAST = Date.now();
    FETCHING = pull(!!token()).then((res) => {
      // GitHub иногда пару секунд после записи отдаёт прошлую версию: её не показываем поверх только что сохранённой,
      // а если это устройство само записало версию новее (страницу обновили сразу после сохранения), перечитываем чуть позже
      const got = Number(res.data.rev) || 0, mine = Math.max(DATA && SHA ? Number(DATA.rev) || 0 : 0, Number(lsGet(REV_KEY)) || 0);
      const have = DATA && SHA ? Number(DATA.rev) || 0 : -1;  // версия, которую мы сами скачали или сохранили
      if (got < mine && have >= mine) { STALE_TRIES = 0; STALE = false; NOTE = ''; }  // у нас уже свежая, GitHub догонит
      else if (got < mine && STALE_TRIES < 6) {
        STALE_TRIES++;
        if (!DATA) { DATA = res.data; SHA = res.sha; }
        STALE = true;
        NOTE = 'GitHub ещё отдаёт прошлую версию турнира, через пару секунд загружу свежую.';
        setTimeout(() => maybeFetch(true), 2500);
      } else {
        if (got < mine) lsSet(REV_KEY, String(got));  // свежей так и не дождались: берём что есть и больше не ждём
        DATA = res.data; SHA = res.sha; STALE_TRIES = 0; STALE = false; NOTE = '';
      }
      ERR = '';
    })
      .catch((e) => { STALE = false; if (!DATA) DATA = embedded() || emptyData(); NOTE = 'Свежие данные не загрузились (' + e.message + '), показано состояние на момент сборки сайта.'; })
      .finally(() => { FETCHING = null; FETCHED = true; rerender(); });
  }
  function rerender() {
    if (!ROOT || !ROOT.isConnected) return;
    try { render(ROOT); } catch (e) {
      console.error(e);
      ROOT.replaceChildren(h('section', {class: 'tr-panel tr-empty'}, h('p', {class: 'tr-err', text: 'Вкладка турнира не отрисовалась: ' + e.message + '. Данные сохранены, обнови страницу.'})));
    }
  }

  // ---------- колесо фортуны
  let AC = null, lastTick = 0;
  const soundOn = () => lsGet(SOUND_KEY) !== '0';
  function audio() {
    if (!soundOn()) return null;
    try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); return AC; } catch (e) { return null; }
  }
  function tick() {
    const a = audio();
    if (!a) return;
    const now = a.currentTime;
    if (now - lastTick < 0.035) return;
    lastTick = now;
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'square'; o.frequency.value = 1500;
    g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.035, now + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    o.connect(g); g.connect(a.destination); o.start(now); o.stop(now + 0.04);
  }
  function ding() {
    const a = audio();
    if (!a) return;
    [392, 587.33, 783.99].forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain(), t0 = a.currentTime + i * 0.11;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7);
      o.connect(g); g.connect(a.destination); o.start(t0); o.stop(t0 + 0.75);
    });
  }
  function soundBtn() {
    const b = btn(soundOn() ? 'Звук: вкл' : 'Звук: выкл', () => { lsSet(SOUND_KEY, soundOn() ? '0' : '1'); b.textContent = soundOn() ? 'Звук: вкл' : 'Звук: выкл'; }, 'sm');
    return b;
  }
  // цвета колеса (холст не видит CSS-переменные, поэтому здесь); подобраны дизайнером, контраст подписей от 10:1
  const WC = {sliceA: '#4a1d25', sliceB: '#2b231d', sliceC: '#3a2c24', text: '#f3ebdc', win: '#ebbb4f', winText: '#131110', divider: '#6b4f3a',
    rim: '#17110e', rimEdge: '#c99a3d', rimInner: '#4a3a2c', bulbOn: '#ffd98a', bulbOff: '#5e4a33', glow: 'rgba(255, 196, 84, .85)',
    hub: '#131110', hubRing: '#c99a3d', hubText: '#ece4d5', pointer: '#da2a43', pointerEdge: '#131110', pin: '#ebbb4f'};
  function makeWheel(labels, lay) {
    const cv = h('canvas', {class: 'tr-wheel', role: 'img', 'aria-label': 'Колесо фортуны'});
    const ctx = cv.getContext('2d');
    let items = labels.slice(), rot = 0, hi = -1, W = 0, lit = 'all', kick = 0, timer = null;
    const TAU = Math.PI * 2;
    function resize() {
      const col = cv.parentElement, box = col ? col.clientWidth : 480;
      W = Math.max(220, Math.min(560, box || 480, Math.floor(window.innerHeight * 0.64)));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.style.width = W + 'px'; cv.style.height = W + 'px';
      cv.width = Math.round(W * dpr); cv.height = Math.round(W * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }
    const idxAt = (r) => { const n = items.length, step = TAU / n; let a = (-r) % TAU; if (a < 0) a += TAU; return Math.floor(a / step + 1e-9) % n; };
    function fit(text, maxW) {
      if (ctx.measureText(text).width <= maxW) return text;
      let t = text;
      while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
      return t + '…';
    }
    function draw() {  // lit: 'all' | 'none' | 0 | 1 (бегущие огни: горят чётные или нечётные лампочки)
      if (!W) return;
      const n = items.length, cx = W / 2, cy = W / 2, R = W / 2 - 30, band = 18;
      ctx.clearRect(0, 0, W, W);
      ctx.beginPath(); ctx.arc(cx, cy, R + band, 0, TAU); ctx.fillStyle = WC.rim; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = WC.rimEdge; ctx.stroke();
      if (n) {
        const step = TAU / n, fs = n > 34 ? 10.5 : n > 24 ? 12 : n > 14 ? 13.5 : 16;
        for (let i = 0; i < n; i++) {
          const a0 = -Math.PI / 2 + rot + i * step;
          ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a0 + step); ctx.closePath();
          ctx.fillStyle = i === hi ? WC.win : (n % 2 && i === n - 1) ? WC.sliceC : (i % 2 ? WC.sliceB : WC.sliceA);
          ctx.fill();
          ctx.save(); ctx.translate(cx, cy); ctx.rotate(a0 + step / 2);
          ctx.font = (i === hi ? '700 ' : '600 ') + fs + 'px "Sofia Sans Semi Condensed", "Noto Sans", system-ui, sans-serif';
          ctx.fillStyle = i === hi ? WC.winText : WC.text; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
          ctx.fillText(fit(String(items[i]), R * 0.7), R - 14, 0);
          ctx.restore();
        }
        if (n > 1) {
          ctx.strokeStyle = WC.divider; ctx.lineWidth = 1;
          for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + rot + i * step; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + R * Math.cos(a), cy + R * Math.sin(a)); ctx.stroke(); }
        }
      }
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.lineWidth = 2; ctx.strokeStyle = WC.rimInner; ctx.stroke();
      const bulbs = Math.max(16, Math.min(32, Math.round(W / 22)));  // лампочки стоят на ободе и не крутятся вместе с колесом
      for (let k = 0; k < bulbs; k++) {
        const a = -Math.PI / 2 + (k + 0.5) * TAU / bulbs, on = lit === 'all' || (lit !== 'none' && k % 2 === lit);
        ctx.save(); ctx.beginPath(); ctx.arc(cx + (R + band / 2) * Math.cos(a), cy + (R + band / 2) * Math.sin(a), 3.6, 0, TAU);
        if (on) { ctx.shadowColor = WC.glow; ctx.shadowBlur = 9; }
        ctx.fillStyle = on ? WC.bulbOn : WC.bulbOff; ctx.fill(); ctx.restore();
      }
      const hub = Math.max(26, R * 0.17);
      ctx.beginPath(); ctx.arc(cx, cy, hub, 0, TAU); ctx.fillStyle = WC.hub; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = WC.hubRing; ctx.stroke();
      ctx.fillStyle = WC.hubText; ctx.font = '900 ' + Math.round(hub * 0.9) + 'px "Sofia Sans Extra Condensed", "Arial Narrow", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('SA', cx, cy + 1);
      // стрелка с золотой шпилькой; на каждом делении вздрагивает назад
      ctx.save(); ctx.translate(cx, 14); ctx.rotate(-kick * 0.38);
      ctx.beginPath(); ctx.moveTo(-15, -8); ctx.lineTo(15, -8); ctx.lineTo(0, 28); ctx.closePath();
      ctx.fillStyle = WC.pointer; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = WC.pointerEdge; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, TAU); ctx.fillStyle = WC.pin; ctx.fill();
      ctx.restore();
    }
    function spin(k) {
      audio();  // звук включается только от нажатия, поэтому прямо здесь
      clearInterval(timer);
      return new Promise((resolve) => {
        const n = items.length;
        if (!n) { resolve(-1); return; }
        const step = TAU / n, want = -((k + 0.2 + Math.random() * 0.6) * step), from = rot;
        let delta = (want - from) % TAU;
        if (delta < 0) delta += TAU;
        const reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
        const total = (reduce ? 1 : 5 + rnd(3)) * TAU + delta, dur = reduce ? 900 : 5200 + rnd(900);
        const t0 = performance.now();
        let last = idxAt(from);
        hi = -1;
        const ease = (x) => 1 - Math.pow(1 - x, 4);
        const frame = (now) => {
          const x = Math.min(1, (now - t0) / dur);
          rot = from + total * ease(x);
          const ix = idxAt(rot);
          if (ix !== last) { last = ix; tick(); if (!reduce) kick = 1; }
          kick *= 0.82;
          lit = reduce ? 'all' : Math.floor((now - t0) / 140) % 2;
          draw();
          if (x < 1) { requestAnimationFrame(frame); return; }
          rot = from + total; hi = k; kick = 0; lit = 'all'; draw(); ding();
          if (!reduce) { let b = 0; timer = setInterval(() => { b++; lit = b % 2 ? 'none' : 'all'; draw(); if (b >= 6) { clearInterval(timer); lit = 'all'; draw(); } }, 150); }
          resolve(k);
        };
        requestAnimationFrame(frame);
      });
    }
    function set(list) {
      items = list.slice(); hi = -1;
      if (lay) { const was = lay.classList.contains('nowheel'); lay.classList.toggle('nowheel', !items.length); if (was && items.length) requestAnimationFrame(resize); }
      draw();
    }
    const onResize = () => resize();
    window.addEventListener('resize', onResize);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => draw());
    return {canvas: cv, resize, spin, set, size: () => items.length, destroy: () => { clearInterval(timer); window.removeEventListener('resize', onResize); }};
  }
  function dialog(title, build, opts) {
    opts = opts || {};
    const dlg = h('dialog', {class: 'tr-dlg' + (opts.wide ? ' wide' : ''), 'aria-label': title});
    let closed = false;
    const close = () => { if (closed) return; closed = true; try { dlg.close(); } catch (e) {} dlg.remove(); (opts.cleanup || []).forEach((f) => f()); };
    const body = h('div', {class: 'tr-dlg-b'});
    dlg.append(h('div', {class: 'tr-dlg-h'}, h('h3', {text: title}), h('button', {class: 'tr-x', type: 'button', 'aria-label': 'Закрыть', onclick: close}, '×')), body);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    document.body.appendChild(dlg);
    const api2 = {dlg, body, close, cleanup: (f) => { opts.cleanup = (opts.cleanup || []).concat(f); }};
    build(body, close, api2);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    return api2;
  }
  const put = (el, ...kids) => { el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false)); return el; };
  function wheelIn(body, labels, d) {  // колесо слева, справа результат, кнопки и что уже разыграно (на телефоне друг под другом)
    const lay = h('div', {class: 'tr-wl'}), col = h('div', {class: 'tr-wl-wheel'}), side = h('div', {class: 'tr-wl-side'});
    const w = makeWheel(labels, lay);
    col.append(w.canvas);
    lay.append(col, side);
    body.append(lay);
    if (!labels.length) lay.classList.add('nowheel');
    requestAnimationFrame(() => w.resize());
    d.cleanup(w.destroy);
    w.side = side;
    return w;
  }
  const resultBox = (hint) => h('div', {class: 'tr-res', 'aria-live': 'polite'}, hint ? h('div', {class: 'tr-res-k', text: hint}) : null);
  function showResult(box, kicker, name, text) {
    box.replaceChildren();
    put(box, h('div', {class: 'tr-res-k', text: kicker}), h('div', {class: 'tr-res-n', text: name}), text ? h('p', {text}) : null);
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- окна организатора
  function tokenDialog() {
    dialog('Режим организатора', (body, close) => {
      const inp = h('input', {type: 'password', class: 'tr-in', placeholder: 'github_pat_…', autocomplete: 'off', spellcheck: 'false'});
      const out = h('p', {class: 'tr-small', 'aria-live': 'polite'});
      body.append(
        h('p', {text: 'Записывать турнир может только тот, у кого на устройстве есть ключ доступа к репозиторию сайта на GitHub. Ключ хранится только в этом браузере.'}),
        h('ol', {class: 'tr-ol'},
          h('li', null, 'Открой ', h('a', {href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener'}, 'создание ключа на GitHub'), '.'),
          h('li', {text: 'Название любое, например «Турнир». Срок: на год.'}),
          h('li', {text: 'Repository access: Only select repositories, выбери coc.'}),
          h('li', {text: 'Permissions: Contents, Read and write. Больше ничего не нужно.'}),
          h('li', {text: 'Нажми Generate token, скопируй ключ и вставь сюда.'})),
        inp, out,
        h('div', {class: 'tr-row'}, btn('Подключить', async () => {
          const v = inp.value.trim();
          if (!v) { out.textContent = 'Вставь ключ.'; return; }
          out.textContent = 'Проверяю ключ…';
          lsSet(TOKEN_KEY, v);
          try {
            const r = await gh('');
            if (!r.ok) throw httpErr(r.status, 'read');
            out.textContent = 'Ключ работает.';
            lsSet(SHOW_KEY, null, 'sessionStorage');
            close();
            maybeFetch(true);
            toast('Режим организатора включён на этом устройстве.', 'ok');
          } catch (e) { lsSet(TOKEN_KEY, null); out.textContent = 'Не подошёл: ' + e.message; }
        }, 'primary')));
      setTimeout(() => inp.focus(), 50);
    });
  }
  function createTour(month) {
    const id = 't' + Date.now().toString(36);
    return commit('новый турнир', (d) => {
      if (d.tournaments.some((t) => t.month === month && t.stage !== 'done')) return false;
      const nIn = d.tournaments.filter((x) => x.month === month).length;
      d.tournaments.push({id, month, title: (nIn ? 'Турнир №' + (nIn + 1) : 'Турнир') + ', ' + api.monthName(month).toLowerCase(), created_at: nowIso(), stage: 'setup', players: [], entrants: [], groups: [],
        matches: [], dq: [], log: [], exclude: [], extras: {}, deadlines: {}, format: null, formatPick: null, layout: null, playoff: null});
      return true;
    });
  }
  function resetSetupAfter(x, what) {  // поменялись участники или формат: всё, что от них зависит, заново
    if (what === 'players') { x.format = x.format || null; if (isTeam(x)) x.extras.teams = null; }
    if (what === 'format') x.extras = {};
    x.layout = null; x.entrants = []; x.groups = []; x.matches = []; x.playoff = null;
  }
  function formatDialog(t) {
    const pool = FORMATS.filter((f) => !t.exclude.includes(f.id));
    dialog('Колесо форматов', (body, close, d) => {
      const w = wheelIn(body, pool.map((f) => f.name), d);
      const res = resultBox('Нажми «Крутить»: колесо выберет формат турнира из ' + pool.length + '.');
      let picked = null;
      const spinB = btn('Крутить', async () => {
        spinB.disabled = true; acceptB.hidden = true; res.replaceChildren();
        const k = rnd(pool.length);
        await w.spin(k);
        picked = pool[k];
        showResult(res, 'Выпало', picked.name, picked.text);
        spinB.disabled = false; spinB.textContent = 'Крутить ещё раз'; spinB.classList.remove('primary'); acceptB.hidden = false;
      }, 'primary');
      const acceptB = btn('Принять формат', async () => {
        acceptB.disabled = true;
        const ok = await commit('формат ' + picked.name, (dd) => {
          const x = findT(dd, t.id);
          if (!x || x.stage !== 'setup') return false;
          x.format = picked.id; x.formatPick = null; resetSetupAfter(x, 'format');
          logTo(x, 'Колесо форматов: ' + picked.name);
          return true;
        });
        if (ok) close(); else acceptB.disabled = false;
      }, 'primary', {hidden: true});
      w.side.append(res, h('div', {class: 'tr-row'}, acceptB, spinB, soundBtn()));
    }, {wide: true});
  }
  function excludeDialog(t) {
    dialog('Какие форматы на колесе', (body, close) => {
      const boxes = FORMATS.map((f) => { const c = h('input', {type: 'checkbox'}); c.checked = !t.exclude.includes(f.id); return [f, c]; });
      body.append(h('p', {class: 'tr-small', text: 'Сними галочку, если формат не нужен в этот раз (например, уже был в прошлом месяце).'}),
        h('div', {class: 'tr-checks'}, boxes.map(([f, c]) => h('label', {class: 'tr-check'}, c, ' ' + f.name))),
        h('div', {class: 'tr-row'}, btn('Сохранить', async () => {
          const ex = boxes.filter(([, c]) => !c.checked).map(([f]) => f.id);
          if (ex.length >= FORMATS.length) { toast('На колесе должен остаться хотя бы один формат.', 'err'); return; }
          if (await commit('форматы на колесе', (dd) => { const x = findT(dd, t.id); if (!x) return false; x.exclude = ex; return true; })) close();
        }, 'primary')));
    });
  }
  function anyDialog(t) {
    dialog('Any Choice: какой формат выбрали игроки', (body, close) => {
      const sel = h('select', {class: 'tr-in'}, FORMATS.filter((f) => f.id !== 'any').map((f) => h('option', {value: f.id, text: f.name})));
      if (t.formatPick) sel.value = t.formatPick;
      body.append(sel, h('div', {class: 'tr-row'}, btn('Сохранить', async () => {
        const f = fmt(sel.value);
        if (await commit('Any Choice: ' + f.name, (dd) => { const x = findT(dd, t.id); if (!x || x.stage !== 'setup') return false; x.formatPick = f.id; resetSetupAfter(x, 'format'); logTo(x, 'Any Choice: игроки выбрали ' + f.name); return true; })) close();
      }, 'primary')));
    });
  }
  function equipDialog(t) {
    const all = equipFlat();
    let locked = (t.extras.locked || []).slice();
    dialog('Limited Equipment: блокировка снаряжения', (body, close, d) => {
      const cnt = h('input', {type: 'number', min: 1, max: 20, value: t.extras.lockCount || Math.max(3, locked.length), class: 'tr-in tr-num', 'aria-label': 'Сколько заблокировать'});
      const pool = () => all.filter((x) => !locked.includes(x.name));
      const chips = h('div', {class: 'tr-chips'});
      const res = resultBox();
      const paint = () => {
        chips.replaceChildren(...(locked.length ? locked.map((n) => chip(n + ', ' + heroOf(n), 'bad')) : [h('span', {class: 'mut', text: 'пока ничего не заблокировано'})]));
        const full = locked.length >= Number(cnt.value || 1);
        spinB.disabled = full || !pool().length; doneB.disabled = !locked.length;
      };
      const w = wheelIn(body, pool().map((x) => x.name), d);
      w.side.append(h('div', {class: 'tr-row'}, h('label', {class: 'tr-lbl'}, 'Сколько заблокировать ', cnt)));
      const spinB = btn('Крутить', async () => {
        spinB.disabled = true;
        const p = pool(), k = rnd(p.length);
        await w.spin(k);
        locked.push(p[k].name);
        showResult(res, 'Заблокировано', p[k].name, heroOf(p[k].name));
        await wait(900);
        w.set(pool().map((x) => x.name));
        paint();
      }, 'primary');
      const fastB = btn('Быстро', () => { const n = Math.max(0, Number(cnt.value || 1) - locked.length); shuffle(pool()).slice(0, n).forEach((x) => locked.push(x.name)); w.set(pool().map((x) => x.name)); paint(); });
      const clearB = btn('Сбросить', () => { locked = []; w.set(pool().map((x) => x.name)); res.replaceChildren(); paint(); });
      const doneB = btn('Готово', async () => {
        if (await commit('блокировка снаряжения', (dd) => { const x = findT(dd, t.id); if (!x || x.stage !== 'setup') return false; x.extras.locked = locked.slice(); x.extras.lockCount = Number(cnt.value || locked.length); logTo(x, 'Заблокировано снаряжение: ' + locked.join(', ')); return true; })) close();
      }, 'primary');
      cnt.addEventListener('input', paint);
      w.side.append(res, h('div', {class: 'tr-row'}, spinB, fastB, doneB, clearB, soundBtn()), chips);
      paint();
    }, {wide: true});
  }
  function troopDialog(t) {
    const pool = lists().meta;
    dialog('Mono-Troop: юнит турнира', (body, close, d) => {
      const w = wheelIn(body, pool, d);
      const res = resultBox();
      let picked = t.extras.troop || null;
      const sel = h('select', {class: 'tr-in'}, h('option', {value: '', text: 'или выбери сам…'}), lists().troops.map((n) => h('option', {value: n, text: n})));
      const acceptB = btn('Принять', async () => {
        if (!picked) return;
        if (await commit('юнит ' + picked, (dd) => { const x = findT(dd, t.id); if (!x || x.stage !== 'setup') return false; x.extras.troop = picked; logTo(x, 'Юнит турнира: ' + picked); return true; })) close();
      }, 'primary', {disabled: !picked});
      sel.addEventListener('change', () => { if (sel.value) { picked = sel.value; showResult(res, 'Выбрано', picked); acceptB.disabled = false; } });
      const spinB = btn('Крутить', async () => {
        spinB.disabled = true; acceptB.disabled = true;
        const k = rnd(pool.length);
        await w.spin(k);
        picked = pool[k];
        showResult(res, 'Выпало', picked);
        spinB.disabled = false; spinB.textContent = 'Крутить ещё раз'; acceptB.disabled = false;
      }, 'primary');
      w.side.append(res, h('div', {class: 'tr-row'}, spinB, acceptB, soundBtn()), sel);
    }, {wide: true});
  }
  // ---------- жеребьёвка одним нажатием
  // Сайт сразу честно разыгрывает всё (crypto.getRandomValues), сохраняет и показывает шоу «кто против кого».
  // Колёса фортуны остались только для формата и его дополнений (снаряжение, юнит).
  const idsKey = (list) => list.map((e) => e.id || e).join('|');
  function drawTeamsNow(t) {
    const ids = shuffle(t.players.map((p) => p.id)), teams = [];
    for (let i = 0; i + 1 < ids.length; i += 2) teams.push([ids[i], ids[i + 1]]);
    return teams;
  }
  function drawGroupsNow(t) {
    const L = t.layout, ents = buildEntrants(t);
    const groups = L.sizes.map((k, i) => ({id: LETTERS[i], ids: []}));
    const order = [];  // как на жеребьёвке Лиги чемпионов: A1, B1, C1, потом A2, B2…
    for (let r = 0; r < Math.max(...L.sizes); r++) L.sizes.forEach((k, gi) => { if (r < k) order.push(gi); });
    shuffle(ents).forEach((e, k) => groups[order[k]].ids.push(e.id));
    return {ents, groups};
  }
  function drawPlayoffNow(t) {
    const ko = t.layout.kind === 'ko';
    const tt = ko ? Object.assign({}, t, {entrants: buildEntrants(t)}) : t;
    const plan = poPlan(tt), size = plan.size, pos = seedPositions(size);
    const slots = Array(size).fill(''), byeAt = [];
    for (let seed = 1; seed <= plan.byes; seed++) { const i = pos.indexOf(seed); slots[i ^ 1] = 'BYE'; byeAt.push(i); }
    // кто пропускает первый раунд: без групп решает случай, после групп лучшие по месту, при полном равенстве на границе случай
    let byeIds = ko ? shuffle(plan.ids).slice(0, plan.byes) : plan.byeIds.concat(plan.tie ? shuffle(plan.tie.ids).slice(0, plan.tie.count) : []);
    if (!ko && plan.q) {  // порядок посева среди полностью равных решает случай, а не алфавит
      const qi = Object.fromEntries(plan.q.map((x) => [x.id, x])), out = [];
      let blk = [];
      byeIds.forEach((id, k) => { const a = qi[id], b = qi[byeIds[k - 1]]; if (blk.length && !(a && b && a.place === b.place && sameAvg(a, b))) { out.push(...shuffle(blk)); blk = []; } blk.push(id); });
      byeIds = out.concat(shuffle(blk));
    }
    placeByes(slots, byeAt, byeIds, plan.grp);
    let pool = plan.ids.filter((id) => !byeIds.includes(id));
    for (let i = slots.indexOf(''); i >= 0; i = slots.indexOf('')) {  // остальные по одному, только подходящие: из одной группы в первом раунде не встречаются
      const c = allowedFor(slots, i, pool, plan.grp), pick = c[rnd(c.length)];
      slots[i] = pick;
      pool = pool.filter((x) => x !== pick);
    }
    return {size, slots, plan, ents: tt.entrants};
  }
  function teamsDraw(t) {
    const players = t.players.slice();
    if (players.length % 2 || players.length < 4) { toast('Для Team Work нужно чётное число участников, хотя бы 4. Сейчас ' + players.length + '.', 'err'); return; }
    const teams = drawTeamsNow(t), key = idsKey(players);
    const save = () => commit('команды Team Work', (dd) => {
      const x = findT(dd, t.id);
      if (!x || x.stage !== 'setup' || idsKey(x.players) !== key) return false;
      x.extras.teams = teams; x.layout = null; x.entrants = []; x.groups = []; x.matches = [];
      logTo(x, 'Команды: ' + teams.map((tm) => tm.map((pid) => pname(x, pid)).join(' + ')).join('; '));
      return true;
    });
    drawShow({mode: 'teams', title: 'Команды 2 на 2', sub: players.length + ' ' + plural(players.length, 'игрок', 'игрока', 'игроков') + ', ' + teams.length + ' ' + plural(teams.length, 'команда', 'команды', 'команд'),
      pool: players.map((p) => p.name), pairs: teams.map((tm, i) => ({n: i + 1, a: pname(t, tm[0]), b: pname(t, tm[1])})), save, finish: 'Дальше: схема турнира'});
  }
  function groupsDraw(t) {
    const res = drawGroupsNow(t), key = idsKey(res.ents), lay = t.layout.sizes.join();
    const save = () => commit('жеребьёвка групп', (dd) => {
      const x = findT(dd, t.id);
      if (!x || x.stage !== 'setup' || !x.layout || x.layout.sizes.join() !== lay || idsKey(buildEntrants(x)) !== key) return false;
      x.entrants = res.ents; x.groups = res.groups;
      x.matches = makeGroupMatches(x); x.stage = 'groups'; x.started_at = nowIso();
      logTo(x, 'Жеребьёвка групп: ' + x.groups.map((g) => g.id + ': ' + g.ids.map((id) => nameOf(x, id)).join(', ')).join('; '));
      return true;
    });
    drawShow(groupsShowCfg(Object.assign({}, t, {entrants: res.ents, groups: res.groups}), {save, finish: 'К группам', view: 'groups'}));
  }
  function playoffDraw(t) {
    const ko = t.layout.kind === 'ko', res = drawPlayoffNow(t), key = idsKey(res.plan.ids);
    const save = () => commit(ko ? 'жеребьёвка сетки' : 'жеребьёвка плей-офф', (dd) => {
      const x = findT(dd, t.id);
      if (!x || (ko ? x.stage !== 'setup' : (x.stage !== 'groups' || !groupsComplete(x)))) return false;
      if (ko) { x.entrants = buildEntrants(x); x.groups = []; x.matches = []; x.started_at = nowIso(); }
      if (idsKey(poPlan(x).ids) !== key) return false;
      x.playoff = {size: res.size, slots: res.slots.slice(), drawn_at: nowIso()};
      x.stage = 'playoff';
      logTo(x, 'Жеребьёвка плей-офф: ' + pairsText(x, res.slots));
      finalize(x);
      return true;
    });
    drawShow(playoffShowCfg(Object.assign({}, t, {entrants: res.ents, playoff: {size: res.size, slots: res.slots}}), {save, finish: 'К сетке', view: 'bracket'}));
  }
  function pairsText(x, slots) {
    const pr = [];
    for (let i = 0; i < slots.length; i += 2) pr.push(slots[i] === 'BYE' ? nameOf(x, slots[i + 1]) + ' (пропуск)' : slots[i + 1] === 'BYE' ? nameOf(x, slots[i]) + ' (пропуск)' : nameOf(x, slots[i]) + ' против ' + nameOf(x, slots[i + 1]));
    return pr.join('; ');
  }
  function playoffShowCfg(t, more) {
    const size = t.playoff.size, sl = t.playoff.slots, grp = {};
    t.groups.forEach((g) => g.ids.forEach((id) => { grp[id] = g.id; }));
    const pairs = [];
    for (let i = 0; i < size; i += 2) {
      const a = sl[i], b = sl[i + 1], bye = a === 'BYE' || b === 'BYE', who = a === 'BYE' ? b : a;
      if (a === 'BYE' && b === 'BYE') continue;
      pairs.push(bye ? {n: i / 2 + 1, a: nameOf(t, who), ga: grp[who], bye: true} : {n: i / 2 + 1, a: nameOf(t, a), b: nameOf(t, b), ga: grp[a], gb: grp[b]});
    }
    const n = t.entrants.filter((e) => sl.includes(e.id)).length;
    return Object.assign({mode: 'pairs', title: t.layout.kind === 'ko' ? 'Жеребьёвка сетки' : 'Жеребьёвка плей-офф',
      sub: roundName(size, 1) + ', ' + n + ' ' + (isTeam(t) ? plural(n, 'команда', 'команды', 'команд') : plural(n, 'участник', 'участника', 'участников')),
      round: roundName(size, 1), size, pool: t.entrants.filter((e) => sl.includes(e.id)).map((e) => e.name), pairs}, more || {});
  }
  function groupsShowCfg(t, more) {
    const groups = t.groups.map((g, gi) => ({id: g.id, gi, names: g.ids.map((id) => nameOf(t, id))}));
    const steps = [];
    for (let r = 0; r < Math.max(...groups.map((g) => g.names.length)); r++) groups.forEach((g) => { if (r < g.names.length) steps.push({gi: g.gi, k: r, name: g.names[r]}); });
    const tour1 = t.groups.map((g) => {
      const pairs = rr(g.ids)[0] || [], busy = pairs.flat();
      return {id: g.id, gi: t.groups.indexOf(g), pairs: pairs.map(([a, b]) => [nameOf(t, a), nameOf(t, b)]), rest: g.ids.filter((id) => !busy.includes(id)).map((id) => nameOf(t, id))};
    });
    const n = t.entrants.length;
    return Object.assign({mode: 'groups', title: 'Жеребьёвка групп', sub: n + ' ' + (isTeam(t) ? plural(n, 'команда', 'команды', 'команд') : plural(n, 'участник', 'участника', 'участников')) + ', ' + groups.length + ' ' + plural(groups.length, 'группа', 'группы', 'групп'),
      pool: t.entrants.map((e) => e.name), groups, steps, tour1}, more || {});
  }
  function replayButtons(t) {  // посмотреть жеребьёвку ещё раз (зрителям тоже): ничего не сохраняет
    const out = [];
    if (t.groups.length) out.push(btn('Жеребьёвка групп', () => drawShow(groupsShowCfg(t, {replay: true})), 'sm'));
    if (t.playoff) out.push(btn(t.layout.kind === 'ko' ? 'Жеребьёвка сетки' : 'Жеребьёвка плей-офф', () => drawShow(playoffShowCfg(t, {replay: true})), 'sm'));
    return out.length && live() ? h('div', {class: 'tr-replay no-print'}, h('span', {class: 'tr-small', text: 'Показать ещё раз:'}), out) : null;
  }

  // ---------- шоу жеребьёвки: экран как в телеэфире. Результат уже разыгран, шоу только раскрывает его по одной паре
  function drawShow(cfg) {
    const reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    let skip = reduce, closed = false;
    const waiters = new Set(), anims = new Set();
    const pause = (ms) => skip || closed ? Promise.resolve() : new Promise((r) => { const id = setTimeout(() => { waiters.delete(f); r(); }, ms); const f = () => { clearTimeout(id); r(); }; waiters.add(f); });
    const anim = (el, kf, o) => {
      if (skip || closed || !el.animate) return Promise.resolve();
      const a = el.animate(kf, Object.assign({fill: 'both', easing: 'cubic-bezier(.2,.9,.2,1)'}, o));
      anims.add(a);
      return a.finished.catch(() => {}).then(() => anims.delete(a));
    };
    const liveEl = h('div', {class: 'sr', 'aria-live': 'polite'});
    const skipB = btn('Пропустить', () => fastForward(), 'tr-show-skip');
    const closeX = h('button', {class: 'tr-show-x', type: 'button', 'aria-label': 'Закрыть', hidden: true, onclick: () => close()}, '×');
    const stage = h('div', {class: 'tr-show-stage'});
    const board = h('div', {class: 'tr-show-board tr-show-board-' + cfg.mode});
    const foot = h('div', {class: 'tr-show-foot'});
    const flash = h('div', {class: 'tr-show-flash', 'aria-hidden': 'true'});
    const nSteps = cfg.mode === 'groups' ? cfg.steps.length : cfg.pairs.length;
    const prog = nSteps <= 40 ? h('div', {class: 'tr-show-prog', 'aria-hidden': 'true'}, Array.from({length: nSteps}, () => h('i'))) : null;
    const wideBr = cfg.mode === 'pairs' && cfg.size >= 4 && !!(window.matchMedia && matchMedia('(min-width: 980px)').matches);
    const ov = h('div', {class: 'tr-show tr-show-' + cfg.mode + (wideBr ? ' tr-show-wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': cfg.title},
      flash, h('div', {class: 'tr-show-top'}, h('div', {class: 'tr-show-t'}, h('span', {class: 'tr-show-kick' + (cfg.replay ? '' : ' tr-show-live'), text: cfg.replay ? 'Повтор' : 'Прямой эфир'}), h('h2', {text: cfg.title}), h('p', {text: cfg.sub})), prog, h('div', {class: 'tr-show-tools'}, skipB, closeX)),
      stage, board, foot, liveEl);
    const step = (k) => { if (prog && prog.children[k]) prog.children[k].classList.add('on'); };
    if (wideBr) board.className = 'tr-show-board tr-show-board-br';
    function fastForward() { skip = true; ov.classList.add('ff'); waiters.forEach((f) => f()); waiters.clear(); anims.forEach((a) => { try { a.finish(); } catch (e) {} }); }
    function close() {
      if (closed) return;
      closed = true; fastForward();
      document.removeEventListener('keydown', onKey, true);
      ov.remove();
      document.documentElement.classList.remove('tr-noscroll');
      if (cfg.view && cfg.saved) setView(cfg.view);
    }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); if (skipB.hidden) close(); else fastForward(); } }
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(ov);
    document.documentElement.classList.add('tr-noscroll');
    skipB.focus();
    const say = (text) => { liveEl.textContent = text; };
    const fit = (el, min) => {  // ник целиком: уменьшаем шрифт, пока не влезет (не меньше min)
      el.style.fontSize = '';
      let fs = parseFloat(getComputedStyle(el).fontSize) || 40;
      while (el.scrollWidth > el.clientWidth + 1 && fs > min) { fs -= 2; el.style.fontSize = fs + 'px'; }
    };
    const gcol = (gi) => 'var(--tr-g' + (gi % 6 + 1) + ')';
    const gColor = (id) => id ? gcol(LETTERS.indexOf(id)) : null;
    const flick = async (el, n) => {  // «барабан»: перебор имён перед тем, как выпадет настоящее
      const pool = cfg.pool || [];
      for (let i = 0; i < n && !skip && !closed && pool.length > 1; i++) { el.textContent = pool[rnd(pool.length)]; await pause(55 + i * 6); }
    };
    // табло снизу: пары или группы, заполняется по ходу шоу
    let boardItems = [];
    if (cfg.mode === 'groups') {
      boardItems = cfg.groups.map((g) => {
        const slots = g.names.map((_, k) => h('li', {class: 'tr-show-slot'}, h('span', {class: 'tr-show-sn', text: g.id + (k + 1)}), h('bdi', {text: ''})));
        const t1 = h('div', {class: 'tr-show-t1'});
        board.append(h('div', {class: 'tr-show-grp', style: '--g:' + gcol(g.gi)}, h('div', {class: 'tr-show-gh'}, h('span', {class: 'tr-gb', text: g.id}), h('b', {text: 'Группа ' + g.id})), h('ul', null, slots), t1));
        return {slots, t1};
      });
    } else if (wideBr) {
      const size = cfg.size, R = Math.round(Math.log2(size));
      const br = h('div', {class: 'tr-br tr-show-br' + (size >= 32 ? ' tr-s32' : size >= 16 ? ' tr-s16' : ''), style: '--cols:' + R});
      for (let r = 1; r <= R; r++) br.append(h('div', {class: 'tr-br-h', style: 'grid-column:' + r}, h('b', {text: roundName(size, r)})));
      br.append(h('div', {class: 'tr-br-h', style: 'grid-column:' + (R + 1)}, h('b', {text: 'Чемпион'})));
      const cards = {};
      for (let r = 1; r <= R; r++) {
        const n = size / Math.pow(2, r), span = Math.pow(2, r - 1);
        for (let i = 0; i < n; i++) {
          const rows = [h('div', {class: 'tr-bc-p tr-noseed'}, h('bdi', {text: ''})), h('div', {class: 'tr-bc-p tr-noseed'}, h('bdi', {text: ''}))];
          const card = h('div', {class: 'tr-bc tr-show-bc'}, rows);
          cards[r + '-' + i] = {card, rows};
          br.append(h('div', {class: ['tr-br-s', 'tr-out', r < R ? (i % 2 ? 'tr-bot' : 'tr-top') : 'tr-end', r > 1 ? 'tr-join' : ''].join(' '), style: 'grid-column:' + r + ';grid-row:' + (2 + i * span) + ' / span ' + span}, card));
        }
      }
      const cup = h('div', {class: 'tr-cup'}, svgEl(ICON.cup), h('b', {text: 'Кубок'}));
      br.append(h('div', {class: 'tr-br-s', style: 'grid-column:' + (R + 1) + ';grid-row:2 / span ' + (size / 2)}, cup));
      board.append(br);
      boardItems = cfg.pairs.map((p) => {
        const c = cards['1-' + (p.n - 1)];
        return {bracket: true, c, up: cards['2-' + ((p.n - 1) >> 1)], side: (p.n - 1) % 2, br, cup};
      });
    } else {
      boardItems = cfg.pairs.map((p) => {
        const el = h('div', {class: 'tr-show-pair' + (p.bye ? ' tr-show-bye' : '')},
          h('span', {class: 'tr-show-pn', text: cfg.mode === 'teams' ? p.n : p.n}),
          h('bdi', {class: 'tr-show-pa', text: ''}), h('span', {class: 'tr-show-px', text: cfg.mode === 'teams' ? '+' : p.bye ? '' : 'vs'}), h('bdi', {class: 'tr-show-pb', text: ''}));
        board.append(el);
        return el;
      });
    }
    const fillPair = (i) => {
      const p = cfg.pairs[i], it = boardItems[i];
      step(i);
      if (it && it.bracket) {
        it.c.rows[0].querySelector('bdi').textContent = p.a;
        it.c.rows[1].querySelector('bdi').textContent = p.bye ? 'без боя' : p.b;
        it.c.card.classList.add('on');
        if (p.bye) { it.c.card.classList.add('tr-show-free'); if (it.up) { it.up.rows[it.side].querySelector('bdi').textContent = p.a; it.up.card.classList.add('on'); } }
        return it.c.card;
      }
      it.querySelector('.tr-show-pa').textContent = p.a;
      it.querySelector('.tr-show-pb').textContent = p.bye ? 'сразу во 2-й раунд' : p.b;
      it.classList.add('on');
      return it;
    };
    async function vsCard(p, i, total) {
      const plateA = h('div', {class: 'tr-vs-plate tr-vs-a', style: p.ga ? '--g:' + gColor(p.ga) : null}, h('bdi', {class: 'tr-vs-n', text: ''}), p.ga ? h('span', {class: 'tr-vs-g', text: 'группа ' + p.ga}) : null);
      const plateB = h('div', {class: 'tr-vs-plate tr-vs-b' + (p.bye ? ' tr-vs-free' : ''), style: p.gb ? '--g:' + gColor(p.gb) : null}, h('bdi', {class: 'tr-vs-n', text: ''}), p.gb ? h('span', {class: 'tr-vs-g', text: 'группа ' + p.gb}) : null);
      const mid = h('div', {class: 'tr-vs-x' + (p.bye ? ' tr-vs-pass' : '')}, h('span', {text: cfg.mode === 'teams' ? '+' : p.bye ? 'Проход' : 'VS'}));
      const label = h('div', {class: 'tr-vs-k', text: (cfg.mode === 'teams' ? 'Команда ' : 'Пара ') + p.n + ' из ' + total});
      const card = h('div', {class: 'tr-vs'}, label, h('div', {class: 'tr-vs-row'}, plateA, mid, plateB));
      const nA = plateA.querySelector('.tr-vs-n'), nB = plateB.querySelector('.tr-vs-n');
      const pool = cfg.pool || [];
      mid.style.opacity = '0';
      plateA.classList.add('spin'); if (!p.bye) plateB.classList.add('spin');
      if (!skip && pool.length > 1) { nA.textContent = pool[rnd(pool.length)]; if (!p.bye) nB.textContent = pool[rnd(pool.length)]; }
      stage.replaceChildren(card);
      anim(card, [{opacity: 0, transform: 'translateY(14px)'}, {opacity: 1, transform: 'none'}], {duration: 200});
      await Promise.all([flick(nA, 8), p.bye ? null : flick(nB, 9)]);
      nA.style.fontSize = ''; nA.textContent = p.a; plateA.classList.remove('spin'); plateA.classList.add('in'); fit(nA, 18);
      await anim(plateA, [{transform: 'translateX(-40px) scale(1.04)', filter: 'blur(6px)', opacity: .3}, {transform: 'none', filter: 'blur(0)', opacity: 1}], {duration: 260});
      nB.style.fontSize = ''; nB.textContent = p.bye ? 'сразу во 2-й раунд' : p.b; plateB.classList.remove('spin'); plateB.classList.add('in'); fit(nB, 18);
      await anim(plateB, [{transform: 'translateX(40px) scale(1.04)', filter: 'blur(6px)', opacity: .3}, {transform: 'none', filter: 'blur(0)', opacity: 1}], {duration: 260});
      mid.style.opacity = '';
      anim(flash, [{opacity: p.bye ? .16 : .3}, {opacity: 0}], {duration: 420, easing: 'ease-out'});
      await anim(mid, [{transform: 'scale(2.6)', opacity: 0}, {transform: 'scale(.92)', opacity: 1, offset: .75}, {transform: 'scale(1)', opacity: 1}], {duration: 260});
      say((cfg.mode === 'teams' ? 'Команда ' : 'Пара ') + p.n + ': ' + p.a + (p.bye ? ', сразу во второй раунд' : (cfg.mode === 'teams' ? ' и ' : ' против ') + p.b));
      const el = fillPair(i);
      if (el.scrollIntoView && !skip) el.scrollIntoView({block: 'nearest', behavior: 'smooth'});
    }
    async function groupStep(s) {
      const g = cfg.groups.find((x) => x.gi === s.gi);
      const nm = h('bdi', {class: 'tr-gd-n', text: ''});
      const to = h('div', {class: 'tr-gd-to', style: '--g:' + gcol(s.gi)}, h('span', {text: 'в группу'}), h('span', {class: 'tr-gb tr-gb-lg', text: g.id}));
      const card = h('div', {class: 'tr-gd', style: '--g:' + gcol(s.gi)}, nm, to);
      stage.replaceChildren(card);
      to.style.opacity = '0';
      card.classList.add('spin');
      await flick(nm, 6);
      nm.textContent = s.name; card.classList.remove('spin'); fit(nm, 22);
      await anim(nm, [{transform: 'scale(1.12)', filter: 'blur(5px)', opacity: .4}, {transform: 'none', filter: 'blur(0)', opacity: 1}], {duration: 220});
      to.style.opacity = '';
      await anim(to, [{transform: 'translateY(10px)', opacity: 0}, {transform: 'none', opacity: 1}], {duration: 180});
      say(s.name + ', группа ' + g.id);
      step(cfg.steps.indexOf(s));
      const slot = boardItems[s.gi].slots[s.k];
      slot.querySelector('bdi').textContent = s.name;
      slot.classList.add('on');
      if (slot.scrollIntoView && !skip) slot.scrollIntoView({block: 'nearest', behavior: 'smooth'});
    }
    const restLine = (g) => g.rest && g.rest.length ? h('div', {class: 'tr-show-t1r'}, 'Отдыхает: ', g.rest.map((nm, i) => [i ? ', ' : '', h('bdi', {text: nm})])) : null;
    function fillAll() {
      if (cfg.mode === 'groups') {
        cfg.steps.forEach((s, k) => { const sl = boardItems[s.gi].slots[s.k]; sl.querySelector('bdi').textContent = s.name; sl.classList.add('on'); step(k); });
        cfg.tour1.forEach((g) => { boardItems[g.gi].t1.replaceChildren(h('span', {class: 'tr-show-t1k', text: '1-й тур'}), ...g.pairs.map(([a, b]) => h('div', {class: 'tr-show-t1p'}, h('bdi', {text: a}), h('i', {text: 'vs'}), h('bdi', {text: b}))), ...[restLine(g)].filter(Boolean)); });
      } else cfg.pairs.forEach((p, i) => fillPair(i));
    }
    function finale(ok, msg) {
      skipB.hidden = true; closeX.hidden = false;
      fillAll();
      if (ok && wideBr) board.querySelector('.tr-show-br').classList.add('lit');
      const title = !ok ? 'Не сохранилось' : cfg.replay ? 'Вот так прошла жеребьёвка' : cfg.mode === 'teams' ? 'Команды готовы' : 'Жеребьёвка готова';
      const end = h('div', {class: 'tr-show-end' + (ok ? '' : ' bad')}, h('h3', {text: title}), msg ? h('p', {text: msg}) : null);
      stage.replaceChildren(end);
      const acts = [];
      if (!ok) {
        acts.push(btn('Повторить сохранение', async (e) => { e.currentTarget.disabled = true; stage.replaceChildren(h('div', {class: 'tr-show-end'}, h('h3', {text: 'Сохраняю…'}))); const r = await cfg.save(); cfg.saved = r; finale(r, r ? '' : LAST_FAIL); }, 'primary'));
        acts.push(btn('Закрыть', () => close()));
      } else acts.push(btn(cfg.replay ? 'Закрыть' : cfg.finish || 'Готово', () => close(), 'primary'));
      end.append(h('div', {class: 'tr-row'}, acts));
      const b = end.querySelector('button');
      if (b) b.focus();
      if (ok && !cfg.replay) say(title);
    }
    (async () => {
      // заставка: название и бегущая строка с участниками, пока жеребьёвка сохраняется
      const names = (cfg.pool || []).slice(0, 64);
      const tick = h('div', {class: 'tr-show-tick', 'aria-hidden': 'true'}, h('div', {class: 'tr-show-tick-in'}, names.concat(names).map((nm) => h('bdi', {text: nm}))));
      const intro = h('div', {class: 'tr-show-intro'}, h('div', {class: 'tr-show-big', text: cfg.mode === 'teams' ? 'Команды' : cfg.mode === 'groups' ? 'Группы' : (cfg.round || 'Плей-офф')}), tick);
      stage.replaceChildren(intro);
      const saving = cfg.save ? cfg.save() : Promise.resolve(true);
      await anim(intro.firstChild, [{transform: 'scale(1.5)', opacity: 0, letterSpacing: '.3em'}, {transform: 'none', opacity: 1, letterSpacing: '.02em'}], {duration: 650});
      await pause(900);
      const ok = await saving;
      cfg.saved = ok;
      if (closed) return;
      if (!ok) { skip = true; finale(false, LAST_FAIL || 'Проверь интернет и попробуй ещё раз.'); return; }
      if (cfg.mode === 'groups') {
        const per = Math.max(0, Math.min(260, 6000 / cfg.steps.length - 520));
        for (const s of cfg.steps) { if (skip || closed) break; await groupStep(s); await pause(per); }
        if (!skip && !closed) {
          stage.replaceChildren(h('div', {class: 'tr-show-end'}, h('h3', {text: 'Первый тур'}), h('p', {text: 'В группе каждый сыграет с каждым. Начинают эти пары:'})));
          for (const g of cfg.tour1) {
            if (skip || closed) break;
            const t1 = boardItems[g.gi].t1;
            t1.replaceChildren(h('span', {class: 'tr-show-t1k', text: '1-й тур'}));
            for (const [a, b] of g.pairs) { const row = h('div', {class: 'tr-show-t1p'}, h('bdi', {text: a}), h('i', {text: 'vs'}), h('bdi', {text: b})); t1.append(row); await anim(row, [{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}], {duration: 220}); }
            const rl = restLine(g); if (rl) t1.append(rl);
            await pause(250);
          }
        }
      } else {
        const total = cfg.pairs.length, hold = Math.max(250, Math.min(700, 9000 / total - 900));
        for (let i = 0; i < total; i++) { if (skip || closed) break; await vsCard(cfg.pairs[i], i, total); await pause(hold); }
      }
      if (closed) return;
      await pause(300);
      finale(true, cfg.mode === 'groups' ? 'Группы сохранены, турнир начался.' : cfg.mode === 'teams' ? '' : cfg.replay ? '' : 'Сетка сохранена.');
    })().catch((e) => { console.error(e); finale(!!cfg.saved, e.message); });
  }
  function editableMatch(t, m) {
    if (!org()) return false;
    if (m.st === 'g' || m.st === 'tb') return t.stage === 'groups';
    if (m.st === 'po') {
      if (!m.a || !m.b || m.a === 'BYE' || m.b === 'BYE') return false;
      if ((isDq(t, m.a) || isDq(t, m.b)) && !mWinner(m)) return false;  // бой с выбывшим засчитан технически
      if (m.rnd >= poRounds(t)) return true;
      const next = poMatch(t, m.rnd + 1, m.pos >> 1);
      return !(next.games || []).length && !next.tech;
    }
    return false;
  }
  function resultDialog(t, mid) {
    const m = mid.startsWith('p') ? (() => { const [r, i] = mid.slice(1).split('-').map(Number); return poMatch(t, r, i); })() : t.matches.find((x) => x.id === mid);
    if (!m) return;
    const team = isTeam(t), f = fmt(effFormat(t));
    const na = nameOf(t, m.a), nb = nameOf(t, m.b);
    const last = (m.games || [])[(m.games || []).length - 1];
    const replay = !!(last && !gameWinner(last));
    dialog(na + ' против ' + nb, (body, close) => {
      const prev = last && gameWinner(last) && !m.tech ? last : null;  // «Изменить»: начинаем с того, что уже внесено
      let ready = false;
      const upd = () => { if (ready) showVerdict(); };
      const sideInputs = (label, members, pv) => {
        const rows = (members || [null]).map((pid, idx) => {
          const st = h('div', {class: 'tr-stars', role: 'group', 'aria-label': 'звёзды'});
          let val = null;
          const pc = h('input', {type: 'number', min: 0, max: 100, step: 1, class: 'tr-in tr-num', placeholder: '%', inputmode: 'numeric', 'aria-label': 'процент разрушения'});
          const bs = [0, 1, 2, 3].map((n) => { const b = h('button', {type: 'button', class: 'btn sm', text: n + '★', 'aria-pressed': 'false'}); b.addEventListener('click', () => {
            val = n; bs.forEach((x, k) => { x.classList.toggle('sel', k === n); x.setAttribute('aria-pressed', k === n ? 'true' : 'false'); });
            if (n === 3) pc.value = 100; else if (Number(pc.value) === 100) pc.value = '';  // 3★ бывает только при 100%
            upd();
          }); return b; });
          pc.addEventListener('input', () => { if (pc.value !== '' && Number(pc.value) === 100 && val !== 3) bs[3].click(); upd(); });
          st.append(...bs);
          const init = pv ? (members ? (pv.parts || [])[idx] : pv) : null;
          if (init && init.s !== undefined) { bs[Number(init.s)] && bs[Number(init.s)].click(); pc.value = init.p; }
          return {el: h('div', {class: 'tr-att'}, pid ? h('span', {class: 'tr-att-n', text: pname(t, pid)}) : null, st, h('label', {class: 'tr-lbl'}, pc, ' %')), get: () => ({s: val, p: pc.value === '' ? null : Number(pc.value)})};
        });
        return {el: h('div', {class: 'tr-side'}, h('div', {class: 'tr-side-n', text: label}), h('div', {class: 'tr-small', text: members ? 'атаки игроков команды на базы соперников' : 'его атака на базу соперника'}), rows.map((r) => r.el)), rows};
      };
      const ea = ent(t, m.a), eb = ent(t, m.b);
      const A = sideInputs(na, team && ea ? ea.members : null, prev && prev.a), Bs = sideInputs(nb, team && eb ? eb.members : null, prev && prev.b);
      const bans = f && f.extra === 'bans' ? {a: h('input', {class: 'tr-in', placeholder: na + ' запретил сопернику…', value: (m.bans || {}).a || ''}), b: h('input', {class: 'tr-in', placeholder: nb + ' запретил сопернику…', value: (m.bans || {}).b || ''})} : null;
      const err = h('p', {class: 'tr-err', 'aria-live': 'polite'});
      const hist = (m.games || []).map((g, i) => h('li', null, (i + 1) + '-й бой: ' + na + ' ' + fmtScore(sideNum(g.a)) + ' : ' + fmtScore(sideNum(g.b)) + ' ' + nb + (gameWinner(g) ? '' : ', ничья')));
      if (hist.length) body.append(h('div', {class: 'tr-small'}, 'Уже внесено:'), h('ul', {class: 'tr-ol'}, hist));
      if (m.tech) body.append(h('p', {class: 'tr-small', text: 'Сейчас: техническая победа ' + (m.tech === 'a' ? na : nb) + '.'}));
      put(body, h('p', {class: 'tr-small', text: replay ? 'Прошлый бой закончился вничью: внеси переигровку.' : (last && gameWinner(last) ? 'Новый результат заменит последний бой.' : 'Звёзды и процент разрушения каждого. Больше звёзд выигрывает, при равных звёздах больше %, всё равно: ничья и переигровка.')}),
        h('div', {class: 'tr-sides'}, A.el, Bs.el), bans ? h('div', {class: 'tr-bans'}, h('div', {class: 'tr-small', text: f.id === 'fox' ? 'Sly Fox: какие 3 снаряжения запретили' : 'Absolute Sly Fox: запреты (до 2 юнитов, 3 зелий и 3 снаряжения)'}), bans.a, bans.b) : null, err);
      const collect = (S) => {
        const parts = S.rows.map((r) => r.get());
        if (parts.some((x) => x.s === null || x.p === null || Number.isNaN(x.p))) return null;
        if (parts.some((x) => x.p < 0 || x.p > 100 || (x.s === 3) !== (x.p === 100) || (x.s === 2 && x.p < 50) || (x.s === 0 && x.p >= 50))) return 'bad';
        return parts.length > 1 ? {s: parts.reduce((a, x) => a + x.s, 0), p: parts.reduce((a, x) => a + x.p, 0), parts} : parts[0];
      };
      const verdict = h('p', {class: 'tr-verdict', 'aria-live': 'polite'});
      function showVerdict() {
        const a = collect(A), b = collect(Bs);
        verdict.className = 'tr-verdict';
        if (!a || !b) { verdict.textContent = ''; return; }
        if (a === 'bad' || b === 'bad') { verdict.textContent = 'Проверь цифры: 3★ только при 100%, 2★ от 50%, 0★ меньше 50%.'; verdict.classList.add('bad'); return; }
        const gw = gameWinner({a, b});
        verdict.textContent = gw ? 'Победит ' + (gw === 'a' ? na : nb) + ': ' + fmtScore(gw === 'a' ? a : b) + ' против ' + fmtScore(gw === 'a' ? b : a) + '.' : 'Ничья (' + fmtScore(a) + ' и ' + fmtScore(b) + '), будет переигровка.';
        verdict.classList.add(gw ? 'win' : 'draw');
      }
      const save = btn('Сохранить результат', async () => {
        const a = collect(A), b = collect(Bs);
        if (!a || !b) { err.textContent = 'Выбери звёзды и впиши процент у обоих.'; return; }
        if (a === 'bad' || b === 'bad') { err.textContent = 'Проверь цифры: 3★ только при 100%, 2★ от 50%, 0★ меньше 50%, процент от 0 до 100.'; return; }
        const game = {a, b, at: nowIso()}, gw = gameWinner(game);
        const text = (m.st === 'po' ? roundName(t.playoff.size, m.rnd) : m.st === 'tb' ? 'Переигровка, группа ' + m.grp : 'Группа ' + m.grp) + ': ' + na + ' ' + fmtScore(a) + ' : ' + fmtScore(b) + ' ' + nb + (gw ? '' : ', ничья, нужна переигровка');
        save.disabled = true;
        const ok = await commit('результат ' + na + ' против ' + nb, (dd) => {
          const x = findT(dd, t.id);
          if (!x) return false;
          let rec = x.matches.find((y) => y.id === m.id);
          if (!rec && m.st === 'po') { rec = {id: m.id, st: 'po', rnd: m.rnd, pos: m.pos, games: [], tech: null}; x.matches.push(rec); }
          if (!rec) return false;
          if (rec.tech) { rec.games = []; rec.tech = null; }
          const lg = rec.games[rec.games.length - 1];
          if (lg && gameWinner(lg)) rec.games[rec.games.length - 1] = game; else rec.games.push(game);
          if (bans) rec.bans = {a: bans.a.value.trim(), b: bans.b.value.trim()};
          logTo(x, text);
          if (x.stage === 'playoff' || x.stage === 'done') finalize(x);
          return true;
        });
        if (ok) close(); else save.disabled = false;
      }, 'primary');
      const tech = (side) => btn('Не пришёл: ' + (side === 'a' ? na : nb), async () => {
        const win = side === 'a' ? 'b' : 'a';
        if (!confirm('Засчитать техническое поражение ' + (side === 'a' ? na : nb) + '?')) return;
        if (await commit('тех. поражение ' + (side === 'a' ? na : nb), (dd) => {
          const x = findT(dd, t.id);
          if (!x) return false;
          let rec = x.matches.find((y) => y.id === m.id);
          if (!rec && m.st === 'po') { rec = {id: m.id, st: 'po', rnd: m.rnd, pos: m.pos, games: [], tech: null}; x.matches.push(rec); }
          if (!rec) return false;
          rec.tech = win;
          logTo(x, 'Техническое поражение: ' + (side === 'a' ? na : nb) + ' (бой против ' + (side === 'a' ? nb : na) + ')');
          if (x.stage === 'playoff' || x.stage === 'done') finalize(x);
          return true;
        })) close();
      }, 'sm');
      const clear = (m.games || []).length || m.tech ? btn('Очистить результат', async () => {
        if (!confirm('Стереть все внесённые бои этой пары?')) return;
        if (await commit('очищен бой ' + na + ' против ' + nb, (dd) => { const x = findT(dd, t.id); const rec = x && x.matches.find((y) => y.id === m.id); if (!rec) return false; rec.games = []; rec.tech = null; logTo(x, 'Очищен бой ' + na + ' против ' + nb); if (x.stage === 'playoff' || x.stage === 'done') finalize(x); return true; })) close();
      }, 'sm') : null;
      const techRow = h('div', {class: 'tr-row tr-row-sm tr-tech', hidden: true}, h('span', {class: 'tr-small', text: 'Техническое поражение тому, кто не пришёл:'}), tech('a'), tech('b'));
      body.append(verdict, h('div', {class: 'tr-row'}, save), h('div', {class: 'tr-row tr-row-sm'}, btn('Неявка…', () => { techRow.hidden = !techRow.hidden; }, 'sm'), clear), techRow);
      ready = true;
      showVerdict();
    }, {wide: true});
  }
  function stillIn(t) {  // кто ещё не выбыл: в группах все, в плей-офф только не проигравшие
    if (t.stage !== 'playoff' || !t.playoff) return t.entrants.filter((e) => !isDq(t, e.id));
    const out = new Set(), R = poRounds(t);
    t.playoff.slots.forEach((x) => { if (x && x !== 'BYE') out.add(x); });
    for (let r = 1; r <= R; r++) for (let i = 0; i < t.playoff.size / Math.pow(2, r); i++) {
      const m = poMatch(t, r, i), w = poWinner(t, r, i);
      if (w && w !== 'BYE' && m.a && m.b && m.a !== 'BYE' && m.b !== 'BYE') out.delete(w === m.a ? m.b : m.a);
    }
    return t.entrants.filter((e) => out.has(e.id) && !isDq(t, e.id));
  }
  function dqDialog(t) {
    const alive = stillIn(t);
    dialog('Участник выбывает', (body, close) => {
      const sel = h('select', {class: 'tr-in'}, alive.map((e) => h('option', {value: e.id, text: e.name})));
      const why = h('select', {class: 'tr-in'}, h('option', {value: 'w', text: 'снялся сам (не может играть)'}), h('option', {value: 'd', text: 'дисквалификация за нарушение правил'}));
      body.append(h('p', {text: 'Участник выбывает из турнира: все его несыгранные бои засчитываются соперникам технической победой, в плей-офф соперник проходит дальше.'}),
        h('div', {class: 'tr-row'}, sel, why),
        h('div', {class: 'tr-row'}, btn('Подтвердить', async () => {
          const id = sel.value, nm = nameOf(t, id), w = why.value, label = w === 'w' ? 'снялся' : 'дисквалификация';
          if (!confirm(nm + ': ' + label + '? Это видно всем.')) return;
          if (await commit(label + ' ' + nm, (dd) => {
            const x = findT(dd, t.id);
            if (!x || x.dq.includes(id)) return false;
            x.dq.push(id);
            x.dqWhy = Object.assign({}, x.dqWhy, {[id]: w});
            x.matches.forEach((m) => { if ((m.st === 'g' || m.st === 'tb') && !mWinner(m) && (m.a === id || m.b === id)) m.tech = m.a === id ? 'b' : 'a'; });
            logTo(x, (w === 'w' ? 'Снялся с турнира: ' : 'Дисквалификация: ') + nm);
            if (x.stage === 'playoff' || x.stage === 'done') finalize(x);
            return true;
          })) close();
        }, 'primary')));
    });
  }
  function listsDialog() {
    const L = lists();
    dialog('Списки для колёс', (body, close) => {
      const ta = (v, rows) => { const x = h('textarea', {class: 'tr-in tr-ta', rows: rows || 8}); x.value = v; return x; };
      const eq = ta(Object.entries(L.equip).flatMap(([hero, items]) => items.map((n) => hero + ': ' + n)).join('\n'), 12);
      const meta = ta(L.meta.join('\n')), troops = ta(L.troops.join('\n')), spells = ta(L.spells.join('\n'));
      body.append(h('p', {class: 'tr-small', text: 'Если в игре появится новое снаряжение или юнит, допиши его сюда, по одному в строке.'}),
        h('label', {class: 'tr-lbl tr-block'}, 'Снаряжение (Герой: предмет)', eq), h('label', {class: 'tr-lbl tr-block'}, 'Метовые юниты для Mono-Troop', meta),
        h('label', {class: 'tr-lbl tr-block'}, 'Все юниты (для выбора вручную)', troops), h('label', {class: 'tr-lbl tr-block'}, 'Зелья', spells),
        h('div', {class: 'tr-row'}, btn('Сохранить', async () => {
          const lines = (x) => x.value.split('\n').map((s) => s.trim()).filter(Boolean);
          const equip = {};
          lines(eq).forEach((ln) => { const i = ln.indexOf(':'); const hero = i > 0 ? ln.slice(0, i).trim() : 'Другое', item = i > 0 ? ln.slice(i + 1).trim() : ln; if (item) (equip[hero] = equip[hero] || []).push(item); });
          if (await commit('списки для колёс', (dd) => { dd.settings.equip = equip; dd.settings.meta = lines(meta); dd.settings.troops = lines(troops); dd.settings.spells = lines(spells); return true; })) close();
        }, 'primary'), btn('Вернуть как было', async () => {
          if (await commit('списки по умолчанию', (dd) => { delete dd.settings.equip; delete dd.settings.meta; delete dd.settings.troops; delete dd.settings.spells; return true; })) close();
        })));
    }, {wide: true});
  }

  // ---------- отрисовка: шапка с этапами, подвкладки (Обзор, Группы, Бои, Сетка, Правила), в PDF они идут подряд
  const svgEl = (markup) => { const d = document.createElement('span'); d.innerHTML = markup; return d.firstElementChild; };  // только свои значки ниже, не данные
  const ICON = {
    check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg>',
    star: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.6l1.9 4.1 4.5.5-3.4 3 1 4.4L8 11.4 4 13.6l1-4.4-3.4-3 4.5-.5z"/></svg>',
    cup: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M19 8h26v15c0 8.3-5.8 15-13 15s-13-6.7-13-15V8z" fill="currentColor" fill-opacity=".16"/><path d="M19 13h-8v4c0 6.4 4.3 10.7 9.6 11.3M45 13h8v4c0 6.4-4.3 10.7-9.6 11.3"/><path d="M32 38v8M25 46h14l2 9H23z"/><path d="M19 56h26"/></svg>',
  };
  const cap = (s) => String(s || '').replace(/^./, (c) => c.toUpperCase());
  const dday = (iso) => new Date(iso).toLocaleDateString('ru-RU', {day: 'numeric', month: 'long'});
  const printing = () => !!api.pdfMode() || !!api.print();
  const VIEW_KEY = 'lvk-tour-view';
  const roundShort = (size, r) => { const left = size / Math.pow(2, r - 1); return left === 2 ? 'Финал' : '1/' + (left / 2); };
  const dkeyOf = (m) => m.st === 'g' ? 'g' + m.tour : m.st === 'tb' ? 'tb' : 'p' + m.rnd;
  const winId = (t, m) => m.st === 'po' ? poWinner(t, m.rnd, m.pos) : (mWinner(m) ? m[mWinner(m)] : '');
  function mStatus(t, m) {  // done | wait | late | draw | tech | tbd | bye
    if (m.st === 'po') {
      if (m.a === 'BYE' || m.b === 'BYE') return 'bye';
      if (!m.a || !m.b) return 'tbd';
      if (!m.tech && !mWinner(m) && (isDq(t, m.a) || isDq(t, m.b))) return 'tech';
    }
    if (m.tech) return 'tech';
    if (mWinner(m)) return 'done';
    if ((m.games || []).length) return 'draw';
    const iso = t.deadlines[dkeyOf(m)];
    return iso && new Date(iso) < new Date() ? 'late' : 'wait';
  }
  const pending = (st) => st === 'wait' || st === 'late' || st === 'draw';
  function leftText(iso) {
    const ms = new Date(iso) - new Date();
    if (ms < 0) return {cls: 'late', text: 'срок прошёл'};
    const hrs = Math.floor(ms / 3600000);
    if (hrs < 1) return {cls: 'soon', text: 'осталось меньше часа'};
    if (hrs < 24) return {cls: 'soon', text: plural(hrs, 'остался', 'осталось', 'осталось') + ' ' + hrs + ' ' + plural(hrs, 'час', 'часа', 'часов')};
    const d = Math.floor(hrs / 24);
    return {cls: 'wait', text: plural(d, 'остался', 'осталось', 'осталось') + ' ' + d + ' ' + plural(d, 'день', 'дня', 'дней')};
  }
  function seedMap(t) { const out = {}; if (t.groups.length) qualifiers(t).forEach((q) => { out[q.id] = q.grp + q.place; }); return out; }
  const gIdx = (gid) => LETTERS.indexOf(gid) % 6 + 1;
  const gBadge = (gid, lg) => h('span', {class: 'tr-gb' + (lg ? ' tr-gb-lg' : ''), style: '--g:var(--tr-g' + gIdx(gid) + ')', title: 'Группа ' + gid}, gid);
  const seedTag = (seed) => seed ? h('span', {class: 'tr-seed', style: '--g:var(--tr-g' + gIdx(seed[0]) + ')', title: 'Группа ' + seed[0] + ', ' + seed.slice(1) + ' место'}, seed) : null;
  function stars(sc, team) {
    if (team || sc.s > 3) return h('span', {class: 'tr-sc-stars'}, h('span', {class: 'tr-star-full', text: '★'}), ' ' + sc.s);
    const el = h('span', {class: 'tr-sc-stars', role: 'img', 'aria-label': sc.s + ' ' + plural(sc.s, 'звезда', 'звезды', 'звёзд')});
    for (let i = 0; i < 3; i++) el.appendChild(h('span', {class: i < sc.s ? 'tr-star-full' : 'tr-star-empty', text: '★'}));
    return el;
  }
  const scoreEl = (t, sc) => h('span', {class: 'tr-sc'}, stars(sc, isTeam(t)), h('span', {class: 'tr-starn', 'aria-hidden': 'true', text: sc.s + '★'}), h('span', {class: 'tr-pct', text: sc.p + '%'}));
  function stChip(st) {
    if (st === 'late') return h('span', {class: 'tr-st tr-s-late', text: 'срок прошёл'});
    if (st === 'draw') return h('span', {class: 'tr-st tr-s-draw', text: 'ничья, переигровка'});
    if (st === 'tech') return h('span', {class: 'tr-st tr-s-tech', text: 'тех. победа'});
    return null;
  }
  function feederText(t, m, side) {  // «победитель пары X и Y» для пустой стороны плей-офф
    if (m.rnd === 1) return 'жеребьёвка';
    const f = poMatch(t, m.rnd - 1, 2 * m.pos + (side === 'a' ? 0 : 1));
    const names = [f.a, f.b].filter((x) => x && x !== 'BYE').map((id) => nameOf(t, id));
    return names.length === 2 ? 'победитель пары ' + names[0] + ' и ' + names[1] : 'ждёт победителя';
  }
  const actLabel = (m) => mWinner(m) ? 'Изменить' : (m.games || []).length ? 'Внести переигровку' : 'Внести';
  const actBtn = (t, m) => btn(actLabel(m) === 'Внести переигровку' ? 'Переигровка' : actLabel(m), () => resultDialog(t, m.id), 'sm primary');
  function stageLine(t) {  // одна строка для обложки PDF
    if (!t) return '';
    if (t.stage === 'setup') return 'турнир готовится';
    if (t.stage === 'groups') return groupsComplete(t) ? 'группы сыграны' : 'идёт групповой этап';
    if (t.stage === 'playoff') return 'плей-офф, ' + roundName(t.playoff.size, currentRound(t)).toLowerCase();
    return 'турнир завершён';
  }

  // ---------- шапка турнира
  function fmtChips(t) {
    const f = fmt(t.format), eff = fmt(effFormat(t));
    if (!f) return null;
    const main = eff || f, out = [];
    out.push(h('span', {class: 'tr-fmt'}, h('span', {text: (f.id === 'any' && eff ? 'Any Choice: ' : '') + main.name}), main.mod ? h('span', {text: main.mod}) : null));
    (t.extras.locked || []).forEach((n) => out.push(h('span', {class: 'tr-tag tr-tag-lock', title: heroOf(n)}, 'без ' + n)));
    if (t.extras.troop) out.push(h('span', {class: 'tr-tag tr-tag-troop'}, 'юнит ' + t.extras.troop));
    if (isTeam(t) && (t.extras.teams || []).length) out.push(h('span', {class: 'tr-tag'}, 'команды 2 на 2'));
    return h('div', {class: 'tr-fmts'}, out);
  }
  function stepper(t) {
    const ko = t.layout && t.layout.kind === 'ko', champ = poChampion(t);
    const names = ['Подготовка'].concat(ko ? [] : ['Группы'], ['Плей-офф', 'Чемпион']);
    const cur = t.stage === 'setup' ? 0 : t.stage === 'groups' ? 1 : t.stage === 'playoff' ? names.length - 2 : names.length;
    return h('ol', {class: 'tr-stages', style: '--n:' + names.length, 'aria-label': 'Этапы турнира'}, names.map((n, i) => {
      const last = i === names.length - 1, gold = last && t.stage === 'done';
      const cls = gold ? 'tr-done tr-gold' : i < cur ? 'tr-done' : i === cur ? 'tr-cur' : 'tr-todo';
      return h('li', {class: 'tr-stage ' + cls, 'aria-current': i === cur ? 'step' : null},
        h('span', {class: 'tr-dot'}, gold ? svgEl(ICON.star) : i < cur ? svgEl(ICON.check) : null),
        h('span', {class: 'tr-stage-n', text: n}),
        gold && champ ? h('bdi', {class: 'tr-stage-s', text: nameOf(t, champ)}) : null);
    }));
  }
  function heroTools() {
    if (!live() || !token()) return null;
    if (showMode()) return h('div', {class: 'tr-tools no-print'}, btn('Показать кнопки организатора', () => { lsSet(SHOW_KEY, null, 'sessionStorage'); rerender(); }, 'sm'));
    return h('div', {class: 'tr-tools no-print'}, h('span', {class: 'tr-me', text: 'Организатор'}),
      btn('Режим показа', () => { lsSet(SHOW_KEY, '1', 'sessionStorage'); rerender(); }, 'sm', {title: 'Спрятать кнопки, например чтобы показать клану'}),
      btn('Обновить', () => maybeFetch(true), 'sm', {title: 'Загрузить свежие результаты турнира'}));
  }
  function hero(t, month) {
    return h('header', {class: 'tr-hero'},
      h('div', {class: 'tr-hero-top'}, h('h1', {text: t ? cap(t.title) : 'Турнир, ' + api.monthName(month).toLowerCase()}), heroTools()),
      t ? fmtChips(t) : null, t ? stepper(t) : null);
  }
  const orgLink = () => live() && !token() ? h('p', {class: 'tr-orgin no-print'}, h('button', {class: 'tr-link', type: 'button', onclick: tokenDialog}, 'Вход для организатора')) : null;

  // ---------- подвкладки
  const VIEWS = {overview: 'Обзор', groups: 'Группы', matches: 'Бои', bracket: 'Сетка', rules: 'Правила'};
  const PRINT_TITLE = {overview: 'Сейчас', groups: 'Группы', matches: 'Бои групп', bracket: 'Плей-офф', rules: 'Правила'};
  function viewsFor(t) {
    const v = ['overview'];
    if (t.groups.length) v.push('groups', 'matches');
    if (t.playoff) v.push('bracket');
    v.push('rules');
    return v;
  }
  function setView(v) { ui.view = v; lsSet(VIEW_KEY, v, 'sessionStorage'); rerender(); }
  function nav(t, views) {
    const late = t.matches.some((m) => (m.st === 'g' || m.st === 'tb') && liveMatch(t, m) && mStatus(t, m) === 'late');
    return h('div', {class: 'tr-nav no-print', role: 'tablist', 'aria-label': 'Разделы турнира', style: '--tabs:' + views.length}, views.map((v) =>
      h('button', {class: 'tr-nav-b', role: 'tab', type: 'button', id: 'trt-' + v, 'aria-controls': 'trv-' + v, 'aria-selected': ui.view === v ? 'true' : 'false',
        onclick: () => setView(v)}, VIEWS[v], v === 'matches' && late ? h('span', {class: 'tr-alert', title: 'есть просроченные бои'}) : null)));
  }

  // ---------- Обзор
  function nextRow(t, m) {
    const st = mStatus(t, m);
    const tag = m.st === 'po' ? h('span', {class: 'tr-rl', text: roundShort(t.playoff.size, m.rnd)}) : gBadge(m.grp);
    const side = (k) => m[k] && m[k] !== 'BYE' ? h('bdi', {class: 'tr-' + k, text: nameOf(t, m[k])}) : h('span', {class: 'tr-tbd tr-' + k, text: feederText(t, m, k)});
    let act = null;
    if (editableMatch(t, m) && m.a && m.b) act = actBtn(t, m);
    else if (st === 'late' || st === 'draw') act = stChip(st);
    return h('li', {class: st === 'late' ? 'tr-s-late' : null}, tag, side('a'), h('span', {class: 'sr', text: ' против '}), side('b'), h('span', {class: 'tr-act'}, act));
  }
  function nowPanel(t, st) {
    if (t.stage === 'done') return champHero(t, st);
    let title = '', dkey = null, list = [], foot = null;
    if (t.stage === 'groups') {
      if (groupsComplete(t)) {  // кто вышел в плей-офф: это клану интереснее всего
        const q = qualifiers(t).sort((a, b) => a.place - b.place || a.grp.localeCompare(b.grp));
        return h('section', {class: 'tr-panel tr-now'}, h('div', {class: 'tr-now-top'}, h('div', null, h('h2', {text: 'Группы сыграны'}))),
          h('p', {class: 'tr-small', text: 'В плей-офф ' + plural(q.length, 'выходит', 'выходят', 'выходят') + ' ' + q.length + ':'}),
          h('ul', {class: 'tr-quals'}, q.map((x) => h('li', null, seedTag(x.grp + x.place), h('bdi', {text: x.name})))),
          h('p', {class: 'tr-now-f'}, 'Дальше ', h('b', {text: 'жеребьёвка плей-офф'}), '.'),
          org() ? h('div', {class: 'tr-act', style: 'padding: 0 0 16px'}, btn('Провести жеребьёвку плей-офф', () => playoffDraw(t), 'primary')) : null);
      }
      const gm = t.matches.filter((m) => (m.st === 'g' || m.st === 'tb') && liveMatch(t, m));
      const open = gm.filter((m) => pending(mStatus(t, m)));
      const tours = [...new Set(t.matches.filter((m) => m.st === 'g').map((m) => m.tour))].sort((a, b) => a - b);
      const openG = open.filter((m) => m.st === 'g');
      // текущий тур: самый ранний, где ещё есть несыгранные бои; если его срок прошёл, рядом показываем и следующий тур
      const first = openG.length ? Math.min(...openG.map((m) => m.tour)) : null;
      if (first) {
        const late1 = openG.some((m) => m.tour === first && mStatus(t, m) === 'late');
        const nextOpen = late1 ? openG.filter((m) => m.tour > first).map((m) => m.tour).sort((a, b) => a - b)[0] : undefined;
        const shown = nextOpen ? [first, nextOpen] : [first];
        title = nextOpen ? first + '-й и ' + nextOpen + '-й туры' : first + '-й тур из ' + tours.length + (late1 ? ', срок прошёл' : '');
        dkey = 'g' + (nextOpen && t.deadlines['g' + nextOpen] ? nextOpen : first);
        list = openG.filter((m) => shown.includes(m.tour));
        list.sort((a, b) => (mStatus(t, b) === 'late') - (mStatus(t, a) === 'late') || a.tour - b.tour || a.grp.localeCompare(b.grp));
        const nxt = tours.find((k) => k > shown[shown.length - 1]);
        foot = nxt ? ['Дальше ', h('b', {text: nxt + '-й тур'}), t.deadlines['g' + nxt] ? ' до ' + dday(t.deadlines['g' + nxt]) : '', ', потом плей-офф.'] : ['Это последний тур, потом ', h('b', {text: 'плей-офф'}), '.'];
      } else {
        title = 'Переигровка за место';
        dkey = 'tb';
        list = open;
      }
    } else if (t.stage === 'playoff') {
      const r = currentRound(t), R = poRounds(t), size = t.playoff.size;
      title = roundName(size, r);
      dkey = 'p' + r;
      for (let rr = r; rr <= Math.min(R, r + 1); rr++) for (let i = 0; i < size / Math.pow(2, rr); i++) {
        const m = poMatch(t, rr, i), s = mStatus(t, m);
        if (pending(s) || (s === 'tbd' && rr === r + 1 && (m.a || m.b) && m.a !== 'BYE' && m.b !== 'BYE')) list.push(m);
      }
      if (list.some((m) => m.rnd > r)) title = 'Сейчас играют';
    }
    const iso = dkey && t.deadlines[dkey];
    if (printing() && !iso) return null;  // в PDF «Сейчас» нужен только ради срока: этап и так виден в шапке
    const lt = iso ? leftText(iso) : null;
    const dlBlock = iso ? h('div', {class: 'tr-due' + (lt.cls === 'late' ? ' tr-s-late' : '')}, h('span', {class: 'tr-due-k', text: lt.cls === 'late' ? 'Срок был' : 'Срок'}),
      h('span', {class: 'tr-due-v', text: dl(iso)}), h('span', {class: 'tr-st tr-s-' + lt.cls, text: lt.text}),
      org() ? btn('Изменить срок', () => deadlineDialog(t, dkey), 'sm tr-act') : null)
      : org() ? h('div', {class: 'tr-due tr-act'}, btn('Назначить срок', () => deadlineDialog(t, dkey), 'sm')) : null;
    return h('section', {class: 'tr-panel tr-now'},
      h('div', {class: 'tr-now-top'}, h('div', null, h('h2', {text: title})), dlBlock),
      list.length ? h('ul', {class: 'tr-next'}, list.map((m) => nextRow(t, m))) : null,
      foot ? h('p', {class: 'tr-now-f'}, foot) : null);
  }
  function champHero(t, st) {
    const c = poChampion(t) || t.champion;
    const f = poMatch(t, poRounds(t), 0), fin = f.a === c ? f.b : f.a;
    const streak = Number((st || {})[t.id] || 1);
    return h('section', {class: 'tr-champ'},
      svgEl(ICON.cup.replace('<svg ', '<svg class="tr-champ-cup" ')),
      h('div', {style: 'min-width:0'}, h('span', {class: 'tr-champ-k', text: 'Чемпион турнира'}), h('bdi', {class: 'tr-champ-n', text: nameOf(t, c)}),
        h('p', {class: 'tr-champ-s'}, fin && fin !== 'BYE' ? h('span', null, 'В финале победил ', h('bdi', {text: nameOf(t, fin)})) : null,
          streak >= 2 ? h('span', {class: 'tr-streak', text: streak + ' ' + plural(streak, 'победа', 'победы', 'побед') + ' подряд, приз 50$'}) : null)));
  }
  function manage(t) {
    if (!org()) return null;
    const acts = [];
    if (t.stage !== 'setup' && t.stage !== 'done') acts.push(btn('Участник выбывает', () => dqDialog(t), 'sm', {title: 'Снялся сам или дисквалификация'}));
    if (t.stage === 'playoff' && t.layout.kind !== 'ko' && !t.matches.some((m) => m.st === 'po' && ((m.games || []).length || m.tech)))
      acts.push(btn('Отменить жеребьёвку плей-офф', () => { if (confirm('Отменить жеребьёвку плей-офф? Результаты групп останутся.')) commit('отмена жеребьёвки плей-офф', (dd) => { const x = findT(dd, t.id); if (!x || x.stage !== 'playoff') return false; x.playoff = null; x.stage = 'groups'; logTo(x, 'Жеребьёвка плей-офф отменена'); return true; }); }, 'sm'));
    if (t.stage === 'playoff' && t.layout.kind === 'ko' && !t.matches.some((m) => m.st === 'po' && ((m.games || []).length || m.tech)))
      acts.push(btn('Переиграть жеребьёвку сетки', () => { if (confirm('Удалить сетку и провести жеребьёвку заново?')) commit('отмена жеребьёвки сетки', (dd) => { const x = findT(dd, t.id); if (!x || x.stage !== 'playoff' || x.layout.kind !== 'ko') return false; x.playoff = null; x.matches = []; x.stage = 'setup'; logTo(x, 'Жеребьёвка сетки отменена'); return true; }); }, 'sm'));
    if (t.stage === 'groups' && !t.matches.some((m) => (m.games || []).length || m.tech))
      acts.push(btn('Переиграть жеребьёвку групп', () => { if (confirm('Удалить группы и провести жеребьёвку заново?')) commit('отмена жеребьёвки групп', (dd) => { const x = findT(dd, t.id); if (!x || x.stage !== 'groups') return false; x.groups = []; x.matches = []; x.stage = 'setup'; logTo(x, 'Жеребьёвка групп отменена'); return true; }); }, 'sm'));
    acts.push(btn('Списки для колёс', listsDialog, 'sm'));
    if (t.stage === 'done') acts.push(btn('Новый турнир в этом месяце', () => createTour(t.month), 'sm'));
    acts.push(btn('Удалить турнир', () => { const v = prompt('Турнир удалится вместе со всеми результатами. Напиши УДАЛИТЬ, чтобы подтвердить.'); if (v && v.trim().toUpperCase() === 'УДАЛИТЬ') commit('удалён турнир', (dd) => { dd.tournaments = dd.tournaments.filter((x) => x.id !== t.id); return true; }); }, 'sm danger'));
    const log = (t.log || []).slice(-40).reverse();
    return h('details', {class: 'tr-panel tr-manage no-print'}, h('summary', {text: 'Управление турниром и журнал'}),
      h('div', {class: 'tr-row'}, acts),
      log.length ? h('ol', null, log.map((x) => h('li', {text: dl(x.t) + '. ' + x.x}))) : null);
  }

  // ---------- Группы
  function groupCard(t, g) {
    const info = groupInfo(t, g), one = t.groups.length === 1;
    const showPl = !info.done;
    const head = ['', 'Участник', showPl ? 'Игры' : null, 'Победы', '★', '%'].filter((x) => x !== null);
    let place = 0;
    const body = info.rows.map((r) => {
      const q = info.complete && !r.dq && place < 2;
      if (!r.dq) place++;
      return h('tr', {class: (q ? 'tr-q' : '') + (r.dq ? ' tr-dq' : '')},
        h('td', {class: 'tr-pos'}, r.dq || !info.played ? null : h('span', {class: 'tr-medal' + (place <= 2 ? ' tr-m' + place : ''), text: place})),
        h('td', {class: 'tr-nm'}, h('bdi', {text: r.name}), r.dq ? h('span', {class: 'tr-st tr-s-out', text: outWhy(t, r.id)}) : null),
        showPl ? h('td', {text: r.pl}) : null, h('td', {class: 'tr-w', text: r.w}), h('td', {text: r.s}), h('td', {text: r.p}));
    });
    const notes = [];
    const tbMs = t.matches.filter((m) => m.st === 'tb' && m.grp === g.id && liveMatch(t, m));
    if (tbMs.length && info.complete) {
      const ids = [...new Set(tbMs.flatMap((m) => [m.a, m.b]))];
      const rows = info.rows.filter((r) => ids.includes(r.id));
      notes.push(h('div', {class: 'tr-note'}, h('span', null, h('b', {text: 'Места решила переигровка: '}),
        rows.map((r, i) => [i ? ', ' : '', h('bdi', {text: r.name}), ' ' + r.tb + ' ' + plural(r.tb, 'победа', 'победы', 'побед')]), '.')));
    } else if (info.tbOpen) {
      const ids = [...new Set(tbMs.filter((m) => !mWinner(m)).flatMap((m) => [m.a, m.b]))];
      notes.push(h('div', {class: 'tr-note'}, h('span', null, h('b', {text: 'Переигровка за место: '}), ids.map((id, i) => [i ? ' и ' : '', h('bdi', {text: nameOf(t, id)})]), '.')));
    } else if (info.need.length) {
      notes.push(h('div', {class: 'tr-note'}, h('span', null, h('b', {text: 'Равенство: '}),
        info.need.map((ids, k) => [k ? '; ' : '', ids.map((id, i) => [i ? ' и ' : '', h('bdi', {text: nameOf(t, id)})])]), '. Нужна переигровка.'),
        org() && t.stage === 'groups' ? btn('Назначить переигровку', () => commit('переигровка в группе ' + g.id, (dd) => {
          const x = findT(dd, t.id), xg = x && x.groups.find((y) => y.id === g.id);
          if (!xg) return false;
          const ni = groupInfo(x, xg);
          if (!ni.need.length || ni.tbOpen) return false;
          ni.need.forEach((ids) => addTiebreak(x, xg, ids));
          logTo(x, 'Группа ' + g.id + ': переигровка для ' + ni.need.map((ids) => ids.map((id) => nameOf(x, id)).join(' и ')).join('; '));
          return true;
        }), 'sm tr-act') : null));
    }
    return h('section', {class: 'tr-panel tr-gc', 'aria-label': 'Группа ' + g.id},
      h('div', {class: 'tr-gc-h'}, gBadge(g.id, true), h('h3', {text: one ? 'Группа' : 'Группа ' + g.id})),
      h('table', {class: 'tr-gt'}, h('thead', null, h('tr', null, head.map((x, i) => h('th', {class: i === 0 ? 'tr-pos' : i === 1 ? 'tr-nm' : null, text: x, title: x === '★' ? 'звёзды' : x === '%' ? 'процент разрушения' : null})))),
        h('tbody', null, body)),
      notes);
  }
  function viewGroups(t) {
    const anyDone = t.groups.some((g) => groupInfo(t, g).complete);
    return [h('div', {class: 'tr-groups'}, t.groups.map((g) => groupCard(t, g))),
      anyDone ? h('div', {class: 'tr-legend'}, h('span', null, h('i'), t.groups.length === 1 ? 'выход в финал' : 'выход в плей-офф')) : null];
  }

  // ---------- карточка боя (вид «Бои» и окно подробностей)
  function matchCard(t, m, opts) {
    opts = opts || {};
    const st = mStatus(t, m), w = winId(t, m), decided = !!w && w !== 'BYE';
    const last = (m.games || [])[(m.games || []).length - 1];
    const rows = ['a', 'b'].map((k) => {
      const id = m[k];
      if (!id || id === 'BYE') return h('div', {class: 'tr-p'}, h('span', {class: 'tr-tbd', text: id === 'BYE' ? 'без пары' : feederText(t, m, k)}));
      let right = null;
      if (st === 'done') right = scoreEl(t, mScore(t, m, k));
      else if (st === 'draw' && last) right = scoreEl(t, sideNum(last[k]));
      else if (st === 'tech' && w !== id) right = h('span', {class: 'tr-tbd', text: isDq(t, id) ? outWhy(t, id) : 'не пришёл'});
      const ban = m.bans && m.bans[k] ? h('span', {class: 'tr-p-ban', text: 'нельзя: ' + m.bans[k]}) : null;
      return h('div', {class: 'tr-p' + (decided ? (w === id ? ' tr-win' : ' tr-lose') : '')}, h('bdi', {class: 'tr-p-n', text: nameOf(t, id)}), right, ban);
    });
    const tag = opts.notag ? null : m.st === 'po' ? h('span', {class: 'tr-rl', text: roundShort(t.playoff.size, m.rnd)}) : gBadge(m.grp);
    const foot = [stChip(st)];
    if (st === 'done' && (m.games || []).length > 1) foot.push(h('span', {text: 'после ' + ((m.games.length - 1) === 1 ? 'переигровки' : (m.games.length - 1) + ' переигровок')}));
    if (opts.deadline && pending(st) && t.deadlines[dkeyOf(m)]) foot.push(h('span', {text: (st === 'late' ? 'срок был ' : 'до ') + dl(t.deadlines[dkeyOf(m)])}));
    const ed = !opts.noact && editableMatch(t, m);
    if (ed && !pending(st)) foot.push(h('button', {class: 'tr-link tr-act', type: 'button', onclick: () => resultDialog(t, m.id)}, 'Изменить'));
    const f = foot.filter(Boolean);
    return h('article', {class: 'tr-mc tr-s-' + st + (tag ? '' : ' tr-notag')}, tag, h('div', {class: 'tr-mc-rows'}, rows),
      ed && pending(st) ? h('span', {class: 'tr-act tr-mc-act'}, actBtn(t, m)) : null,
      f.length ? h('div', {class: 'tr-mc-f'}, f) : null);
  }

  // ---------- Бои (групповой этап)
  function viewMatches(t) {
    const gm = t.matches.filter((m) => (m.st === 'g' || m.st === 'tb') && liveMatch(t, m));
    const secs = [];
    [...new Set(gm.filter((m) => m.st === 'g').map((m) => m.tour))].sort((a, b) => a - b).forEach((k) => secs.push({title: k + '-й тур', key: 'g' + k, ms: gm.filter((m) => m.st === 'g' && m.tour === k)}));
    [...new Set(gm.filter((m) => m.st === 'tb').map((m) => m.tbr || 1))].sort((a, b) => a - b).forEach((k, i) => secs.push({title: 'Переигровка за место' + (i ? ', ' + (i + 1) + '-я' : ''), key: 'tb', ms: gm.filter((m) => m.st === 'tb' && (m.tbr || 1) === k)}));
    const stOf = (m) => mStatus(t, m);
    const nWait = gm.filter((m) => pending(stOf(m))).length, nDone = gm.length - nWait;
    const filt = printing() || !(nWait && nDone) ? 'all' : ui.filter || 'wait';
    const keep = (m) => filt === 'all' || (filt === 'wait' ? pending(stOf(m)) : !pending(stOf(m)));
    const filter = !printing() && nWait && nDone ? h('div', {class: 'tr-filter no-print', role: 'group', 'aria-label': 'Показать бои'},
      [['all', 'Все', gm.length], ['wait', 'Ждут', nWait], ['done', 'Сыграны', nDone]].map(([k, label, n]) =>
        h('button', {class: 'tr-chipbtn', type: 'button', 'aria-pressed': filt === k ? 'true' : 'false', onclick: () => { ui.filter = k; rerender(); }}, label, h('span', {class: 'tr-n', text: n})))) : null;
    return [filter, secs.map((s) => {
      const ms = s.ms.filter(keep);
      if (!ms.length) return null;
      const open = s.ms.some((m) => pending(stOf(m))), iso = t.deadlines[s.key];
      let when = null;
      if (open && iso) { const lt = leftText(iso); when = h('span', {class: 'tr-when' + (lt.cls !== 'wait' ? ' tr-s-' + lt.cls : ''), text: (lt.cls === 'late' ? 'срок был ' : 'до ') + dl(iso) + ', ' + lt.text}); }
      const editDl = org() && open && t.stage === 'groups' ? btn(iso ? 'Изменить срок' : 'Назначить срок', () => deadlineDialog(t, s.key), 'sm tr-act') : null;
      return h('section', {class: 'tr-sec'}, h('div', {class: 'tr-sec-h'}, h('h3', {text: s.title}), when, editDl),
        h('div', {class: 'tr-cards'}, ms.map((m) => matchCard(t, m))));
    })];
  }

  // ---------- Сетка
  function bracketCard(t, m, ctx) {
    const st = mStatus(t, m), w = winId(t, m), decided = !!w && w !== 'BYE' && st !== 'bye';
    const last = (m.games || [])[(m.games || []).length - 1];
    const row = (id, right, extra) => {
      const seed = ctx.seeds[id];
      return h('div', {class: 'tr-bc-p' + (seed ? '' : ' tr-noseed') + (extra || ''), 'data-id': id}, seed ? seedTag(seed) : null, h('bdi', {text: nameOf(t, id)}), right);
    };
    if (st === 'bye') {  // пара без соперника: одна строка, дальше пунктир
      const id = m.a === 'BYE' ? m.b : m.a;
      return h('div', {class: 'tr-bc tr-bye'}, id ? row(id, h('span', {class: 'tr-tbd', text: 'без пары'})) : h('div', {class: 'tr-bc-p tr-noseed'}, h('span', {class: 'tr-tbd', text: m.rnd === 1 ? 'жеребьёвка' : 'ждёт победителя'})));
    }
    const rows = ['a', 'b'].map((k) => {
      const id = m[k];
      if (!id) return h('div', {class: 'tr-bc-p tr-noseed tr-empty-p'}, h('span', {class: 'sr', text: 'ждёт победителя'}));
      let right = null;
      if (st === 'done') right = scoreEl(t, mScore(t, m, k));
      else if (st === 'draw' && last) right = scoreEl(t, sideNum(last[k]));
      else if (st === 'tech') right = h('span', {class: 'tr-tbd', text: w === id ? 'тех. победа' : isDq(t, id) ? outWhy(t, id) : 'неявка'});
      else if (isDq(t, id)) right = h('span', {class: 'tr-st tr-s-out', text: outWhy(t, id)});
      else if (m.rnd === 2) { const f = poMatch(t, 1, 2 * m.pos + (k === 'a' ? 0 : 1)); if (f.a === 'BYE' || f.b === 'BYE') right = h('span', {class: 'tr-tbd tr-free', text: 'без боя'}); }
      return row(id, right, (decided ? (w === id ? ' tr-win' : ' tr-lose') : '') + (ctx.done && id === ctx.champ ? ' tr-is-champ' : ''));
    });
    const ed = editableMatch(t, m), foot = [];
    if (st === 'late') foot.push(h('span', {class: 'tr-st tr-s-late', text: 'срок прошёл'}));
    if (st === 'draw') foot.push(h('span', {class: 'tr-st tr-s-draw', text: 'ничья, переигровка'}));
    if (ed && !pending(st)) foot.push(h('button', {class: 'tr-link tr-act', type: 'button', onclick: () => resultDialog(t, m.id)}, 'Изменить'));
    const act = ed && pending(st);  // организатор: вся карточка открывает ввод результата, внизу широкая полоса вместо кнопки, которая резала ники
    return h('div', {class: 'tr-bc tr-s-' + st + (act ? ' tr-bc-open' : '')},
      h('button', {class: 'tr-bc-main', type: 'button', onclick: () => act ? resultDialog(t, m.id) : detailsDialog(t, m)}, h('span', {class: 'sr', text: roundName(t.playoff.size, m.rnd) + (act ? ', внести результат: ' : ', подробности боя: ')}), rows),
      act ? h('button', {class: 'tr-bc-go tr-act primary', type: 'button', onclick: () => resultDialog(t, m.id)}, (m.games || []).length ? 'Внести переигровку' : 'Внести результат') : null,
      foot.length ? h('div', {class: 'tr-bc-f'}, foot) : null);
  }
  function cupEl(t) {
    const c = poChampion(t);
    return h('div', {class: 'tr-cup' + (c ? ' tr-won' : '')}, svgEl(ICON.cup), h('b', {text: c ? 'Чемпион' : 'Чемпион пока неизвестен'}), c ? h('bdi', {text: nameOf(t, c)}) : null);
  }
  function bracketGrid(t, from) {
    const P = t.playoff, R = poRounds(t), size = P.size, champ = poChampion(t), done = t.stage === 'done';
    const ctx = {seeds: seedMap(t), champ, done};
    const cols = R - from + 1, units = size / Math.pow(2, from);
    const br = h('div', {class: 'tr-br' + (size >= 32 ? ' tr-s32' : size >= 16 ? ' tr-s16' : ''), style: '--cols:' + cols});
    for (let r = from; r <= R; r++) {
      const iso = t.deadlines['p' + r], n = size / Math.pow(2, r);
      const open = Array.from({length: n}, (_, i) => mStatus(t, poMatch(t, r, i))).some(pending);
      let meta = null;
      if (iso && open) { const lt = leftText(iso); meta = h('span', {class: lt.cls === 'late' ? 'tr-s-late' : null, text: (lt.cls === 'late' ? 'срок был ' : 'до ') + dday(iso)}); }
      const editDl = org() && open && t.stage !== 'done' ? h('button', {class: 'tr-link tr-act', type: 'button', onclick: () => deadlineDialog(t, 'p' + r)}, iso ? 'изменить срок' : 'назначить срок') : null;
      br.append(h('div', {class: 'tr-br-h', style: 'grid-column:' + (r - from + 1)}, h('b', {text: roundName(size, r)}), meta, editDl));
    }
    br.append(h('div', {class: 'tr-br-h', style: 'grid-column:' + (cols + 1)}, h('b', {text: 'Чемпион'})));
    for (let r = from; r <= R; r++) {
      const n = size / Math.pow(2, r), span = Math.pow(2, r - from);
      for (let i = 0; i < n; i++) {
        const m = poMatch(t, r, i), w = poWinner(t, r, i), cls = ['tr-br-s', 'tr-out', r < R ? (i % 2 ? 'tr-bot' : 'tr-top') : 'tr-end'];
        if (w && w !== 'BYE') cls.push(done && w === champ ? 'tr-gold' : 'tr-on');
        if (m.a === 'BYE' || m.b === 'BYE') cls.push('tr-bye', r === 1 ? 'tr-ghost' : '');  // пропустивший первый раунд виден сразу во втором, с пометкой «без боя»
        if (r === 2 && r > from) { const f0 = poMatch(t, 1, 2 * i), f1 = poMatch(t, 1, 2 * i + 1); if ([f0, f1].every((f) => f.a === 'BYE' || f.b === 'BYE')) cls.push('tr-nojoin'); }
        if (r > from) {
          cls.push('tr-join');
          const fa = poWinner(t, r - 1, 2 * i), fb = poWinner(t, r - 1, 2 * i + 1);
          if (done && (m.a === champ || m.b === champ)) cls.push('tr-join-gold');
          else if ((fa && fa !== 'BYE') || (fb && fb !== 'BYE')) cls.push('tr-join-on');
        }
        br.append(h('div', {class: cls.join(' '), style: 'grid-column:' + (r - from + 1) + ';grid-row:' + (2 + i * span) + ' / span ' + span}, bracketCard(t, m, ctx)));
      }
    }
    br.append(h('div', {class: 'tr-br-s', style: 'grid-column:' + (cols + 1) + ';grid-row:2 / span ' + units}, cupEl(t)));
    // наведение на игрока подсвечивает его путь по сетке
    br.addEventListener('mouseover', (e) => { const p = e.target.closest('[data-id]'); br.querySelectorAll('.tr-hl').forEach((x) => x.classList.remove('tr-hl')); if (p) br.querySelectorAll('[data-id="' + CSS.escape(p.dataset.id) + '"]').forEach((x) => x.classList.add('tr-hl')); });
    br.addEventListener('mouseleave', () => br.querySelectorAll('.tr-hl').forEach((x) => x.classList.remove('tr-hl')));
    return br;
  }
  const PHONE = window.matchMedia ? window.matchMedia('(max-width: 760px)') : null;
  const phone = () => !printing() && !!(PHONE && PHONE.matches);
  if (PHONE && PHONE.addEventListener) PHONE.addEventListener('change', () => { if (api.isActive()) rerender(); });
  function viewBracket(t) {
    const R = poRounds(t), size = t.playoff.size;
    const def = t.stage === 'done' ? 1 : Math.max(1, Math.min(currentRound(t), R));
    const from = phone() ? Math.min(R, ui.from || def) : 1;
    const sw = R > 1 && phone() ? h('div', {class: 'tr-rsw no-print', role: 'group', 'aria-label': 'С какого раунда показать'}, Array.from({length: R}, (_, k) => k + 1).map((r) =>
      h('button', {class: 'tr-chipbtn', type: 'button', 'aria-pressed': r === from ? 'true' : 'false', onclick: () => { ui.from = r; rerender(); }},
        roundShort(size, r) === 'Финал' ? 'Финал' : roundShort(size, r) === '1/2' ? 'Полуфинал' : roundShort(size, r) + ' финала'))) : null;
    return [sw, h('div', {class: 'tr-brw'}, bracketGrid(t, from))];
  }
  function detailsDialog(t, m) {
    dialog(roundName(t.playoff.size, m.rnd), (body) => { body.append(matchCard(t, m, {deadline: true, notag: true, noact: true})); });
  }
  function deadlineDialog(t, key) {
    const label = key === 'tb' ? 'переигровка за место' : key[0] === 'g' ? key.slice(1) + '-й тур' : roundName(t.playoff.size, Number(key.slice(1)));
    const iso = t.deadlines[key];
    dialog('Срок: ' + label, (body, close) => {
      const inp = h('input', {type: 'datetime-local', class: 'tr-in', 'aria-label': 'срок'});
      if (iso) { const d = new Date(iso); inp.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
      put(body, h('p', {class: 'tr-small', text: 'До какого времени нужно сыграть бои. Время по часам этого устройства, всем покажется в их времени.'}), inp,
        h('div', {class: 'tr-row'}, btn('Сохранить', async () => {
          if (!inp.value) { inp.focus(); return; }
          const v = new Date(inp.value).toISOString();
          if (await commit('срок: ' + label, (dd) => { const x = findT(dd, t.id); if (!x) return false; x.deadlines[key] = v; logTo(x, 'Срок, ' + label + ': ' + dl(v)); return true; })) close();
        }, 'primary'), iso ? btn('Убрать срок', async () => {
          if (await commit('срок убран: ' + label, (dd) => { const x = findT(dd, t.id); if (!x) return false; delete x.deadlines[key]; return true; })) close();
        }) : null));
      setTimeout(() => inp.focus(), 50);
    });
  }

  // ---------- Правила
  const li = (...kids) => h('li', null, kids);
  function viewRules(t) {
    const f = fmt(t.format), eff = fmt(effFormat(t)) || f, L = t.layout || {}, groups = L.kind === 'groups', one = groups && L.sizes.length === 1;
    const out = [];
    if (f) {
      out.push(h('h3', {text: 'Формат: ' + (f.id === 'any' && eff !== f ? 'Any Choice, ' : '') + eff.name}), h('p', null, eff.text, eff.mod ? [' Модификатор ', h('b', {text: eff.mod}), '.'] : null));
      if ((t.extras.locked || []).length) out.push(h('p', null, h('b', {text: 'Заблокировано на весь турнир: '}), t.extras.locked.map((n) => n + ' (' + heroOf(n) + ')').join(', '), '.'));
      if (t.extras.troop) out.push(h('p', null, h('b', {text: 'Юнит турнира: '}), t.extras.troop, '.'));
      if (isTeam(t) && (t.extras.teams || []).length) out.push(h('p', null, h('b', {text: 'Команды: '}), t.extras.teams.map((tm) => tm.map((pid) => pname(t, pid)).join(' и ')).join('; '), '.'));
    }
    out.push(h('h3', {text: 'Бой'}), h('ul', null,
      li('Все бои в режиме ', h('b', {text: 'Friendly Challenge'}), ', до трёх минут на подготовку.'),
      li('Оба атакуют базы друг друга. Побеждает тот, у кого ', h('b', {text: 'больше звёзд'}), ', при равных звёздах ', h('b', {text: 'больше %'}), '. Если и % равны, ', h('b', {text: 'переигровка'}), '.'),
      isTeam(t) ? li('Team Work: каждый в команде атакует одну базу соперников, звёзды и % двух атак складываются.') : null));
    if (groups) out.push(h('h3', {text: one ? 'Группа' : 'Группы'}), h('ul', null,
      li('Каждый играет с каждым ', h('b', {text: 'один раз'}), '.'),
      li(h('b', {text: 'Двое лучших'}), one ? ' выходят в финал.' : ' проходят в плей-офф, остальные выбывают.'),
      li('Места: больше побед, потом сумма звёзд, потом сумма %. Если всё равно, ', h('b', {text: 'переигровка 1 на 1'}), '.')));
    if (!one && L.kind) out.push(h('h3', {text: 'Плей-офф'}), h('ul', null,
      li('Пары определяет ', h('b', {text: 'жеребьёвка'}), groups && L.sizes.length > 1 ? ', игроки из одной группы в первом раунде не встречаются.' : '.'),
      li('Бой ', h('b', {text: 'до одной победы'}), '.'),
      L.byes ? li(L.kind === 'ko' ? 'Кто без пары в первом раунде и сразу проходит дальше, решает жеребьёвка.' : cap(byeText(L)) + ' (между группами сравниваем долю побед, средние звёзды и средний %).') : null));
    out.push(h('h3', {text: 'Сроки и неявка'}), h('ul', null,
      li('Сроки атак пишут в чате клана, они видны в «Обзоре» и у каждого тура.'),
      li('Не пришёл: по согласию соперника новое время, иначе ', h('b', {text: 'техническое поражение'}), ' (сопернику 3★ и 100%).'),
      li('Нарушение правил: ', h('b', {text: 'дисквалификация'}), ', оставшиеся бои засчитываются соперникам.')));
    out.push(h('h3', {text: 'Призы'}), h('ul', null,
      li('Золотые пропуски, ивент-пассы и доллары.'),
      li(h('b', {text: 'Две победы подряд'}), ': 50$ на карту.')));
    const blocks = [];  // каждый заголовок со своим текстом в одном блоке, чтобы блоки не рвались между колонками
    out.forEach((el) => { if (el && el.tagName === 'H3') blocks.push(h('section', {class: 'tr-rule'})); if (el) blocks[blocks.length - 1].appendChild(el); });
    return [h('div', {class: 'tr-rules'}, blocks), orgLink()];
  }

  // ---------- подготовка: мастер организатора (4 шага), зрителю только кто играет
  function formatLine(t) {  // формат в мастере: название крупно уже в шапке, здесь что он значит и что выпало на колёсах
    const f = fmt(t.format), eff = fmt(effFormat(t)) || f;
    if (!f) return null;
    const bits = [];
    if ((t.extras.locked || []).length) bits.push(h('div', {class: 'tr-chips'}, h('span', {class: 'tr-small', text: 'Заблокировано на весь турнир:'}), t.extras.locked.map((n) => chip(n + ', ' + heroOf(n), 'bad'))));
    if (t.extras.troop) bits.push(h('div', {class: 'tr-chips'}, h('span', {class: 'tr-small', text: 'Юнит турнира:'}), chip(t.extras.troop, 'gold')));
    if (isTeam(t) && (t.extras.teams || []).length) bits.push(h('div', {class: 'tr-chips'}, h('span', {class: 'tr-small', text: 'Команды:'}), t.extras.teams.map((tm, i) => chip((i + 1) + '. ' + tm.map((pid) => pname(t, pid)).join(' + '), 'neutral'))));
    return h('div', {class: 'tr-fline'}, h('p', null, h('b', {text: (f.id === 'any' && eff !== f ? 'Any Choice: ' : '') + eff.name + (eff.mod ? ', ' + eff.mod : '')}), '. ' + eff.text), bits);
  }
  function roster() {
    const seen = new Set(), out = [];
    T('ranked').forEach((r) => { if (r && r.tag && r.name && !seen.has(r.tag)) { seen.add(r.tag); out.push({id: r.tag, name: r.name}); } });
    return out.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }
  function playersEditor(t) {
    if (!ui.sel || ui.selFor !== t.id) { ui.sel = new Set(t.players.map((p) => p.id)); ui.extra = t.players.filter((p) => String(p.id).startsWith('x')).map((p) => Object.assign({}, p)); ui.selFor = t.id; }
    const all = roster().concat(ui.extra.filter((x) => !roster().some((r) => r.id === x.id)));
    const count = h('b', {text: ui.sel.size});
    const list = h('div', {class: 'tr-checks'}, all.map((p) => {
      const c = h('input', {type: 'checkbox'});
      c.checked = ui.sel.has(p.id);
      c.addEventListener('change', () => { if (c.checked) ui.sel.add(p.id); else ui.sel.delete(p.id); count.textContent = ui.sel.size; });
      return h('label', {class: 'tr-check'}, c, ' ', h('bdi', {text: p.name}));
    }));
    const add = h('input', {class: 'tr-in', placeholder: 'ник игрока не из списка'});
    const setAll = (on) => { all.forEach((p) => { if (on) ui.sel.add(p.id); else ui.sel.delete(p.id); }); list.querySelectorAll('input[type=checkbox]').forEach((c) => { c.checked = on; }); count.textContent = ui.sel.size; };
    return h('div', {class: 'tr-edit'}, h('div', {class: 'tr-row tr-pickbar'}, h('span', {class: 'tr-pickn'}, 'Выбрано: ', count), btn('Все (' + all.length + ')', () => setAll(true), 'sm'), btn('Никого', () => setAll(false), 'sm')), list,
      h('div', {class: 'tr-row'}, add, btn('Добавить', () => {
        const n = add.value.trim();
        if (!n) return;
        if (all.some((p) => String(p.name).trim().toLowerCase() === n.toLowerCase())) { toast('Игрок «' + n + '» уже есть в списке, отметь его галочкой.', 'err'); return; }
        const id = 'x' + Date.now().toString(36); ui.extra.push({id, name: n}); ui.sel.add(id); rerender();
      }, 'sm')),
      h('div', {class: 'tr-row'}, btn('Сохранить участников', async () => {
        const players = all.filter((p) => ui.sel.has(p.id)).map((p) => ({id: p.id, name: p.name}));
        if (players.length < 2) { toast('Нужно хотя бы 2 участника.', 'err'); return; }
        if (players.length > MAX_PLAYERS) { toast('Больше ' + MAX_PLAYERS + ' участников не поместится в сетку.', 'err'); return; }
        const ok = await commit('участники (' + players.length + ')', (dd) => { const x = findT(dd, t.id); if (!x || x.stage !== 'setup') return false; x.players = players; resetSetupAfter(x, 'players'); logTo(x, 'Участники: ' + players.map((p) => p.name).join(', ')); return true; });
        if (ok) { ui.editPlayers = false; ui.sel = null; rerender(); }
      }, 'primary'), t.players.length ? btn('Отмена', () => { ui.editPlayers = false; ui.sel = null; rerender(); }) : null));
  }
  function step(n, title, state, body) {
    return h('section', {class: 'tr-step ' + state}, h('div', {class: 'tr-step-h'}, h('h3', null, h('span', {class: 'tr-step-n', text: state === 'ok' ? '✓' : n}), title)), state === 'off' ? null : body);
  }
  function setupView(t) {
    if (!org()) {
      return [h('section', {class: 'tr-panel tr-ready'}, h('h2', {text: 'Турнир готовится'}),
        t.players.length ? [h('p', {class: 'tr-small', text: 'Играют ' + t.players.length + ' ' + plural(t.players.length, 'участник', 'участника', 'участников') + ':'}),
          h('ul', {class: 'tr-ready-list'}, t.players.map((p) => h('li', null, h('bdi', {text: p.name}))))] : h('p', {class: 'tr-small', text: 'Участников пока выбирают.'})), orgLink()];
    }
    const hasP = t.players.length >= 2, fReady = formatReady(t), f = fmt(t.format), eff = fmt(effFormat(t));
    const s1 = step(1, 'Участники', hasP && !ui.editPlayers ? 'ok' : 'cur',
      ui.editPlayers || !hasP ? playersEditor(t) : h('div', null, h('p', null, h('b', {text: t.players.length + ' ' + plural(t.players.length, 'игрок', 'игрока', 'игроков')}), ': ' + t.players.slice(0, 8).map((p) => p.name).join(', ') + (t.players.length > 8 ? ' и ещё ' + (t.players.length - 8) : '')),
        btn('Изменить', () => { ui.editPlayers = true; ui.sel = null; rerender(); }, 'sm')));
    const fb = [];
    if (hasP) {
      if (f) fb.push(formatLine(t));
      const row = [btn(f ? 'Крутить колесо форматов заново' : 'Крутить колесо форматов', () => formatDialog(t), f ? 'sm' : 'primary'), btn('Какие форматы на колесе', () => excludeDialog(t), 'sm')];
      if (t.format === 'any') row.push(btn(t.formatPick ? 'Any Choice: поменять выбор' : 'Any Choice: какой формат выбрали', () => anyDialog(t), t.formatPick ? 'sm' : 'primary'));
      if (eff && eff.extra === 'equip') row.push(btn((t.extras.locked || []).length ? 'Снаряжение: крутить заново' : 'Колесо снаряжения', () => equipDialog(t), (t.extras.locked || []).length ? 'sm' : 'primary'));
      if (eff && eff.extra === 'troop') row.push(btn(t.extras.troop ? 'Юнит: выбрать заново' : 'Колесо юнитов', () => troopDialog(t), t.extras.troop ? 'sm' : 'primary'));
      if (eff && eff.extra === 'teams') row.push(btn((t.extras.teams || []).length ? 'Команды: разыграть заново' : 'Разыграть команды 2 на 2', () => teamsDraw(t), (t.extras.teams || []).length ? 'sm' : 'primary', {disabled: t.players.length % 2 || t.players.length < 4 ? true : null}));
      fb.push(h('div', {class: 'tr-row'}, row));
      if (eff && eff.extra === 'teams' && t.players.length % 2) fb.push(h('p', {class: 'tr-err', text: 'Для Team Work нужно чётное число участников, сейчас ' + t.players.length + '. Добавь или убери одного в шаге 1.'}));
    }
    const s2 = step(2, 'Формат турнира', !hasP ? 'off' : fReady ? 'ok' : 'cur', hasP ? fb : h('p', {class: 'tr-small', text: 'Сначала участники.'}));
    const n = entrantCount(t), opts = fReady ? layoutOptions(n) : [];
    const chosen = t.layout && opts.find((o) => o.kind === t.layout.kind && o.sizes.join() === t.layout.sizes.join());
    const showOpts = !chosen || ui.editLayout;
    const s3body = !fReady ? h('p', {class: 'tr-small', text: 'Сначала формат.'}) : !showOpts ? h('div', null, h('p', null, h('b', {text: layoutLabel(chosen)}), '. ' + layoutDesc(chosen)), btn('Изменить схему', () => { ui.editLayout = true; rerender(); }, 'sm')) : h('div', {class: 'tr-layouts'}, opts.map((o) => {
      const sel = t.layout && t.layout.kind === o.kind && t.layout.sizes.join() === o.sizes.join();
      const keep = {kind: o.kind, sizes: o.sizes, adv: o.adv, size: o.size, byes: o.byes, games: o.games, po: o.po};
      return h('button', {type: 'button', class: 'tr-lo' + (sel ? ' sel' : ''), 'aria-pressed': sel ? 'true' : 'false', onclick: () => { ui.editLayout = false; return commit('схема: ' + layoutLabel(o), (dd) => { const x = findT(dd, t.id); if (!x || x.stage !== 'setup' || entrantCount(x) !== n) return false; x.layout = keep; x.groups = []; x.matches = []; x.playoff = null; x.entrants = buildEntrants(x); logTo(x, 'Схема: ' + layoutLabel(o)); return true; }); }},
        h('b', null, layoutLabel(o), o.rec ? chip('рекомендую', 'good') : null), h('span', {text: layoutDesc(o)}));
    }));
    const s3 = step(3, 'Схема турнира' + (fReady ? ': ' + n + ' ' + (isTeam(t) ? plural(n, 'команда', 'команды', 'команд') : plural(n, 'участник', 'участника', 'участников')) : ''), !fReady ? 'off' : t.layout ? 'ok' : 'cur', s3body);
    const s4 = step(4, 'Жеребьёвка', t.layout && fReady ? 'cur' : 'off', t.layout && fReady
      ? h('div', null, h('p', {class: 'tr-small', text: t.layout.kind === 'ko' ? 'Одна кнопка: сайт честно разыграет пары, сохранит сетку и покажет, кто против кого.' : 'Одна кнопка: сайт честно разыграет группы, сохранит их и покажет жеребьёвку. После этого турнир начнётся.'}),
        h('div', {class: 'tr-row'}, btn('Провести жеребьёвку', () => t.layout.kind === 'ko' ? playoffDraw(t) : groupsDraw(t), 'primary')))
      : h('p', {class: 'tr-small', text: 'Сначала схема.'}));
    return [h('div', {class: 'tr-setup'}, s1, s2, s3, s4)];
  }
  function render(root) {
    ROOT = root;
    root.classList.add('tr');
    if (!DATA) DATA = embedded() || (live() && repo() ? null : emptyData());
    // это устройство уже сохранило версию новее снимка, вшитого в сайт: старый снимок не показываем, ждём файл с GitHub
    if (!FETCHED && !SHA && DATA && live() && repo() && (Number(DATA.rev) || 0) < (Number(lsGet(REV_KEY)) || 0)) STALE = true;
    if (api.isActive() && live()) maybeFetch(false);
    const month = selMonth(), done = () => { if (api.afterRender) api.afterRender(); };
    if (!DATA || STALE) {
      root.replaceChildren(...[hero(null, month), STALE && NOTE ? h('p', {class: 'tr-small tr-msgline', text: NOTE}) : null, h('section', {class: 'tr-panel tr-empty', text: 'Загружаю турнир…'})].filter(Boolean));
      done(); return;
    }
    const t = tourOf(month), st = streaks(DATA), out = [];
    const msgs = [ERR ? h('p', {class: 'tr-err', text: ERR}) : null, NOTE ? h('p', {class: 'tr-small tr-msgline', text: NOTE}) : null];
    if (!t) {
      out.push(hero(null, month), msgs, h('section', {class: 'tr-panel tr-empty'}, h('p', {text: 'В этом месяце турнира пока нет.'}),
        org() ? h('div', {class: 'tr-row'}, btn('Создать турнир на ' + api.monthName(month).toLowerCase(), () => createTour(month), 'primary')) : null), orgLink());
      root.replaceChildren(...out.flat(Infinity).filter(Boolean));
      done();
      return;
    }
    out.push(tourSwitch(month, t), hero(t, month), msgs);
    if (t.stage === 'setup') out.push(setupView(t), manage(t));
    else {
      const views = viewsFor(t);
      const BUILD = {overview: (x) => [nowPanel(x, st), replayButtons(x), manage(x)], groups: viewGroups, matches: viewMatches, bracket: viewBracket, rules: viewRules};
      if (!ui.view) ui.view = lsGet(VIEW_KEY, 'sessionStorage') || 'overview';
      if (!views.includes(ui.view)) ui.view = 'overview';
      if (printing()) {
        views.forEach((v) => {
          const body = [].concat(BUILD[v](t)).flat(Infinity).filter(Boolean);
          if (body.length) out.push(h('section', {class: 'tr-view', id: 'trv-' + v}, h('div', {class: 'tr-vh'}, h('h2', {text: v === 'overview' && t.stage === 'done' ? 'Итог' : PRINT_TITLE[v]})), body));
        });
      } else {
        out.push(nav(t, views));
        out.push(h('section', {class: 'tr-view', id: 'trv-' + ui.view, role: 'tabpanel', 'aria-labelledby': 'trt-' + ui.view},
          h('div', {class: 'tr-vh'}, h('h2', {text: PRINT_TITLE[ui.view]})), BUILD[ui.view](t)));
      }
    }
    root.replaceChildren(...out.flat(Infinity).filter(Boolean));
    done();
  }
  function onShow() { if (live()) maybeFetch(false); }
  function hasFor(month) { const d = DATA || embedded(); return !!(d && d.tournaments.some((t) => t.month === month && t.stage !== 'setup')); }
  function coverInfo(month) {
    const d = DATA || embedded(), t = d && d.tournaments.filter((x) => x.month === month).slice(-1)[0];
    if (!t) return null;
    const e = fmt(effFormat(t));
    return {format: e ? e.name : '', champion: t.champion ? nameOf(t, t.champion) : '', players: t.players.length, stage: stageLine(t)};
  }
  const css = `
/* =====================================================================
   Вкладка «Турнир»: новый вид. Порт в tournament.js (шаблонная строка css).
   Все классы с префиксом tr-, все цвета в переменных --tr-* поверх токенов сайта
   (--soot, --bone, --ash, --faint, --edge, --scarlet*, --wash, --display, --text).
   ===================================================================== */
:root {
  /* поверхности: теплее и светлее страницы, чтобы вкладка не тонула в чёрном */
  --tr-panel: #211b18;      /* карточки, панели */
  --tr-panel-2: #2a231f;    /* строка победителя, наведение, вложенное */
  --tr-line: #3a302a;       /* рамки карточек и разделители (декор) */
  --tr-hero: #2a171b;       /* шапка турнира: тёмно-винная */
  --tr-hero-line: #55303a;
  /* линии сетки */
  --tr-wire: #74675e;       /* бой не решён (3.4:1 к странице) */
  --tr-wire-on: #b3a898;    /* победитель прошёл дальше */
  /* смыслы */
  --tr-gold: #ebbb4f;  --tr-gold-wash: #3a2a12;  --tr-gold-line: #9a7530;   /* чемпион, 1 место, путь чемпиона */
  --tr-ok: #5cc795;    --tr-ok-wash: #18251d;    --tr-ok-line: #3d8a66;     /* проходит дальше, сыграно */
  --tr-warn: #f2a83f;  --tr-warn-wash: #33240f;  --tr-warn-line: #9a6c2a;   /* ничья, переигровка, срок скоро */
  --tr-tech: #a8b8cf;  --tr-tech-wash: #1e2631;                             /* техническая победа */
  --tr-late-line: #a53443;                                                  /* срок прошёл, снялся (текст: --scarlet-ink на --wash) */
  --tr-star: #f2c14e;  --tr-star-off: #5a4d43;
  --tr-silver: #c4bdb1;
  /* акценты групп: A B C D E F, дальше по кругу (буква всегда видна, цвет только помогает) */
  --tr-g1: #7aa7ff; --tr-g2: #b993f5; --tr-g3: #f490bd; --tr-g4: #56c7d4; --tr-g5: #a9cf63; --tr-g6: #f6a26a;
}

.tr { --tr-r: 6px; }
.tr bdi { unicode-bidi: isolate; }

/* 1. Шапка турнира ---------------------------------------------------- */
.tr-hero { position: relative; margin: 0 0 16px; padding: 26px 28px 24px 36px; background: var(--tr-hero); border: 1px solid var(--tr-hero-line); border-radius: var(--tr-r); overflow: hidden; }
.tr-hero::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 6px; background: var(--scarlet); }
.tr-hero-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px 24px; flex-wrap: wrap; }
.tr-hero h1 { margin: 0; font: 900 60px/.88 var(--display); letter-spacing: .005em; }
.tr-tools { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tr-tools .tr-me { color: var(--tr-ok); font-size: 13.5px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
.tr-tools .tr-me::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
.tr-fmts { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0 0; align-items: center; }
.tr-fmt { display: inline-flex; align-items: stretch; height: 30px; border: 1px solid var(--bone); border-radius: 4px; overflow: hidden; font-size: 14.5px; font-weight: 700; white-space: nowrap; }
.tr-fmt > span { display: flex; align-items: center; padding: 0 11px; }
.tr-fmt > span:first-child { background: var(--bone); color: var(--soot); }
.tr-tag { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; border-radius: 4px; font-size: 14px; font-weight: 600; white-space: nowrap; color: var(--bone); box-shadow: inset 0 0 0 1px var(--tr-hero-line); max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.tr-tag.tr-tag-lock { color: var(--scarlet-ink); background: var(--wash); box-shadow: none; }
.tr-tag.tr-tag-troop { color: var(--tr-gold); box-shadow: inset 0 0 0 1px var(--tr-gold-line); }

/* этапы: Жеребьёвка, Группы, Плей-офф, Чемпион */
.tr-stages { --n: 4; display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); margin: 26px 0 0; padding: 0; list-style: none; }
.tr-stage { position: relative; padding: 36px 14px 0 0; min-width: 0; }
.tr-stage::before { content: ""; position: absolute; left: 34px; right: 8px; top: 12px; height: 2px; background: repeating-linear-gradient(90deg, var(--tr-wire) 0 6px, transparent 6px 11px); }
.tr-stage.tr-done::before { background: var(--bone); }
.tr-stage:last-child::before { display: none; }
.tr-dot { position: absolute; left: 0; top: 0; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; }
.tr-dot svg { width: 14px; height: 14px; }
.tr-stage.tr-done .tr-dot { background: var(--bone); color: var(--soot); }
.tr-stage.tr-cur .tr-dot { background: var(--scarlet-mark); box-shadow: 0 0 0 5px rgb(218 42 67 / .25); }
.tr-stage.tr-cur .tr-dot::after { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--bone); }
.tr-stage.tr-todo .tr-dot { box-shadow: inset 0 0 0 2px var(--tr-wire); }
.tr-stage.tr-gold .tr-dot { background: var(--tr-gold); color: var(--soot); }
.tr-stage-n { display: block; font-weight: 700; font-size: 16px; line-height: 1.2; color: var(--bone); }
.tr-stage.tr-todo .tr-stage-n { color: var(--ash); font-weight: 600; }
.tr-stage-s { display: block; margin-top: 3px; font-size: 14px; color: var(--bone); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-stage.tr-gold .tr-stage-s { color: var(--tr-gold); font-weight: 700; font-size: 16px; }

/* 2. Подвкладки ------------------------------------------------------- */
.tr-nav { display: flex; gap: 4px; margin: 0 0 24px; padding: 4px; width: fit-content; max-width: 100%; background: var(--tr-panel); border: 1px solid var(--tr-line); border-radius: var(--tr-r); }
.tr-nav-b { height: 40px; padding: 0 20px; border: 0; border-radius: 4px; background: none; color: var(--ash); font: 600 16px/1 var(--text); cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
.tr-nav-b:hover { color: var(--bone); background: var(--tr-panel-2); }
.tr-nav-b[aria-selected="true"] { background: var(--bone); color: var(--soot); }
.tr-nav-b .tr-alert { width: 8px; height: 8px; border-radius: 50%; background: var(--scarlet-mark); }
.tr-view[hidden] { display: none; }
.tr-vh { display: none; }   /* заголовок вида только в PDF: на экране его роль играет подвкладка */

/* 3. Общие кусочки ---------------------------------------------------- */
.tr-panel { background: var(--tr-panel); border: 1px solid var(--tr-line); border-radius: var(--tr-r); }
.tr-gb { display: inline-grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 5px; background: var(--g, var(--tr-panel-2)); color: var(--soot); font: 900 18px/1 var(--display); }
.tr-gb.tr-gb-lg { width: 34px; height: 34px; font-size: 24px; }
.tr-seed { display: inline-grid; place-items: center; flex: none; min-width: 28px; height: 20px; padding: 0 5px; border-radius: 4px; background: var(--g); color: var(--soot); font: 800 12.5px/1 var(--text); font-variant-numeric: tabular-nums; }
.tr-rl { display: inline-grid; place-items: center; flex: none; min-width: 40px; height: 26px; padding: 0 6px; border-radius: 5px; box-shadow: inset 0 0 0 1.5px var(--tr-wire-on); color: var(--bone); font: 800 15px/1 var(--display); }
.tr-st { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 9px; border-radius: 4px; font-size: 13px; font-weight: 600; white-space: nowrap; }
.tr-st::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex: none; }
.tr-st.tr-s-wait { color: var(--bone); box-shadow: inset 0 0 0 1px var(--edge); }
.tr-st.tr-s-soon { color: var(--tr-warn); box-shadow: inset 0 0 0 1px var(--tr-warn-line); }
.tr-st.tr-s-draw { color: var(--tr-warn); background: var(--tr-warn-wash); }
.tr-st.tr-s-tech { color: var(--tr-tech); background: var(--tr-tech-wash); }
.tr-st.tr-s-late { color: var(--scarlet-ink); background: var(--wash); }
.tr-st.tr-s-out { color: var(--scarlet-ink); background: var(--wash); }
.tr-st.tr-s-out::before { display: none; }
.tr-sc-stars { white-space: nowrap; letter-spacing: .5px; font-size: 14px; }
.tr-sc-stars .tr-star-full { color: var(--tr-star); } .tr-sc-stars .tr-star-empty { color: var(--tr-star-off); }
.tr-sc { display: inline-flex; align-items: baseline; gap: 8px; white-space: nowrap; font-variant-numeric: tabular-nums lining-nums; }
.tr-sc .tr-pct { min-width: 2.9em; text-align: right; font-weight: 700; }
.tr-starn { display: none; font-weight: 700; }
.tr-medal { display: inline-grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; font: 800 17px/1 var(--display); color: var(--ash); }
.tr-medal.tr-m1 { background: var(--tr-gold); color: var(--soot); }
.tr-medal.tr-m2 { background: var(--tr-silver); color: var(--soot); }
.tr-link { border: 0; background: none; padding: 0; color: var(--bone); font: inherit; font-size: 14px; text-decoration: underline; text-decoration-color: var(--scarlet-mark); text-underline-offset: 3px; cursor: pointer; }

/* 4. Обзор: «Сейчас» -------------------------------------------------- */
.tr-now { padding: 26px 28px 10px; }
.tr-now-top { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px 32px; flex-wrap: wrap; padding: 0 0 20px; }
.tr-now h2 { margin: 6px 0 0; font: 900 52px/.9 var(--display); }
.tr-due { text-align: right; }
.tr-due-k { display: block; color: var(--ash); font-size: 14px; }
.tr-due-v { display: block; margin: 4px 0 8px; font: 800 32px/1 var(--display); }
.tr-due.tr-s-late .tr-due-v { color: var(--scarlet-ink); }
.tr-next { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr)); gap: 10px; margin: 0 0 22px; padding: 0; list-style: none; }
.tr-next li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: "tag a act" "tag b act"; align-items: center; gap: 3px 14px; padding: 13px 14px; background: var(--tr-panel-2); border-radius: var(--tr-r); font-size: 17px; min-width: 0; }
.tr-next li > :first-child { grid-area: tag; }
.tr-next .tr-a { grid-area: a; } .tr-next .tr-b { grid-area: b; }
.tr-next bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.tr-next .tr-tbd { color: var(--ash); font-weight: 500; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-next .tr-act { grid-area: act; display: flex; justify-content: flex-end; }
.tr-next li.tr-s-late { box-shadow: inset 4px 0 0 var(--scarlet-mark); }
.tr-now-f { margin: 0; padding: 14px 0 6px; border-top: 1px solid var(--tr-line); color: var(--ash); font-size: 15px; }
.tr-now-f b { color: var(--bone); font-weight: 600; }

/* Обзор: чемпион */
.tr-champ { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 12px 32px; padding: 36px 36px 34px; background: var(--tr-gold-wash); border: 1px solid var(--tr-gold-line); border-radius: var(--tr-r); }
.tr-champ-cup { width: 112px; height: 112px; color: var(--tr-gold); }
.tr-champ-k { display: block; color: var(--tr-gold); font-size: 17px; font-weight: 600; }
.tr-champ-n { display: block; margin: 6px 0 14px; font: 800 76px/1 var(--text); color: var(--tr-gold); overflow-wrap: anywhere; }
.tr-champ-s { display: flex; align-items: center; gap: 10px 14px; flex-wrap: wrap; margin: 0; font-size: 17px; color: var(--bone); }
.tr-champ-s bdi { font-weight: 700; }
.tr-streak { display: inline-flex; align-items: center; height: 30px; padding: 0 12px; border-radius: 4px; background: var(--tr-gold); color: var(--soot); font-weight: 700; font-size: 14.5px; }

/* 5. Группы ----------------------------------------------------------- */
.tr-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 470px), 1fr)); gap: 16px; align-items: start; }
.tr-gc { padding: 16px 18px 8px; min-width: 0; }
.tr-gc-h { display: flex; align-items: center; gap: 12px; margin: 0 0 6px; }
.tr-gc-h h3 { margin: 0; font: 800 28px/1 var(--display); }
.tr-gt { width: 100%; border-collapse: collapse; font-size: 15.5px; font-variant-numeric: tabular-nums lining-nums; }
.tr-gt th { padding: 8px 8px; font-size: 13px; font-weight: 600; color: var(--ash); text-align: right; border-bottom: 1px solid var(--tr-line); white-space: nowrap; }
.tr-gt td { padding: 10px 8px; text-align: right; border-bottom: 1px solid var(--tr-line); white-space: nowrap; }
.tr-gt tr:last-child td { border-bottom: 0; }
.tr-gt .tr-pos { width: 44px; text-align: center; padding-left: 4px; padding-right: 4px; }
.tr-gt .tr-nm { width: 100%; max-width: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; font-weight: 600; font-size: 16.5px; }
.tr-gt .tr-nm .tr-st { margin-left: 8px; vertical-align: 1px; }
.tr-gt .tr-w { font-weight: 700; color: var(--bone); }
.tr-gt td:not(.tr-nm):not(.tr-pos):not(.tr-w) { color: var(--ash); }
.tr-gt tr.tr-q td { background: var(--tr-ok-wash); }
.tr-gt tr.tr-q td:first-child { box-shadow: inset 4px 0 0 var(--tr-ok); }
.tr-gt tr.tr-dq td, .tr-gt tr.tr-dq td.tr-w { color: var(--faint); }
.tr-gt tr.tr-dq .tr-nm bdi { text-decoration: line-through; text-decoration-color: var(--faint); }
.tr-legend { display: flex; gap: 8px 22px; flex-wrap: wrap; margin: 14px 2px 0; color: var(--ash); font-size: 14px; }
.tr-legend span { display: inline-flex; align-items: center; gap: 8px; }
.tr-legend i { width: 14px; height: 14px; border-radius: 3px; background: var(--tr-ok-wash); box-shadow: inset 4px 0 0 var(--tr-ok); }
.tr-note { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin: 6px 0 10px; padding: 10px 12px; border-radius: 4px; background: var(--tr-warn-wash); box-shadow: inset 4px 0 0 var(--tr-warn); color: var(--bone); font-size: 14.5px; line-height: 1.4; }
.tr-note b { color: var(--tr-warn); font-weight: 700; }

/* 6. Карточка боя (вид «Бои» и окно подробностей) -------------------- */
.tr-filter { display: flex; gap: 6px; flex-wrap: wrap; margin: 0 0 22px; }
.tr-chipbtn { height: 34px; padding: 0 14px; border-radius: 4px; border: 1px solid var(--tr-line); background: var(--tr-panel); color: var(--ash); font: 600 14.5px/1 var(--text); cursor: pointer; display: inline-flex; align-items: center; gap: 8px; }
.tr-chipbtn:hover { color: var(--bone); border-color: var(--edge); }
.tr-chipbtn[aria-pressed="true"] { background: var(--bone); color: var(--soot); border-color: var(--bone); }
.tr-chipbtn .tr-n { font-variant-numeric: tabular-nums; opacity: .8; }
.tr-sec { margin: 0 0 30px; }
.tr-sec-h { display: flex; align-items: baseline; gap: 6px 16px; flex-wrap: wrap; margin: 0 0 12px; }
.tr-sec-h h3 { margin: 0; font: 800 26px/1 var(--display); }
.tr-when { color: var(--ash); font-size: 14.5px; }
.tr-when.tr-s-late { color: var(--scarlet-ink); }
.tr-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr)); gap: 12px; }
.tr-mc { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: "tag rows act" ". foot foot"; column-gap: 0; min-width: 0; padding: 8px 16px; background: var(--tr-panel); border: 1px solid var(--tr-line); border-radius: var(--tr-r); }
.tr-mc.tr-notag { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "rows act" "foot foot"; }
.tr-mc-act { grid-area: act; align-self: center; margin-left: 12px; }
.tr-mc > .tr-gb, .tr-mc > .tr-rl { grid-area: tag; align-self: center; margin-right: 14px; }
.tr-mc-rows { grid-area: rows; min-width: 0; }
.tr-mc.tr-s-wait { box-shadow: inset 4px 0 0 var(--tr-wire); }
.tr-mc.tr-s-late { box-shadow: inset 4px 0 0 var(--scarlet-mark); border-color: var(--tr-late-line); }
.tr-mc.tr-s-draw { box-shadow: inset 4px 0 0 var(--tr-warn); }
.tr-mc.tr-s-tech { box-shadow: inset 4px 0 0 var(--tr-tech); }
.tr-p { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 2px 12px; padding: 8px 0; }
.tr-p + .tr-p { border-top: 1px solid var(--tr-line); }
.tr-p-n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 17px; font-weight: 600; }
.tr-p.tr-win .tr-p-n { font-weight: 700; }
.tr-p.tr-lose .tr-p-n, .tr-p.tr-lose .tr-pct { color: var(--ash); font-weight: 500; }
.tr-p-ban { grid-column: 1 / -1; color: var(--faint); font-size: 13px; line-height: 1.35; }
.tr-p .tr-tbd { color: var(--faint); font-weight: 500; }
.tr-mc-f { grid-area: foot; display: flex; align-items: center; gap: 8px 12px; flex-wrap: wrap; padding: 4px 0 4px; color: var(--ash); font-size: 14px; }
.tr-mc-f:empty { display: none; }
.tr-mc-f .tr-act { margin-left: auto; }
.tr-when.tr-s-soon { color: var(--tr-warn); }

/* 7. Сетка плей-офф --------------------------------------------------- */
.tr-rsw { display: none; gap: 6px; flex-wrap: wrap; margin: 0 0 14px; }
.tr-brw { overflow-x: auto; overscroll-behavior-x: contain; padding: 2px 2px 14px; }
.tr-br { --col: 284px; --cup: 200px; --gap: 44px; --lw: 2px; display: grid; grid-template-columns: repeat(var(--cols), var(--col)) var(--cup); grid-template-rows: auto; grid-auto-rows: 1fr; column-gap: var(--gap); width: max-content; }
.tr-br-h { grid-row: 1; padding: 0 0 12px; min-width: 0; }
.tr-br-h b { display: block; font: 800 22px/1.05 var(--display); }
.tr-br-h span { display: block; margin-top: 3px; color: var(--ash); font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tr-br-h span.tr-s-late { color: var(--scarlet-ink); }
.tr-br-s { position: relative; display: flex; align-items: center; padding: 7px 0; min-width: 0; }
.tr-br-s > * { width: 100%; }
/* линии: каждая ячейка рисует свой выход вправо и вход слева, обе половины пары встречаются на границе ячеек */
.tr-br-s.tr-out::after { content: ""; position: absolute; left: 100%; width: calc(var(--gap) / 2); border: 0 solid var(--tr-wire); }
.tr-br-s.tr-out.tr-top::after { top: calc(50% - var(--lw) / 2); bottom: 0; border-top-width: var(--lw); border-right-width: var(--lw); }
.tr-br-s.tr-out.tr-bot::after { top: 0; bottom: calc(50% - var(--lw) / 2); border-bottom-width: var(--lw); border-right-width: var(--lw); }
.tr-br-s.tr-out.tr-end::after { top: calc(50% - var(--lw) / 2); width: var(--gap); border-top-width: var(--lw); }
.tr-br-s.tr-join::before { content: ""; position: absolute; right: 100%; top: calc(50% - var(--lw) / 2); width: calc(var(--gap) / 2); border-top: var(--lw) solid var(--tr-wire); }
.tr-br-s.tr-on::after { border-color: var(--tr-wire-on); }
.tr-br-s.tr-join-on::before { border-top-color: var(--tr-wire-on); }
.tr-br-s.tr-gold::after { border-color: var(--tr-gold); }
.tr-br-s.tr-join-gold::before { border-top-color: var(--tr-gold); }
.tr-br-s.tr-bye::after { border-style: dashed; }
/* карточка пары в сетке */
.tr-bc { display: grid; grid-template-columns: minmax(0, 1fr) auto; min-width: 0; background: var(--tr-panel); border: 1px solid var(--tr-line); border-radius: var(--tr-r); overflow: hidden; }
.tr-bc:hover { border-color: var(--edge); }
.tr-bc.tr-s-late { border-color: var(--tr-late-line); box-shadow: inset 4px 0 0 var(--scarlet-mark); }
.tr-bc.tr-s-draw { box-shadow: inset 4px 0 0 var(--tr-warn); }
.tr-bc-main { display: block; min-width: 0; padding: 0; border: 0; background: none; color: var(--bone); font: inherit; text-align: left; cursor: pointer; }
.tr-bc-act { display: flex; align-items: center; padding: 0 10px 0 2px; }
.tr-bc-f { grid-column: 1 / -1; }
.tr-bc-p { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px; min-height: 40px; padding: 0 10px; }
.tr-bc-p.tr-noseed { grid-template-columns: minmax(0, 1fr) auto; }
.tr-bc-p + .tr-bc-p { border-top: 1px solid var(--tr-line); }
.tr-bc-p bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15.5px; font-weight: 600; }
.tr-bc-p.tr-win { background: var(--tr-panel-2); }
.tr-bc-p.tr-win bdi { font-weight: 700; }
.tr-bc-p.tr-lose bdi, .tr-bc-p.tr-lose .tr-pct { color: var(--ash); font-weight: 500; }
.tr-bc-p.tr-is-champ bdi { color: var(--tr-gold); }
.tr-bc-p .tr-tbd { color: var(--faint); font-size: 14px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-bc-p .tr-sc-stars { font-size: 13px; }
.tr-bc-f { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; border-top: 1px solid var(--tr-line); color: var(--ash); font-size: 13px; }
.tr-bc.tr-bye { display: block; background: transparent; border-style: dashed; border-color: var(--tr-wire); }
.tr-bc.tr-bye:hover { border-color: var(--tr-wire); }
.tr-cup { display: grid; justify-items: center; gap: 6px; padding: 18px 12px 16px; text-align: center; border-radius: var(--tr-r); border: 1px dashed var(--tr-wire); color: var(--ash); }
.tr-cup svg { width: 40px; height: 40px; }
.tr-cup b { font-size: 14px; font-weight: 600; }
.tr-cup bdi { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 20px; font-weight: 800; }
.tr-cup.tr-won { border: 1px solid var(--tr-gold-line); background: var(--tr-gold-wash); color: var(--tr-gold); }
.tr-cup.tr-won b { color: var(--tr-gold); }
.tr-br .tr-hl { outline: 2px solid var(--bone); outline-offset: -2px; }
.tr-br.tr-s16 { --col: 228px; --cup: 172px; --gap: 36px; }
.tr-br.tr-s32 { --col: 214px; --cup: 160px; --gap: 32px; }   /* наведение на игрока: его путь */

/* окно подробностей боя: разметка старого dialog() (.tr-dlg, .tr-dlg-h, .tr-dlg-b, .tr-x), стили в разделе 12 */

/* 8. Правила ---------------------------------------------------------- */
.tr-rules { columns: 2 380px; column-gap: 56px; max-width: 1100px; }
.tr-rule { break-inside: avoid; padding: 0 0 22px; }
.tr-rules h3 { margin: 0 0 10px; font: 800 26px/1.05 var(--display); }
.tr-rules p, .tr-rules li { font-size: 16.5px; line-height: 1.55; }
.tr-rules p { margin: 0 0 10px; }
.tr-rules ul { margin: 0; padding-left: 22px; }
.tr-rules li { margin: 0 0 8px; }
.tr-rules li::marker { color: var(--scarlet-mark); }
.tr-rules .tr-fmts { margin: 0 0 12px; }
.tr-rules .tr-tag { box-shadow: inset 0 0 0 1px var(--tr-line); }
.tr-orgin { margin: 12px 0 0; color: var(--faint); font-size: 14px; }

/* 9. Организатор ------------------------------------------------------ */
.tr-manage { margin: 20px 0 0; padding: 14px 18px; }
.tr-manage summary { cursor: pointer; color: var(--ash); font-size: 15px; font-weight: 600; }
.tr-manage .tr-row { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0 0; }
.tr-manage ol { margin: 12px 0 0; padding-left: 20px; max-height: 280px; overflow: auto; color: var(--ash); font-size: 14px; line-height: 1.5; }
.btn.danger { border-color: #7a2a31; color: var(--scarlet-ink); }

/* 10. Телефон --------------------------------------------------------- */
@media (max-width: 760px) {
  .tr-hero { padding: 20px 16px 18px 22px; margin: 0 0 12px; }
  .tr-hero::before { width: 5px; }
  .tr-hero h1 { font-size: 42px; }
  .tr-fmts { margin-top: 14px; }
  .tr-stages { margin-top: 22px; }
  .tr-stage { padding: 30px 4px 0 0; }
  .tr-stage::before { left: 28px; right: 4px; top: 10px; }
  .tr-dot { width: 22px; height: 22px; }
  .tr-dot svg { width: 12px; height: 12px; }
  .tr-stage-n { font-size: 12.5px; }
  .tr-stage-s, .tr-stage.tr-gold .tr-stage-s { font-size: 13.5px; }
  .tr-nav { display: grid; grid-template-columns: repeat(var(--tabs, 5), minmax(0, 1fr)); width: 100%; margin: 0 0 18px; position: sticky; top: 0; z-index: 5; box-shadow: 0 6px 12px rgb(19 17 16 / .9); }
  .tr-nav-b { padding: 0 4px; font-size: 14.5px; height: 40px; }
  .tr-now { padding: 18px 16px 6px; }
  .tr-now h2 { font-size: 42px; }
  .tr-now-top { padding-bottom: 16px; }
  .tr-due { text-align: left; }
  .tr-due-v { font-size: 28px; }
  .tr-next li { font-size: 16px; padding: 12px; }
  .tr-champ { grid-template-columns: 1fr; padding: 24px 20px; gap: 6px; }
  .tr-champ-cup { width: 72px; height: 72px; }
  .tr-champ-n { font-size: 52px; margin-bottom: 12px; }
  .tr-gc { padding: 14px 12px 6px; }
  .tr-gt { font-size: 15px; }
  .tr-gt th, .tr-gt td { padding-left: 6px; padding-right: 6px; }
  .tr-gt .tr-nm { font-size: 15.5px; }
  .tr-gt .tr-nm .tr-st { margin-left: 6px; padding: 0 6px; }
  .tr-sec-h h3 { font-size: 24px; }
  .tr-mc { padding: 6px 12px; }
  .tr-mc > .tr-gb, .tr-mc > .tr-rl { margin-right: 12px; }
  .tr-rsw { display: flex; }
  .tr-brw { margin: 0 -16px; padding: 2px 16px 14px; scroll-padding: 0 16px; }
  .tr-br, .tr-br.tr-s16, .tr-br.tr-s32 { --col: 262px; --cup: 150px; --gap: 26px; }
  .tr-bc .tr-sc-stars { display: none; }
  .tr-bc .tr-starn { display: inline; }
  .tr-mc-act { margin-left: 10px; }
  .tr-rules p, .tr-rules li { font-size: 16px; }
}

/* 11. PDF: подвкладки становятся разделами подряд -------------------- */
body.print .tr-nav, body.print .tr-rsw, body.print .tr-filter, body.print .tr-act, body.print .tr-tools,
body.print .tr-manage, body.print .tr-orgin { display: none !important; }
body.print .tr-view, body.print .tr-view[hidden] { display: block; margin: 0 0 64px; }
body.print .tr-vh { display: block; margin: 0 0 22px; padding: 0 0 12px; border-bottom: 2px solid var(--rule-strong); }
body.print .tr-vh h2 { margin: 0; font: 900 56px/.9 var(--display); }
body.print .tr-hero { margin-bottom: 56px; }
body.print .tr-next { display: none; }   /* в PDF пары и так есть в «Бои групп» и в сетке */
body.print .tr-hero h1 { display: none; }
body.print .tr-hero .tr-fmts { margin-top: 0; }
body.print .tr-brw { overflow: visible; padding: 0; }
body.print .tr-br { --col: 266px; --cup: 172px; --gap: 40px; }   /* 1104 px поля листа: 8 участников влезают; 16 тоже (s16), 32 расширяют лист */
body.print .tr-br.tr-s16 { --col: 200px; --cup: 150px; --gap: 32px; }
body.print .tr-br.tr-s32 { --col: 186px; --cup: 140px; --gap: 28px; }
body.print .tr-cards { grid-template-columns: repeat(3, minmax(0, 1fr)); }
body.print .tr-groups { grid-template-columns: repeat(2, minmax(0, 1fr)); }
body.print .tr-mc, body.print .tr-gc, body.print .tr-bc, body.print .tr-now, body.print .tr-champ, body.print .tr-br { break-inside: avoid; }
body.print .tr-p-n { font-size: 18px; } body.print .tr-gt { font-size: 17px; } body.print .tr-gt .tr-nm { font-size: 18px; }
body.print .tr-rules p, body.print .tr-rules li { font-size: 18px; }

/* 12. Окна и мастер подготовки: правила старого css из tournament.js, которые этот вид не заменяет
   (окна колёс и жеребьёвок с раскладкой .tr-wl, ввод результата, ключ, списки, мастер подготовки).
   Подробности боя открываются тем же dialog(). Если старый css с тех пор менялся, берите его новые правила окон. */
.tr-small { color: var(--ash); font-size: 13.5px; }
.tr-err { color: var(--scarlet-ink); font-size: 14px; margin: 0 0 12px; }
.tr-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 12px 0 0; }
.tr-row-sm .btn { font-weight: 500; }
.tr-in { height: 38px; padding: 0 10px; border: 1px solid var(--edge); border-radius: 3px; background: var(--coal); color: var(--bone); font: inherit; min-width: 0; }
.tr-ta { height: auto; padding: 8px 10px; width: 100%; resize: vertical; font-size: 13.5px; line-height: 1.4; }
.tr-num { width: 84px; }
.tr-lbl { display: inline-flex; align-items: center; gap: 8px; color: var(--ash); font-size: 13.5px; }
.tr-block { display: grid; gap: 6px; margin: 10px 0 0; }
.tr-ol { margin: 8px 0; padding-left: 22px; color: var(--bone); font-size: 14.5px; line-height: 1.55; }
.tr-setup { display: grid; gap: 14px; margin: 0 0 40px; max-width: 1000px; }
.tr-step { border: 1px solid var(--rule-strong); border-radius: var(--r); padding: 16px 18px 18px; background: var(--coal); }
.tr-step.off { opacity: .5; }
.tr-step.cur { box-shadow: inset 3px 0 0 var(--scarlet-mark); }
.tr-step-h h3 { font: 800 24px/1 var(--display); margin: 0 0 10px; display: flex; align-items: center; gap: 12px; }
.tr-step-n { display: inline-flex; width: 30px; height: 30px; align-items: center; justify-content: center; border-radius: 50%; border: 1.5px solid var(--bone); font: 800 18px/1 var(--display); }
.tr-step.ok .tr-step-n { background: var(--bone); color: var(--soot); }
.tr-checks { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 4px 16px; margin: 10px 0 4px; }
.tr-check { display: flex; align-items: center; gap: 8px; padding: 6px 0; font-size: 14.5px; cursor: pointer; min-width: 0; }
.tr-check bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-layouts { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; }
.tr-lo { text-align: left; display: grid; gap: 6px; padding: 14px 16px; border: 1px solid var(--rule-strong); border-radius: var(--r); background: var(--soot); color: var(--bone); font: inherit; cursor: pointer; }
.tr-lo b { font: 800 22px/1 var(--display); display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.tr-lo b .chip { font: 600 12px/1 var(--sans, inherit); }
.tr-lo span { color: var(--ash); font-size: 13.5px; line-height: 1.4; }
.tr-lo:hover { border-color: var(--ash); }
.tr-lo.sel { border-color: var(--bone); box-shadow: inset 3px 0 0 var(--scarlet-mark); }
.tr-format { border-left: 4px solid var(--scarlet-mark); padding: 4px 0 4px 20px; margin: 0 0 40px; max-width: 900px; }
.tr-step .tr-format { margin: 0 0 6px; }
.tr-format-k { color: var(--ash); font-size: 13.5px; }
.tr-format h2 { font: 900 46px/.95 var(--display); margin: 6px 0 10px; }
.tr-format p { margin: 0; color: var(--bone); font-size: 15.5px; line-height: 1.5; max-width: 72ch; }
.tr-format-x { display: grid; gap: 10px; margin: 14px 0 0; }
.tr-chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.tr-dt { height: 30px; font-size: 13px; padding: 0 6px; }
.tr-dlg { background: var(--soot); color: var(--bone); border: 1px solid var(--rule-strong); border-radius: 4px; padding: 0; width: min(560px, 96vw); max-height: 94vh; overflow: auto; }
.tr-dlg.wide { width: min(1080px, 96vw); }
.tr-dlg::backdrop { background: rgb(8 7 6 / .78); }
.tr-dlg-h { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--rule-strong); position: sticky; top: 0; background: var(--soot); z-index: 1; }
.tr-dlg-h h3 { margin: 0; font: 800 24px/1.05 var(--display); overflow-wrap: anywhere; }
.tr-x { border: 0; background: none; color: var(--ash); font-size: 28px; line-height: 1; cursor: pointer; padding: 0 4px; }
.tr-x:hover { color: var(--bone); }
.tr-dlg-b { padding: 14px 18px 20px; }
.tr-dlg-b > p { margin: 0 0 10px; font-size: 14.5px; line-height: 1.5; }
.tr-dlg .tr-wl-side .tr-row { justify-content: flex-start; margin: 0; }
.tr-wheel { display: block; max-width: 100%; }
.tr-res { min-height: 30px; text-align: left; }
.tr-res > .tr-res-k:only-child { font-size: 14.5px; color: var(--ash); }
.tr-res-k { color: var(--ash); font-size: 13.5px; }
.tr-res-n { font: 900 40px/1 var(--display); margin: 4px 0 6px; overflow-wrap: anywhere; }
.tr-res p { margin: 0 auto; max-width: 60ch; color: var(--ash); font-size: 14px; }
.tr-dlg .tr-row { justify-content: center; }
.tr-gboxes, .tr-teams { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 12px 0 0; }
.tr-gbox, .tr-team { border: 1px solid var(--rule-strong); border-radius: var(--r); padding: 8px 10px; font-size: 14px; display: grid; gap: 4px; min-width: 0; }
.tr-gbox > *, .tr-team > * { min-width: 0; }
.tr-gbox ul { margin: 4px 0 0; padding: 0; list-style: none; display: grid; gap: 2px; }
.tr-gbox li { display: grid; grid-template-columns: 26px minmax(0, 1fr); gap: 6px; align-items: baseline; padding: 1px 4px; border-radius: 2px; }
.tr-gbox li bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-gbox li.new { background: var(--scarlet); color: var(--bone); }
.tr-gbox li.new .tr-slot { color: var(--bone); }
.tr-pairs { display: grid; gap: 6px; margin: 12px 0 0; }
.tr-pair { display: grid; grid-template-columns: 24px minmax(0, 1fr) auto minmax(0, 1fr); gap: 10px; align-items: center; padding: 6px 10px; border: 1px solid var(--rule); border-radius: var(--r); font-size: 14px; }
.tr-pair bdi, .tr-pair span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-pair-n { color: var(--ash); }
.tr-sides { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 10px 0 0; }
.tr-side { border: 1px solid var(--rule-strong); border-radius: var(--r); padding: 12px; display: grid; gap: 10px; align-content: start; }
.tr-side-n { font: 800 22px/1.05 var(--display); overflow-wrap: anywhere; }
.tr-att { display: grid; gap: 8px; }
.tr-att-n { color: var(--ash); font-size: 13.5px; }
.tr-stars { display: flex; gap: 6px; }
.tr-stars .btn { flex: 1; justify-content: center; padding: 0; height: 38px; }
.tr-stars .btn.sel { background: var(--bone); color: var(--soot); border-color: var(--bone); }
.tr-bans { display: grid; gap: 8px; margin: 12px 0 0; }
.print-only { display: none; }
body.print .print-only { display: inline; }
@media (max-width: 760px) {
  .tr-sides { grid-template-columns: 1fr; }
  .tr-format h2 { font-size: 36px; }
}
.tr-wl { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 18px 28px; align-items: center; }
.tr-wl.nowheel { grid-template-columns: 1fr; }
.tr-wl.nowheel .tr-wl-wheel { display: none; }
.tr-wl-wheel { display: flex; justify-content: center; min-width: 0; }
.tr-wl-side { display: grid; gap: 14px; align-content: center; min-width: 0; }
.tr-dlg .tr-wl-side .tr-row { justify-content: flex-start; margin: 0; }
@media (max-width: 760px) {
  .tr-wl { grid-template-columns: 1fr; }
  .tr-dlg .tr-wl-side .tr-row { justify-content: center; }
}
/* 13. Пустой месяц, подготовка для зрителя, строки сообщений, текст результата у колеса, мастер в новых цветах (добавлено при переносе) */
.tr-setup { max-width: none; }
.tr-step { background: var(--tr-panel); border: 1px solid var(--tr-line); border-radius: var(--tr-r); }
.tr-step.cur { box-shadow: inset 4px 0 0 var(--scarlet-mark); }
.tr-step.ok .tr-step-n { background: var(--tr-ok); border-color: var(--tr-ok); color: var(--soot); }
.tr-lo { background: var(--tr-panel-2); border-color: var(--tr-line); border-radius: var(--tr-r); }
.tr-lo.sel { border-color: var(--bone); box-shadow: inset 4px 0 0 var(--scarlet-mark); }
.tr-check input, .tr-dlg input[type=checkbox] { accent-color: var(--bone); width: 16px; height: 16px; }
.tr-fline { display: grid; gap: 10px; margin: 0 0 4px; }
.tr-fline p { margin: 0; color: var(--ash); font-size: 15px; line-height: 1.5; max-width: 80ch; }
.tr-fline p b { color: var(--bone); }
.tr-wl-side .tr-res p { margin: 0; }
@media (max-width: 760px) { .tr-wl-side .tr-res { text-align: center; } .tr-wl-side .tr-res p { margin: 0 auto; } }
.tr-empty { padding: 22px 24px; color: var(--ash); font-size: 15.5px; }
.tr-empty p { margin: 0; }
.tr-empty .tr-row { margin-top: 14px; }
.tr-ready { padding: 22px 24px 24px; }
.tr-ready h2 { font: 800 30px/1 var(--display); margin: 0 0 10px; }
.tr-ready-list { list-style: none; margin: 10px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 6px 18px; }
.tr-ready-list li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15.5px; font-weight: 600; }
.tr-msgline { margin: -4px 0 14px; }
.tr .tr-err { margin: -4px 0 14px; }
/* 14. Шоу жеребьёвки: экран как в телеэфире (тёмная сцена, прожектор, VS) */
html.tr-noscroll, html.tr-noscroll body { overflow: hidden; }
.tr-show { --tr-show-cell: #1c1614; position: fixed; inset: 0; z-index: 2000; display: flex; flex-direction: column; color: var(--bone); overflow: hidden;
  background: radial-gradient(120% 85% at 50% 28%, #3b1219 0%, #1a0f0f 44%, #0b0908 100%);
  padding: max(18px, env(safe-area-inset-top)) 30px max(18px, env(safe-area-inset-bottom)); }
.tr-show::before { content: ""; position: absolute; left: 50%; top: -30vmax; width: 80vmax; height: 80vmax; transform: translateX(-50%); pointer-events: none;
  background: radial-gradient(closest-side, rgba(255, 110, 120, .12), transparent 72%); }
.tr-show-flash { position: absolute; inset: 0; background: #ff2a43; opacity: 0; pointer-events: none; }
.tr-show-top { position: relative; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.tr-show-prog { display: flex; gap: 4px; margin: 16px auto 0; flex: 0 1 auto; min-width: 0; max-width: 42vw; flex-wrap: nowrap; overflow: hidden; }
.tr-show-prog i { flex: 0 1 24px; width: 24px; min-width: 4px; height: 4px; border-radius: 2px; background: rgba(236, 228, 213, .16); }
.tr-show-prog i.on { background: var(--scarlet-mark); box-shadow: 0 0 8px rgba(218, 42, 67, .6); }
/* широкий экран: внизу пустая сетка, пары встают в неё по одной, в конце линии загораются и кубок светится */
.tr-show-wide .tr-show-stage { min-height: 232px; padding: 4px 0 10px; }
.tr-show-wide .tr-vs-plate { padding: 14px 22px; }
.tr-show-wide .tr-vs-n { font-size: clamp(28px, 3.2vw, 46px); }
.tr-show-br { margin: 0 auto; }
.tr-show-br .tr-br-h { padding-bottom: 8px; }
.tr-show-br .tr-br-h b { font-size: 17px; color: var(--ash); }
.tr-show-br .tr-br-s { padding: 4px 0; }
.tr-show-board-br { display: block; }
.tr-show-bc { display: block; border-style: dashed; background: rgba(28, 22, 20, .55); }
.tr-show-bc:hover { border-color: var(--tr-line); }
.tr-show-bc .tr-bc-p { min-height: 25px; padding: 0 9px; }
.tr-show-bc .tr-bc-p bdi { font-size: 14px; }
.tr-show-bc.on { border-style: solid; border-color: #5c3c35; background: var(--tr-panel); }
.tr-show:not(.ff) .tr-show-bc.on { animation: trCard .65s ease-out; }
@keyframes trCard { from { transform: scale(.94); background: #6a1b27; } to { transform: none; background: var(--tr-panel); } }
.tr-show-bc.tr-show-free .tr-bc-p + .tr-bc-p bdi { color: var(--tr-gold); font-weight: 600; }
.tr-show-br .tr-br-s.tr-out::after, .tr-show-br .tr-br-s.tr-join::before { transition: border-color .7s ease; }
.tr-show-br .tr-cup { transition: background .6s ease, color .6s ease, box-shadow .6s ease, border-color .6s ease; }
.tr-show-br.lit .tr-br-s.tr-out::after { border-color: var(--tr-wire-on); }
.tr-show-br.lit .tr-br-s.tr-join::before { border-top-color: var(--tr-wire-on); }
.tr-show-br.lit .tr-cup { border: 1px solid var(--tr-gold-line); background: var(--tr-gold-wash); color: var(--tr-gold); box-shadow: 0 0 36px rgba(235, 187, 79, .35); }
.tr-show-kick { display: inline-block; font: 800 13px/1 var(--text); letter-spacing: .22em; text-transform: uppercase; color: var(--scarlet-ink); }
.tr-show-live { display: inline-flex; align-items: center; gap: 8px; }
.tr-show-live::before { content: ""; width: 9px; height: 9px; border-radius: 50%; background: var(--scarlet-ink); box-shadow: 0 0 10px var(--scarlet-ink); animation: trLive 1.2s ease-in-out infinite; }
@keyframes trLive { 50% { opacity: .25; } }
.tr-show-t h2 { margin: 6px 0 4px; font: 900 46px/.9 var(--display); text-transform: uppercase; letter-spacing: .02em; }
.tr-show-t p { margin: 0; color: var(--ash); font-size: 15px; }
.tr-show-tools { display: flex; gap: 8px; align-items: center; }
.tr-show-x { border: 0; background: none; color: var(--ash); font-size: 36px; line-height: 1; cursor: pointer; padding: 0 6px; }
.tr-show-x:hover { color: var(--bone); }
.tr-show-stage { position: relative; flex: none; min-height: 310px; display: grid; place-items: center; padding: 16px 0 20px; }
.tr-show-intro { display: grid; gap: 26px; justify-items: center; width: 100%; overflow: hidden; }
.tr-show-big { font: 900 clamp(64px, 12vw, 150px)/.85 var(--display); text-transform: uppercase; text-shadow: 0 0 46px rgba(218, 42, 67, .5); }
.tr-show-tick { width: 100%; overflow: hidden; -webkit-mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent); mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent); }
.tr-show-tick-in { display: flex; gap: 30px; width: max-content; animation: trTick 10s linear infinite; color: var(--ash); font: 700 18px/1 var(--text); white-space: nowrap; }
@keyframes trTick { to { transform: translateX(-50%); } }
.tr-vs { width: min(1100px, 100%); display: grid; gap: 16px; justify-items: center; }
.tr-vs-k { font: 800 14px/1 var(--text); letter-spacing: .22em; text-transform: uppercase; color: var(--ash); }
.tr-vs-row { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 24px; }
.tr-vs-plate { position: relative; min-width: 0; padding: 22px 26px; display: grid; gap: 6px; border-radius: 6px; border: 1px solid #4d3230;
  background: linear-gradient(180deg, #2c1e1c, #191211); }
.tr-vs-a { text-align: right; box-shadow: inset -6px 0 0 var(--g, var(--scarlet-mark)), 0 20px 44px rgba(0, 0, 0, .5); }
.tr-vs-b { text-align: left; box-shadow: inset 6px 0 0 var(--g, var(--scarlet-mark)), 0 20px 44px rgba(0, 0, 0, .5); }
.tr-vs-n { display: block; font: 800 clamp(30px, 4.2vw, 58px)/1.08 var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-vs-plate.spin .tr-vs-n { color: var(--faint); }
.tr-vs-g { font-size: 13.5px; color: var(--g, var(--ash)); font-weight: 800; text-transform: uppercase; letter-spacing: .14em; }
.tr-vs-x { position: relative; width: 104px; height: 104px; display: grid; place-items: center; justify-self: center; }
.tr-vs-x::before { content: ""; position: absolute; inset: 17px; transform: rotate(45deg); border-radius: 8px;
  background: linear-gradient(135deg, #ef3d57, #8e0f22); box-shadow: 0 0 38px rgba(255, 42, 67, .55), inset 0 0 0 1px rgba(255, 255, 255, .14); }
.tr-vs-x span { position: relative; font: 900 40px/1 var(--display); color: #fff; letter-spacing: .02em; text-shadow: 0 2px 6px rgba(0, 0, 0, .35); }
.tr-vs-x.tr-vs-pass { width: auto; height: auto; }
.tr-vs-x.tr-vs-pass::before { display: none; }
.tr-vs-x.tr-vs-pass span { font-size: clamp(28px, 3.4vw, 46px); color: var(--tr-gold); text-shadow: 0 0 26px rgba(235, 187, 79, .5); text-transform: uppercase; }
.tr-vs-free .tr-vs-n { font-size: clamp(20px, 2.4vw, 30px); color: var(--tr-gold); }
.tr-gd { display: grid; gap: 18px; justify-items: center; text-align: center; max-width: 100%; }
.tr-gd-n { font: 800 clamp(40px, 6vw, 80px)/1.05 var(--text); max-width: 92vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-gd.spin .tr-gd-n { color: var(--faint); }
.tr-gd-to { display: inline-flex; align-items: center; gap: 12px; font: 800 18px/1 var(--text); letter-spacing: .16em; text-transform: uppercase; color: var(--g); }
.tr-gd-to .tr-gb { background: var(--g); }
.tr-show-end { text-align: center; display: grid; gap: 10px; }
.tr-show-end h3 { margin: 0; font: 900 clamp(40px, 6vw, 76px)/.9 var(--display); text-transform: uppercase; }
.tr-show-end p { margin: 0; color: var(--ash); font-size: 16px; }
.tr-show-end .tr-row { justify-content: center; margin: 14px 0 0; }
.tr-show-end .btn { min-height: 44px; padding: 0 22px; font-size: 16px; }
.tr-show-end.bad h3 { color: var(--scarlet-ink); }
.tr-show-board { position: relative; flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 4px 2px 8px; }
.tr-show-board-pairs, .tr-show-board-teams { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr)); gap: 8px 12px; align-content: start; width: min(1100px, 100%); margin: 0 auto; }
.tr-show-pair:not(.on) .tr-show-px { color: var(--faint); opacity: .45; }
.tr-show-pair { display: grid; grid-template-columns: 24px minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 10px; min-height: 46px; padding: 0 12px;
  background: var(--tr-show-cell); border: 1px dashed #43322d; border-radius: 5px; color: var(--faint); font-size: 15px; }
.tr-show-pair.on { color: var(--bone); border: 1px solid #5c3c35; }
.tr-show-pair bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700; min-height: 1em; }
.tr-show-pa { text-align: right; }
.tr-show-pn { color: var(--ash); font-variant-numeric: tabular-nums; font-weight: 700; }
.tr-show-px { color: var(--scarlet-ink); font: 900 18px/1 var(--display); text-transform: uppercase; }
.tr-show-bye.on .tr-show-pb { color: var(--tr-gold); font-weight: 600; }
.tr-show-board-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); gap: 12px; align-content: start; }
.tr-show-grp { background: var(--tr-show-cell); border: 1px solid #3c2d29; border-top: 4px solid var(--g); border-radius: 5px; padding: 10px 12px 12px; min-width: 0; }
.tr-show-gh { display: flex; align-items: center; gap: 10px; margin: 0 0 8px; font: 800 21px/1 var(--display); text-transform: uppercase; }
.tr-show-gh .tr-gb { background: var(--g); }
.tr-show-grp ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.tr-show-slot { display: grid; grid-template-columns: 30px minmax(0, 1fr); align-items: center; gap: 8px; min-height: 32px; padding: 0 8px; border-radius: 4px; border: 1px dashed #4a3a34; }
.tr-show-slot.on { border: 1px solid transparent; background: #261d1a; }
.tr-show-slot bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700; }
.tr-show-sn { color: var(--ash); font-size: 12.5px; font-weight: 700; }
.tr-show-t1 { margin: 10px 0 0; display: grid; gap: 4px; }
.tr-show-t1:empty { display: none; }
.tr-show-t1k { font-size: 12px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--ash); }
.tr-show-t1p { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 8px; align-items: center; font-size: 13.5px; }
.tr-show-t1p bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-show-t1p bdi:first-child { text-align: right; }
.tr-show-t1r { font-size: 12.5px; color: var(--ash); text-align: center; }
.tr-show-t1p i { font-style: normal; color: var(--scarlet-ink); font-weight: 800; text-transform: uppercase; font-size: 12px; }
.tr-show-foot { position: relative; flex: none; padding: 14px 0 0; }
.tr-show-foot:empty { display: none; }
.tr-show-foot .tr-row { justify-content: center; margin: 0; }
.tr-show:not(.ff) .tr-show-pair.on { animation: trPop .6s ease-out; }
.tr-show:not(.ff) .tr-show-slot.on { animation: trSlot .75s ease-out; }
@keyframes trPop { from { transform: scale(.94); background: #6a1b27; } to { transform: none; background: var(--tr-show-cell); } }
@keyframes trSlot { from { background: var(--g); color: var(--soot); } to { background: #261d1a; color: var(--bone); } }
.tr-replay { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 14px 0 0; }
@media (max-width: 760px) {
  .tr-show { padding: max(12px, env(safe-area-inset-top)) 14px max(12px, env(safe-area-inset-bottom)); }
  .tr-show-t h2 { font-size: 30px; }
  .tr-show-prog { order: 3; flex: 1 1 100%; max-width: none; margin: 10px 0 0; }
  .tr-show-prog i { flex: 1 1 0; max-width: 28px; }
  .tr-show-t p { font-size: 13.5px; }
  .tr-show-stage { min-height: 248px; padding: 10px 0 14px; }
  .tr-vs { gap: 10px; }
  .tr-vs-row { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .tr-vs-a, .tr-vs-b { text-align: center; }
  .tr-vs-a { box-shadow: inset 0 -4px 0 var(--g, var(--scarlet-mark)), 0 12px 28px rgba(0, 0, 0, .5); }
  .tr-vs-b { box-shadow: inset 0 4px 0 var(--g, var(--scarlet-mark)), 0 12px 28px rgba(0, 0, 0, .5); }
  .tr-vs-plate { padding: 12px 14px; }
  .tr-vs-n { font-size: 28px; }
  .tr-vs-x { width: 74px; height: 74px; }
  .tr-vs-x::before { inset: 12px; }
  .tr-vs-x span { font-size: 28px; }
  .tr-show-big { font-size: 66px; }
  .tr-gd-n { font-size: 38px; }
  .tr-show-pair { min-height: 40px; font-size: 14px; }
  .tr-show-board-groups { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .tr-show-grp { padding: 8px 8px 10px; }
  .tr-show-gh { font-size: 17px; gap: 8px; margin-bottom: 6px; }
  .tr-show-gh .tr-gb { width: 22px; height: 22px; font-size: 15px; }
  .tr-show-slot { grid-template-columns: 24px minmax(0, 1fr); gap: 6px; min-height: 28px; padding: 0 6px; font-size: 13px; }
  .tr-show-t1p { font-size: 12px; gap: 4px; }
}
@media (prefers-reduced-motion: reduce) { .tr-show *, .tr-show { animation: none !important; } }

/* 15. Сообщения: плашка внизу экрана и строка внутри окна; кнопка во время сохранения */
.tr-toast { position: fixed; left: 50%; bottom: max(16px, env(safe-area-inset-bottom)); transform: translate(-50%, 140%); z-index: 1500; max-width: min(560px, calc(100vw - 24px));
  padding: 12px 18px; border-radius: 6px; background: #241d1a; color: var(--bone); border: 1px solid var(--tr-line); box-shadow: 0 12px 30px rgba(0, 0, 0, .5);
  font-size: 15px; line-height: 1.35; opacity: 0; transition: transform .25s ease, opacity .25s ease; pointer-events: none; }
.tr-toast.on { transform: translate(-50%, 0); opacity: 1; }
.tr-toast.ok { border-color: var(--tr-ok-line); }
.tr-toast.ok::before { content: "✓ "; color: var(--tr-ok); font-weight: 800; }
.tr-toast.err { border-color: var(--tr-late-line); background: var(--wash); color: var(--scarlet-ink); }
.tr-toast.busy { color: var(--ash); }
body.print .tr-toast { display: none !important; }
.tr-dlg-msg { margin: 0 0 12px; padding: 10px 12px; border-radius: 4px; background: var(--tr-panel-2); font-size: 14.5px; line-height: 1.4; }
.tr-dlg-msg.err { background: var(--wash); color: var(--scarlet-ink); }
.tr-dlg-msg.ok { color: var(--tr-ok); }
.tr-dlg-msg.busy { color: var(--ash); }
.btn[aria-busy="true"] { opacity: .6; cursor: progress; }
.btn:disabled { cursor: not-allowed; }
.tr-quals { list-style: none; margin: 4px 0 18px; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.tr-quals li { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px 0 8px; border-radius: 4px; background: var(--tr-panel-2); font-weight: 700; font-size: 15.5px; max-width: 100%; }
.tr-quals bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { .tr-toast { transition: none; } }

/* 16. Сетка: пропуск первого раунда не рисуем, карточка организатора целиком нажимается */
.tr-br-s.tr-ghost { visibility: hidden; }
.tr-br-s.tr-nojoin::before { display: none; }
.tr-free { color: var(--tr-gold); font-weight: 600; }
.tr-bc-go { grid-column: 1 / -1; display: block; width: 100%; min-height: 36px; padding: 0 10px; border: 0; border-top: 1px solid var(--tr-line);
  background: var(--tr-panel-2); color: var(--bone); font: 700 13.5px/1 var(--text); cursor: pointer; box-shadow: inset 3px 0 0 var(--scarlet-mark); }
.tr-bc-go:hover, .tr-bc-open .tr-bc-main:hover + .tr-bc-go { background: #3a2420; }
.tr-bc-open { border-color: #5c3c35; }
.tr-bc-p.tr-empty-p { min-height: 40px; }

/* 17. Окно результата, телефон: крупные цели касания, мастер компактнее */
.tr-verdict { margin: 10px 0 0; min-height: 1.4em; font-size: 15px; font-weight: 700; color: var(--bone); }
.tr-verdict.win { color: var(--tr-ok); }
.tr-verdict.draw { color: var(--tr-warn); }
.tr-verdict.bad { color: var(--scarlet-ink); font-weight: 600; }
.tr-tech { padding: 10px 0 0; border-top: 1px dashed var(--tr-line); }
.tr-pickbar { margin: 0 0 6px; }
.tr-pickn { font-size: 15px; color: var(--ash); margin-right: 6px; }
.tr-pickn b { color: var(--bone); font-size: 18px; }
.tr-tsw { display: flex; margin: 0 0 12px; }
.tr-step.off { padding-top: 12px; padding-bottom: 12px; }
.tr-step.off .tr-step-h h3 { margin: 0; font-size: 20px; }
.tr { --tr-r: 4px; }
@media (max-width: 760px) {
  .tr .btn, .tr-dlg .btn, .tr-show .btn { min-height: 44px; }
  .tr .tr-link, .tr-dlg .tr-link { display: inline-block; padding: 10px 0; }
  .tr-chipbtn { height: 40px; }
  .tr-bc-go { min-height: 44px; font-size: 14.5px; }
  .tr-manage summary { padding: 10px 0; }
  .tr-check { min-height: 40px; }
  .tr-check input { width: 20px; height: 20px; }
  .tr-hero h1 { font-size: 36px; }
  .tr-stages { margin-top: 16px; }
}
`;
  if (!document.getElementById('tour-css')) document.head.appendChild(h('style', {id: 'tour-css'}, css));
  // ---------- PDF турнира: только сетка (пока идут группы, таблицы групп). Рисуется прямо в браузере из свежего файла турнира,
  // поэтому в PDF всегда та сетка, что сейчас на сайте (раньше PDF собирал GitHub раз в полчаса, и он отставал от турнира)
  function pdfPalette() {
    const cs = getComputedStyle(document.documentElement), v = (n, fb) => (cs.getPropertyValue(n) || '').trim() || fb;
    return {
      bg: v('--soot', '#131110'), panel: v('--tr-panel', '#211b18'), panel2: v('--tr-panel-2', '#2a231f'), line: v('--tr-line', '#3a302a'),
      wire: v('--tr-wire', '#74675e'), wireOn: v('--tr-wire-on', '#b3a898'), gold: v('--tr-gold', '#ebbb4f'), goldWash: v('--tr-gold-wash', '#3a2a12'),
      goldLine: v('--tr-gold-line', '#9a7530'), bone: v('--bone', '#ece4d5'), ash: v('--ash', '#a59c8f'), faint: v('--faint', '#8c8378'),
      star: v('--tr-star', '#f2c14e'), starOff: v('--tr-star-off', '#5a4d43'), warn: v('--tr-warn', '#f2a83f'), mark: v('--scarlet-mark', '#da2a43'),
      late: v('--tr-late-line', '#a53443'), outInk: v('--scarlet-ink', '#ff5a64'), ok: v('--tr-ok', '#5cc795'), okWash: v('--tr-ok-wash', '#18251d'),
      silver: v('--tr-silver', '#c4bdb1'), g: [1, 2, 3, 4, 5, 6].map((k) => v('--tr-g' + k, '#7aa7ff')),
      display: v('--display', '"Sofia Sans Extra Condensed", sans-serif'), text: v('--text', '"Sofia Sans Semi Condensed", sans-serif'),
    };
  }
  async function pdfFonts(P) {
    if (!document.fonts || !document.fonts.load) return;
    const probe = 'Турнир Финал 0123456789 ★%';
    const jobs = ['900 56px ' + P.display, '800 22px ' + P.display, '500 15px ' + P.text, '600 15px ' + P.text, '700 15px ' + P.text, '800 15px ' + P.text]
      .map((f) => document.fonts.load(f, probe).catch(() => null));
    await Promise.race([Promise.all(jobs), new Promise((ok) => setTimeout(ok, 4000))]);
  }
  function pdfCanvas(w, h) {  // 2,5 точки на пиксель, но не больше 10 млн точек: телефон не справится с огромным холстом
    const k = Math.max(1.25, Math.min(2.5, Math.sqrt(10e6 / (w * h))));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const ctx = c.getContext('2d', {alpha: false});
    ctx.scale(c.width / w, c.height / h);
    ctx.textBaseline = 'middle';
    return {c, ctx, w, h};
  }
  const graphemes = (s) => window.Intl && Intl.Segmenter ? Array.from(new Intl.Segmenter('ru', {granularity: 'grapheme'}).segment(s), (x) => x.segment) : Array.from(s);
  function fitText(ctx, s, max) {
    s = String(s == null ? '' : s);
    if (ctx.measureText(s).width <= max) return s;
    const g = graphemes(s);
    while (g.length > 1 && ctx.measureText(g.join('') + '…').width > max) g.pop();
    return g.join('').trimEnd() + '…';
  }
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r); ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r); ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
  }
  function pdfCup(ctx, x, y, size, color) {  // кубок из ICON.cup
    ctx.save(); ctx.translate(x, y); ctx.scale(size / 64, size / 64);
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 3.2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const body = new Path2D('M19 8h26v15c0 8.3-5.8 15-13 15s-13-6.7-13-15V8z');
    ctx.globalAlpha = 0.16; ctx.fill(body); ctx.globalAlpha = 1; ctx.stroke(body);
    ['M19 13h-8v4c0 6.4 4.3 10.7 9.6 11.3M45 13h8v4c0 6.4-4.3 10.7-9.6 11.3', 'M32 38v8M25 46h14l2 9H23z', 'M19 56h26'].forEach((d) => ctx.stroke(new Path2D(d)));
    ctx.restore();
  }
  function pdfHead(ctx, P, t, x, y, maxW) {  // название и одна строка о турнире, без отдельной обложки
    const e = fmt(effFormat(t)), d = new Date();
    const when = d.toLocaleDateString('ru-RU', {day: 'numeric', month: 'long'}) + ', ' + d.toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'});
    const n = t.players.length;
    const line = [e ? [e.name, e.mod].filter(Boolean).join(', ') : '', n + ' ' + plural(n, 'участник', 'участника', 'участников'), (t.playoff ? 'Сетка' : 'Группы') + ' на ' + when].filter(Boolean).join('. ') + '.';
    ctx.fillStyle = P.mark; ctx.fillRect(x, y, 6, 86);
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = P.bone; ctx.font = '900 56px ' + P.display;
    ctx.fillText(fitText(ctx, t.title, maxW - 24), x + 24, y + 50);
    ctx.fillStyle = P.ash; ctx.font = '500 17px ' + P.text;
    ctx.fillText(fitText(ctx, line, maxW - 24), x + 24, y + 82);
    ctx.textBaseline = 'middle';
  }
  function pdfScore(ctx, P, sc, rx, y, dim, team) {  // звёзды и % справа в строке, вернуть занятую ширину
    ctx.textAlign = 'right';
    ctx.font = '700 15px ' + P.text; ctx.fillStyle = dim ? P.ash : P.bone;
    const pct = sc.p + '%';
    ctx.fillText(pct, rx, y + 1);
    let x = rx - Math.max(ctx.measureText(pct).width, ctx.measureText('100%').width) - 8;
    ctx.font = '400 13px ' + P.text;
    if (team || sc.s > 3) {
      const n = ' ' + sc.s;
      ctx.fillStyle = dim ? P.ash : P.bone; ctx.fillText(n, x, y + 1); x -= ctx.measureText(n).width;
      ctx.fillStyle = P.star; ctx.fillText('★', x, y + 1); x -= ctx.measureText('★').width;
    } else {
      for (let i = 2; i >= 0; i--) { ctx.fillStyle = i < sc.s ? P.star : P.starOff; ctx.fillText('★', x, y + 1); x -= ctx.measureText('★').width + 1; }
    }
    ctx.textAlign = 'left';
    return rx - x;
  }
  function pdfCard(ctx, P, t, m, x, y, w, ROW, o) {
    const st = mStatus(t, m), win = winId(t, m), decided = !!win && win !== 'BYE' && st !== 'bye', hh = 2 * ROW + 1;
    const last = (m.games || [])[(m.games || []).length - 1];
    if (st === 'bye') {  // бой без соперника (выбыли оба): пунктирная рамка, как на сайте
      ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = P.wire; ctx.lineWidth = 1; rrect(ctx, x + 0.5, y + 0.5, w - 1, hh - 1, 6); ctx.stroke(); ctx.restore();
      return;
    }
    ctx.save();
    rrect(ctx, x, y, w, hh, 6); ctx.fillStyle = P.panel; ctx.fill(); ctx.clip();
    ['a', 'b'].forEach((k, j) => {
      const id = m[k], ry = y + j * (ROW + 1), cy = ry + ROW / 2;
      if (!id) return;
      const isWin = decided && win === id, isLose = decided && win !== id;
      if (isWin) { ctx.fillStyle = P.panel2; ctx.fillRect(x, ry, w, ROW); }
      let lx = x + 10;
      const seed = o.seeds[id];
      if (seed) {
        ctx.font = '800 12.5px ' + P.text;
        const tw = Math.max(28, ctx.measureText(seed).width + 10);
        rrect(ctx, lx, cy - 10, tw, 20, 4); ctx.fillStyle = P.g[(gIdx(seed[0]) || 1) - 1]; ctx.fill();
        ctx.fillStyle = P.bg; ctx.textAlign = 'center'; ctx.fillText(seed, lx + tw / 2, cy + 1); ctx.textAlign = 'left';
        lx += tw + 8;
      }
      const rx = x + w - 10;
      let rw = 0;
      if (st === 'done' || (st === 'draw' && last)) rw = pdfScore(ctx, P, st === 'done' ? mScore(t, m, k) : sideNum(last[k]), rx, cy, isLose, o.team);
      else {
        let txt = '', color = P.faint, weight = 500;
        if (st === 'tech') txt = win === id ? 'тех. победа' : isDq(t, id) ? outWhy(t, id) : 'неявка';
        else if (isDq(t, id)) { txt = outWhy(t, id); color = P.outInk; weight = 600; }
        else if (m.rnd === 2) { const f = poMatch(t, 1, 2 * m.pos + (k === 'a' ? 0 : 1)); if (f.a === 'BYE' || f.b === 'BYE') { txt = 'без боя'; color = P.gold; weight = 600; } }
        if (txt) { ctx.font = weight + ' 14px ' + P.text; ctx.fillStyle = color; ctx.textAlign = 'right'; ctx.fillText(txt, rx, cy + 1); ctx.textAlign = 'left'; rw = ctx.measureText(txt).width; }
      }
      ctx.font = (isWin ? 700 : isLose ? 500 : 600) + ' 15.5px ' + P.text;
      ctx.fillStyle = o.done && id === o.champ ? P.gold : isLose ? P.ash : P.bone;
      ctx.fillText(fitText(ctx, nameOf(t, id), rx - (rw ? rw + 10 : 0) - lx), lx, cy + 1);
    });
    ctx.fillStyle = P.line; ctx.fillRect(x, y + ROW, w, 1);
    if (st === 'draw' || st === 'late') { ctx.fillStyle = st === 'draw' ? P.warn : P.mark; ctx.fillRect(x, y, 4, hh); }
    ctx.restore();
    ctx.strokeStyle = st === 'late' ? P.late : P.line; ctx.lineWidth = 1; rrect(ctx, x + 0.5, y + 0.5, w - 1, hh - 1, 6); ctx.stroke();
  }
  function drawBracketPdf(t, P) {
    const PO = t.playoff, R = poRounds(t), size = PO.size, champ = poChampion(t), done = t.stage === 'done';
    const o = {seeds: seedMap(t), champ, done, team: isTeam(t)};
    const COL = size >= 32 ? 250 : 280, GAP = 48, CUP = 210, ROW = 40, CH = 2 * ROW + 1, U = CH + 18, M = 48, HEAD = 118, RH = 46;
    const gridTop = M + HEAD + RH, W = M * 2 + R * (COL + GAP) + CUP, H = gridTop + (size / 2) * U + M - 9;
    const {c, ctx} = pdfCanvas(W, H);
    ctx.fillStyle = P.bg; ctx.fillRect(0, 0, W, H);
    pdfHead(ctx, P, t, M, M, W - 2 * M);
    const cx = (r) => M + (r - 1) * (COL + GAP), cy = (r, i) => gridTop + U * Math.pow(2, r - 1) * (i + 0.5);
    const isBye = (m) => m.a === 'BYE' || m.b === 'BYE';
    ctx.textBaseline = 'alphabetic'; ctx.fillStyle = P.bone; ctx.font = '800 22px ' + P.display;
    for (let r = 1; r <= R; r++) ctx.fillText(roundName(size, r), cx(r), gridTop - 18);
    ctx.fillText('Чемпион', cx(R + 1), gridTop - 18);
    ctx.textBaseline = 'middle';
    const wire = (pts, color, dashed) => {
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dashed ? [6, 5] : []);
      ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.restore();
    };
    for (let r = 1; r <= R; r++) {  // линии под карточками: выход каждой пары вправо и вход в следующую, как на сайте
      for (let i = 0; i < size / Math.pow(2, r); i++) {
        const m = poMatch(t, r, i), w = poWinner(t, r, i), y = cy(r, i), x = cx(r) + COL;
        const col = w && w !== 'BYE' ? (done && w === champ ? P.gold : P.wireOn) : P.wire;
        if (!(r === 1 && isBye(m))) wire(r < R ? [[x, y], [x + GAP / 2, y], [x + GAP / 2, cy(r + 1, i >> 1)]] : [[x, y], [x + GAP, y]], col, r > 1 && isBye(m));
        if (r === 1) continue;
        const f0 = poMatch(t, r - 1, 2 * i), f1 = poMatch(t, r - 1, 2 * i + 1);
        if (r === 2 && isBye(f0) && isBye(f1)) continue;  // оба пришли без боя: входящей линии нет
        const fa = poWinner(t, r - 1, 2 * i), fb = poWinner(t, r - 1, 2 * i + 1);
        wire([[cx(r) - GAP / 2, y], [cx(r), y]], done && (m.a === champ || m.b === champ) ? P.gold : (fa && fa !== 'BYE') || (fb && fb !== 'BYE') ? P.wireOn : P.wire, false);
      }
    }
    for (let r = 1; r <= R; r++) {
      for (let i = 0; i < size / Math.pow(2, r); i++) {
        const m = poMatch(t, r, i);
        if (r === 1 && isBye(m)) continue;  // пропуск первого раунда не рисуем: игрок сразу во втором раунде с пометкой «без боя»
        pdfCard(ctx, P, t, m, cx(r), cy(r, i) - CH / 2, COL, ROW, o);
      }
    }
    const x0 = cx(R + 1), won = !!champ, ch = won ? 156 : 140, y0 = cy(R, 0) - ch / 2;
    if (won) { rrect(ctx, x0, y0, CUP, ch, 6); ctx.fillStyle = P.goldWash; ctx.fill(); ctx.strokeStyle = P.goldLine; ctx.lineWidth = 1; ctx.stroke(); }
    else { ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = P.wire; ctx.lineWidth = 1; rrect(ctx, x0 + 0.5, y0 + 0.5, CUP - 1, ch - 1, 6); ctx.stroke(); ctx.restore(); }
    pdfCup(ctx, x0 + CUP / 2 - 20, y0 + 18, 40, won ? P.gold : P.ash);
    ctx.textAlign = 'center';
    if (won) {
      ctx.font = '600 14px ' + P.text; ctx.fillStyle = P.gold; ctx.fillText('Чемпион', x0 + CUP / 2, y0 + 80);
      ctx.font = '800 20px ' + P.text; ctx.fillText(fitText(ctx, nameOf(t, champ), CUP - 24), x0 + CUP / 2, y0 + 110);
    } else {
      ctx.font = '600 14px ' + P.text; ctx.fillStyle = P.ash;
      ctx.fillText('Чемпион пока', x0 + CUP / 2, y0 + 82); ctx.fillText('неизвестен', x0 + CUP / 2, y0 + 102);
    }
    ctx.textAlign = 'left';
    return {c, w: W, h: H};
  }
  function drawGroupsPdf(t, P) {  // групповой этап, сетки ещё нет: таблицы групп
    const n = t.groups.length, cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
    const CW = cols === 1 ? 640 : 470, GX = 28, GY = 28, M = 48, HEAD = 118, TH = 56, HR = 34, ROW = 42;
    const cards = t.groups.map((g) => ({g, info: groupInfo(t, g)}));
    const cardH = (x) => TH + HR + x.info.rows.length * ROW + 12;
    const pos = [];
    let y = M + HEAD + 10;
    for (let k = 0; k < n; k += cols) {
      const row = cards.slice(k, k + cols), hh = Math.max(...row.map(cardH));
      row.forEach((x, j) => pos.push({x, left: M + j * (CW + GX), top: y, hh}));
      y += hh + GY;
    }
    const W = M * 2 + cols * CW + (cols - 1) * GX, H = y - GY + M;
    const {c, ctx} = pdfCanvas(W, H);
    ctx.fillStyle = P.bg; ctx.fillRect(0, 0, W, H);
    pdfHead(ctx, P, t, M, M, W - 2 * M);
    pos.forEach(({x: {g, info}, left, top, hh}) => {
      rrect(ctx, left, top, CW, hh, 6); ctx.fillStyle = P.panel; ctx.fill(); ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.stroke();
      const gc = P.g[(gIdx(g.id) || 1) - 1];
      rrect(ctx, left + 18, top + 14, 30, 30, 5); ctx.fillStyle = gc; ctx.fill();
      ctx.fillStyle = P.bg; ctx.font = '900 21px ' + P.display; ctx.textAlign = 'center'; ctx.fillText(g.id, left + 33, top + 30); ctx.textAlign = 'left';
      ctx.fillStyle = P.bone; ctx.font = '800 28px ' + P.display; ctx.fillText(n === 1 ? 'Группа' : 'Группа ' + g.id, left + 58, top + 30);
      const showPl = !info.done, nums = [showPl ? ['Игры', 'pl'] : null, ['Победы', 'w'], ['★', 's'], ['%', 'p']].filter(Boolean);
      const NW = 64, xr = (j) => left + CW - 18 - (nums.length - 1 - j) * NW;  // правый край каждой колонки с числами
      const hy = top + TH + HR / 2;
      ctx.font = '600 13px ' + P.text; ctx.fillStyle = P.ash;
      ctx.fillText('Участник', left + 62, hy);
      ctx.textAlign = 'right'; nums.forEach(([lab], j) => ctx.fillText(lab, xr(j), hy)); ctx.textAlign = 'left';
      ctx.fillStyle = P.line; ctx.fillRect(left + 12, top + TH + HR, CW - 24, 1);
      let place = 0;
      info.rows.forEach((r, i) => {
        const ry = top + TH + HR + i * ROW, cy = ry + ROW / 2;
        const q = info.complete && !r.dq && place < 2;
        if (!r.dq) place++;
        if (q) { ctx.fillStyle = P.okWash; ctx.fillRect(left + 1, ry + 1, CW - 2, ROW - 1); ctx.fillStyle = P.ok; ctx.fillRect(left + 1, ry + 1, 4, ROW - 1); }
        if (i) { ctx.fillStyle = P.line; ctx.fillRect(left + 12, ry, CW - 24, 1); }
        if (!r.dq && info.played) {
          const med = place === 1 ? P.gold : place === 2 ? P.silver : null;
          if (med) { ctx.beginPath(); ctx.arc(left + 34, cy, 14, 0, Math.PI * 2); ctx.fillStyle = med; ctx.fill(); }
          ctx.fillStyle = med ? P.bg : P.ash; ctx.font = '800 17px ' + P.display; ctx.textAlign = 'center'; ctx.fillText(String(place), left + 34, cy + 1); ctx.textAlign = 'left';
        }
        let rw = 0;
        ctx.textAlign = 'right';
        nums.forEach(([, key], j) => {
          ctx.font = (key === 'w' ? 700 : 500) + ' 15.5px ' + P.text;
          ctx.fillStyle = r.dq ? P.faint : key === 'w' ? P.bone : P.ash;
          ctx.fillText(String(r[key]), xr(j), cy + 1);
        });
        ctx.textAlign = 'left';
        const nx = left + 62, nmax = xr(0) - NW + 14 - nx;
        if (r.dq) {
          const why = outWhy(t, r.id);
          ctx.font = '600 13px ' + P.text; rw = ctx.measureText(why).width + 18;
          ctx.fillStyle = P.outInk; ctx.textAlign = 'right'; ctx.fillText(why, nx + nmax, cy + 1); ctx.textAlign = 'left';
        }
        ctx.font = '600 16.5px ' + P.text; ctx.fillStyle = r.dq ? P.faint : P.bone;
        ctx.fillText(fitText(ctx, r.name, nmax - rw), nx, cy + 1);
      });
    });
    return {c, w: W, h: H};
  }
  function canvasJpeg(c) {
    return new Promise((ok, fail) => {
      if (c.toBlob) c.toBlob((b) => (b ? b.arrayBuffer().then((a) => ok(new Uint8Array(a)), fail) : fail(new Error('картинка не получилась'))), 'image/jpeg', 0.92);
      else { const d = c.toDataURL('image/jpeg', 0.92); ok(b64d(d.slice(d.indexOf(',') + 1))); }
    });
  }
  function pdfFromJpeg(jpg, pw, ph, wPt, hPt, title) {  // одностраничный PDF с одной картинкой: заголовок, страница, картинка JPEG
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0;
    const add = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; add(n + ' 0 obj\n'); body(); add('\nendobj\n'); };
    const W = wPt.toFixed(2), H = hPt.toFixed(2), draw = 'q ' + W + ' 0 0 ' + H + ' 0 0 cm /Im0 Do Q';
    const hex = '<FEFF' + Array.from({length: title.length}, (_, i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase() + '>';
    add('%PDF-1.4\n%âãÏÓ\n');
    obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    obj(3, () => add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'));
    obj(4, () => { add('<< /Type /XObject /Subtype /Image /Width ' + pw + ' /Height ' + ph + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpg.length + ' >>\nstream\n'); add(jpg); add('\nendstream'); });
    obj(5, () => add('<< /Length ' + draw.length + ' >>\nstream\n' + draw + '\nendstream'));
    obj(6, () => add('<< /Title ' + hex + ' /Producer (Scarlet Agony) >>'));
    const xref = len;
    add('xref\n0 7\n0000000000 65535 f \n' + [1, 2, 3, 4, 5, 6].map((n) => String(offs[n]).padStart(10, '0') + ' 00000 n \n').join(''));
    add('trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    const out = new Uint8Array(len);
    let at = 0;
    parts.forEach((b) => { out.set(b, at); at += b.length; });
    return out;
  }
  async function makePdf(fileName) {
    if (live() && repo()) {  // перед печатью ещё раз берём файл турнира с GitHub: в PDF должна быть сетка как сейчас
      try {
        const res = await pull(!!token());
        const got = Number(res.data && res.data.rev) || 0, have = DATA && SHA ? Number(DATA.rev) || 0 : -1, mine = Number(lsGet(REV_KEY)) || 0;
        if (got >= have && got >= mine) { DATA = res.data; SHA = res.sha; STALE = false; NOTE = ''; }
        else if (have < mine) throw Object.assign(new Error('GitHub ещё отдаёт прошлую версию турнира, нажми через пару секунд'), {stale: true});
      } catch (e) { if (e.stale) throw e; }  // нет сети: рисуем то, что уже на экране
    }
    if (!DATA) DATA = embedded() || emptyData();
    const t = tourOf(selMonth());
    if (!t || t.stage === 'setup' || (!t.playoff && !t.groups.length)) throw new Error('сетки пока нет, сначала жеребьёвка');
    const P = pdfPalette();
    await pdfFonts(P);
    const pic = t.playoff ? drawBracketPdf(t, P) : drawGroupsPdf(t, P);
    const jpg = await canvasJpeg(pic.c);
    rerender();
    return new File([pdfFromJpeg(jpg, pic.c.width, pic.c.height, pic.w * 0.75, pic.h * 0.75, t.title)], fileName || 'Турнир.pdf', {type: 'application/pdf'});
  }
  function stale() {  // PDF собирает GitHub при обновлении сайта: если турнир с тех пор менялся, вернуть время снимка в PDF
    const e = embedded(), a = e && e.updated_at, b = DATA && DATA.updated_at;
    return a && b && b > a ? a : null;
  }
  function safeRender(root) { ROOT = root; root.classList.add('tr'); rerender(); }
  return {render: safeRender, onShow, hasFor, coverInfo, stale, makePdf};
};
