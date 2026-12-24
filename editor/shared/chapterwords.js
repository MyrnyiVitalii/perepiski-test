// Главы словами (техзадание 23, пункт 7): как назвать главу внутри надписи и как перевести готовую фразу ядра, помощника
// или проверки, где глава названа именем из файла. Номера считает chapters.js. Чистый модуль: без страницы.
import { chaptersOf, chapterName } from './chapters.js';

// Открытая серия вышла (или не узнали) – её главы всегда с именем: по нему у зрителей сохранено место
let released = false;
export const setReleased = (yes) => { released = !!yes; };

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const plain = (s) => String(s == null ? '' : s).replace(/[_\s]+/g, ' ').trim();
const big = (s) => { const c = [...s][0] || ''; return c.toUpperCase() + s.slice(c.length); };

// → { n, path, title } | null (такой главы нет)
export const chapterAt = (story, key) => (story && own(story.scenes, key) ? chaptersOf(story, { released }).get(key) || null : null);
// Сама по себе: «Глава 2, путь 1 · Лестница»; нет такой – имя, как написано
export const chapterFull = (story, key) => { const c = chapterAt(story, key); return c ? chapterName(c) : plain(key); };
// Название на карточке и в поле: «Лестница» или '' – названия нет
export const titleOf = (story, key) => { const c = chapterAt(story, key); return c && c.title ? big(c.title) : ''; };
// То же по имени сцены из файла
const keyOf = (story, name) => ((story && story.sceneOrder) || []).find((q) => story.scenes[q].name === name);
export const chapterNamed = (story, name) => { const k = keyOf(story, name); return k === undefined ? plain(name) : chapterFull(story, k); };
// После слова «глава» в любом падеже: «из главы » + «2, путь 1 «Лестница»»
export const chapterRef = (story, key) => { const c = chapterAt(story, key); return c ? `${c.n}${c.path ? `, путь ${c.path}` : ''}${c.title ? ` «${big(c.title)}»` : ''}` : `«${plain(key)}»`; };

export const refNamed = (story, name) => { const k = keyOf(story, name); return k === undefined ? `«${plain(name)}»` : chapterRef(story, k); };
// Название стёрли: свободное имя без слов автора – «глава 2», «глава 3»… На экране такое имя не показываем
export function freeTitle(story, key) {
  const c = chapterAt(story, key), used = new Set(story.sceneOrder.filter((k) => k !== key).map((k) => plain(story.scenes[k].name).toLowerCase()));
  let n = c ? c.n : 1;
  while (used.has(`глава ${n}`)) n++;
  return `глава ${n}`;
}

// Готовая фраза: «сцена «имя»» и «глава «имя»» → «глава 2, путь 1 «Лестница»»; слово «сцена» без имени – «глава».
// Остальное в кавычках не трогаем: там названия, имена и слова людей
const NAMED = /([сСгГ])(?:цен|лав)(ами|ах|ам|ой|а|ы|е|у|)((?:(?:, | и | )«[^«»]*»)+)/g;
export function chapterWords(text, story) {
  if (typeof text !== 'string' || !/[сСгГ](?:цен|лав)/.test(text)) return text;
  const keys = new Map(((story && story.sceneOrder) || []).map((k) => [plain(story.scenes[k].name).toLowerCase(), k]));
  const word = (c, end) => (c === c.toUpperCase() ? 'Глав' : 'глав') + end;
  const t = text.replace(NAMED, (all, c, end, names) => word(c, end) + ' ' + [...names.matchAll(/«([^«»]*)»/g)].map(([, n]) => { const k = keys.get(plain(n).toLowerCase()); return k === undefined ? `«${plain(n)}»` : chapterRef(story, k); }).join('; '));
  return t.split(/(«[^«»]*»)/).map((x, i) => (i % 2 ? x : x.replace(/([сС])цен(?=ами|ах|ам|ой|а|ы|е|у|(?![а-яё]))/g, (m, c) => word(c, '')))).join('');
}
