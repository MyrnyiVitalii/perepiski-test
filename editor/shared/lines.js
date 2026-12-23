// Документ = строки файла истории со своими концами строк (техзадание этапа 3, раздел 4.2).
// Номера строк совпадают с номерами разбора parser.js: тот же BOM в начале убирается, то же деление /\r?\n/;
// одиночный \r остаётся внутри текста строки. joinDoc(splitDoc(t)) === t для любого текста.
// Чистый модуль: без страницы и без node:*.

export const BOM = '\uFEFF';

// text → { bom, lines: [{ text, eol }] }; eol – '\r\n', '\n' или '' (только у последней строки)
export function splitDoc(text) {
  const s = String(text);
  const bom = s.startsWith(BOM) ? BOM : '';
  const body = s.slice(bom.length);
  const lines = [];
  const re = /\r?\n/g;
  let at = 0, m;
  while ((m = re.exec(body))) {
    lines.push({ text: body.slice(at, m.index), eol: m[0] });
    at = m.index + m[0].length;
  }
  lines.push({ text: body.slice(at), eol: '' });
  return { bom, lines };
}

export function joinDoc(doc) {
  let out = doc.bom;
  for (const l of doc.lines) out += l.text + l.eol;
  return out;
}

// Кончается ли файл переводом строки: тогда последняя «строка» – пустая без конца (как у split парсера)
export const finalNewline = (doc) => doc.lines.length > 1 && doc.lines[doc.lines.length - 1].text === '';

// Строка документа «как в файле»: текст + конец строки (для сравнения байт в байт)
export const rawLine = (l) => l.text + '\u0000' + l.eol;

export const copyDoc = (doc) => ({ bom: doc.bom, lines: doc.lines.map((l) => ({ text: l.text, eol: l.eol })) });
