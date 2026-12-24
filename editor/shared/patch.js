// Правки файла истории маленькими заплатками по строкам (техзадание этапа 3, разделы 4.2, 4.4; 12.1).
// Правка указывает на смысл (сцена, пункт, кнопка) и несёт ожидаемый старый текст (expect); номера строк
// берутся из свежего разбора. Нетронутые строки остаются байт в байт, порядок строк не меняется.
// Правки:
//   { op: 'sceneText', at: { scene }, expect, lines } – текст сцены целиком, меняются только изменённые строки;
//   { op: 'retarget', at: { scene, item, opt? }, expect, to } – куда ведёт кнопка или переход (запись пока не принимает);
//   { op: 'setText', at: { scene, item }, expect, text } – только слова пункта (сообщение, слова автора, дата…);
//       at: { scene, item, opt, msg } – слова сообщения Иры под кнопкой; at: { scene, item, opt, part: 'label' } – надпись кнопки;
//       expect и text – слова, Enter – \n;
//   { op: 'insertItem', at: { scene, after }, expect, node } – новый пункт после пункта after (-1 – в начало сцены);
//   { op: 'removeItem', at: { scene, item }, expect, keepComments? } – убрать пункт вместе с комментариями под ним;
//   { op: 'moveItem', at: { scene, item }, expect, to: { scene, after }, toExpect } – перенести с комментариями;
//   { op: 'setItem', at: { scene, item }, expect, node } – переписать пункт (вид, поля, условие).
//   { op: 'renameScene', at: { scene }, expect, name } – новое имя сцены: строка «== … ==» и все стрелки и кнопки,
//       что ведут в неё, одной правкой; expect – строка «== … ==». Голосование в сцене или на неё – отказ.
// expect у пунктов – строки файла этого пункта через \n (для after = -1 – строка «== сцена =="); всё готовое даёт sceneItems().
// node – узел той же формы, что у движка; строку из него делает kinds.js.
// sceneDiff(engine, from, to) – правки «текст сцены» от одного текста к другому (шаг назад за сохранение).
// Выбор, стрелки и сцены – правки K5/K6: новая правка = функция в OPS и строка в EXPECT (verify.js).
//   { op: 'option', act, at, expect, … } – карточка варианта и условия «если» (K5): editor/shared/optionops.js.
// Чистый модуль: без страницы и без node:*. Движок (parser.js + format.js) передаётся объектом engine.
import { optionOps } from './optionops.js';
import { copyDoc, finalNewline, splitDoc } from './lines.js';
import { sceneSpans, sceneHeaderName, itemSpans } from './markup.js';
import { myersDiff, DiffTooBig } from './diff.js';
import { findHidden, hiddenShow, BAD_CHARS } from './bidi.js';
import { kindOf, toLine, badFields, innerNode, condText, sameNode } from './kinds.js';
import { treeOps } from './treeops.js';
import { peopleOps } from './peopleops.js';
import { chatOps } from './chatops.js';

export const MAX_LINES = 5000;      // строк в тексте сцены
export const MAX_LINE_LEN = 10000;  // знаков в строке
export const MAX_NAME = 200;        // знаков в имени сцены
export const MAX_TEXT_LINES = 200;  // строк в одном сообщении
export const VOTE_MSG = 'Голосование меняют только в файле серии: эта правка задевает голосование или его повтор';
// Нельзя в строках правки – BAD_CHARS (editor/shared/bidi.js, общий с новой историей)

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isIdx = (x) => Number.isInteger(x) && x >= 0 && x < 100000;
const okStr = (s, max) => typeof s === 'string' && s.length <= max && !BAD_CHARS.test(s) && !findHidden(s);
const refuse = (code, msg) => ({ ok: false, code, msg });

// Одна правка: { ok, doc, map, changedOld, changedNew, info } или { ok: false, code, msg }.
// map[старый индекс] = новый индекс или null (строку удалили); changedOld – старые индексы, которые заменили
// или удалили; changedNew – новые индексы заменённых и вставленных строк.
export function applyOp(engine, doc, parsed, op) {
  if (!isObj(op) || typeof op.op !== 'string') return refuse('op', 'Непонятная правка');
  if (!own(OPS, op.op)) return refuse('op', 'Такую правку редактор пока не умеет');
  return OPS[op.op](engine, doc, parsed, op);
}
const OPS = {
  sceneText: (engine, doc, parsed, op) => sceneText(engine, doc, op),
  retarget, setText, insertItem, removeItem, moveItem, setItem, renameScene,
};

const unchanged = (doc, info) => ({
  ok: true, doc, map: doc.lines.map((_, i) => i), changedOld: new Set(), changedNew: new Set(), info,
});

