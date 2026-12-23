// Фон за перепиской на дереве (R13, дополнение): какой фон стоит у каждой строки сцены. Правило – как у читалки
// (js/engine.js): фон – одно состояние s.bg; «[фон X]» ставит его, «[фон нет]» убирает; ни переход в другую сцену,
// ни выбор его не сбрасывают; серия начинается без фона. Условный «[фон X]» («если …») может сработать, а может нет –
// дальше возможны оба. В сцену ведут несколько путей – фон в её начале = все фоны всех входящих путей.
// Чистая функция, без окна. '' – «без фона».
const inner = (n) => { let x = n; while (x && x.t === 'cond') x = x.node; return x; };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// → { scenes: Map(ключ → { start: [файлы], rows: Map(пункт → [фоны, пока виден этот пункт]), sets: Map(пункт → файл),
//      end: [фоны в конце сцены], last: bool – сцена кончает серию }), files: [файлы по порядку появления] }
export function bgFlow(story) {
  const order = story.sceneOrder || [], scenes = story.scenes || {};
  const start = new Map(), out = new Map(), files = [];
  const seen = new Set();
  const note = (f) => { if (f && !seen.has(f)) { seen.add(f); files.push(f); } };
  // фоны, что приходят в сцену: растут, пока не перестанут меняться
  const grow = (k, set) => {
    if (!k || !has(scenes, k)) return false;
    const was = start.get(k) || new Set();
    let more = !start.has(k);
    for (const f of set) if (!was.has(f)) { was.add(f); more = true; }
    start.set(k, was);
    return more;
  };
  const work = [];
  if (order.length) { grow(order[0], new Set([''])); work.push(order[0]); }
  let guard = 0;
  while (work.length && guard++ < 20000) {
    const k = work.shift(), r = walk(scenes, order, k, start.get(k));
    out.set(k, r);
    for (const [to, set] of r.outs) if (grow(to, set) && !work.includes(to)) work.push(to);
  }
  // сцены, куда не дойти от начала: фон до первой строки «фон» неизвестен
  for (const k of order) if (!out.has(k)) out.set(k, walk(scenes, order, k, new Set()));
  const res = new Map();
  for (const k of order) {
    const r = out.get(k);
    for (const f of start.get(k) || []) note(f);
    for (const f of r.sets.values()) note(f);
    res.set(k, { start: [...(start.get(k) || [])], rows: r.rows, sets: r.sets, end: [...r.end], last: r.last });
  }
  return { scenes: res, files };
}

function walk(scenes, order, k, from) {
  const sc = scenes[k], rows = new Map(), sets = new Map(), outs = [];
  let cur = new Set(from || []), stop = false, last = false;
  for (const [i, n] of (sc ? sc.items : []).entries()) {
    const x = inner(n), cond = n !== x || (n.t === 'jump' && !!n.cond);
    if (x && x.t === 'bg') {
      const f = x.file || '';
      if (cond) cur = new Set([...cur, f]); else cur = new Set([f]);
      sets.set(i, f);
    }
    rows.set(i, [...cur]);
    if (!x) continue;
    if (x.t === 'jump') {
      outs.push([x.target, new Set(cur)]);
      if (!cond) { stop = true; break; }
    } else if (x.t === 'choice' && !cond) {
      for (const o of x.options) outs.push([o.target, new Set(cur)]);
      stop = true; break;
    } else if (x.t === 'end' && !cond) { stop = true; last = true; break; }
  }
  if (!stop) {
    const next = order[order.indexOf(k) + 1];
    if (next) outs.push([next, new Set(cur)]); else last = true;
  }
  return { rows, sets, outs, end: cur, last };
}

