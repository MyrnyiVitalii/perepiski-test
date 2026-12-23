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
// firm – big сразу бросает счёт (тот, кто звал, посчитает проще)
export const MAX_VALUES = 256, MAX_WORK = 1e6;
export function flowOf(story, pick, lost, first = '', firm = false) {
  const order = story.sceneOrder || [], scenes = story.scenes || {};
  const start = new Map(), out = new Map(), files = [];
  const seen = new Set(), use = { left: MAX_WORK, big: false, firm };
  const note = (f) => { if (f && !seen.has(f)) { seen.add(f); files.push(f); } };
  // фоны, что приходят в сцену: растут, пока не перестанут меняться
  const grow = (k, set) => {
    if (!k || !has(scenes, k)) return false;
    const was = start.get(k) || new Set();
    let more = !start.has(k);
    for (const f of set) if (!was.has(f)) { if (was.size >= MAX_VALUES) { use.big = true; break; } was.add(f); more = true; }
    start.set(k, was);
    return more;
  };
  const work = [];
  if (order.length) { grow(order[0], new Set([first])); work.push(order[0]); }
  let guard = 0;
  while (work.length && !(firm && use.big)) {
    if (guard++ >= 20000 || use.left <= 0) { use.big = true; break; }
    const k = work.shift(), r = walk(scenes, order, k, start.get(k), pick, use);
    out.set(k, r);
    for (const [to, set] of r.outs) if (grow(to, set) && !work.includes(to)) work.push(to);
  }
  // сцены, куда не дойти от начала: фон до первой строки «фон» неизвестен
  if (firm && use.big) return { scenes: new Map(), files, big: true };
  for (const k of order) if (!out.has(k)) { if (lost !== null) start.set(k, new Set([lost])); out.set(k, walk(scenes, order, k, start.get(k) || new Set(), pick, use)); }
  const res = new Map();
  for (const k of order) {
    const r = out.get(k);
    for (const f of start.get(k) || []) note(f);
    for (const f of r.sets.values()) note(f);
    res.set(k, { start: [...(start.get(k) || [])], rows: r.rows, sets: r.sets, end: [...r.end], last: r.last });
  }
  return { scenes: res, files, big: use.big };
}

function walk(scenes, order, k, from, pick, use) {
  const sc = scenes[k], rows = new Map(), sets = new Map(), outs = [];
  let cur = new Set(from || []), stop = false, last = false, list = [...cur]; // list – те же значения строкой ниже: пока не поменялись, он общий
  for (const [i, n] of (sc ? sc.items : []).entries()) {
    if (use.firm && (use.big || use.left <= 0)) { use.big = true; break; }
    const x = inner(n), cond = n !== x || (n.t === 'jump' && !!n.cond);
    const f = x ? pick(x) : null;
    if (f !== null) {
      const now = typeof f === 'function' ? list.map(f) : [f];
      use.left -= now.length;
      if (cond ? now.some((v) => !cur.has(v)) : now.length !== list.length || now.some((v, j) => v !== list[j])) {
        cur = new Set(cond ? [...cur, ...now] : now);
        if (cur.size > MAX_VALUES) { use.big = true; cur = new Set([...cur].slice(0, MAX_VALUES)); }
        list = [...cur];
      }
      if (typeof f !== 'function') sets.set(i, f);
    }
    rows.set(i, list);
    if (!x) continue;
    if (x.t === 'jump') {
      outs.push([x.target, new Set(cur)]);
      if (!cond) { stop = true; break; }
    } else if (x.t === 'choice' && !cond) {
      for (const o of x.options) { const f = pick.opt ? pick.opt(o) : null; outs.push([o.target, new Set(f ? [...cur].map(f) : cur)]); }
      stop = true; break;
    } else if (x.t === 'end' && !cond) { stop = true; last = true; break; }
  }
  if (!stop) {
    const next = order[order.indexOf(k) + 1];
    if (next) outs.push([next, new Set(cur)]); else last = true;
  }
  return { rows, sets, outs, end: cur, last };
}

