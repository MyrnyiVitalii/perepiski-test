// Голосования зрителей (сюжетный движок, этап 2, техзадание 7_Этап_2, разделы 4, 5, 16.7): значки вариантов,
// публичный файл stories/votes.json (только итоги, без имён и текстов), проценты для экрана и карточки «Зрители выбрали».
// Ира просит писать «1 или 2»; счётчик принимает и букву (А/Б, латинские a/b) – поэтому у варианта оба значка.
// Чистый модуль: без страницы и DOM.
import { hasKey, badName } from './rules.js';

// Значки вариантов по порядку кнопок: цифра (её видит зритель), буква (А = первая кнопка), латинская буква.
// word – буква ещё и обычное слово («а», «в»): в комментарии она голос, только если в нём больше ничего нет
export const LETTERS = [
  { letter: 'А', digit: '1', latin: 'a', word: true },
  { letter: 'Б', digit: '2', latin: 'b', word: false },
  { letter: 'В', digit: '3', latin: 'c', word: true },
  { letter: 'Г', digit: '4', latin: 'd', word: false },
];
export const VOTES_SCHEMA = 1;
export const LESS_THAN_ONE = 'меньше 1\u00a0%';

// меньше голосов – «голосов мало», итог выбирал автор канала (правило подсчёта: «меньше 10 голосов – только с --выбор»)
export const FEW_VOTES = 10;
const MAX_SERIES = 50; // больше в файле – не наш файл
const MAX_VOTES = 50; // голосований у одного сериала
const MAX_LABEL = 80;
const MAX_COUNT = 1e9;

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isCount = (x) => typeof x === 'number' && isFinite(x) && Math.floor(x) === x && x >= 0 && x <= MAX_COUNT;

// Подпись варианта для экрана: управляющие знаки (и U+0080–U+009F, в том числе U+0085) – пробел, знаки смены
// направления текста (U+202A–U+202E, U+2066–U+2069, U+200E, U+200F, U+061C) и невидимые (U+200B, U+200C, U+FEFF,
// U+00AD, U+034F, U+115F, U+1160, U+17B4, U+17B5, U+180E, U+2060–U+2064, U+3164, U+FFA0, U+FFFC, U+2800, U+1D159,
// U+1D173–U+1D17A, теги U+E0000–U+E007F) – убираются, пробелы схлопнуты, не длиннее 80. U+200D оставлен: из него
// собраны эмодзи. Знаки за U+FFFF – парами (без флага u). Не строка – ''
export function cleanLabel(x) {
  if (typeof x !== 'string') return '';
  return x.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[\u200b\u200c\u200e\u200f\u061c\ufeff\u202a-\u202e\u2066-\u2069\u00ad\u034f\u115f\u1160\u17b4\u17b5\u180e\u2060-\u2064\u3164\uffa0\ufffc\u2800]/g, '')
    .replace(/\udb40[\udc00-\udc7f]|\ud834[\udd59\udd73-\udd7a]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
}

// Номер варианта по значку: 'А' / 'а' / 'A' / 'a' / '1' → 0, 'Б' / 'b' / '2' → 1 … Не значок – -1
export function letterIndex(x) {
  const s = String(x == null ? '' : x).normalize('NFC').trim();
  if (s.length !== 1) return -1;
  for (let i = 0; i < LETTERS.length; i++) {
    const L = LETTERS[i];
    if (s === L.digit || s.toUpperCase() === L.letter || s.toLowerCase() === L.latin) return i;
  }
  return -1;
}

// Проценты методом наибольшего остатка: в сумме ровно 100. { value, text }; у варианта с голосами, но меньше
// половины процента – «меньше 1 %» вместо «0 %». Голосов нет совсем – у всех 0
export function percents(counts) {
  const c = Array.isArray(counts) ? counts.map((x) => (isCount(x) ? x : 0)) : [];
  const total = c.reduce((s, x) => s + x, 0);
  const value = c.map(() => 0);
  if (total > 0) {
    const parts = c.map((x, i) => ({ i, whole: Math.floor((x * 100) / total), rest: (x * 100) % total, x }));
    let left = 100 - parts.reduce((s, p) => s + p.whole, 0);
    parts.forEach((p) => { value[p.i] = p.whole; });
    // больший остаток – первым; при равных – больше голосов, потом раньше по порядку
    parts.slice().sort((a, b) => (b.rest - a.rest) || (b.x - a.x) || (a.i - b.i)).forEach((p) => {
      if (left > 0) { value[p.i]++; left--; }
    });
  }
  return value.map((v, i) => ({ value: v, text: v === 0 && c[i] > 0 ? LESS_THAN_ONE : v + '\u00a0%' }));
}

// Ключ сериала в файле: строчными, NFC, без служебных имён
function seriesKey(s) {
  if (typeof s !== 'string') return '';
  const k = s.normalize('NFC').trim().toLowerCase();
  return k && k.length <= MAX_LABEL && !badName(k) ? k : '';
}
// Код голосования: v1, в1, V1 → 'v1'; только v1…v999 без нуля впереди: v0, v01, v1000 – '' (не код).
// Один на всё: файл votes.json, voteResult и ключ своего выбора (saves.js voteKey) – выбор всегда под тем же ключом
export function voteId(s) {
  const m = /^[vв]([1-9]\d{0,2})$/i.exec(typeof s === 'string' ? s.normalize('NFC').trim() : '');
  return m ? 'v' + m[1] : '';
}

