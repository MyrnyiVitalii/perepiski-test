// Что стало лишним после переноса строки (замечание 5 проверки S17): унесли последнее сообщение лички – остались
// «[чат Вики]» и «[чат группа]» подряд; начало фона потянули ниже следующего – два «[фон …]» подряд. Лишняя строка та,
// которую никто не увидит: сразу под ней такая же другая, а у чата – ещё и та, что ставит уже открытый чат. Убираем только то, что
// лишним сделал ЭТОТ перенос; строки «если …» не трогаем: они срабатывают не всегда. Чат и фон у всех остальных строк
// остаются теми же – иначе не убираем ничего. Перенос и уборка – один шаг: «Шаг назад» возвращает прежние байты.
// Чистый модуль: без страницы и без node:*.
import { runOps } from './verify.js';
import { sceneItems, sceneDiff } from './patch.js';
import { splitDoc } from './lines.js';
import { rowOps } from './rowacts.js';
import { innerNode } from './kinds.js';
import { bgFlow } from './bgflow.js';
import { chatFlow, roomPart, planEvent, sameChats, lonely } from './chatflow.js';

const STATE = ['room', 'bg'], SEP = '\u0001';
const roomVal = (n) => (n.title ? n.title + SEP + (n.sub || '') : '');
const FLOW = { room: (st) => chatFlow(st), bg: bgFlow }; // «удалили» и «вернули» тоже открывают общий чат
const VAL = { room: roomVal, bg: (n) => n.file || '' };

// правка → простые правки ядра: перенос и то, что убрано вместе с ним (op.more)
export const flatOps = (ops) => ops.flatMap((op) => {
  if (!op || !op.more) return [op];
  const one = Object.assign({}, op), more = one.more;
  delete one.more; delete one.land; delete one.gone;
  return [one].concat(more);
});

// никто не увидит: пункт j сцены key вида t
function useless(items, flow, key, j, t) {
  const n = items[j];
  if (!n || n.t !== t) return false;
  let k = j + 1;
  while (items[k] && items[k].t !== t && STATE.includes(items[k].t)) k++;
  if (items[k] && items[k].t === t) return true;
  if (t === 'bg') return false; // тот же фон ещё раз – его могли поставить нарочно: от прежнего он не зависит
  const s = flow.scenes.get(key), now = [...new Set((j ? s.rows.get(j - 1) || [] : s.start).map(roomPart))];
  return now.length === 1 && now[0] === VAL[t](n);
}

// op – перенос (moveItem), kinds – какие строки смотреть: 'room' (чат), 'bg' (фон)
// → { more: [removeItem …], land: где встала перенесённая строка (null – сама стала лишней), gone: [файлы убранных фонов] } или null
export function tidyMove(engine, text, op, kinds) {
  const r0 = runOps(engine, text, [op]);
  if (!r0.ok) return null;
  const K = engine.sceneKey, from = K(op.at.scene), to = K(op.to.scene), old = engine.parseStory2(text).story;
  // какой это был пункт до переноса – по местам
  const ids = new Map([...new Set([from, to])].map((k) => [k, old.scenes[k].items.map((_, i) => k + SEP + i)]));
  const mine = from + SEP + op.at.item, after = op.to.after < 0 ? null : ids.get(to)[op.to.after];
  ids.set(from, ids.get(from).filter((x) => x !== mine));
  const list = ids.get(to);
  list.splice(after === null ? 0 : list.indexOf(after) + 1, 0, mine);
  let parsed = r0.parsed, now = r0.text;
  if ([...ids].some(([k, l]) => !parsed.story.scenes[k] || parsed.story.scenes[k].items.length !== l.length)) return null;
  const was = new Set();
  for (const t of kinds) { const f = FLOW[t](old); for (const k of ids.keys()) old.scenes[k].items.forEach((_, i) => { if (useless(old.scenes[k].items, f, k, i, t)) was.add(k + SEP + i); }); }
  if (STATE.some((t) => FLOW[t](old).big)) return null; // посчитано не всё – ничего не прибираем
  const seen0 = view(parsed.story, ids), more = [], gone = [];
  const next = () => {
    for (const t of kinds) {
      const f = FLOW[t](parsed.story);
      for (const [k, l] of ids) for (let j = 0; j < l.length; j++) if (!was.has(l[j]) && useless(parsed.story.scenes[k].items, f, k, j, t)) return [k, j];
    }
    return null;
  };
  for (let q = next(); q && more.length < 4; q = next()) {
    const [k, j] = q, sc = parsed.story.scenes[k], L = sceneItems(engine, splitDoc(now), parsed, sc.name);
    if (!L || !L.items[j].can.remove) return null;
    const x = rowOps.remove(L, sc.name, j), r = runOps(engine, now, [x]);
    if (!r.ok) return null;
    if (sc.items[j].t === 'bg' && sc.items[j].file) gone.push(sc.items[j].file);
    more.push(x); ids.get(k).splice(j, 1); parsed = r.parsed; now = r.text;
  }
  if (!more.length || !same(seen0, view(parsed.story, ids))) return null;
  const land = ids.get(to).indexOf(mine);
  return { more, land: land < 0 ? null : land, gone };
}