// ---- Текст сцены: построчное сравнение тела сцены (без заголовка) ----
function sceneText(engine, doc, op) {
  const at = op.at;
  if (!isObj(at) || !okStr(at.scene, MAX_NAME) || !at.scene.trim()) return refuse('op', 'Не указана глава');
  if (!Array.isArray(op.lines) || op.lines.length > MAX_LINES) return refuse('op', 'Слишком длинный текст главы');
  for (const l of op.lines) {
    // невидимый знак – отказ с местом: его видно в поле правки меткой, можно стереть
    const bad = typeof l === 'string' && l.length <= MAX_LINE_LEN ? findHidden(l) : null;
    if (bad) return refuse('hidden', `В строке «${hiddenShow(l).trim().slice(0, 60)}» невидимый знак ⟨${bad.name}⟩ – сотрите его, с ним текст в приложении может сломаться`);
    if (!okStr(l, MAX_LINE_LEN)) return refuse('op', 'В тексте главы есть недопустимые знаки или слишком длинная строка');
  }
  if (typeof op.expect !== 'string') return refuse('op', 'Нет старого текста главы');
  const key = engine.sceneKey(at.scene);
  const spans = sceneSpans(doc, engine.sceneKey).filter((s) => s.key === key);
  if (!spans.length) return refuse('scene', 'Такой главы в файле нет');
  if (spans.length > 1) return refuse('scene', 'В файле две главы с этим именем – исправьте в VS Code');
  const sp = spans[0];
  const old = doc.lines.slice(sp.start, sp.end);
  if (old.some((l) => l.text.indexOf('\r') >= 0)) return refuse('cr', 'В главе есть одиночный знак конца строки – исправьте в VS Code');
  if (old.map((l) => l.text).join('\n') !== op.expect) return refuse('expect', 'Текст главы изменился, пока вы его правили');
  for (const l of op.lines) {
    if (sceneHeaderName(l) !== null) return refuse('header', 'Строку «== … ==» в тексте главы писать нельзя: новые главы добавляют на дереве');
  }

  // тело: keep – строка как была; repl – заменили (конец строки старый); ins – новая (конец строки – как у строки выше)
  const body = [];
  const deleted = [];
  let ed;
  try { ed = myersDiff(old.map((l) => l.text), op.lines); } catch (e) {
    if (e instanceof DiffTooBig) return refuse('big', e.message);
    throw e;
  }
  let dels = [], inss = [];
  const flush = () => {
    const n = Math.min(dels.length, inss.length);
    for (let t = 0; t < n; t++) body.push({ kind: 'repl', from: sp.start + dels[t], text: op.lines[inss[t]], eol: old[dels[t]].eol });
    for (let t = n; t < dels.length; t++) deleted.push(sp.start + dels[t]);
    for (let t = n; t < inss.length; t++) body.push({ kind: 'ins', from: null, text: op.lines[inss[t]], eol: null });
    dels = []; inss = [];
  };
  for (const e of ed) {
    if (e.t === '=') { flush(); body.push({ kind: 'keep', from: sp.start + e.i, text: old[e.i].text, eol: old[e.i].eol }); }
    else if (e.t === '-') dels.push(e.i);
    else inss.push(e.j);
  }
  flush();
  if (!deleted.length && body.every((b) => b.kind === 'keep')) return unchanged(doc, { kind: 'sceneText', scene: key });

  const rows = [];
  for (let i = 0; i < sp.start; i++) rows.push({ kind: 'keep', from: i, text: doc.lines[i].text, eol: doc.lines[i].eol });
  for (const b of body) {
    if (b.kind === 'ins') b.eol = rows[rows.length - 1].eol; // выше всегда есть строка: заголовок сцены
    rows.push(b);
  }
  for (let i = sp.end; i < doc.lines.length; i++) rows.push({ kind: 'keep', from: i, text: doc.lines[i].text, eol: doc.lines[i].eol });
  // заметки для Claude («// …»), которых в новом тексте сцены больше нет: окно спросит, прежде чем записать
  const left = new Map();
  for (const l of op.lines) if (l.trim().startsWith('//')) left.set(l.trim(), (left.get(l.trim()) || 0) + 1);
  const comments = [];
  for (const l of old) {
    const t = l.text.trim();
    if (!t.startsWith('//')) continue;
    if (left.get(t)) left.set(t, left.get(t) - 1); else comments.push(l.text);
  }
  return finish(doc, rows, deleted, { kind: 'sceneText', scene: key, comments });
}

// Собрать новый документ из строк: концы строк в конце файла как были (перевод строки в конце есть или нет)
function finish(doc, rows, deleted, info) {
  const last = rows.length - 1;
  const fallback = (j) => {
    for (let x = j - 1; x >= 0; x--) if (rows[x].eol) return rows[x].eol;
    for (let x = j + 1; x < rows.length; x++) if (rows[x].eol) return rows[x].eol;
    for (const l of doc.lines) if (l.eol) return l.eol;
    return '\n';
  };
  const fixed = new Set();
  for (let j = 0; j < last; j++) if (!rows[j].eol) { rows[j].eol = fallback(j); fixed.add(j); }
  if (!finalNewline(doc) && rows[last].eol) { rows[last].eol = ''; fixed.add(last); }

  const map = doc.lines.map(() => null);
  const changedOld = new Set(deleted);
  const changedNew = new Set();
  const moves = new Map(); // перенесённые строки: старый индекс → новый (в map у них null)
  rows.forEach((r, j) => {
    if (r.kind === 'move') moves.set(r.src, j);
    if (r.from !== null) map[r.from] = j;
    if (r.kind !== 'keep' || fixed.has(j)) {
      changedNew.add(j);
      if (r.from !== null) changedOld.add(r.from);
    }
  });
  const out = { bom: doc.bom, lines: rows.map((r) => ({ text: r.text, eol: r.eol })) };
  return { ok: true, doc: out, map, changedOld, changedNew, moves, info };
}

// ---- Куда ведёт стрелка: кнопка «? … -> X», переход «-> X», условный переход «если … -> X» ----
function retarget(engine, doc, parsed, op) {
  const at = op.at;
  if (!isObj(at) || !okStr(at.scene, MAX_NAME) || !isIdx(at.item) || (at.opt !== undefined && !isIdx(at.opt))) return refuse('op', 'Не указана стрелка');
  if (!okStr(op.to, MAX_NAME) || !op.to.trim()) return refuse('op', 'Не указано, куда вести');
  if (typeof op.expect !== 'string') return refuse('op', 'Нет старого текста строки');
  const st = parsed.story;
  if (!own(st.scenes, at.scene)) return refuse('scene', 'Такой главы в файле нет');
  const node = st.scenes[at.scene].items[at.item];
  let ln, kind;
  if (at.opt !== undefined) {
    if (!node || node.t !== 'choice' || !node.options[at.opt]) return refuse('op', 'Такой кнопки нет');
    ln = node.options[at.opt].line; kind = 'option';
  } else {
    if (!node || node.t !== 'jump') return refuse('op', 'Такого перехода нет');
    ln = node.line; kind = node.cond ? 'condJump' : 'jump';
  }
  const idx = ln - 1;
  if (!doc.lines[idx] || doc.lines[idx].text !== op.expect) return refuse('expect', 'Строка изменилась, пока вы её правили');
  const toKey = engine.sceneKey(op.to);
  if (!own(st.scenes, toKey)) return refuse('to', `Нет главы «${op.to.trim()}»`);
  const text = doc.lines[idx].text;
  const span = targetSpan(text, kind);
  if (!span) return refuse('parse', 'Не нашёл в строке, куда она ведёт');
  const info = { kind: 'retarget', scene: at.scene, item: at.item, opt: at.opt, to: toKey };
  // имя пишем ровно как в заголовке «== … ==» той сцены
  const next = text.slice(0, span[0]) + st.scenes[toKey].name + text.slice(span[1]);
  if (next === text) return unchanged(doc, info);
  const out = copyDoc(doc);
  out.lines[idx].text = next;
  return { ok: true, doc: out, map: doc.lines.map((_, i) => i), changedOld: new Set([idx]), changedNew: new Set([idx]), info };
}

