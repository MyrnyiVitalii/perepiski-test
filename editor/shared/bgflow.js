// Фон за перепиской на дереве (R13; полоса слева – техзадание 17, раздел А): какой фон стоит у каждой строки сцены.
// Правило – как у читалки (js/engine.js): фон – одно состояние s.bg; «[фон X]» ставит его, «[фон нет]» убирает; ни переход
// в другую сцену, ни выбор его не сбрасывают; серия начинается без фона. Условный «[фон X]» («если …») может сработать,
// а может нет – дальше возможны оба. В сцену ведут несколько путей – фон в её начале = все фоны всех входящих путей.
// Тем же ходом считается, какой чат открыт у каждой строки (shared/chatflow.js).
// Чистая функция, без окна. '' – «без фона».
const inner = (n) => { let x = n; while (x && x.t === 'cond') x = x.node; return x; };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// → { scenes: Map(ключ → { start: [файлы], rows: Map(пункт → [фоны, пока виден этот пункт]), sets: Map(пункт → файл),
//      end: [фоны в конце сцены], last: bool – сцена кончает серию }), files: [файлы по порядку появления] }
export const bgFlow = (story) => flowOf(story, (x) => (x.t === 'bg' ? x.file || '' : null), null);

// Общий ход по серии: pick(узел) → новое значение, или правило «прежнее → новое» (функция), или null (узел его не меняет);
// серия начинается с first; pick.opt(кнопка) – то же для нажатой кнопки (если есть);
// lost – значение в сценах, куда от начала не дойти (null – неизвестно).
// Предел: у места не больше MAX_VALUES значений, и работы – не больше MAX_WORK. Сочетаний «кто написал, кто погиб» может быть
// миллион на сто строк – такой файл повесил бы страницу. Не поместилось – big: true, и это уже не все значения.
// Работа – не число строк, а всё, что складываем и копируем: каждый новый набор стоит столько, сколько в нём значений, длинная
// строка – дороже короткой. Один и тот же набор – один объект (pool), второй раз та же строка над ним ничего не стоит.
// firm – big сразу бросает счёт (тот, кто звал, посчитает проще)
export const MAX_VALUES = 512, MAX_WORK = 2e6;
export function flowOf(story, pick, lost, first = '', firm = false) {
  const order = story.sceneOrder || [], scenes = story.scenes || {};
  const start = new Map(), out = new Map(), files = [], steps = new Map();
  const seen = new Set(), use = { left: MAX_WORK, big: false }, P = pool(use);
  const note = (f) => { if (f && !seen.has(f)) { seen.add(f); files.push(f); } };
  const stepsOf = (k) => { let r = steps.get(k); if (!r) steps.set(k, r = compile(scenes, order, k, pick)); return r; };
  // фоны, что приходят в сцену: растут, пока не перестанут меняться
  const grow = (k, set) => {
    if (!k || !has(scenes, k)) return false;
    let was = start.get(k);
    const more = !was;
    if (!was) start.set(k, was = { all: new Set(), from: new Set(), n: 0 });
    if (was.from.has(set)) return more;
    was.from.add(set);
    use.left -= set.ids.length;
    for (const f of set.ids) if (!was.all.has(f)) { if (was.all.size >= MAX_VALUES) { use.big = true; break; } was.all.add(f); }
    const n = was.n;
    was.n = was.all.size;
    return more || was.n > n;
  };
  const work = [];
  if (order.length) { grow(order[0], P.set([P.id(first)])); work.push(order[0]); }
  let guard = 0;
  while (work.length && !(firm && use.big)) {
    if (guard++ >= 20000 || use.left <= 0) { use.big = true; break; }
    const k = work.shift(), r = walk(stepsOf(k), P.set([...start.get(k).all]), P, use);
    out.set(k, true);
    for (const [to, set] of r.outs) if (grow(to, set) && !work.includes(to)) work.push(to);
  }
  if (firm && (use.big || use.left <= 0)) return { scenes: new Map(), files, big: true };
  const res = new Map();
  for (const k of order) {
    // сцены, куда не дойти от начала: фон до первой строки «фон» неизвестен
    const reached = out.has(k), was = start.get(k), from = !reached && lost !== null ? P.set([P.id(lost)]) : P.set(was ? [...was.all] : []);
    const r = walk(stepsOf(k), from, P, use, true);
    for (const f of from.vals) note(f);
    for (const f of r.sets.values()) note(f);
    res.set(k, { start: from.vals, rows: r.rows, sets: r.sets, end: r.end, last: r.last });
  }
  return { scenes: res, files, big: use.big || use.left <= 0 };
}

