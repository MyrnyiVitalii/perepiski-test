// Доверие и страх, которых в серии ещё нет: первый замок на кнопке заводит число сам – строкой «Переменные:» шапки, такой
// же, как у «Моих историй» на телефоне. Чистый модуль: без страницы и без node:*.
const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
export const TRUST = 'доверие', FEAR = 'страх';
export const SCALE = { min: 0, max: 10, start: 5 };
export const scaleOf = (story, name) => (own(story.vars, name) ? story.vars[name] : SCALE);

// Кому можно верить: объявленные герои, кроме главного; у незнакомцев и «не в чате» чисел нет
export const believers = (story) => (story.charOrder || Object.keys(story.characters || {})).filter((n) => own(story.characters, n) && story.characters[n].declared && !story.characters[n].outside && n !== story.me);
const line = (story, name) => `- ${name}: у героев ${believers(story).join(', ')}, ${SCALE.min}–${SCALE.max}, сначала ${SCALE.start}`;
// Строка числа, где перечислены все, кому можно верить, – такая, какую заводит первый замок: героя добавили, убрали или
// с ним познакомились – список в ней тот же «все». head – тексты строк шапки → [номера строк с 0]
export function autoLines(story, head) {
  if (!believers(story).length) return [];
  const mine = [TRUST, FEAR].filter((n) => own(story.vars || {}, n)).map((n) => line(story, n));
  return head.map((t, i) => (mine.includes(t.trim()) ? i : -1)).filter((i) => i >= 0);
}
// Та же строка с другим списком героев
export const withNames = (text, names) => text.replace(/(у героев\s+)[^,]+(?:,\s*[^,\d–-]+)*(?=,\s*-?\d)/i, (m, a) => a + names.join(', '));
const VARS_RE = /^\s*переменные\s*:?\s*$/i;
const ROW_RE = (name) => new RegExp('^\\s*-\\s*' + name + '\\s*:', 'i');

// Куда встаёт строка числа: lines – тексты строк шапки (до первой сцены) → { after, lines } (after – номер строки с 0) или
// null – уже есть, верить некому или шапки нет
export function scaleInsert(story, head, name) {
  if (![TRUST, FEAR].includes(name) || own(story.vars, name) || !believers(story).length) return null;
  const at = head.findIndex((t) => VARS_RE.test(t));
  if (at >= 0) return { after: at, lines: [line(story, name)] };
  let last = -1;
  head.forEach((t, i) => { if (t.trim()) last = i; });
  return last < 0 ? null : { after: last, lines: ['Переменные:', line(story, name)] };
}
// Чем шапка long длиннее шапки short, если это ровно заведённое число: { name, at, lines } (at – номер первой строки) или null
export function scaleDiff(short, long) {
  const k = long.length - short.length;
  if (k !== 1 && k !== 2) return null;
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  // одинаковые соседние строки не бывают: «Переменные:» и число в шапке одни
  const add = long.slice(i, i + k);
  if (short.slice(i).some((t, j) => t !== long[i + k + j])) return null;
  if (k === 2 && !VARS_RE.test(add[0])) return null;
  const name = [TRUST, FEAR].find((n) => ROW_RE(n).test(add[k - 1]));
  return name ? { name, at: i, lines: add } : null;
}