// Где в строке имя сцены после «->» – теми же правилами, что в parser.js (строка сначала trim)
export function targetSpan(text, kind) {
  const lead = text.length - text.trimStart().length;
  const line = text.trim();
  let s, e;
  if (kind === 'option') {
    const m = /^\s*(.+?)\s*->\s*(.+)$/d.exec(line.slice(1));
    if (!line.startsWith('?') || !m) return null;
    s = lead + 1 + m.indices[2][0]; e = lead + 1 + m.indices[2][1];
  } else if (kind === 'jump') {
    const m = /^->\s*(.+)$/d.exec(line);
    if (!m) return null;
    s = lead + m.indices[1][0]; e = lead + m.indices[1][1];
  } else {
    const m = /^если\s+(.*)$/id.exec(line);
    if (!m) return null;
    const rest = m[1];
    const iArrow = rest.indexOf('->');
    const iColon = rest.indexOf(':');
    if (iArrow < 0 || (iColon >= 0 && iColon < iArrow)) return null;
    const after = rest.slice(iArrow + 2);
    s = lead + m.indices[1][0] + iArrow + 2 + (after.length - after.trimStart().length);
    e = lead + line.length;
  }
  return s < e ? [s, e] : null;
}

// ==== Пункты сцены: слова, вставка, удаление, перенос, другой вид (план 3Б, K1 и K4) ====

const linesOf = (doc, a, b) => doc.lines.slice(a, b).map((l) => l.text);
const isEnd = (n) => n.t === 'choice' || n.t === 'end' || (n.t === 'jump' && !n.cond); // дальше этой строки сцена не идёт
const isVoteChoice = (n) => n.t === 'choice' && !!(n.vote || n.options.some((o) => o.vote));
const isVoteKind = (n) => { const k = kindOf(innerNode(n)); return !!k && !!k.vote; };
const isStructure = (n) => { const k = kindOf(innerNode(n)); return !k || !!k.structure; };
// Сцена после голосования зрителей (на неё ведут кнопки [голосование]): серия на ней кончается, строк туда не добавляем
export const AFTER_VOTE = 'После голосования сообщений не бывает – серия на нём заканчивается';
const afterVote = (st, key) => st.sceneOrder.some((k) => st.scenes[k].items.some((n) => n.t === 'choice' && n.vote && n.options.some((x) => x.target === key)));
// «[конец -]» сцены после голосования: не убирать, не переносить, не менять на другое
const VOTE_END = AFTER_VOTE + ': конец здесь убирать нельзя';
const voteEnd = (parsed, key, node) => innerNode(node).t === 'end' && afterVote(parsed.story, key);

// Сцена правки: { key, scene, sp, spans } или отказ
function openAt(engine, doc, parsed, name) {
  if (!okStr(name, MAX_NAME) || !name.trim()) return refuse('op', 'Не указана глава');
  const key = engine.sceneKey(name), st = parsed.story;
  if (!own(st.scenes, key)) return refuse('scene', 'Такой главы в файле нет');
  const all = sceneSpans(doc, engine.sceneKey).filter((s) => s.key === key);
  if (all.length > 1) return refuse('scene', 'В файле две главы с этим именем – исправьте в VS Code');
  if (!all.length) return refuse('scene', 'У этой главы нет строки «== … ==» – исправьте в VS Code');
  const scene = st.scenes[key], sp = all[0];
  if (linesOf(doc, sp.start, sp.end).some((t) => t.indexOf('\r') >= 0)) return refuse('cr', 'В главе есть одиночный знак конца строки – исправьте в VS Code');
  return { ok: true, key, scene, sp, spans: itemSpans(doc, scene, sp) };
}

const ownText = (doc, sp) => linesOf(doc, sp.start, sp.own).join('\n');
// Индексы строк-комментариев пункта: над ним, внутри и под ним (itemSpans)
const commentLines = (sp) => [...Array(sp.start - sp.lead).keys()].map((k) => sp.lead + k).concat(sp.inner, [...Array(sp.end - sp.own).keys()].map((k) => sp.own + k));
const STALE = 'Текст изменился, пока вы его правили';

// Пункт по номеру: { …openAt, i, node, at } или отказ
function openItem(engine, doc, parsed, op) {
  if (!isObj(op.at) || !isIdx(op.at.item)) return refuse('op', 'Не указана строка главы');
  const o = openAt(engine, doc, parsed, op.at.scene);
  if (!o.ok) return o;
  const i = op.at.item, node = o.scene.items[i];
  if (!node) return refuse('expect', STALE);
  return Object.assign(o, { i, node, at: o.spans.items[i] });
}

