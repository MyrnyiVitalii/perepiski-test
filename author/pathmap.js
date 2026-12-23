// «Все пути» – карта, как схема метро: строка на каждое место истории и цветные линии слева. Чистый модуль.
import { exitsOf, isReplay } from '../editor/shared/mapmodel.js';
import { innerNode } from '../editor/shared/kinds.js';
import { wayScenes, meetOf } from '../editor/shared/pathops.js';
import { isOpenEnd, sentBy } from './info.js';
import { isFresh } from './model.js';

export const MAX_LANES = 4;
const isMsg = (n) => !!n && n.t === 'msg';

// → { rows, lines, lanes }
//   rows: [{ t: start | pick | way | meet | end | more, lane, color, scene, scenes, msgs, picks, … }]
//     way – label, opt, empty (дальше пусто), end (в нём конец истории); pick, more – n кнопок; color – номер кнопки, -1 – общее
//   lines: [{ lane, color, from, to, curve: откуда отошла (номер линии) или null, into: куда влилась или null }]
// root – сцена выбора: карта только его путей (путей больше четырёх сразу – вложенный выбор открывается отдельно)
export function pathMap(story, root = '') {
  const rows = [], lines = [], seen = new Set(), live = new Map(); // live: линия → её открытый кусок
  let lanes = 1;
  const push = (r) => { rows.push(Object.assign({ scenes: [], msgs: 0 }, r)); return rows.length - 1; };
  const open = (lane, color, from, curve = null) => { live.set(lane, { lane, color, from, to: from, curve, into: null }); };
  const close = (lane, to, into = null) => { const l = live.get(lane); if (!l) return; live.delete(lane); l.to = to; l.into = into; lines.push(l); };
  const free = () => { let n = 0; while (live.has(n)) n++; lanes = Math.max(lanes, n + 1); return n; };

  // Идём со сцены k, пока не вышли из своих сцен (mine; null – вся история); сообщения копит строка row
  // → { to: сцена, куда вышли, или '', row: последняя строка на этой линии }
  function walk(k, mine, lane, color, row, picks) {
    for (;;) {
      if (!k || !story.scenes[k] || seen.has(k)) return { to: '', row };
      if (mine && !mine.has(k)) return { to: k, row };
      seen.add(k);
      rows[row].scenes.push(k);
      const items = story.scenes[k].items, e = exitsOf(story, k);
      for (const x of items) { if (isMsg(innerNode(x))) rows[row].msgs++; if ((x.t === 'jump' && !x.cond) || x.t === 'choice' || x.t === 'end') break; }
      if (e.choice) {
        const w = fork(k, e.choice, lane, color, picks);
        if (!w.to || (mine && !mine.has(w.to))) return w;
        row = push({ t: 'meet', lane, color, scene: w.to, picks });
        w.open.forEach((l) => close(l, row, lane));
        if (live.has(lane)) close(lane, row);
        open(lane, color, row);
        k = w.to;
        continue;
      }
      if (e.kind !== 'end' && e.kind !== 'none') { k = e.targets[0]; continue; }
      const end = items.find((n) => n.t === 'end');
      if (!end || isOpenEnd(end)) rows[row].open = true;
      else if (mine) Object.assign(rows[row], { end: true, title: end.title || '' });
      else row = push({ t: 'end', lane, color, scene: k, title: end.title || '', picks });
      return { to: '', row };
    }
  }

  function fork(k, ch, lane, color, picks) {
    const n = ch.options.length;
    if (k !== root && live.size + n - 1 > MAX_LANES) {
      const row = push({ t: 'more', lane, color, scene: k, n, picks });
      for (let i = 0; i < n; i++) for (const s of wayScenes(story, k, i)) seen.add(s);
      return { to: meetOf(story, k), open: [], row };
    }
    const at = push({ t: 'pick', lane, color, scene: k, n, nested: color >= 0, vote: !!ch.vote || isReplay(ch), picks });
    close(lane, at);
    open(lane, 0, at);
    const own = ch.options.map((o, i) => { if (!i) return lane; const l = free(); open(l, i, at, lane); return l; });
    const joined = [], meet = meetOf(story, k);
    let to = '', row = at;
    ch.options.forEach((o, i) => {
      const mine = wayScenes(story, k, i, meet), sent = isFresh(o) ? 0 : sentBy(o).length, inside = mine.has(o.target);
      const r = push({ t: 'way', lane: own[i], color: i, opt: i, label: o.label, fresh: isFresh(o), at: k, scene: inside ? o.target : '', picks: Object.assign({}, picks, { [k]: i }) });
      rows[r].msgs = sent;
      const w = inside ? walk(o.target, mine, own[i], i, r, rows[r].picks) : { to: story.scenes[o.target] ? o.target : '', row: r };
      rows[r].empty = inside && rows[r].open === true && rows[r].msgs === sent;
      if (w.to) { to = to || w.to; if (i) joined.push(own[i]); } else close(own[i], w.row);
      if (!i) row = w.row;
    });
    return { to, open: joined, row };
  }

  const start = root && story.scenes[root] ? root : story.sceneOrder[0], r0 = push({ t: 'start', lane: 0, color: -1, scene: start, picks: {} });
  open(0, -1, r0);
  const w = walk(start, null, 0, -1, r0, {});
  for (const l of [...live.keys()]) close(l, l ? rows.length - 1 : w.row);
  return { rows, lines, lanes };
}
