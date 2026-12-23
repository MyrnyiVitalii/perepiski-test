// Невидимые знаки направления текста (U+202A–202E, U+2066–2069, U+200E/200F, U+061C): в окне они никогда
// не работают «вживую» – показываются меткой «⟨RLO⟩» (замечания безопасности к E3, пункт 1). Чистый модуль.
export const BIDI_RE = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;
const NAMES = {
  '\u202A': 'LRE', '\u202B': 'RLE', '\u202C': 'PDF', '\u202D': 'LRO', '\u202E': 'RLO',
  '\u2066': 'LRI', '\u2067': 'RLI', '\u2068': 'FSI', '\u2069': 'PDI',
  '\u200E': 'LRM', '\u200F': 'RLM', '\u061C': 'ALM',
};
export const bidiName = (ch) => NAMES[ch] || 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
export const hasBidi = (s) => typeof s === 'string' && /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/.test(s);

// Строка с метками вместо знаков: «abc⟨RLO⟩def»
export const bidiShow = (s) => String(s == null ? '' : s).replace(BIDI_RE, (ch) => `⟨${bidiName(ch)}⟩`);

// Строка кусками: [{ text } | { mark: 'RLO' }] – для меток-значков в тексте серии
export function bidiSplit(s) {
  const out = [];
  let last = 0;
  const str = String(s == null ? '' : s);
  for (const m of str.matchAll(BIDI_RE)) {
    if (m.index > last) out.push({ text: str.slice(last, m.index) });
    out.push({ mark: bidiName(m[0]) });
    last = m.index + m[0].length;
  }
  if (last < str.length || !out.length) out.push({ text: str.slice(last) });
  return out;
}

// ---- Поле правки (E2): все невидимые знаки, которые нельзя записать в серию ----
// Направление текста + нулевой ширины, мягкий перенос, заполнители и метки, которых не видно в окне.
// U+200D (склейка эмодзи) и U+FE0E/FE0F разрешены только там, где они часть эмодзи.
const HIDDEN = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB]|[\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/gu;
const HIDDEN_NAMES = { '\u200B': 'ZWSP', '\u200C': 'ZWNJ', '\u200D': 'ZWJ', '\u2060': 'WJ', '\u00AD': 'SHY', '\uFEFF': 'BOM', '\u2028': 'LS', '\u2029': 'PS' };
// Соседний знак – целым кодом (Array.from), и проверка \p{…} без класса в скобках: в Chrome 157
// /[\p{Extended_Pictographic}]$/u не узнаёт 🏃 (замечание проверки K1-UI, Q1)
const PICT = /\p{Extended_Pictographic}/u, MODIFIER = /\p{Emoji_Modifier}/u;
const prevCp = (s, i) => { const a = Array.from(s.slice(Math.max(0, i - 2), i)); return a.length ? a[a.length - 1] : ''; };
const nextCp = (s, i) => Array.from(s.slice(i, i + 2))[0] || '';
const isPict = (c) => !!c && PICT.test(c);
const TAG_END = 0xE007F, isTag = (c) => !!c && c.codePointAt(0) >= 0xE0020 && c.codePointAt(0) <= 0xE007F;
const partOfEmoji = (s, i, ch) => {
  const before = prevCp(s, i), after = nextCp(s, i + ch.length);
  // склейка: эмодзи (или его тон кожи, или U+FE0F после него) – ZWJ – эмодзи
  if (ch === '\u200D') return (isPict(before) || MODIFIER.test(before) || before === '\uFE0F') && isPict(after);
  if (ch === '\uFE0F' || ch === '\uFE0E') return isPict(before) || /^[0-9#*]$/.test(before);
  // флаги областей (🏴 и теги до U+E007F): назад – только теги до 🏴, вперёд – только теги до конца
  if (isTag(ch)) {
    const a = Array.from(s.slice(0, i)), b = Array.from(s.slice(i));
    let k = a.length - 1;
    while (k >= 0 && isTag(a[k]) && a[k].codePointAt(0) !== TAG_END) k--;
    if (k < 0 || a[k] !== '\u{1F3F4}') return false;
    for (const c of b) { if (!isTag(c)) return false; if (c.codePointAt(0) === TAG_END) return true; }
    return false;
  }
  return false;
};
export const hiddenName = (ch) => HIDDEN_NAMES[ch] || bidiName(ch);
// Нельзя в строках правки: переводы строк, управляющие знаки (кроме табуляции), невидимые разделители, BOM,
// NEL (U+0085) и пустой знак Брайля (U+2800 – выглядит как пробел); в настоящих сериях их нет (проверено 22.12)
export const BAD_CHARS = /[\u0000-\u0008\u000A-\u001F\u007F\u0085\u2028\u2029\u2800\uFEFF]/;
// Первый запрещённый знак строки: { ch, name, index } или null
export function findHidden(s) {
  const str = String(s == null ? '' : s);
  for (const m of str.matchAll(HIDDEN)) if (!partOfEmoji(str, m.index, m[0])) return { ch: m[0], name: hiddenName(m[0]), index: m.index };
  return null;
}
// Текст для поля правки: вместо невидимых знаков – «⟨RLO⟩», их видно и можно стереть
export const hiddenShow = (s) => { const str = String(s == null ? '' : s); return str.replace(HIDDEN, (ch, i) => (partOfEmoji(str, i, ch) ? ch : `⟨${hiddenName(ch)}⟩`)); };
// Обратно: метка из поля → сам знак (нетронутая строка остаётся байт в байт; записать такой знак правка не даст)
const BACK = new Map(Object.entries(NAMES).concat(Object.entries(HIDDEN_NAMES)).map(([ch, n]) => [n, ch]));
export const hiddenBack = (s) => String(s == null ? '' : s).replace(/⟨([A-Z]{2,4}|U\+[0-9A-F]{4,6})⟩/g, (all, n) => {
  if (BACK.has(n)) return BACK.get(n);
  if (!n.startsWith('U+')) return all;
  const ch = String.fromCodePoint(Math.min(0x10FFFF, parseInt(n.slice(2), 16)));
  return ch.match(HIDDEN) ? ch : all;
});

// Номера строк (с 1), где есть такие знаки – для панели проблем
export function bidiLines(lines) {
  const out = [];
  (lines || []).forEach((l, i) => { if (hasBidi(l)) out.push(i + 1); });
  return out;
}
