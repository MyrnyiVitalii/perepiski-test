// Слова надписей из общих модулей: у серий – как есть, у своих историй – другие (editor/device-words.js ставит замену
// при запуске: «Конец серии» → «Конец истории»). Слова человека сюда не отдаём. Чистый модуль.
let turn = null;
export const setWords = (fn) => { turn = fn; };
// Имена звуков словами («скрип-дверь» → «Скрип») – тоже только у своих историй
const names = new Map();
export const setNames = (list) => { for (const [k, v] of list) names.set(k, v); };
export const named = (k) => names.get(k) || '';
export const w = (t) => (turn && typeof t === 'string' ? turn(t) : t);