// Почему запись голосования не годится: '' – годится, иначе причина словами (без текста из файла).
// Черновик (draft) годится только в тестовом режиме
function entryProblem(e, test) {
  if (!isObj(e)) return 'запись не объект';
  if (hasKey(e, 'draft') && e.draft !== false && !test) return 'черновик (draft), не утверждена';
  const opts = e.options;
  if (!Array.isArray(opts) || opts.length < 2 || opts.length > LETTERS.length) return 'вариантов не 2–4';
  if (!opts.every((x) => cleanLabel(x))) return 'у варианта пустая подпись';
  const total = e.total;
  if (!Array.isArray(total) || total.length !== opts.length || !total.every(isCount)) return 'голоса – не целые числа ≥ 0 по одному на вариант';
  let result = -1;
  for (let i = 0; i < opts.length; i++) if (e.result === LETTERS[i].letter) result = i;
  if (result < 0) return 'итог – не буква одного из вариантов';
  // итог против большинства (не самая большая сторона и не ничья) при 10 голосах и больше – такой записи быть не может:
  // как будто итога нет. Меньше 10 голосов – выбор автора канала (--выбор), он может быть и против большинства
  const sum = total.reduce((a, b) => a + b, 0);
  if (sum >= FEW_VOTES && total[result] < Math.max.apply(null, total)) return `итог против большинства при ${FEW_VOTES} голосах и больше`;
  return '';
}

// Одна запись голосования из файла → проверенная копия или null
function cleanEntry(e, test) {
  if (entryProblem(e, test)) return null;
  const opts = e.options, total = e.total;
  let result = -1;
  for (let i = 0; i < opts.length; i++) if (e.result === LETTERS[i].letter) result = i;
  return {
    episode: isCount(e.episode) && e.episode >= 1 && e.episode <= 999 ? e.episode : 0,
    rev: isCount(e.rev) && e.rev >= 1 ? e.rev : 1,
    options: opts.map(cleanLabel),
    total: total.slice(),
    result: LETTERS[result].letter,
    tie: e.tie === true,
  };
}

// Публичный файл stories/votes.json (текст или уже разобранный объект) → { '<сериал строчными>': { v1: запись } }.
// Только свои поля и только по белому списку; битый файл, чужая schema – {} (приложение работает без процентов).
// opts.test – тестовый режим (testpanel.js → testMode): тогда видны и черновики
export function parseVotesFile(input, opts) {
  const test = !!(opts && opts.test);
  let o = input;
  if (typeof input === 'string') {
    try { o = JSON.parse(input); } catch (e) { return {}; }
  }
  if (!isObj(o) || o.schema !== VOTES_SCHEMA || !isObj(o.votes)) return {};
  const out = {};
  let nSeries = 0;
  for (const s of Object.keys(o.votes)) {
    if (nSeries >= MAX_SERIES) break;
    const key = seriesKey(s);
    const src = o.votes[s];
    if (!key || hasKey(out, key) || !isObj(src)) continue;
    const dst = {};
    let n = 0;
    for (const id of Object.keys(src)) {
      if (n >= MAX_VOTES) break;
      const vid = voteId(id);
      if (!vid || hasKey(dst, vid)) continue;
      const e = cleanEntry(src[id], test);
      if (e) { dst[vid] = e; n++; }
    }
    if (n) { out[key] = dst; nSeries++; }
  }
  return out;
}

// Итог голосования для экрана и карточки: { index, letter, digit, label, tie, low, total, percent, percents } или null
// (нет такого сериала или голосования). votes – ответ parseVotesFile. low – голосов меньше FEW_VOTES (и 0): итог
// выбирал автор канала, проценты не показывать
export function voteResult(votes, series, id) {
  const key = seriesKey(series);
  const vid = voteId(id);
  if (!key || !vid || !hasKey(votes, key) || !hasKey(votes[key], vid)) return null;
  const e = votes[key][vid];
  let index = -1;
  for (let i = 0; i < e.options.length; i++) if (e.result === LETTERS[i].letter) index = i;
  if (index < 0) return null;
  const pc = percents(e.total);
  const sum = e.total.reduce((s, x) => s + x, 0);
  return {
    index,
    letter: LETTERS[index].letter,
    digit: LETTERS[index].digit,
    label: e.options[index],
    tie: e.tie,
    low: sum < FEW_VOTES,
    total: sum,
    percent: pc[index],
    percents: pc,
  };
}

// Для проверки сюжета (P6): почему у сериала нет итога vN, хотя файл есть. '' – в файле такой записи нет или итог
// читается; иначе причина словами: чужая schema, запись не годится (черновик, против большинства …). Текст из файла
// в ответ не попадает
export function voteProblem(input, series, id, opts) {
  let o = input;
  if (typeof input === 'string') {
    try { o = JSON.parse(input); } catch (e) { return 'файл не JSON'; }
  }
  if (!isObj(o)) return 'файл не объект';
  if (o.schema !== VOTES_SCHEMA) return `schema ${typeof o.schema === 'number' && isFinite(o.schema) ? o.schema : 'не число'}, а нужна ${VOTES_SCHEMA} – файл не читается`;
  if (!isObj(o.votes)) return 'в файле нет votes';
  const key = seriesKey(series), vid = voteId(id);
  if (!key || !vid) return '';
  for (const s of Object.keys(o.votes)) {
    if (seriesKey(s) !== key || !isObj(o.votes[s])) continue;
    for (const k of Object.keys(o.votes[s])) {
      if (voteId(k) !== vid) continue;
      const why = entryProblem(o.votes[s][k], !!(opts && opts.test));
      if (why) return why;
      return voteResult(parseVotesFile(o, opts), series, id) ? '' : 'запись не прочиталась (больше 50 сериалов или голосований, или ключ повторяется)';
    }
  }
  return '';
}
