// Время у сообщений карточки (техзадание 23, пункт 8) – по правилу читалки: у сообщения стоит последнее «время» до него,
// минуты никто не прибавляет (js/engine.js: state.time). Пришли в главу разными путями с разным временем или время стоит
// под условием – какое будет, неизвестно: не показываем ничего.
//   timesOf(story, сцена) → [время у каждого пункта сцены, '' – неизвестно]
// Чистый модуль.
import { outsOf } from './mapmodel.js';

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const NO = null; // разное или под условием
// Пройти сцену: t – время на входе; row(i, t) – у пункта, to(сцена, t) – уходим
function walk(story, key, t, row, to) {
  story.scenes[key].items.forEach((n, i) => {
    let x = n, cond = false;
    while (x && x.t === 'cond') { x = x.node; cond = true; }
    if (!x) return;
    if (x.t === 'time') t = cond && t !== x.value ? NO : x.value;
    if (x.t === 'jump' && (cond || x.cond) && to) to(x.target, t);
    if (row) row(i, t);
  });
  if (to) for (const k of outsOf(story, key).targets) to(k, t);
}

const known = new WeakMap(); // разобранная история не меняется
function enters(story) {
  if (known.has(story)) return known.get(story);
  const at = new Map(), first = (story.sceneOrder || [])[0], q = [];
  const come = (k, t) => {
    if (typeof k !== 'string' || !own(story.scenes, k)) return;
    const was = at.get(k), now = !at.has(k) || was === t ? t : NO;
    if (at.has(k) && was === now) return;
    at.set(k, now); q.push(k);
  };
  if (first) come(first, '');
  while (q.length) { const k = q.pop(); walk(story, k, at.get(k), null, come); }
  known.set(story, at);
  return at;
}
export function timesOf(story, key) {
  const out = [];
  walk(story, key, enters(story).get(key) || '', (i, t) => { out[i] = t || ''; }, null);
  return out;
}