// Наборы значений: значение – номер, набор – список номеров по порядку появления, у одинаковых наборов – один объект
function pool(use) {
  const ids = new Map(), vals = [], sets = new Map(), done = new Map();
  const id = (v) => { use.left -= 1 + (v.length >> 4); let i = ids.get(v); if (i === undefined) { ids.set(v, i = vals.length); vals.push(v); } return i; };
  const set = (list) => {
    use.left -= list.length;
    const key = list.join();
    let s = sets.get(key);
    if (!s) sets.set(key, s = { ids: list, vals: list.map((i) => vals[i]), on: new Map(), may: new Map() });
    return s;
  };
  const apply = (f, i) => { let m = done.get(f); if (!m) done.set(f, m = new Map()); let r = m.get(i); if (r === undefined) m.set(i, r = id(f(vals[i]))); return r; };
  // что стало с набором после строки: f – новое значение или правило «было → стало», may – строка «если …», сработает не всегда
  const step = (s, f, may) => {
    use.left--;
    const memo = may ? s.may : s.on;
    let r = memo.get(f);
    if (r) return r;
    if (may && s.ids.length >= MAX_VALUES) { use.big = true; return s; } // больше не помещается
    if (use.left <= 0) { use.big = true; if (may || !s.ids.length) return s; return set([typeof f === 'function' ? apply(f, s.ids[0]) : id(f)]); } // счёт кончился: дальше – по одному пути
    const now = typeof f === 'function' ? s.ids.map((i) => apply(f, i)) : [id(f)];
    use.left -= now.length;
    if (may) { const was = now.length > 4 ? new Set(s.ids) : null, add = [...new Set(now)].filter((i) => !(was ? was.has(i) : s.ids.includes(i))); use.left -= add.length && s.ids.length; r = add.length ? s.ids.concat(add) : null; } else r = now.length !== s.ids.length || now.some((v, j) => v !== s.ids[j]) ? [...new Set(now)] : null;
    if (r && r.length > MAX_VALUES) { use.big = true; r.length = MAX_VALUES; }
    r = r ? set(r) : s;
    memo.set(f, r);
    return r;
  };
  return { id, set, step };
}

// Сцена – только то, что двигает значение или уводит в другую сцену: остальные строки при счёте не трогаем
function compile(scenes, order, k, pick) {
  const sc = scenes[k], list = [];
  let stop = false, last = false, near = new Set(); // near – куда уже ведёт «если … -> …» с тем же значением
  const items = sc ? sc.items : [];
  let n = items.length;
  for (let i = 0; i < items.length; i++) {
    const q = items[i], x = inner(q), cond = q !== x || (q.t === 'jump' && !!q.cond), f = x ? pick(x) : null, s = { i, f, cond, outs: null };
    if (f !== null) near = new Set();
    if (x && x.t === 'jump') {
      if (!near.has(x.target)) s.outs = [[x.target, null]];
      near.add(x.target);
      if (!cond) stop = true;
    } else if (x && x.t === 'choice' && !cond) { s.outs = x.options.map((o) => [o.target, pick.opt ? pick.opt(o) : null]); stop = true; } else if (x && x.t === 'end' && !cond) { stop = true; last = true; }
    if (f !== null || s.outs) list.push(s);
    if (stop) { n = i + 1; break; }
  }
  const next = stop ? null : order[order.indexOf(k) + 1];
  if (!stop && !next) last = true;
  return { list, n, next, last };
}
// Одна сцена от набора from; full – и что видно у каждой строки
function walk(C, from, P, use, full = false) {
  const rows = new Map(), sets = new Map(), outs = [], was = new Map(); // was – куда этот набор уже ушёл
  const go = (to, set) => { let w = was.get(to); if (!w) was.set(to, w = new Set()); if (!w.has(set)) { w.add(set); outs.push([to, set]); } };
  let cur = from, i = 0;
  const fill = (to) => { if (full) for (; i < to; i++) rows.set(i, cur.vals); };
  for (const s of C.list) {
    fill(s.i);
    if (s.f !== null) {
      cur = P.step(cur, s.f, s.cond);
      if (full && typeof s.f !== 'function') sets.set(s.i, s.f);
    }
    if (s.outs) for (const [to, f] of s.outs) { use.left--; go(to, f ? P.step(cur, f, false) : cur); }
  }
  fill(C.n);
  if (C.next) go(C.next, cur);
  return { rows, sets, outs, end: cur.vals, last: C.last };
}