// Место вставки «после пункта after»: { …openAt, after, line – индекс строки, после которой вставлять } или отказ
function openPlace(engine, doc, parsed, scene, after, expect) {
  if (!(after === -1 || isIdx(after))) return refuse('op', 'Не указано место');
  const o = openAt(engine, doc, parsed, scene);
  if (!o.ok) return o;
  const items = o.scene.items;
  if (after >= items.length) return refuse('expect', STALE);
  if (expect !== (after < 0 ? doc.lines[o.sp.header].text : ownText(doc, o.spans.items[after]))) return refuse('expect', STALE);
  if (afterVote(parsed.story, o.key)) return refuse('dead', AFTER_VOTE);
  if (items.slice(0, after + 1).some(isEnd)) return refuse('dead', 'После кнопок, перехода или конца серии сообщения не показываются – выберите место выше');
  // между [голосование] и его кнопками ничего не вставляем
  const v = items.slice(0, after + 1).findIndex((n) => n.t === 'vote');
  if (v >= 0 && !items.slice(v, after + 1).some((n) => n.t === 'choice') && items.slice(after + 1).some((n) => n.t === 'choice' && n.vote)) return refuse('vote', VOTE_MSG);
  return Object.assign(o, { after, line: (after < 0 ? o.spans.headEnd : o.spans.items[after].end) - 1 });
}

// Собрать документ: repl – новый текст строк, del – убрать, ins – индекс строки → [{ text, eol, src }] вставить после неё
function build(doc, { repl, del, ins }, info) {
  const rows = [], deleted = [];
  const add = (list) => {
    for (const x of list) {
      const eol = x.src === undefined ? rows[rows.length - 1].eol : x.eol;
      rows.push(x.src === undefined ? { kind: 'ins', from: null, text: x.text, eol } : { kind: 'move', from: null, src: x.src, text: x.text, eol });
    }
  };
  doc.lines.forEach((l, i) => {
    if (del && del.has(i)) deleted.push(i);
    else if (repl && repl.has(i) && repl.get(i) !== l.text) rows.push({ kind: 'repl', from: i, text: repl.get(i), eol: l.eol });
    else rows.push({ kind: 'keep', from: i, text: l.text, eol: l.eol });
    if (ins && ins.has(i)) add(ins.get(i));
  });
  if (!deleted.length && rows.every((r) => r.kind === 'keep')) return unchanged(doc, info);
  return finish(doc, rows, deleted, info);
}

// Знаки в новых строках: невидимые и служебные – отказ словами
function checkLines(lines) {
  for (const l of lines) {
    const bad = l.length <= MAX_LINE_LEN ? findHidden(l) : null;
    if (bad) return refuse('hidden', `В строке «${hiddenShow(l).trim().slice(0, 60)}» невидимый знак ⟨${bad.name}⟩ – сотрите его, с ним текст в приложении может сломаться`);
    if (!okStr(l, MAX_LINE_LEN)) return refuse('op', 'В тексте есть недопустимые знаки или слишком длинная строка');
  }
  return null;
}

// K5: карточка варианта ({ op: 'option' }) – в editor/shared/optionops.js; сюда только подключение и общие помощники
Object.assign(OPS, optionOps({ refuse, unchanged, build, afterVote, isVoteChoice, STALE, VOTE_MSG, openAt, checkLines, setItem }));

// Слова из поля: строки без пробелов по краям, без пустых строк в начале и в конце
export function normWords(text) {
  const l = String(text).replace(/\r\n?/g, '\n').split('\n').map((x) => x.trim());
  while (l.length > 1 && !l[0]) l.shift();
  while (l.length > 1 && !l[l.length - 1]) l.pop();
  return l;
}

// Начало самой строки после всех «если …:» – { s, off } (s – без пробелов по краям, off – где она в тексте строки)
function innerAt(text, node) {
  let off = text.length - text.trimStart().length, s = text.trim();
  for (let n = node; n && n.t === 'cond'; n = n.node) {
    const m = /^если\s+(.*)$/id.exec(s), c = m ? m[1].indexOf(':') : -1;
    if (c < 0) return null;
    const rest = m[1].slice(c + 1);
    off += m.indices[1][0] + c + 1 + (rest.length - rest.trimStart().length);
    s = rest.trim();
  }
  return { s, off };
}

// Где в первой строке пункта его слова: [начало, конец) – теми же правилами, что в parser.js; null – не нашли
function wordsSpan(text, node, first) {
  const at = innerAt(text, node), n = innerNode(node);
  if (!at) return null;
  const { s, off } = at;
  if (n.t === 'msg') return s.endsWith(first) ? [off + s.length - first.length, off + s.length] : null;
  const m = /^\[\s*([^\s\]]+)\s*(.*?)\s*\]$/d.exec(s);
  if (!m) return null;
  let a = m.indices[2][0], arg = m[2];
  const b = m.indices[2][1];
  if (n.t === 'edit') { const e = /^([^:]+):\s*(.+)$/d.exec(arg); if (!e) return null; a += e.indices[2][0]; arg = e[2]; }
  if (n.t === 'voice') {
    let skip = n.file ? 2 : 1, end = -1;
    for (const x of arg.matchAll(/\s+\|\s+/g)) if (skip-- > 0) end = x.index + x[0].length;
    if (skip > 0 || end < 0) return null;
    a += end;
  }
  return [off + a, off + b];
}

// Заменить слова на месте span: пробел перед словами появляется и пропадает вместе с ними
function putWords(text, [a, b], words) {
  let start = a;
  if (!words) while (start > 0 && /\s/.test(text[start - 1])) start--;
  const pad = words && a === b && start > 0 && !/\s/.test(text[start - 1]) ? ' ' : '';
  return text.slice(0, start) + pad + words + text.slice(b);
}

