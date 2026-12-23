// Вышедшая серия (или «не узнали, вышла ли»): у зрителей сохранено, какие кнопки они нажали – по кодам решений
// (decisionIds движка: сцена, номер кнопки, куда ведёт, или своё «код:»). Ни одна правка и ни одна отмена сохранения
// не меняет решений: в каждом выборе то же число кнопок, тот же порядок (перестановку видно по надписям или по тому,
// что кнопки делают) и те же коды. Слова – надпись, ответ Иры,
// сообщения – менять можно. Одна проверка для окна, просмотра, сохранения и отмены (QA K6, безопасность T1).
import { WORD_ACTS } from './optionops.js';
import { innerNode } from './kinds.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
// выборы сцены по порядку
const choicesOf = (story, k) => (own(story.scenes, k) ? story.scenes[k].items.filter((n) => n.t === 'choice') : []);
// что делает кнопка, кроме слов: куда ведёт, свой код, что меняет и запоминает
const shape = (o) => JSON.stringify([o.target, o.code || '', o.trust || [], o.flags || [], o.remember || '', o.effects || [], !!o.vote]);
// переставили: список другой, но те же элементы (у кодов по номеру кнопки перестановку видно только так)
const permuted = (a, b) => a.length === b.length && a.some((x, i) => x !== b[i]) && [...a].sort().join('\u0001') === [...b].sort().join('\u0001') && new Set(a).size === a.length;
const sameChoice = (x, y) => {
  if ((x.ids || []).join('\u0001') !== (y.ids || []).join('\u0001') || x.options.length !== y.options.length) return false;
  return !permuted(x.options.map(shape), y.options.map(shape)) && !permuted(x.options.map((o) => o.label), y.options.map((o) => o.label));
};

// Замок («нужно:») – у той же кнопки, что и был: через текст сцены строку можно перенести на соседнюю
const sameLocks = (x, y) => x.options.every((o, i) => JSON.stringify(o.need || null) === JSON.stringify((y.options[i] || {}).need || null));

// «Удалили» и «вернули»: те же строки, в том же порядке и на том же месте среди остальных. Слова вокруг менять, добавлять и
// убирать можно – нельзя перенести событие мимо строки, которая была и осталась
const eventRow = (n) => { const x = innerNode(n); return !!x && (x.t === 'removed' || x.t === 'returned'); };
const rowKey = (n) => JSON.stringify(n, (k, v) => (k === 'line' ? undefined : v));
const countOf = (l) => { const m = new Map(); for (const k of l) m.set(k, (m.get(k) || 0) + 1); return m; };
function sameEvents(a, b) {
  const split = (items) => { const ev = [], rest = []; for (const n of items) if (eventRow(n)) ev.push({ key: rowKey(n), at: rest.length }); else rest.push(rowKey(n)); return { ev, rest }; };
  const x = split(a), y = split(b);
  if (x.ev.length !== y.ev.length) return false;
  const ax = countOf(x.rest), ay = countOf(y.rest);
  return x.ev.every((e, i) => {
    const f = y.ev[i];
    if (e.key !== f.key) return false;
    if (x.rest.length === y.rest.length) { if (e.at !== f.at) return false; }
    const bx = countOf(x.rest.slice(0, e.at)), by = countOf(y.rest.slice(0, f.at));
    for (const [k, n] of ax) {
      const m = ay.get(k) || 0, p = bx.get(k) || 0, q = by.get(k) || 0; // строк k: было n, стало m; до события – p и q
      if (m && ((q > p && m - q < n - p) || (q < p && m - q > n - p))) return false;
    }
    return true;
  });
}

// Герои: у зрителей то, что история помнит о герое (жив ли, доверие), сохранено по имени (R6) – набор имён тот же
const namesOf = (story) => Object.keys((story && story.characters) || {}).sort();

// → null – решения те же; иначе { scene: имя сцены, где решения другие } или { scene: null, people: имя героя };
// why: 'lock' – замок на другой кнопке или другой, 'event' – «удалили» или «вернули» не там
export function decisionsChanged(oldStory, newStory) {
  const a = namesOf(oldStory), b = namesOf(newStory);
  if (a.join('\u0001') !== b.join('\u0001')) return { scene: null, people: a.find((n) => !b.includes(n)) || b.find((n) => !a.includes(n)) };
  // кто держит телефон («Я:») – тоже по имени
  if ((oldStory && oldStory.me) !== (newStory && newStory.me)) return { scene: null, people: (oldStory && oldStory.me) || (newStory && newStory.me) || '?', me: true };
  const keys = [...new Set([...(oldStory.sceneOrder || []), ...Object.keys(oldStory.scenes || {}), ...(newStory.sceneOrder || []), ...Object.keys(newStory.scenes || {})])];
  for (const k of keys) {
    const a = choicesOf(oldStory, k), b = choicesOf(newStory, k);
    const name = () => { const sc = (own(newStory.scenes, k) && newStory.scenes[k]) || oldStory.scenes[k]; return (sc && sc.name) || k; };
    if (a.length !== b.length || a.some((x, i) => !sameChoice(x, b[i]))) return { scene: name() };
    if (a.some((x, i) => !sameLocks(x, b[i]))) return { scene: name(), why: 'lock' };
    if (own(oldStory.scenes, k) && own(newStory.scenes, k) && !sameEvents(oldStory.scenes[k].items, newStory.scenes[k].items)) return { scene: name(), why: 'event' };
  }
  return null;
}