// Полоса фонов слева от дерева – как дорожка в монтажной программе: один фон – один кусок своей высоты.
// L – раскладка layoutTree (карточки с rows: [{ item, y, h }], стрелки с a и b), flow – bgFlow(story).
// Кусок – все места одного фона, что идут подряд сверху вниз (сцены, кнопки и стрелки между ними). На одной высоте разные
// фоны (ветки) – куски стоят рядом, до BG_TRACKS полосок. ci – номер цвета (по порядку появления фона).
// → { blocks: [{ id, file, ci, y1, y2, track, tracks, nodes: [id карточек], spans: [{ node, y1, y2 }],
//      starts: [{ key, item, y, node, cond }] }], starts: [все строки «фон»: ещё и file, '' – «без фона»] }
//    – starts: где этот фон ставят (строка «фон»); cond – «если …», сработает не всегда
export const BG_TRACKS = 3;
export function bgBlocks(L, flow, story) {
  const parts = new Map(), gi = new Map(flow.files.map((f, i) => [f, i])); // файл → [{ y1, y2, node? }]
  const put = (f, y1, y2, node, x) => { if (!f || y2 <= y1) return; if (!parts.has(f)) parts.set(f, []); parts.get(f).push({ y1, y2, node: node || '', x: x || 0 }); };
  const starts = new Map(), all = [];
  const sceneOf = (n) => (!n ? null : n.id.startsWith('s:') ? n.key : n.owner ? sceneOf(L.byId.get(n.owner)) : n.vote || n.scene || null);
  for (const n of L.nodes) {
    const k = sceneOf(n), s = k ? flow.scenes.get(k) : null;
    if (!s) continue;
    if (!n.id.startsWith('s:')) { for (const f of s.end) put(f, n.y, n.y + n.h, n.id, n.cx); continue; }
    // точки карточки: верх (фоны, что пришли), строки по порядку; дальше последней видимой – фон конца сцены
    const rows = (n.rows || []).slice().sort((a, b) => a.item - b.item), last = rows[rows.length - 1];
    const yAt = (i) => { const q = rows.find((r) => r.item >= i); return q ? n.y + q.y : last ? n.y + last.y + last.h : n.y + n.h / 2; };
    const items = [...s.rows.keys()].sort((a, b) => a - b), pts = [{ y: n.y, set: s.start }];
    let was = s.start;
    for (const i of items) { const now = s.rows.get(i); if (now !== was && now.join('\u0001') !== was.join('\u0001')) pts.push({ y: yAt(i), set: now }); was = now; }
    pts.forEach((p, i) => { const to = pts[i + 1] ? pts[i + 1].y : n.y + n.h; for (const f of p.set) put(f, p.y, to, n.id, n.cx); });
    for (const [i, f] of s.sets) {
      const node = story ? story.scenes[k].items[i] : null;
      if (!starts.has(f)) starts.set(f, []);
      const s0 = { key: k, item: i, y: yAt(i), node: n.id, cond: !!node && node.t === 'cond', file: f };
      starts.get(f).push(s0); all.push(s0);
    }
  }
  // стрелки: фон конца сцены идёт дальше, если он есть и в начале следующей. Стрелок бывают тысячи: у одинаковых пар
  // «конец → начало» куски складываем – полосе важно только, где они начинаются и кончаются вместе
  const joins = new Map(), whole = [];
  for (const a of L.arrows) {
    if (a.kind === 'far' || !a.a || !a.b) continue;
    for (const from of Array.isArray(a.from) ? a.from : [a.from]) {
      const s = flow.scenes.get(sceneOf(L.byId.get(from))), to = L.byId.get(a.to), t = to && to.id.startsWith('s:') ? flow.scenes.get(to.key) : null;
      if (!s) continue;
      const src = L.byId.get(from), y1 = Math.min(a.a.y, src.y + src.h), y2 = to ? Math.max(a.b.y, to.y) : a.b.y;
      if (!s.end.length || y2 <= y1) continue;
      const key = t ? t.start : whole;
      if (!joins.has(s.end)) joins.set(s.end, new Map());
      const by = joins.get(s.end);
      if (!by.has(key)) by.set(key, []);
      by.get(key).push([y1, y2]);
    }
  }
  for (const [end, by] of joins) for (const [start, list] of by) {
    const on = new Set(start), files = start === whole ? end : end.filter((f) => on.has(f)), sum = [];
    for (const [y1, y2] of files.length ? list.sort((a, b) => a[0] - b[0]) : []) { const l = sum[sum.length - 1]; if (l && y1 <= l[1] + 2) l[1] = Math.max(l[1], y2); else sum.push([y1, y2]); }
    for (const [y1, y2] of sum) for (const f of files) put(f, y1, y2);
  }
  const blocks = [];
  for (const [f, list] of parts) {
    list.sort((a, b) => a.y1 - b.y1);
    let b = null, has = null;
    for (const p of list) {
      if (!b || p.y1 > b.y2 + 2) { b = { id: '', file: f, ci: gi.get(f) || 0, y1: p.y1, y2: p.y2, track: 0, tracks: 1, nodes: [], spans: [], starts: [], x: Infinity }; has = new Set(); blocks.push(b); }
      b.y2 = Math.max(b.y2, p.y2);
      if (p.node) { if (!has.has(p.node)) { has.add(p.node); b.nodes.push(p.node); } b.spans.push({ node: p.node, y1: p.y1, y2: p.y2 }); b.x = Math.min(b.x, p.x); }
    }
  }
  for (const b of blocks) b.starts = (starts.get(b.file) || []).filter((s) => s.y >= b.y1 - 1 && s.y <= b.y2 + 1).sort((p, q) => p.y - q.y);
  // «если …»: фон поставлен строкой, которая сработает не всегда, а другой такой же строки рядом нет
  blocks.sort((a, b) => a.y1 - b.y1 || a.x - b.x);
  blocks.forEach((b, i) => { b.id = 'bg' + i; });
  // полоски: пересекаются по высоте – рядом; порядок – как стоят ветки слева направо
  for (let i = 0; i < blocks.length;) {
    let j = i + 1, low = blocks[i].y2;
    while (j < blocks.length && blocks[j].y1 < low - 1) { low = Math.max(low, blocks[j].y2); j++; }
    const group = blocks.slice(i, j).sort((a, b) => a.x - b.x || a.y1 - b.y1), ends = [];
    for (const b of group) {
      const busy = new Set();
      for (const q of group) { if (busy.size >= BG_TRACKS - 1) break; if (q !== b && q.done && q.track < BG_TRACKS - 1 && q.y1 < b.y2 - 1 && b.y1 < q.y2 - 1) busy.add(q.track); }
      let t = 0;
      while (busy.has(t) && t < BG_TRACKS - 1) t++;
      b.track = t; b.done = true;
      ends[t] = true;
    }
    for (const b of group) { b.tracks = ends.length; }
    i = j;
  }
  for (const b of blocks) delete b.done;
  return { blocks, starts: all };
}
// Чем кончается кусок b: строка «фон», что стоит ровно на его нижнем крае (другой фон или «без фона»); null – ничем
export function bgNext(b, starts) {
  const l = starts.filter((s) => s.file !== b.file && Math.abs(s.y - b.y2) < 1.5);
  return l.find((s) => b.nodes.includes(s.node)) || l[0] || null;
}