// Продолжения «| …» пункта: индексы строк
const contsOf = (doc, sp) => { const out = []; for (let i = sp.start + 1; i < sp.own; i++) if (doc.lines[i].text.trim().startsWith('|')) out.push(i); return out; };
// Записать новые продолжения на место старых: лишние – убрать, новые – под последним
function putConts(doc, sp, conts, words, edit) {
  const lead = doc.lines[sp.start].text.match(/^\s*/)[0];
  words.forEach((w, k) => {
    if (k >= conts.length) return;
    const old = doc.lines[conts[k]].text, m = old.match(/^(\s*\|\s*)(.*?)(\s*)$/);
    if (m[2] !== w) edit.repl.set(conts[k], w ? (m[2] || /\s$/.test(m[1]) ? m[1] : m[1] + ' ') + w + m[3] : m[1].trimEnd());
  });
  for (const i of conts.slice(words.length)) edit.del.add(i);
  const extra = words.slice(conts.length);
  if (extra.length) edit.ins.set(conts.length ? conts[conts.length - 1] : sp.start, extra.map((w) => ({ text: lead + '|' + (w ? ' ' + w : '') })));
}

// ---- Только слова ----
function setText(engine, doc, parsed, op) {
  const o = openItem(engine, doc, parsed, op);
  if (!o.ok) return o;
  const { at } = op, { node } = o;
  if (typeof op.text !== 'string' || typeof op.expect !== 'string' || op.text.length > MAX_LINE_LEN * 2) return refuse('op', 'Нет текста или он слишком длинный');
  const words = normWords(op.text);
  if (words.length > MAX_TEXT_LINES) return refuse('op', 'Слишком много строк в одном сообщении');
  const bad = checkLines(words);
  if (bad) return bad;
  const info = { kind: 'setText', scene: o.key, item: o.i, text: words.join('\n'), touch: [[o.at.start, o.at.own]] };
  if (at.opt !== undefined) return optionText(doc, o, op, words, info);
  if (at.msg !== undefined || at.part !== undefined) return refuse('op', 'Не указана кнопка');
  const n = innerNode(node), k = kindOf(n);
  if (n.t === 'choice') return refuse('op', 'Не указана кнопка');
  if (isVoteKind(node)) return refuse('vote', VOTE_MSG);
  if (!k || !k.words) return refuse('words', 'В этой строке нет слов, которые можно поменять');
  if (n.text !== op.expect) return refuse('expect', STALE);
  if (info.text === n.text) return unchanged(doc, info);
  const need = k.fields.find((f) => f.name === k.words).required;
  if (!info.text && need) return refuse('empty', 'Пустую строку записать нельзя – удалите её целиком');
  if (words.length > 1 && !(k.fold && (n === node || (node.t === 'cond' && node.node === n && n.t === 'msg')))) return refuse('lines', 'Здесь помещается только одна строка – уберите Enter');
  // старые слова: первая строка и продолжения; у подписи без первой строки слова начинаются с «|»
  const conts = k.fold ? contsOf(doc, o.at) : [], old = n.text.split('\n');
  const later = old.length <= conts.length, first = later ? '' : old[0];
  const span = wordsSpan(doc.lines[o.at.start].text, node, first);
  if (!span) return refuse('parse', 'Не нашёл слова в строке файла – исправьте в VS Code');
  const edit = { repl: new Map(), del: new Set(), ins: new Map() };
  if (later) putConts(doc, o.at, conts.slice(conts.length - old.length), info.text ? words : [], edit);
  else {
    edit.repl.set(o.at.start, putWords(doc.lines[o.at.start].text, span, words[0]));
    putConts(doc, o.at, conts, words.slice(1), edit);
  }
  return build(doc, edit, info);
}

// Слова кнопки: сообщение Иры «текст: …» (msg) или надпись (part: 'label')
function optionText(doc, o, op, words, info) {
  const { at } = op, node = o.node;
  if (node.t !== 'choice' || !isIdx(at.opt) || !node.options[at.opt]) return refuse('op', 'Такой кнопки нет');
  if (isVoteChoice(node)) return refuse('vote', VOTE_MSG);
  if (words.length > 1) return refuse('lines', 'Здесь помещается только одна строка – уберите Enter');
  const opt = node.options[at.opt], label = at.part === 'label';
  if (label ? at.msg !== undefined : at.part !== undefined || !isIdx(at.msg)) return refuse('op', 'Не указано, что менять у кнопки');
  const was = label ? opt : (opt.msgs || [])[at.msg];
  if (!was) return refuse('words', 'У этой кнопки нет своего сообщения: отправляются слова с кнопки');
  if ((label ? was.label : was.text) !== op.expect) return refuse('expect', STALE);
  Object.assign(info, { opt: at.opt, msg: label ? undefined : at.msg, label });
  if (op.expect === info.text) return unchanged(doc, info);
  if (!info.text && (label || was.kind === 'text')) return refuse('empty', label ? 'У кнопки должна быть надпись' : 'Пустое сообщение записать нельзя');
  const i = was.line - 1, text = doc.lines[i].text, s = text.trim(), off = text.length - text.trimStart().length;
  let span = null;
  if (!label) span = s.endsWith(was.text) ? [off + s.length - was.text.length, off + s.length] : null;
  else {
    const m = /^\s*(.+?)\s*->\s*(.+)$/d.exec(s.slice(1));
    if (m && m[1].startsWith(was.label)) span = [off + 1 + m.indices[1][0], off + 1 + m.indices[1][0] + was.label.length];
  }
  if (!span) return refuse('parse', 'Не нашёл слова в строке файла – исправьте в VS Code');
  return build(doc, { repl: new Map([[i, putWords(text, span, info.text)]]) }, info);
}

