// Разметка документа: где начинается и кончается каждая сцена (техзадание этапа 3, раздел 4.3).
// Повторяет правило parser.js: строка сцены – «== имя ==» после trim; пустые строки и «//…» пропускаются раньше.
// Чистый модуль: без страницы и без node:*. sceneKey берётся из движка (parser.js), чтобы ключи совпадали.
import { finalNewline } from './lines.js';

export const SCENE_RE = /^==\s*(.+?)\s*==$/;

// Строка – заголовок сцены? (как в parser.js: сначала пусто и «//», потом «== … ==»)
export function sceneHeaderName(text) {
  const t = String(text).trim();
  if (!t || t.startsWith('//')) return null;
  const m = t.match(SCENE_RE);
  return m ? m[1] : null;
}

// Сцены документа: [{ name, key, header, start, end }] – индексы строк с 0; тело сцены – строки [start, end).
// Последняя пустая «строка» файла с переводом строки в конце в тело не входит: её не видно в поле текста.
export function sceneSpans(doc, sceneKey) {
  const spans = [];
  const n = doc.lines.length - (finalNewline(doc) ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const name = sceneHeaderName(doc.lines[i].text);
    if (name === null) continue;
    if (spans.length) spans[spans.length - 1].end = i;
    spans.push({ name, key: sceneKey(name), header: i, start: i + 1, end: n });
  }
  return spans;
}

// Уточнения под кнопкой выбора (parser.js + format.js)
export const SUB_RE = /^(текст|доверие|запомнить|пояснение|звук|запомнится|меняет|голосование|код|нужно|замок)\s*:/i;
const isComment = (t) => t.startsWith('//');

// Строки каждого пункта сцены: scene – сцена разбора (items с номерами строк), sp – её место из sceneSpans.
// → { headEnd, items: [{ start, own, end }] } – индексы строк с 0:
// [start, own) – сам пункт (сообщение с продолжениями «| …», выбор со всеми кнопками и уточнениями); inner – комментарии
// внутри него (между сообщением и его «| …»); [own, end) – комментарии сразу под ним, они относятся к нему;
// [lead, start) – комментарии сразу над ним, отделённые от пункта выше пустой строкой: они тоже его (проверка K1-3).
// headEnd – где кончаются комментарии под заголовком сцены
export function itemSpans(doc, scene, sp) {
  const text = (i) => doc.lines[i].text.trim();
  const tail = (i, limit) => { let j = i; while (j < limit && isComment(text(j))) j++; return j; };
  const n = scene.items.length;
  const headEnd = tail(sp.start, n ? scene.items[0].line - 1 : sp.end);
  let prev = headEnd;
  const items = scene.items.map((node, i) => {
    const start = node.line - 1, limit = i + 1 < n ? scene.items[i + 1].line - 1 : sp.end;
    let inner = node, own = start + 1;
    while (inner.t === 'cond') inner = inner.node;
    const mine = inner.t === 'choice' ? (t) => t.startsWith('?') || SUB_RE.test(t)
      : inner.t === 'msg' || inner.t === 'author' ? (t) => t.startsWith('|') : null;
    if (mine) for (let j = own; j < limit; j++) if (mine(text(j))) own = j + 1;
    let lead = start;
    while (lead - 1 >= prev && isComment(text(lead - 1))) lead--;
    const comments = [];
    for (let j = start + 1; j < own; j++) if (isComment(text(j))) comments.push(j);
    const end = tail(own, limit);
    prev = end;
    return { lead, start, own, end, inner: comments };
  });
  return { headEnd, items };
}