// Край фона на одно сообщение выше или ниже (кнопки «Чуть выше», «Чуть ниже», стрелки на клавиатуре).
// at – { key, item }: где край сейчас (item – строка «фон»; или место конца сцены, если строки ещё нет); dir – -1 или 1.
// Переключения чата не считаются; через другой фон край не перескакивает. В соседнюю сцену – только если путь туда один:
// у развилки «чуть ниже» поставило бы фон лишь одной ветке.
// → { key, after } – после какого пункта встанет (как у переноса строки) | null – дальше некуда
export function bgStep(story, at, dir) {
  const sc = story.scenes[at.key];
  if (!sc) return null;
  const items = sc.items, t = (j) => { const x = inner(items[j]); return x ? x.t : ''; };
  let j = at.item + dir;
  while (items[j] && t(j) === 'room') j += dir;
  if (dir < 0) {
    if (j >= 0) return t(j) === 'bg' ? null : { key: at.key, after: j - 1 };
    const k = lone(story, at.key, -1);
    return k ? { key: k, after: sceneEnd(story.scenes[k]) - 1 } : null;
  }
  if (j < sceneEnd(sc)) return t(j) === 'bg' ? null : { key: at.key, after: j };
  const k = lone(story, at.key, 1);
  return k ? { key: k, after: -1 } : null;
}
// Номер пункта, на котором сцена кончается (кнопки, переход, конец) – сразу перед ним последнее место для фона
export const sceneEnd = (sc) => { const i = sc.items.findIndex((n) => ['choice', 'jump', 'end'].includes(n.t) && !n.cond); return i < 0 ? sc.items.length : i; };
// Единственный сосед: из key можно попасть только в него, и в него – только из key
function lone(story, key, dir) {
  const order = story.sceneOrder || [], outs = new Map(order.map((k, i) => {
    const s = story.scenes[k], e = sceneEnd(s), to = new Set();
    s.items.slice(0, e + 1).forEach((n) => { const x = inner(n); if (x && x.t === 'jump') to.add(x.target); if (x && x.t === 'choice') for (const o of x.options) to.add(o.target); });
    if (e === s.items.length && order[i + 1]) to.add(order[i + 1]);
    return [k, to];
  }));
  const into = (k) => order.filter((q) => outs.get(q).has(k));
  if (dir > 0) { const [to] = outs.get(key); return outs.get(key).size === 1 && has(story.scenes, to) && to !== key && into(to).length === 1 ? to : null; }
  const from = into(key);
  return from.length === 1 && from[0] !== key && outs.get(from[0]).size === 1 && key !== order[0] ? from[0] : null;
}
