// Новая история и новая серия (R6, R14; план редактора, раздел 5): из нескольких полей окна – готовый текст формата 2
// с одной сценой и одним сообщением, который движок читает без ошибок. Имена файлов и папок – безопасные для Windows.
// Чистый модуль: без страницы и без node:*. Те же правила имён – у правки героев (editor/shared/peopleops.js).
import { BAD_CHARS, findHidden } from './bidi.js';

// цвета имени – те, что понимает приложение (цвета Telegram); hex – только для кружков в окне
export const COLORS = [
  { name: 'красный', hex: '#c0392b' }, { name: 'оранжевый', hex: '#d35400' }, { name: 'фиолетовый', hex: '#6b4fd8' },
  { name: 'зелёный', hex: '#2f7d4f' }, { name: 'голубой', hex: '#1f8fae' }, { name: 'синий', hex: '#2c63c4' }, { name: 'розовый', hex: '#c2408a' },
];
export const COLOR_NAMES = COLORS.map((c) => c.name);
// главный герой – фиолетовый, остальные по кругу, без повторов, пока цветов хватает
const OTHER_COLORS = COLOR_NAMES.filter((c) => c !== 'фиолетовый');
export const autoColor = (i) => OTHER_COLORS[i % OTHER_COLORS.length];
// Имя нового героя похоже на слова автора: спрашиваем, что это, – героя могут звать и так
export const likeAuthor = (name) => /^(автор|рассказчик|слова автора)$/i.test(String(name).trim().replace(/\s+/g, ' '));
export const MAX_PEOPLE = 12, MAX_NAME = 30, MAX_TITLE = 80;
export const SAMPLE = 'Привет! Ты здесь?';
export const FIRST_SCENE = 'начало';

const WORDS = ['если', 'не', 'и', 'или', 'текст', 'меняет', 'запомнить', 'запомнится', 'пояснение', 'голосование', 'код', 'название', 'описание',
  'чат', 'тип', 'я', 'сериал', 'серия', 'формат', 'персонажи', 'переменные', 'флаги', 'до серии', 'снег', 'аватар чата', 'жив', 'жива', 'погиб', 'погибла', 'живы'];
const lower = (s) => String(s).toLowerCase().replace(/ё/g, 'е');