// Полоса фонов слева от дерева – как дорожка в монтажной программе: один фон – один кусок своей высоты.
// L – раскладка layoutTree (карточки с rows: [{ item, y, h }], стрелки с a и b), flow – bgFlow(story).
// Кусок – все места одного фона, что идут подряд сверху вниз (сцены, кнопки и стрелки между ними). На одной высоте разные
// фоны (ветки) – куски стоят рядом, до BG_TRACKS полосок. ci – номер цвета (по порядку появления фона).
// → { blocks: [{ id, file, ci, y1, y2, track, tracks, nodes: [id карточек], spans: [{ node, y1, y2 }],
//      starts: [{ key, item, y, node, cond }] }] } – starts: где этот фон ставят (строка «фон»); cond – «если …», сработает не всегда
export const BG_TRACKS = 3;
export function bgBlocks(L, flow, story) {
  const parts = new Map(), gi = new Map(flow.files.map((f, i) => [f, i])); // файл → [{ y1, y2, node? }]
  const put = (f, y1, y2, node, x) => { if (!f || y2 <= y1) return; if (!parts.has(f)) parts.set(f, []); parts.get(f).push({ y1, y2, node: node || '', x: x || 0 }); };
  const starts = new Map();
  const sceneOf = (n) => (!n ? null : n.id.startsWith('s:') ? n.key : n.owner ? sceneOf(L.byId.get(n.owner)) : n.vote || n.scene || null);
  for (const n of L.nodes) {
    const k = sceneOf(n), s = k ? flow.scenes.get(k) : null;
    if (!s) continue;
    if (!n.id.startsWith('s:')) { for (const f of s.end) put(f, n.y, n.y + n.h, n.id, n.cx); continue; }
    // точки карточки: верх (фоны, что пришли), строки по порядку; дальше последней видимой – фон конца сцены
    const rows = (n.rows || []).slice().sort((a, b) => a.item - b.item), last = rows[rows.length - 1];
    const yAt = (i) => { const q = rows.find((r) => r.item >= i); return q ? n.y + q.y : last ? n.y + last.y + last.h : n.y + n.h / 2; };
    const items = [...s.rows.keys()].sort((a, b) => a - b), pts = [{ y: n.y, set: s.start }];
    let was = s.start.join('\u0001');
    for (const i of items) { const now = s.rows.get(i).join('\u0001'); if (now !== was) { pts.push({ y: yAt(i), set: s.rows.get(i) }); was = now; } }
    pts.forEach((p, i) => { const to = pts[i + 1] ? pts[i + 1].y : n.y + n.h; for (const f of p.set) put(f, p.y, to, n.id, n.cx); });
    for (const [i, f] of s.sets) {
      const node = story ? story.scenes[k].items[i] : null;
      if (!starts.has(f)) starts.set(f, []);
      starts.get(f).push({ key: k, item: i, y: yAt(i), node: n.id, cond: !!node && node.t === 'cond' });
    }
  }
  // стрелки: фон конца сцены идёт дальше, если он есть и в начале следующей
  for (const a of L.arrows) {
    if (a.kind === 'far' || !a.a || !a.b) continue;
    for (const from of Array.isArray(a.from) ? a.from : [a.from]) {
      const s = flow.scenes.get(sceneOf(L.byId.get(from))), to = L.byId.get(a.to), t = to && to.id.startsWith('s:') ? flow.scenes.get(to.key) : null;
      if (!s) continue;
      const src = L.byId.get(from), y1 = Math.min(a.a.y, src.y + src.h), y2 = to ? Math.max(a.b.y, to.y) : a.b.y;
      for (const f of s.end) if (!t || t.start.includes(f)) put(f, y1, y2);
    }
  }
  const blocks = [];
  for (const [f, list] of parts) {
    list.sort((a, b) => a.y1 - b.y1);
    let b = null;
    for (const p of list) {
      if (!b || p.y1 > b.y2 + 2) { b = { id: '', file: f, ci: gi.get(f) || 0, y1: p.y1, y2: p.y2, track: 0, tracks: 1, nodes: [], spans: [], starts: [], x: Infinity }; blocks.push(b); }
      b.y2 = Math.max(b.y2, p.y2);
      if (p.node) { if (!b.nodes.includes(p.node)) b.nodes.push(p.node); b.spans.push({ node: p.node, y1: p.y1, y2: p.y2 }); b.x = Math.min(b.x, p.x); }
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
  return { blocks };
}