// Отказ словами: state – 'yes' (вышла) или 'unknown'; scene – где; people – чьё имя (герои); why – что именно (decisionsChanged)
export function releasedMsg(state, scene, people, why) {
  const head = state === 'yes' ? 'Серия уже вышла: ' : 'Не узнал, вышла ли серия. Если вышла, ';
  if (people) return `${head}у зрителей сохранено, что история помнит о каждом герое, по его имени («${people}»). Имена героев и кто держит телефон («Я») здесь не меняются, героя не добавить и не убрать – цвет и фото менять можно`;
  const where = scene ? ` (сцена «${String(scene).replace(/_/g, ' ')}»)` : '';
  if (why === 'event') return `${head}${EVENT_WHY}, и место строки в сцене – тоже${where}`;
  if (why === 'lock') return `${head}${LOCK_WHY}${where}`;
  return `${head}у зрителей сохранено, какие кнопки они нажали${where}. Кнопки, их порядок и куда они ведут здесь не меняются – слова менять можно`;
}

// Правки, которые помощник не сохранит у вышедшей серии, даже если решения те же (helper/save.mjs, needUnlock): название
// сцены, у кнопки – всё, кроме слов, у героев – всё, кроме цвета и фото. Окно отказывает теми же словами сразу, на месте:
// иначе правка встаёт в черновик, и вместе с ней не сохраняются и слова. → null – можно; иначе отказ словами
const EVENT_RE = /^\s*(?:если\s.*:\s*)?\[(?:удалили\s+из|вернули\s+в)\s/i;
// Текст сцены целиком (sceneText): строки вида re стали другими – прибавились, убыли или переставлены
const linesOf = (l, re) => l.filter((t) => re.test(String(t))).map((t) => String(t).trim()).join('\n');
const textChanges = (op, re) => op.op === 'sceneText' && typeof op.expect === 'string' && Array.isArray(op.lines) && linesOf(op.expect.split('\n'), re) !== linesOf(op.lines, re);
const LOCK_RE = /^\s*нужно\s*:/i;
// Замок на кнопке меняют текстом сцены (на карточке это act 'lock' – не слова)
export const lockTextOp = (op) => !!op && textChanges(op, LOCK_RE);
// Правка ставит, меняет, переносит или убирает строку «удалили из группы» или «вернули в группу»
export function groupEventOp(op) {
  let n = op && op.node;
  while (n && n.t === 'cond') n = n.node;
  return !!op && ((!!n && (n.t === 'removed' || n.t === 'returned')) || textChanges(op, EVENT_RE) || (['setItem', 'moveItem', 'removeItem'].includes(op.op) && typeof op.expect === 'string' && EVENT_RE.test(op.expect)));
}
export const LOCK_WHY = 'какая кнопка кому открыта («нужно:»), здесь не меняется – только слова на замке';
export const EVENT_WHY = 'кто удалил героя из чата и кто вернул, у зрителей уже сохранено – здесь это не меняется';
export const strangerOp = (op) => !!op && op.op === 'people' && op.stranger !== undefined;
export const STRANGER_WHY = 'с кем герой знаком, у зрителей уже сохранено – здесь это не меняется';
export function releasedOp(state, op) {
  if (state === 'no' || !op) return null;
  const yes = state === 'yes';
  if (op.op === 'renameScene') return `${yes ? 'Серия уже вышла: ' : 'Не узнал, вышла ли серия; если вышла, '}у зрителей место в истории сохранено по названию сцены – переименовать её нельзя`;
  if ((op.op === 'option' && !WORD_ACTS.includes(op.act)) || lockTextOp(op)) return `${yes ? 'Серия уже вышла: ' : 'Не узнал, вышла ли серия; если вышла, '}что меняет и запоминает кнопка, куда она ведёт и условия «если» не меняются – только слова`;
  if (groupEventOp(op)) return `${yes ? 'Серия уже вышла: ' : 'Не узнал, вышла ли серия; если вышла, '}${EVENT_WHY}`;
  if (strangerOp(op)) return `${yes ? 'Серия уже вышла: ' : 'Не узнал, вышла ли серия; если вышла, '}${STRANGER_WHY}`;
  if (op.op === 'people' && (op.act !== 'set' || (op.name !== undefined && op.name !== op.who))) return releasedMsg(state, null, op.who || op.name || 'новый герой');
  return null;
}