// «удалили» и «вернули» открывают общий чат: строку поставили, перенесли, заменили или убрали – сообщения ниже могли бы
// уйти из лички в общий чат (или наоборот). → правка как есть, правка с «[чат …]» под строкой (одним шагом) или null – отказ
export function eventOp(engine, text, op) {
  if (!op || !['insertItem', 'removeItem', 'setItem', 'moveItem'].includes(op.op)) return op;
  const K = engine.sceneKey, p0 = engine.parseStory2(text), st = p0.story, key = K(op.at.scene), sc = st.scenes[key], is = (n) => { const x = innerNode(n); return !!x && (x.t === 'removed' || x.t === 'returned'); };
  const event = !!sc && (is(op.node) || (Number.isInteger(op.at.item) && is(sc.items[op.at.item])));
  if (!sc || !(event || lonely(st))) return op;
  const r = runOps(engine, text, [op]);
  if (!r.ok) return op; // причину скажет сама правка
  const i = op.at.item, after = op.at.after, to = op.to && K(op.to.scene), a = op.to && op.to.after;
  const map = {
    insertItem: (k, s) => [s, s === key && k > after ? k + 1 : k],
    removeItem: (k, s) => (s !== key ? [s, k] : k === i ? null : [s, k > i ? k - 1 : k]),
    setItem: (k, s) => (s === key && k === i ? null : [s, k]),
    // сначала строка ушла, потом встала ниже пункта a
    moveItem: (k, s) => { if (s === key && k === i) return null; let j = s === key && k > i ? k - 1 : k; const b = to === key && a > i ? a - 1 : a; if (s === to && j > b) j++; return [s, j]; },
  }[op.op];
  if (sameChats(st, r.parsed.story, null, map)) return op;
  if (op.op !== 'insertItem' || !is(op.node)) return null;
  const L = sceneItems(engine, splitDoc(text), p0, sc.name), p = planEvent(st, chatFlow(st), key, after, op.node, true);
  if (!L || p.list.length < 2) return null;
  const x = runOps(engine, text, p.list.map((q) => rowOps.insert(L, sc.name, q.after, q.node)));
  if (!x.ok || !sameChats(st, x.parsed.story, key, (k) => k + p.list.filter((q) => q.after < k).length)) return null;
  const d = sceneDiff(engine, text, x.text);
  return d && d.length === 1 ? d[0] : null;
}

// чат и фон, как их видят: у каждой строки, кроме самих «чат» и «фон», и в начале каждой сцены
function view(story, ids) {
  const out = new Map(), F = STATE.map((t) => FLOW[t](story)), str = (l) => [...new Set(l || [])].sort().join('\u0002');
  for (const k of story.sceneOrder) {
    if (F.some((f) => !f.scenes.has(k))) continue;
    out.set(k, F.map((f) => str(f.scenes.get(k).start)).join('\u0003'));
    story.scenes[k].items.forEach((n, i) => {
      const x = innerNode(n);
      if (!x || !STATE.includes(x.t)) out.set(ids.has(k) ? 'i' + ids.get(k)[i] : k + SEP + i, F.map((f) => str(f.scenes.get(k).rows.get(i))).join('\u0003'));
    });
  }
  return out;
}
const same = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