// Линии фона на дереве: у левого края строк и карточек, которые фон покрывает, дальше – вдоль стрелок, до отметки конца.
// L – раскладка layoutTree (карточки с rows: [{ item, y, h }], стрелки с a, b и d), flow – bgFlow(story).
// Каждый фон – своя дорожка (lane, 0–2) и свой цвет (ci – номер фона по порядку появления).
// → { lines: [{ file, ci, d, part: 'card' | 'arrow' | 'join', dx? }], ends: [{ file, ci, x, y }],
//      starts: [{ file, ci, x, y, key, item, node }] – где фон начинается (строка «фон»; её можно перетащить), files }
export const BG_LANES = 3;
export function bgDraw(L, flow, model) {
  const lines = [], ends = [], starts = [], gi = new Map(flow.files.map((f, i) => [f, i]));
  const laneX = (f) => 5 + (gi.get(f) % BG_LANES) * 4;          // на карточке – у левого края
  const arrowDx = (f) => -6 - (gi.get(f) % BG_LANES) * 4;      // на стрелке – чуть левее неё
  const sceneOf = (n) => {
    if (!n) return null;
    if (n.kind === 'vote') { const v = model && model.votes ? model.votes.get(n.key) : null; return v ? v.scene : null; }
    return n.id.startsWith('s:') ? n.key : n.scene || null;
  };
  const r = (x) => Math.round(x * 10) / 10;
  const end = (f, x, y) => ends.push({ file: f, ci: gi.get(f), x: r(x), y: r(y) });
  for (const n of L.nodes) {
    if (!n.id.startsWith('s:') && n.kind !== 'vote') continue;
    const k = sceneOf(n), s = k ? flow.scenes.get(k) : null;
    if (!s || !n.rows) continue;
    // точки карточки: верх (фоны, что пришли), строки по порядку, низ (свёрнутая сцена – остальное внизу)
    const pts = [{ y: 0, set: new Set(s.start) }];
    const drawn = new Set(n.rows.map((q) => q.item));
    for (const q of [...n.rows].sort((a, b) => a.y - b.y)) pts.push({ y: q.y, set: new Set(s.rows.get(q.item) || []) });
    const lastRow = Math.max(-1, ...[...s.rows.keys()]);
    if (lastRow >= 0 && !drawn.has(lastRow) && n.long) pts.push({ y: n.h - 16, set: new Set(s.end) });
    for (const q of n.rows) { const f = s.sets.get(q.item); if (f) starts.push({ file: f, ci: gi.get(f), x: r(n.x + laneX(f)), y: r(n.y + q.y + 2), key: k, item: q.item, node: n.id }); }
    const all = new Set(pts.flatMap((p) => [...p.set]).filter(Boolean));
    for (const f of all) {
      const x = n.x + laneX(f);
      let from = null;
      pts.forEach((p, i) => {
        const on = p.set.has(f), y = n.y + p.y;
        if (on && from === null) from = y;
        if (!on && from !== null) { lines.push({ file: f, ci: gi.get(f), d: `M${r(x)},${r(from)} V${r(y)}`, part: 'card' }); end(f, x, y); from = null; }
        if (i === pts.length - 1 && from !== null) {
          lines.push({ file: f, ci: gi.get(f), d: `M${r(x)},${r(from)} V${r(n.y + n.h)}`, part: 'card' });
          if (s.last) end(f, x, n.y + n.h);
        }
      });
    }
  }
  // вдоль стрелок: фоны конца сцены, откуда стрелка (в сцену – только те, что в ней есть в начале)
  for (const a of L.arrows) {
    if (a.kind === 'far' || !a.a || !a.b) continue;
    const fromN = L.byId.get(Array.isArray(a.from) ? a.from[0] : a.from), toN = L.byId.get(a.to);
    const k = sceneOf(fromN), s = k ? flow.scenes.get(k) : null;
    if (!s) continue;
    let files = s.end.filter(Boolean);
    const tk = toN && (toN.id.startsWith('s:') || toN.kind === 'vote') ? sceneOf(toN) : null, ts = tk ? flow.scenes.get(tk) : null;
    if (ts) files = files.filter((f) => ts.start.includes(f));
    for (const f of files) {
      const dx = arrowDx(f);
      lines.push({ file: f, ci: gi.get(f), d: a.d, dx, part: 'arrow' });
      // стык: от линии на карточке к линии вдоль стрелки
      if (fromN && fromN.id.startsWith('s:') && Math.abs(a.a.y - (fromN.y + fromN.h)) < 2) lines.push({ file: f, ci: gi.get(f), d: `M${r(fromN.x + laneX(f))},${r(a.a.y)} H${r(a.a.x + dx)}`, part: 'join' });
      if (ts && toN && Math.abs(a.b.y - toN.y) < 14) lines.push({ file: f, ci: gi.get(f), d: `M${r(a.b.x + dx)},${r(toN.y)} H${r(toN.x + laneX(f))}`, part: 'join' });
      if (toN && (toN.kind === 'end' || toN.kind === 'broken')) end(f, a.b.x + dx, a.b.y);
    }
  }
  return { lines, ends, starts, files: flow.files };
}