// Имя героя: буквы и цифры, внутри – пробел, точка, дефис, апостроф; не служебное слово файла → '' или что не так
export function nameProblem(name) {
  const s = typeof name === 'string' ? name : '';
  if (!s.trim()) return 'Напишите имя';
  if (s !== s.trim() || /\s{2}/.test(s)) return 'Уберите лишние пробелы в имени';
  if (s.length > MAX_NAME) return `Имя длиннее ${MAX_NAME} знаков`;
  if (!/^[\p{L}\p{N}](?:[\p{L}\p{N} .'’-]*[\p{L}\p{N}.])?$/u.test(s)) return 'В имени – только буквы, цифры, пробел, точка, дефис';
  if (WORDS.includes(lower(s))) return `«${s}» – служебное слово файла, выберите другое имя`;
  return '';
}

// Строка шапки: одна строка, без невидимых и служебных знаков
export const lineProblem = (s, max, what) => {
  if (typeof s !== 'string' || !s.trim()) return `Напишите ${what}`;
  if (s.length > max) return `${what[0].toUpperCase() + what.slice(1)} длиннее ${max} знаков`;
  // соединитель эмодзи (ZWJ, U+200D) внутри 👨‍👩‍👧 – можно: его отдельно ловит findHidden
  if (s.includes('\t') || BAD_CHARS.test(s) || findHidden(s) || /[\u200b\u200c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(s)) return `В поле «${what}» есть невидимый знак – сотрите его`;
  if (s.includes('|')) return `В поле «${what}» знак | здесь нельзя – напишите по-другому`;
  if (/^\s*(\/\/|==|\?|->|\[|-\s)/.test(s)) return `Поле «${what}» не может начинаться так – напишите по-другому`;
  return '';
};

// Форма новой истории: { title, episode, me, people: [{ name, color }], type: 'private' | 'group', chat } → '' или что не так
export function formProblem(f) {
  if (!f || typeof f !== 'object') return 'Заполните поля';
  const t = lineProblem(f.title, MAX_TITLE, 'название истории') || lineProblem(f.episode, MAX_TITLE, 'название серии');
  if (t) return t;
  const me = nameProblem(f.me);
  if (me) return 'Кто держит телефон: ' + me[0].toLowerCase() + me.slice(1);
  const people = Array.isArray(f.people) ? f.people : [];
  if (!people.length) return 'Добавьте хотя бы одного человека, который пишет';
  if (people.length > MAX_PEOPLE) return `Не больше ${MAX_PEOPLE} человек`;
  const seen = new Set([lower(f.me)]);
  for (const p of people) {
    const n = nameProblem(p && p.name);
    if (n) return (p && p.name ? `«${p.name}»: ` : '') + n;
    if (seen.has(lower(p.name))) return `Имя «${p.name}» повторяется – у каждого своё`;
    seen.add(lower(p.name));
    if (p.color !== undefined && !COLOR_NAMES.includes(p.color)) return 'Непонятный цвет';
  }
  if (f.meColor !== undefined && !COLOR_NAMES.includes(f.meColor)) return 'Непонятный цвет';
  if (!['private', 'group'].includes(f.type)) return 'Выберите: личный чат или общий';
  if (f.type === 'private' && people.length !== 1) return 'В личном чате пишет один человек – выберите «Общий чат»';
  if (f.type === 'group') { const c = lineProblem(f.chat, 60, 'название чата'); if (c) return c; }
  return '';
}

// Строка героя в «Персонажи:»
export const personLine = (name, color, avatar) => `- ${name} | цвет: ${color} | аватар: ${avatar || 'нет'}`;

// Текст новой истории (серия 1): шапка, герои, одна сцена с одним сообщением и концом серии. Концы строк – CRLF, как в «Сюжетах»
export function storyText(f, eol = '\r\n') {
  const people = f.people.map((p, i) => ({ name: p.name, color: p.color || autoColor(i) }));
  const lines = [
    `Название: ${f.title.trim()}. Серия 1: ${f.episode.trim()}`,
    'Формат: 2',
    `Сериал: ${f.title.trim()}`,
    'Серия: 1',
  ];
  if (f.type === 'group') lines.push(`Чат: ${f.chat.trim()}`);
  lines.push(`Тип: ${f.type === 'group' ? 'группа' : 'личный'}`, `Я: ${f.me}`, '', 'Персонажи:', personLine(f.me, f.meColor || 'фиолетовый'));
  for (const p of people) lines.push(personLine(p.name, p.color));
  lines.push('', `== ${FIRST_SCENE} ==`, `${people[0].name}: ${SAMPLE}`, '[конец]', '');
  return lines.join(eol);
}

// Новая серия того же сериала: шапка прошлой серии (герои, чат, числа, флаги) без заметок, новое название и номер,
// одна сцена. prev – текст прошлой серии, story – её разбор движком
export function episodeText(prev, story, { n, title, series }, eol = '\r\n') {
  const src = String(prev).replace(/^\uFEFF/, '').split(/\r?\n/);
  const head = [];
  let hasSeries = false;
  for (const raw of src) {
    const t = raw.trim();
    if (/^==.*==$/.test(t)) break;
    if (t.startsWith('//')) continue;
    if (/^название\s*:/i.test(t)) { head.push(`Название: ${series}. Серия ${n}: ${title.trim()}`); continue; }
    if (/^серия\s*:/i.test(t)) { head.push(`Серия: ${n}`); continue; }
    if (/^сериал\s*:/i.test(t)) hasSeries = true;
    head.push(raw);
  }
  if (!hasSeries) head.splice(Math.min(2, head.length), 0, `Сериал: ${series}`);
  if (!head.some((l) => /^серия\s*:/i.test(l.trim()))) head.splice(Math.min(3, head.length), 0, `Серия: ${n}`);
  while (head.length && !head[head.length - 1].trim()) head.pop();
  const ch = story.characters || {};
  const who = (story.charOrder || []).find((x) => x !== story.me && ch[x] && !ch[x].outside) || (story.charOrder || []).find((x) => x !== story.me) || story.me;
  return head.concat(['', `== ${FIRST_SCENE} ==`, `${who}: ${SAMPLE}`, '[конец]', '']).join(eol);
}

// Часть имени файла или папки: без знаков, которые Windows не разрешает, без точки и пробела в конце, не служебное
// имя устройства; пробелы – «_». Пусто – fallback
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
export function safePart(s, fallback = 'История', max = 60) {
  let t = String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ').trim().replace(/ /g, '_').slice(0, max).replace(/[. _]+$/g, '').replace(/^[.]+/, '');
  if (!t) t = fallback;
  if (RESERVED.test(t)) t = t + '_';
  return t;
}
export const episodeFile = (n, title) => `Серия_${n}_${safePart(title, 'серия', 50)}.txt`;