// ---- Строки нового пункта из узла: { lines } или отказ ----
function nodeLines(engine, parsed, node) {
  if (!isObj(node)) return refuse('op', 'Не указано, что записать');
  let n = node;
  for (let d = 0; n && n.t === 'cond' && d < 50; d++) n = n.node; // цикл, не рекурсия: глубину задаёт запрос
  if (!kindOf(n) || n.t === 'cond') return refuse('op', 'Такую строку редактор пока не умеет');
  if (kindOf(n).vote) return refuse('vote', VOTE_MSG);
  if (kindOf(n).structure) return refuse('structure', 'Кнопки, стрелки и главы редактор пока не меняет');
  const bad = badFields(node);
  if (bad) return refuse('field', bad[0].toUpperCase() + bad.slice(1));
  let lines;
  try { lines = toLine(node, { story: parsed.story }).split('\n'); } catch (e) {
    return refuse('field', e && e.name === 'KindError' ? 'Не получилось записать: ' + e.message : 'Не получилось записать такую строку');
  }
  if (lines.length > MAX_TEXT_LINES) return refuse('op', 'Слишком много строк в одном сообщении');
  // «| …» движок присоединяет только к самому сообщению или к «если …: Имя: …»
  const fold = kindOf(n).fold && (node === n || (node.node === n && n.t === 'msg')) && lines.slice(1).every((l) => l.startsWith('|'));
  if (lines.length > 1 && !fold) return refuse('lines', 'Здесь помещается только одна строка – уберите Enter');
  const no = checkLines(lines);
  if (no) return no;
  for (const f of kindOf(n).fields) {
    if (f.type === 'hero' && n[f.name] && n[f.name] !== 'Я' && !own(parsed.story.characters, n[f.name])) return refuse('speaker', `Нет героя «${String(n[f.name]).slice(0, 60)}» – сначала добавьте его в серию`);
  }
  if (n.t === 'var' && !own(parsed.story.vars, n.var)) return refuse('line', `Числа «${String(n.var).slice(0, 60)}» в этой серии нет – сначала добавьте его`);
  return { ok: true, lines };
}
// слова нового узла – в том же виде, в каком их вернёт разбор
function cleanNode(node) {
  const n = innerNode(node), k = kindOf(n);
  if (!k || !k.words || typeof n.text !== 'string') return node;
  const fix = (x) => (x === n ? Object.assign({}, n, { text: normWords(n.text).join('\n') }) : Object.assign({}, x, { node: fix(x.node) }));
  return fix(node);
}

// ---- Новый пункт ----
function insertItem(engine, doc, parsed, op) {
  if (!isObj(op.at)) return refuse('op', 'Не указано место');
  const o = openPlace(engine, doc, parsed, op.at.scene, op.at.after, op.expect);
  if (!o.ok) return o;
  const r = nodeLines(engine, parsed, op.node);
  if (!r.ok) return r;
  const node = cleanNode(op.node), last = o.after + 1 === o.scene.items.length;
  if (isEnd(node) && !last) return refuse('dead', 'После конца серии остались строки главы – ставьте конец последней строкой');
  const lines = nodeLines(engine, parsed, node).lines;
  const info = { kind: 'insertItem', scene: o.key, item: o.after + 1, node, touch: [] };
  return build(doc, { ins: new Map([[o.line, lines.map((text) => ({ text }))]]) }, info);
}

// Пункт, который можно убрать, перенести или переписать: не голосование, не кнопки и не стрелка
function plainItem(o) {
  if (isVoteKind(o.node) || isVoteChoice(o.node)) return refuse('vote', VOTE_MSG);
  if (isStructure(o.node)) return refuse('structure', 'Кнопки, стрелки и главы редактор пока не меняет');
  return null;
}
const between = (items, i) => i > 0 && i + 1 < items.length && items[i - 1].t === 'choice' && items[i + 1].t === 'choice';

function removeItem(engine, doc, parsed, op) {
  const o = openItem(engine, doc, parsed, op);
  if (!o.ok) return o;
  if (op.keepComments !== undefined && typeof op.keepComments !== 'boolean') return refuse('op', 'Непонятная правка');
  if (op.expect !== ownText(doc, o.at)) return refuse('expect', STALE);
  const no = plainItem(o);
  if (no) return no;
  if (between(o.scene.items, o.i)) return refuse('merge', 'Между двумя выборами должна остаться хотя бы одна строка');
  if (voteEnd(parsed, o.key, o.node)) return refuse('dead', VOTE_END);
  // комментарии пункта: над ним, внутри (между сообщением и «| …») и под ним; keepComments – остаются на месте
  const mine = commentLines(o.at), del = new Set();
  for (let i = o.at.lead; i < o.at.end; i++) if (!(op.keepComments && mine.includes(i))) del.add(i);
  return build(doc, { del }, { kind: 'removeItem', scene: o.key, item: o.i, touch: [[o.at.lead, o.at.end]], comments: op.keepComments ? [] : mine.map((i) => doc.lines[i].text) });
}

function moveItem(engine, doc, parsed, op) {
  const o = openItem(engine, doc, parsed, op);
  if (!o.ok) return o;
  if (!isObj(op.to)) return refuse('op', 'Не указано место');
  if (op.expect !== ownText(doc, o.at)) return refuse('expect', STALE);
  const no = plainItem(o);
  if (no) return no;
  if (voteEnd(parsed, o.key, o.node)) return refuse('dead', VOTE_END);
  const p = openPlace(engine, doc, parsed, op.to.scene, op.to.after, op.toExpect);
  if (!p.ok) return p;
  const info = { kind: 'moveItem', scene: o.key, item: o.i, to: { scene: p.key, after: p.after }, touch: [[o.at.lead, o.at.end]], travel: commentLines(o.at).map((i) => doc.lines[i].text) };
  if (p.key === o.key && (p.after === o.i || p.after === o.i - 1)) return unchanged(doc, info);
  if (between(o.scene.items, o.i)) return refuse('merge', 'Между двумя выборами должна остаться хотя бы одна строка');
  if (isEnd(o.node) && p.after + 1 < p.scene.items.length) return refuse('dead', 'После конца серии остались строки главы – ставьте конец последней строкой');
  const del = new Set(), list = [];
  for (let i = o.at.lead; i < o.at.end; i++) { del.add(i); list.push({ text: doc.lines[i].text, eol: doc.lines[i].eol, src: i }); }
  return build(doc, { del, ins: new Map([[p.line, list]]) }, info);
}

// Переписать пункт целиком: первая строка и продолжения; комментарии остаются. То же условие – его буквы не трогаем
function setItem(engine, doc, parsed, op) {
  const o = openItem(engine, doc, parsed, op);
  if (!o.ok) return o;
  if (op.expect !== ownText(doc, o.at)) return refuse('expect', STALE);
  const no = plainItem(o);
  if (no) return no;
  const r = nodeLines(engine, parsed, op.node);
  if (!r.ok) return r;
  const node = cleanNode(op.node);
  if (sameNode(node, o.node)) return unchanged(doc, { kind: 'setItem', scene: o.key, item: o.i, node, touch: [] });
  if (voteEnd(parsed, o.key, o.node) && innerNode(node).t !== 'end') return refuse('dead', VOTE_END);
  if (isEnd(node) && o.i + 1 < o.scene.items.length) return refuse('dead', 'После конца серии остались строки главы – ставьте конец последней строкой');
  let [first, ...more] = nodeLines(engine, parsed, node).lines;
  const old = doc.lines[o.at.start].text, at = innerAt(old, o.node);
  if (at && sameConds(o.node, node, parsed)) {
    const mine = innerAt(first, node);
    if (mine) first = old.slice(0, at.off) + mine.s; else first = old.match(/^\s*/)[0] + first;
  } else first = old.match(/^\s*/)[0] + first;
  const edit = { repl: new Map([[o.at.start, first + old.match(/\s*$/)[0]]]), del: new Set(), ins: new Map() };
  const conts = innerNode(o.node).t === 'msg' || innerNode(o.node).t === 'author' ? contsOf(doc, o.at) : [];
  putConts(doc, o.at, conts, more.map((l) => l.replace(/^\|\s*/, '')), edit);
  return build(doc, edit, { kind: 'setItem', scene: o.key, item: o.i, node, touch: [[o.at.start, o.at.own]] });
}
// Те же условия «если …» в том же порядке (по словам)
function sameConds(a, b, parsed) {
  const ctx = { story: parsed.story };
  let x = a, y = b;
  try {
    while (x.t === 'cond' && y.t === 'cond') { if (condText(x.cond, ctx) !== condText(y.cond, ctx)) return false; x = x.node; y = y.node; }
  } catch { return false; }
  return x.t !== 'cond' && y.t !== 'cond';
}

// K6: правки дерева мышью ({ op: 'tree' }) – в editor/shared/treeops.js; сюда только подключение и общие помощники
Object.assign(OPS, treeOps({ refuse, unchanged, build, afterVote, isVoteKind, isVoteChoice, targetSpan, STALE, VOTE_MSG, AFTER_VOTE }));
// R6: герои серии ({ op: 'people' }) – в editor/shared/peopleops.js
Object.assign(OPS, peopleOps({ refuse, unchanged, build, checkLines }));
// название и картинка чата ({ op: 'chat' }) – в editor/shared/chatops.js
Object.assign(OPS, chatOps({ refuse, build, checkLines }));

// ---- Пункты сцены для окна: что показать, что можно и готовые expect ----
// у выбора can.text – можно ли менять слова кнопок и сообщений Иры (setText с opt); words у него null
// → [{ item, line (с 1), kind (id из kinds.js), expect, comments: […], words (или null), can: { text, set, remove, move, after } }]
// и head – { expect, can: { after } } для вставки в начало сцены (after: -1). null – сцену так править нельзя
export function sceneItems(engine, doc, parsed, scene) {
  const o = openAt(engine, doc, parsed, scene);
  if (!o.ok) return null;
  const place = (after, expect) => openPlace(engine, doc, parsed, scene, after, expect).ok;
  const head = { expect: doc.lines[o.sp.header].text, can: { after: true } };
  head.can.after = place(-1, head.expect);
  const items = o.scene.items.map((node, i) => {
    const sp = o.spans.items[i], n = innerNode(node), k = kindOf(n), plain = !plainItem({ node }) && !voteEnd(parsed, o.key, node), expect = ownText(doc, sp);
    return {
      item: i, line: node.line, kind: k ? k.id : '', expect, comments: commentLines(sp).map((j) => doc.lines[j].text), words: k && k.words ? n.text : null,
      can: { text: n.t === 'choice' ? !isVoteChoice(n) : !!(k && k.words && !k.vote), set: plain, remove: plain && !between(o.scene.items, i), move: plain && !between(o.scene.items, i), after: place(i, expect) },
    };
  });
  return { head, items };
}

// Переименования сцен от текста from к тексту to (шаг назад за сохранённое переименование): те же сцены по порядку,
// у которых другая строка «== … ==» – renameScene. Остальное потом сравнит sceneDiff
export function sceneRenames(engine, from, to) {
  const a = splitDoc(from), b = splitDoc(to);
  const sa = sceneSpans(a, engine.sceneKey), sb = sceneSpans(b, engine.sceneKey);
  if (sa.length !== sb.length) return [];
  const ops = [];
  sa.forEach((x, i) => {
    const ha = a.lines[x.header].text, hb = b.lines[sb[i].header].text;
    if (ha !== hb && x.name !== sb[i].name) ops.push({ op: 'renameScene', at: { scene: x.name }, expect: ha, name: sb[i].name });
  });
  return ops;
}

// Правки «текст сцены» от текста from к тексту to: только сцены, где строки разные (шаг назад за сохранение – окно шлёт
// их как обычное сохранение, с теми же проверками). null – отличается что-то кроме тел сцен (шапка, «== … ==», конец
// файла) или концы строк, которые правкой текста сцены не записать. Совпадение байт проверяет тот, кто зовёт (runOps)
// Почему sceneDiff не собрал правки (для окна, простыми словами): 'bom' | 'scenes' | 'eol' | 'outside' | ''
export function sceneDiffWhy(engine, from, to) {
  const a = splitDoc(from), b = splitDoc(to);
  const sa = sceneSpans(a, engine.sceneKey), sb = sceneSpans(b, engine.sceneKey);
  if (a.bom !== b.bom) return 'bom';
  if (sa.length !== sb.length || sa.some((x, i) => x.key !== sb[i].key)) return 'scenes';
  const plain = (d) => d.lines.map((l) => l.text).join('\n');
  return plain(a) === plain(b) ? 'eol' : 'outside';
}

export function sceneDiff(engine, from, to) {
  const a = splitDoc(from), b = splitDoc(to);
  const sa = sceneSpans(a, engine.sceneKey), sb = sceneSpans(b, engine.sceneKey);
  if (a.bom !== b.bom || sa.length !== sb.length) return null;
  const raw = (d, i, j) => d.lines.slice(i, j).map((l) => l.text + '\u0000' + l.eol).join('\n');
  const words = (d, s) => d.lines.slice(s.start, s.end).map((l) => l.text);
  const ops = [];
  let ea = 0, eb = 0;
  for (let i = 0; i < sa.length; i++) {
    const x = sa[i], y = sb[i];
    if (x.key !== y.key || raw(a, ea, x.start) !== raw(b, eb, y.start)) return null; // до тела сцены (её строка «== … ==»)
    if (raw(a, x.start, x.end) !== raw(b, y.start, y.end)) {
      const wa = words(a, x), wb = words(b, y);
      if (wa.join('\n') === wb.join('\n')) return null; // отличаются только концы строк
      ops.push({ op: 'sceneText', at: { scene: x.name }, expect: wa.join('\n'), lines: wb });
    }
    ea = x.end; eb = y.end;
  }
  if (raw(a, ea, a.lines.length) !== raw(b, eb, b.lines.length)) return null;
  return ops;
}

// ---- Новое имя сцены (K4): «== … ==» и все переходы и кнопки, что ведут в неё, – одной правкой ----
// название сцены: буквы, цифры, пробел, «_», «-»; первым – буква или цифра. Знак за знаком, \p{…} без класса
// в скобках (в Chrome 157 класс с \p{…} и $ ошибается – замечание проверки K1-UI, Q1)
const LETTER = /\p{L}|\p{N}/u;
const nameOk = (name) => { const a = Array.from(name); return a.length > 0 && LETTER.test(a[0]) && a.every((c) => LETTER.test(c) || c === ' ' || c === '_' || c === '-'); };
const HEAD_RE = /^(\s*==\s*)(.*?)(\s*==\s*)$/;
// Почему сцену key нельзя переименовать из окна ('' – можно): голосование в ней или голосование ведёт на неё –
// номера решений и голоса зрителей держатся за имена сцен
export function renameBlock(story, key) {
  const sc = story.scenes[key];
  if (sc && sc.items.some((n) => isVoteKind(n) || isVoteChoice(n))) return 'В этой главе голосование зрителей – её название меняют только в файле серии';
  for (const k of story.sceneOrder) for (const n of story.scenes[k].items) {
    if (n.t === 'choice' && isVoteChoice(n) && n.options.some((x) => x.target === key)) return 'На эту главу ведёт голосование зрителей – её название меняют только в файле серии';
  }
  return '';
}

function renameScene(engine, doc, parsed, op) {
  if (!isObj(op.at)) return refuse('op', 'Не указана глава');
  const o = openAt(engine, doc, parsed, op.at.scene);
  if (!o.ok) return o;
  if (op.expect !== doc.lines[o.sp.header].text) return refuse('expect', STALE);
  if (typeof op.name !== 'string' || !okStr(op.name, MAX_NAME)) return refuse('name', 'Непонятное название');
  const name = op.name.trim().replace(/\s+/g, ' ');
  if (!name) return refuse('name', 'Напишите название главы');
  if (!nameOk(name)) return refuse('name', 'В названии главы – только буквы, цифры, пробел, «_» и «-»');
  const st = parsed.story, key = engine.sceneKey(name);
  if (key !== o.key && own(st.scenes, key)) return refuse('name', `Глава «${st.scenes[key].name}» уже есть – выберите другое название`);
  const info = { kind: 'renameScene', scene: o.key, to: key, name };
  if (name === o.scene.name) return unchanged(doc, info);
  const why = renameBlock(st, o.key);
  if (why) return refuse('vote', why);
  const repl = new Map(), lines = [];
  for (const k of st.sceneOrder) {
    for (const n of st.scenes[k].items) {
      if (n.t === 'choice') {
        for (const x of n.options) {
          if (x.target !== o.key) continue;
          lines.push([x.line - 1, 'option']);
        }
      } else if (innerNode(n) && innerNode(n).t === 'jump' && innerNode(n).target === o.key) {
        if (n.t !== 'jump') return refuse('parse', `Переход в строке ${n.line} стоит под «если …:» – переименуйте главу в VS Code`);
        lines.push([n.line - 1, n.cond ? 'condJump' : 'jump']);
      }
    }
  }
  for (const [idx, kind] of lines) {
    const text = repl.has(idx) ? repl.get(idx) : doc.lines[idx] && doc.lines[idx].text;
    const span = typeof text === 'string' ? targetSpan(text, kind) : null;
    if (!span) return refuse('parse', `Не нашёл в строке ${idx + 1}, куда она ведёт – переименуйте главу в VS Code`);
    repl.set(idx, text.slice(0, span[0]) + name + text.slice(span[1]));
  }
  const m = HEAD_RE.exec(doc.lines[o.sp.header].text);
  if (!m) return refuse('parse', 'Не понял строку «== … ==» этой главы – переименуйте в VS Code');
  repl.set(o.sp.header, m[1] + name + m[3]);
  info.lines = lines.length;
  return build(doc, { repl }, info);
}
