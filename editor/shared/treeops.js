// K6, вторая часть (R11): правки дерева мышью. Одно действие мышью = одна правка { op: 'tree', act, … } = один «Шаг назад».
// Действия (act) и поля – как у намерений дерева (editor/shared/tree-intents.js, ПРОЧТИ.md, раздел K6):
//   retarget { src, to | null, end? }, joinBranches { src, to }, insertOnArrow { from: [src…], to, what },
//   addOption { scene }, addBranch { src, what }, moveBranch { option: { scene, n, line }, to: { scene, at } },
//   remove { what: 'arrow', src } | { what: 'option' | 'branch', option } | { what: 'scene', scene, into? }.
// src – { kind: option | cond | next | end, scene, n, line, to, broken } (srcPart из tree-intents.js); сцены – ключи движка.
// Готовую правку с expect даёт treeOp(engine, text, намерение). expect – отпечаток сцен, которые правка читает:
// текст в них стал другим – отказ «Текст изменился…», как у остальных правок.
// Новые сцены – «новая сцена», «новая сцена 2» … с одним сообщением-заготовкой; новая кнопка – «Новый вариант» со своим
// «код:» (решение архитектора о постоянных кодах решений: план 10, «Engine changes 1»). Новая сцена встаёт после сцены,
// которая сама кончается переходом, выбором или концом, – так ни одна сцена не «проваливается» в неё по порядку.
// Проверка результата – treeGuard (его зовёт guardModel в verify.js): голосования те же, нетронутые сцены те же,
// нет новых ошибок разбора, нет круга без выхода к концу серии.
// Чистый модуль: без страницы и без node:*. Помощники patch.js приходят через treeOps(H) – patch.js меняется на одну строку.
import { splitDoc, joinDoc } from './lines.js';
import { sceneSpans, itemSpans, SUB_RE } from './markup.js';
import { exitsOf, isReplay } from './mapmodel.js';
import { innerNode } from './kinds.js';
import { MAX_OPTIONS, MIN_OPTIONS, branchScenes } from './tree-intents.js';
import { optionView, applyOptionOp } from './optionops.js';

export const TREE_ACTS = ['retarget', 'joinBranches', 'insertOnArrow', 'addOption', 'addBranch', 'moveBranch', 'remove'];
export const NEW_SCENE = 'новая сцена', NEW_OPTION = 'Новый вариант', NEW_MSG = 'Новое сообщение';
const WHAT = ['message', 'choice', 'scene'];

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isComment = (t) => t.startsWith('//');
const quote = (list) => list.map((x) => `«${x}»`).join(', ');

// Отказы словами
export const TM = {
  few: 'У выбора должно остаться хотя бы два варианта',
  full: 'Больше четырёх вариантов нельзя',
  noChoice: 'В этой главе нет выбора',
  first: 'Первую главу удалить нельзя: с неё начинается серия',
  optArrow: 'Стрелку кнопки отдельно не убрать: кнопка всегда ведёт в главу. Удалите вариант или поведите стрелку в другое место',
  endArrow: 'У конца серии нет стрелки',
  inside: 'Ветку нельзя перенести внутрь неё самой',
  broken: 'Стрелка никуда не ведёт – сначала поведите её в главу',
  toVote: 'В главу после голосования стрелки не ведут: на ней серия кончается',
  into: 'Выберите, куда поведут стрелки, которые вели в эту главу',
  place: 'Не нашёл места для новой главы: в серии нет главы, которая кончается переходом или концом',
  noHero: 'В серии нет героев – сначала добавьте героя',
  dup: 'В файле две главы с одним именем – исправьте в VS Code',
  cr: 'В главе есть одиночный знак конца строки – исправьте в VS Code',
  parse: (ln) => `Не нашёл в строке ${ln}, куда она ведёт – исправьте в VS Code`,
  outside: (a, b) => `В главу «${a}» ведёт ещё и «${b}» – сначала поведите ту стрелку в другое место`,
  loop: (names) => `Получится круг без выхода к концу серии: ${quote(names)}`,
  error: (msg) => `После правки в серии появится ошибка: ${msg}`,
};

let H = null; // помощники patch.js (treeOps)
// Подключение к patch.js: { tree: функция правки }
export function treeOps(h) {
  H = h;
  return { tree: (engine, doc, parsed, op) => applyTree(engine, doc, parsed, op) };
}

// Отпечаток текста: короткая строка (cyrb53)
function hash(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

class Refuse { constructor(r) { this.r = r; } }
const no = (code, msg) => { throw new Refuse(H.refuse(code, msg)); };

// ---- Правка: план → строки → новый документ ----
function applyTree(engine, doc, parsed, op) {
  if (!isObj(op) || !TREE_ACTS.includes(op.act) || !isObj(op.at) || typeof op.expect !== 'string') return H.refuse('op', 'Непонятная правка');
  let P;
  try { P = plan(engine, doc, parsed, op); } catch (e) { if (e instanceof Refuse) return e.r; throw e; }
  if (P.sig !== op.expect) return H.refuse('expect', H.STALE);
  // at.scene – строка и та самая сцена, которую считает ядро (по ней помощник пишет тему коммита; безопасность T2)
  if (typeof op.at.scene !== 'string' || op.at.scene !== P.main || !own(parsed.story.scenes, engine.sceneKey(op.at.scene))) return H.refuse('op', 'Непонятная правка');
  const { E, info } = P;
  if (!E.repl.size && !E.del.size && !E.ins.size) return H.unchanged(doc, info);
  const r = H.build(doc, { repl: E.repl, del: E.del, ins: E.ins }, info);
  if (!r.ok) return r;
  // круг без выхода и новая ошибка – отказ своими словами и при прямом запросе к помощнику (безопасность T5)
  const next = engine.parseStory2(joinDoc(r.doc)), loop = freshStuck(parsed.story, next.story);
  if (loop.length) return H.refuse('loop', TM.loop(loop.map((k) => next.story.scenes[k].name)));
  const bad = newErrors(parsed.errors, next.errors);
  if (bad.length) return H.refuse('line', TM.error(bad[0].msg));
  return r;
}

// Готовая правка из намерения: { ok, op } или отказ
export function treeOp(engine, text, x) {
  if (!H) return { ok: false, code: 'op', msg: 'Ядро правок не загружено' };
  if (!isObj(x) || !TREE_ACTS.includes(x.type)) return H.refuse('op', 'Непонятная правка');
  // «+» под кнопкой без своей стрелки на схеме (сцена кнопки – общая) и «Добавить после» у такой кнопки → «Сообщение»:
  // только в этой ветке – правка варианта «branch». Со стрелкой (to) – как раньше: своя сцена или новая только для кнопки
  if (x.type === 'insertOnArrow' && x.to == null && x.what === 'message' && Array.isArray(x.from) && x.from.length === 1 && isObj(x.from[0]) && x.from[0].kind === 'option') return branchMsg(engine, text, x.from[0]);
  const op = { op: 'tree', act: x.type };
  for (const k of ['src', 'to', 'end', 'from', 'what', 'scene', 'option', 'into']) if (x[k] !== undefined) op[k] = JSON.parse(JSON.stringify(x[k]));
  const doc = splitDoc(text), parsed = engine.parseStory2(text);
  op.at = { scene: '' }; op.expect = '';
  let P;
  try { P = plan(engine, doc, parsed, op); } catch (e) { if (e instanceof Refuse) return e.r; throw e; }
  op.at = { scene: P.main };
  op.expect = P.sig;
  // заранее, словами: круг без выхода и новая ошибка (те же правила, что у treeGuard при записи)
  const r = applyTree(engine, doc, parsed, op);
  if (!r.ok) return r;
  return { ok: true, op, info: r.info, text: joinDoc(r.doc), parsed: engine.parseStory2(joinDoc(r.doc)), old: parsed.story };
}

// Сообщение только после этой кнопки (R14): флаг кнопки и «если флаг» в начале сцены, куда она ведёт; «Флаги:» в шапке
// правка добавит сама. → то же, что treeOp: { ok, op (option, act 'branch'), info, text, parsed, old }
function branchMsg(engine, text, src) {
  const doc = splitDoc(text), parsed = engine.parseStory2(text), st = parsed.story;
  const sc = typeof src.scene === 'string' && own(st.scenes, src.scene) ? st.scenes[src.scene] : null;
  const item = sc ? sc.items.findIndex((n) => n.t === 'choice' && n.options.some((o) => o.line === src.line)) : -1;
  if (item < 0) return H.refuse('expect', H.STALE);
  const ch = sc.items[item], opt = ch.options.findIndex((o) => o.line === src.line);
  if (opt !== src.n - 1 || (src.to && ch.options[opt].target !== src.to)) return H.refuse('expect', H.STALE);
  const v = optionView(engine, doc, parsed, sc.name, item, opt, null);
  if (!v) return H.refuse('expect', H.STALE);
  // кто пишет: последний, кто писал в сцене кнопки, иначе первый, кто пишет в чате (не владелец телефона)
  const target = ch.options[opt].target, writers = [];
  for (const k of [target, src.scene]) for (const n of own(st.scenes, k) ? st.scenes[k].items : []) { const m = innerNode(n); if (m && m.t === 'msg' && m.who && m.who !== st.me && own(st.characters, m.who)) writers.push(m.who); }
  const who = writers.length ? writers[writers.length - 1] : (st.charOrder || []).find((n) => n !== st.me && st.characters[n] && st.characters[n].declared && !st.characters[n].outside);
  if (!who) return H.refuse('hero', TM.noHero);
  const op = { op: 'option', at: { scene: sc.name, item, opt }, expect: v.expect, act: 'branch', who, text: NEW_MSG };
  const r = applyOptionOp(engine, doc, parsed, op);
  if (!r.ok) return r;
  const out = joinDoc(r.doc), next = engine.parseStory2(out);
  const k = own(next.story.scenes, target) ? target : null;
  return { ok: true, op, info: { kind: 'option', scenes: k ? [k] : [], added: [], removed: [], messages: 0, buttons: [] }, text: out, parsed: next, old: st };
}

// Для проверок: at и expect к правке, собранной руками (прямой запрос к помощнику – без отказов заранее, как в treeOp)
export function treeSign(engine, text, op) {
  const doc = splitDoc(text), parsed = engine.parseStory2(text), o = Object.assign({}, op, { at: { scene: '' }, expect: '' });
  try { const P = plan(engine, doc, parsed, o); return { ok: true, op: Object.assign(o, { at: { scene: P.main }, expect: P.sig }) }; } catch (e) { if (e instanceof Refuse) return e.r; throw e; }
}

function plan(engine, doc, parsed, op) {
  const st = parsed.story, spans = sceneSpans(doc, engine.sceneKey), span = new Map();
  for (const s of spans) { if (span.has(s.key)) no('scene', TM.dup); span.set(s.key, s); }
  const E = { repl: new Map(), del: new Set(), ins: new Map(), read: new Set(), touched: new Set(), added: [], removed: [], comments: [], msgs: 0, pending: [], explicit: new Set(), codes: new Set(), extra: [] };
  const real = (k) => typeof k === 'string' && own(st.scenes, k) && span.has(k);
  const name = (k) => st.scenes[k].name;
  const text = (i) => (E.repl.has(i) ? E.repl.get(i) : doc.lines[i].text);
  const indent = (i) => doc.lines[i].text.match(/^\s*/)[0];
  const STALE = () => no('expect', H.STALE);
  const items = new Map();
  const sceneOf = (k) => {
    if (!items.has(k)) {
      const sp = span.get(k), sc = st.scenes[k];
      for (let i = sp.header; i < sp.end; i++) if (doc.lines[i].text.indexOf('\r') >= 0) no('cr', TM.cr);
      items.set(k, { sc, sp, its: itemSpans(doc, sc, sp) });
    }
    return items.get(k);
  };
  const read = (k) => { E.read.add(k); return sceneOf(k); };
  const touch = (k) => {
    if (H.afterVote(st, k)) no('dead', H.AFTER_VOTE);
    E.touched.add(k);
    return read(k);
  };
  const isVoteScene = (k) => st.scenes[k].items.some((n) => H.isVoteKind(n) || H.isVoteChoice(n));
  const setLine = (i, t) => E.repl.set(i, t);
  const insAfter = (i, rows) => { if (!E.ins.has(i)) E.ins.set(i, []); E.ins.get(i).push(...rows.map((t) => (typeof t === 'string' ? { text: t } : t))); };
  const exitAt = (sc) => sc.items.findIndex((n) => (n.t === 'jump' && !n.cond) || n.t === 'choice' || n.t === 'end');
  // строка, после которой встаёт новый пункт номер i (до нынешнего пункта i)
  const afterIdx = (k, i) => { const { its } = sceneOf(k); return i > 0 ? its.items[i - 1].end - 1 : its.headEnd - 1; };
  const insertItem = (k, i, rows) => {
    const { sc } = touch(k);
    const prev = sc.items[i - 1];
    if (prev && innerNode(prev).t === 'vote') no('vote', H.VOTE_MSG); // между [голосование] и его кнопками
    insAfter(afterIdx(k, i), rows);
  };
  const appendLine = (k, line) => { const { sc } = touch(k); insAfter(afterIdx(k, sc.items.length), [line]); E.explicit.add(k); };
  const lastNonBlank = (k) => { const sp = span.get(k); for (let i = sp.end - 1; i > sp.header; i--) if (doc.lines[i].text.trim()) return i; return sp.header; };
  const fileNext = (k) => { const i = spans.findIndex((s) => s.key === k); return i >= 0 && i + 1 < spans.length ? spans[i + 1].key : null; };

  // слова новых строк
  const who = (k) => {
    const sc = st.scenes[k];
    for (let i = sc ? sc.items.length - 1 : -1; i >= 0; i--) { const n = innerNode(sc.items[i]); if (n && n.t === 'msg' && n.who) return n.who; }
    const w = (st.others && st.others[0]) || (st.charOrder && st.charOrder[0]) || st.me;
    if (!w) no('hero', TM.noHero);
    return w;
  };
  const msgLine = (k) => `${who(k)}: ${NEW_MSG}`;
  const code = () => {
    if (!E.codes.size) for (const k of st.sceneOrder) for (const n of st.scenes[k].items) if (n.t === 'choice') for (const o of n.options) if (o.code) E.codes.add(String(o.code).toLowerCase());
    for (let n = 1; ; n++) { const c = 'новый_' + n; if (!E.codes.has(c)) { E.codes.add(c); return c; } }
  };
  const optLines = (label, target, pad = '') => [pad + '? ' + label + ' -> ' + target, pad + '  код: ' + code()];
  const freeLabel = (labels) => { const used = new Set(labels.map((x) => String(x).trim().toLowerCase())); let l = NEW_OPTION; for (let n = 2; used.has(l.toLowerCase()); n++) l = NEW_OPTION + ' ' + n; return l; };
  const twoOptions = (target, pad) => { const a = freeLabel([]), b = freeLabel([a]); return [...optLines(a, target, pad), ...optLines(b, target, pad)]; };
  // новая сцена: имя сразу, место – в конце плана (place)
  const newScene = (body, prefer) => {
    let nm = NEW_SCENE;
    for (let n = 2; own(st.scenes, engine.sceneKey(nm)) || E.added.includes(engine.sceneKey(nm)); n++) nm = NEW_SCENE + ' ' + n;
    E.added.push(engine.sceneKey(nm));
    E.pending.push({ nm, body, prefer });
    if (body.some((l) => l.trim().startsWith('?'))) newChoice(engine.sceneKey(nm));
    return nm;
  };

  // куда в строке пишется сцена: «? … -> X», «-> X», «если … -> X», «если …: -> X»
  const arrowSpan = (t) => {
    const i = t.indexOf('->');
    if (i < 0) return null;
    let a = i + 2, b = t.length;
    while (a < b && /\s/.test(t[a])) a++;
    while (b > a && /\s/.test(t[b - 1])) b--;
    return a < b ? [a, b] : null;
  };
  const setTarget = (i, kind, nm) => {
    const t = text(i), sp = kind === 'option' ? H.targetSpan(t, 'option') : kind === 'next' ? H.targetSpan(t, 'jump') : H.targetSpan(t, 'condJump') || arrowSpan(t);
    if (!sp) no('parse', TM.parse(i + 1));
    setLine(i, t.slice(0, sp[0]) + nm + t.slice(sp[1]));
  };

  // начало стрелки: проверка по свежему разбору → { kind, scene, n, line (индекс с 0 или null), target, ch, item }
  const srcAt = (s) => {
    if (!isObj(s) || !real(s.scene)) STALE();
    read(s.scene);
    const e = exitsOf(st, s.scene), sc = st.scenes[s.scene];
    const same = (t) => (s.broken ? !real(t) : t === s.to);
    if (s.kind === 'option') {
      const ch = e.choice;
      if (!ch) STALE();
      if (ch.vote || isReplay(ch)) no('vote', H.VOTE_MSG);
      const o = ch.options[s.n - 1];
      if (!o || o.line !== s.line || !same(o.target)) STALE();
      return { kind: 'option', scene: s.scene, n: s.n, line: o.line - 1, target: o.target, ch };
    }
    if (s.kind === 'cond') {
      const c = e.cond.find((q) => q.line === s.line);
      if (!c || !same(c.target)) STALE();
      return { kind: 'cond', scene: s.scene, line: c.line - 1, target: c.target, item: sc.items.findIndex((n) => n.line === s.line) };
    }
    if (s.kind === 'next') {
      if (e.kind === 'jump' && s.line === e.line && same(e.targets[0])) return { kind: 'next', scene: s.scene, line: e.line - 1, target: e.targets[0] };
      if (e.kind === 'fall' && s.line == null && e.targets[0] === s.to) return { kind: 'next', scene: s.scene, line: null, target: e.targets[0] };
      STALE();
    }
    if (s.kind === 'end') {
      if (e.kind !== 'end' && e.kind !== 'none') STALE();
      const i = exitAt(sc);
      return { kind: 'end', scene: s.scene, line: e.kind === 'end' ? sc.items[i].line - 1 : null, target: null };
    }
    return STALE();
  };
  // стрелка s поведёт в сцену с именем nm
  const point = (s, nm) => {
    touch(s.scene);
    if (s.kind === 'end') { if (s.line != null) setLine(s.line, indent(s.line) + '-> ' + nm); else appendLine(s.scene, '-> ' + nm); E.explicit.add(s.scene); return; }
    if (s.line != null) { setTarget(s.line, s.kind, nm); return; }
    appendLine(s.scene, '-> ' + nm); // переход по порядку – теперь явный
  };
  // все стрелки в сцену k (кнопки, «если», переходы, переход по порядку); голосования – kind 'vote'
  const incoming = (k) => {
    const out = [];
    for (const q of st.sceneOrder) {
      const e = exitsOf(st, q);
      if (e.choice) e.choice.options.forEach((o, i) => { if (o.target === k) out.push({ kind: e.kind === 'vote' || isReplay(e.choice) ? 'vote' : 'option', scene: q, n: i + 1, line: o.line, to: k }); });
      for (const c of e.cond) if (c.target === k) out.push({ kind: 'cond', scene: q, line: c.line, to: k });
      if (e.kind === 'jump' && e.targets[0] === k) out.push({ kind: 'next', scene: q, line: e.line, to: k });
      if (e.kind === 'fall' && e.targets[0] === k) out.push({ kind: 'next', scene: q, line: null, to: k });
    }
    return out;
  };
  // a – стрелка из incoming (номер строки с 1), b – проверенное начало srcAt (индекс строки с 0)
  const sameSrc = (a, b) => a.scene === b.scene && a.kind === b.kind && (a.line == null ? null : a.line - 1) === (b.line == null ? null : b.line);
  // строки кнопки n (с 0) выбора ch в сцене k: «?» и её уточнения (с комментариями между ними) → { start, end } включительно
  const optBlock = (k, ch, n) => {
    const { its, sc } = sceneOf(k), o = ch.options[n], item = its.items[sc.items.indexOf(ch)];
    const limit = n + 1 < ch.options.length ? ch.options[n + 1].line - 1 : item.own;
    let last = o.line - 1;
    for (let j = o.line; j < limit; j++) {
      const t = doc.lines[j].text.trim();
      if (SUB_RE.test(t)) last = j;
      else if (t && !isComment(t)) break;
    }
    return { start: o.line - 1, end: last };
  };
  const optAt = (x) => {
    if (!isObj(x) || !real(x.scene) || !Number.isInteger(x.n)) STALE();
    read(x.scene);
    const ch = exitsOf(st, x.scene).choice;
    if (!ch) STALE();
    if (ch.vote || isReplay(ch)) no('vote', H.VOTE_MSG);
    const o = ch.options[x.n - 1];
    if (!o || o.line !== x.line) STALE();
    return { scene: x.scene, n: x.n, ch, o };
  };
  // убрать сцену целиком; заметки «// …» из неё – назвать
  const dropScene = (k) => {
    const { sp, sc } = read(k);
    for (let i = sp.header; i < sp.end; i++) { E.del.add(i); if (isComment(doc.lines[i].text.trim())) E.comments.push(doc.lines[i].text); }
    // последняя сцена файла: пустые строки перед ней тоже уходят, чтобы в конце файла не осталось лишних
    if (fileNext(k) === null) {
      const prev = spans[spans.length - 2];
      for (let i = sp.header - 1; i >= 0 && !doc.lines[i].text.trim(); i--) { E.del.add(i); E.extra.push(i); }
      if (E.extra.length && prev && !E.removed.includes(prev.key)) { E.read.add(prev.key); E.touched.add(prev.key); }
    }
    E.msgs += sc.items.filter((n) => innerNode(n).t === 'msg').length;
    E.removed.push(k);
    btnOrder(k).length = 0;
  };
  // кнопки до → после (место для будущего закрепления кодов решений): по сценам – порядок кнопок после правки;
  // 'k#n' – прежняя кнопка n сцены k, null – новая. Голосования сюда не входят – правка их не меняет
  const btnOrder = (k) => {
    if (!E.order) E.order = new Map();
    if (!E.order.has(k)) { const ch = plainChoice(st, k); E.order.set(k, ch ? ch.options.map((_, i) => k + '#' + (i + 1)) : []); }
    return E.order.get(k);
  };
  // в сцене k появился новый выбор из двух кнопок
  const newChoice = (k) => { const l = btnOrder(k); l.length = 0; l.push(null, null); };
  const delOption = (x) => {
    const b = optBlock(x.scene, x.ch, x.n - 1);
    for (let i = b.start; i <= b.end; i++) { E.del.add(i); if (isComment(doc.lines[i].text.trim())) E.comments.push(doc.lines[i].text); }
    E.msgs += (x.o.msgs || []).length;
    const list = btnOrder(x.scene), i = list.indexOf(x.scene + '#' + x.n);
    if (i >= 0) list.splice(i, 1);
  };

  let main = null;
  const A = ACTS[op.act];
  if (!A) no('op', 'Непонятная правка');
  // «+» на стрелке в «Конец серии» (и «Дальше» у карточки перед ним): сообщение – перед концом в той же сцене;
  // выбор – две кнопки на месте конца, обе ведут в новую сцену с этим концом; сцена – новая сцена с этим концом
  const atEnd = (from, what) => {
    // «+» под кнопкой или «если» (стрелка ветки без своей цели на схеме): новое – только для этой стрелки,
    // дальше – туда, куда она вела (или конец серии)
    if (from.length === 1 && (from[0].kind === 'option' || from[0].kind === 'cond')) {
      const x = from[0], k = x.scene, go = real(x.target) ? x.target : null;
      if (go) read(go);
      if (what === 'message') no('op', 'Непонятная правка'); // сообщение в ветке – правка варианта (branchMsg)
      const body = what === 'scene' ? [msgLine(k), go ? '-> ' + name(go) : '[конец]']
        : [msgLine(k), ...twoOptions(go ? name(go) : newScene([msgLine(k), '[конец]'], k))];
      point(x, newScene(body, k));
      return k;
    }
    if (from.some((x) => x.kind !== 'end')) STALE();
    for (const x of from) {
      const k = x.scene, { sc } = sceneOf(k), endLine = x.line != null ? text(x.line).trim() : '[конец]';
      touch(k);
      if (what === 'message') { const i = exitAt(sc); insertItem(k, i < 0 ? sc.items.length : i, [msgLine(k)]); continue; }
      const nm = newScene([msgLine(k), endLine], k);
      if (what === 'scene') { point(x, nm); continue; }
      if (x.line != null) { const [a, ...rest] = twoOptions(nm, indent(x.line)); setLine(x.line, a); insAfter(x.line, rest); }
      else insAfter(afterIdx(k, sc.items.length), twoOptions(nm));
      E.explicit.add(k);
      newChoice(k);
    }
    return from[0].scene;
  };
  main = A({ op, st, doc, text, atEnd, btnOrder, newChoice, real, name, read, touch, srcAt, point, setLine, insAfter, insertItem, appendLine, newScene, msgLine, optLines, twoOptions, freeLabel, optBlock, optAt, incoming, sameSrc, dropScene, delOption, exitAt, afterIdx, indent, fileNext, sceneOf, isVoteScene, E, STALE });

  // новые сцены – после сцены, которая сама кончается переходом, выбором или концом (своей или ближайшей)
  const explicit = (k) => !E.removed.includes(k) && (E.explicit.has(k) || ['jump', 'choice', 'vote', 'end'].includes(exitsOf(st, k).kind));
  for (const p of E.pending) {
    const order = spans.map((s) => s.key), at = Math.max(0, order.indexOf(p.prefer));
    const list = order.slice(at).concat(order.slice(0, at).reverse());
    const k = list.find(explicit);
    if (!k) no('place', TM.place);
    insAfter(lastNonBlank(k), ['', '== ' + p.nm + ' ==', ...p.body]);
  }

  // отпечаток: порядок сцен и текст тех, что правка читает
  const sig = hash(spans.map((s) => s.key).join('\n') + '\u0001' + [...E.read].sort().map((k) => { const sp = span.get(k); return doc.lines.slice(sp.header, sp.end).map((l) => l.text).join('\n'); }).join('\u0002'));
  const touched = [...E.touched].filter((k) => !E.removed.includes(k));
  const range = [...new Set([...E.touched, ...E.removed])].map((k) => [span.get(k).header, span.get(k).end]).concat(E.extra.map((i) => [i, i + 1]));
  const info = { kind: 'tree', act: op.act, scenes: touched, added: E.added.slice(), removed: E.removed.slice(), comments: E.comments, messages: E.msgs, touch: range, buttons: buttonMap(st, E.order) };
  if (op.act === 'joinBranches') info.joined = op.to;
  if (!main) main = touched[0] || st.sceneOrder[0];
  return { E, info, sig, main: own(st.scenes, main) ? name(main) : main };
}

// ---- Действия: заполняют E, возвращают сцену, к которой относится шаг (откроется при «Шаг назад») ----
const ACTS = {
  retarget(T) {
    const { op } = T, s = T.srcAt(op.src);
    if (op.end) {
      if (op.to != null) no('op', 'Непонятная правка');
      if (s.kind === 'end') return s.scene;
      if (s.kind === 'option' || s.kind === 'cond') { T.point(s, T.newScene([T.msgLine(s.scene), '[конец]'], s.scene)); return s.scene; }
      if (s.line != null) { T.touch(s.scene); T.setLine(s.line, T.indent(s.line) + '[конец]'); } else T.appendLine(s.scene, '[конец]');
      return s.scene;
    }
    if (!T.real(op.to)) no('to', 'Такой главы в серии нет');
    T.read(op.to);
    if (H.afterVote(T.st, op.to)) no('dead', TM.toVote);
    if (op.to === s.target && !op.src.broken) return s.scene; // и так ведёт сюда
    T.point(s, T.name(op.to));
    return s.scene;
  },
  joinBranches(T) { return ACTS.retarget(T); },

  insertOnArrow(T) {
    const { op } = T;
    if (!Array.isArray(op.from) || !op.from.length || op.from.length > 50 || !WHAT.includes(op.what)) no('op', 'Непонятная правка');
    const from = op.from.map(T.srcAt), to = op.to;
    if (to == null) return T.atEnd(from, op.what); // стрелка в «Конец серии»
    if (!T.real(to)) no('to', 'Такой главы в серии нет');
    T.read(to);
    if (H.afterVote(T.st, to)) no('dead', TM.toVote);
    for (const s of from) if (s.target !== to) T.STALE();
    const one = from.length === 1 ? from[0] : null, first = from[0].scene;
    // все стрелки в «to» – из этого места (и «to» не первая сцена): сообщение – в начало «to»
    const inc = T.incoming(to), only = to !== T.st.sceneOrder[0] && inc.length === from.length && inc.every((x) => from.some((s) => T.sameSrc(x, s)));
    if (op.what === 'message') {
      if (one && one.kind === 'next') { const { sc } = T.sceneOf(one.scene), i = T.exitAt(sc); T.insertItem(one.scene, i < 0 ? sc.items.length : i, [T.msgLine(one.scene)]); return one.scene; }
      if (only) { T.insertItem(to, 0, [T.msgLine(to)]); return to; }
      const nm = T.newScene([T.msgLine(first), '-> ' + T.name(to)], first);
      for (const s of from) T.point(s, nm);
      return first;
    }
    if (op.what === 'choice') {
      if (one && one.kind === 'next') {
        T.touch(one.scene);
        if (one.line != null) {
          const [a, ...rest] = T.twoOptions(T.name(to), T.indent(one.line));
          T.setLine(one.line, a); T.insAfter(one.line, rest);
        } else { const { sc } = T.sceneOf(one.scene); T.insAfter(T.afterIdx(one.scene, sc.items.length), T.twoOptions(T.name(to))); T.E.explicit.add(one.scene); }
        T.newChoice(one.scene);
        return one.scene;
      }
      const nm = T.newScene([T.msgLine(first), ...T.twoOptions(T.name(to))], first);
      for (const s of from) T.point(s, nm);
      return first;
    }
    const nm = T.newScene([T.msgLine(first), '-> ' + T.name(to)], first);
    for (const s of from) T.point(s, nm);
    return first;
  },

  addOption(T) {
    const k = T.op.scene;
    if (!T.real(k)) T.STALE();
    T.touch(k);
    const e = exitsOf(T.st, k), ch = e.choice;
    if (!ch) no('choice', TM.noChoice);
    if (ch.vote || isReplay(ch)) no('vote', H.VOTE_MSG);
    if (ch.options.length >= MAX_OPTIONS) no('full', TM.full);
    const last = ch.options[ch.options.length - 1], b = T.optBlock(k, ch, ch.options.length - 1), li = last.line - 1;
    // новая кнопка ведёт туда же, куда последняя (её сцены нет – куда ведёт другая кнопка)
    const to = [last, ...ch.options].map((o) => o.target).find(T.real);
    if (!to) no('broken', TM.broken);
    const target = T.name(to);
    T.insAfter(b.end, T.optLines(T.freeLabel(ch.options.map((o) => o.label)), target, T.indent(li)));
    T.btnOrder(k).push(null);
    return k;
  },

  addBranch(T) {
    const { op } = T, s = T.srcAt(op.src);
    if (!WHAT.includes(op.what)) no('op', 'Непонятная правка');
    if (s.kind !== 'end' && !T.real(s.target)) no('broken', TM.broken);
    const k = s.scene;
    T.touch(k);
    // конец серии переезжает в новую сцену как был (с названием концовки)
    const endLine = s.kind === 'end' ? (s.line != null ? T.text(s.line).trim() : '[конец]') : null;
    const next = s.kind === 'end' ? endLine : '-> ' + T.name(s.target);
    let body;
    if (op.what === 'choice') {
      const target = s.kind === 'end' ? T.newScene([T.msgLine(k), endLine], k) : T.name(s.target);
      body = [T.msgLine(k), ...T.twoOptions(target)];
    } else body = [T.msgLine(k), next];
    T.point(s, T.newScene(body, k));
    return k;
  },

  moveBranch(T) {
    const { op } = T, x = T.optAt(op.option), to = op.to;
    if (!isObj(to) || !T.real(to.scene) || !Number.isInteger(to.at)) T.STALE();
    T.read(to.scene);
    const ct = exitsOf(T.st, to.scene).choice;
    if (!ct) no('choice', TM.noChoice);
    if (ct.vote || isReplay(ct)) no('vote', H.VOTE_MSG);
    if (to.at < 0 || to.at > ct.options.length) T.STALE();
    T.touch(x.scene); T.touch(to.scene);
    if (to.scene === x.scene) { if (to.at === x.n - 1 || to.at === x.n) return x.scene; }
    else {
      if (ct.options.length >= MAX_OPTIONS) no('full', TM.full);
      if (x.ch.options.length <= MIN_OPTIONS) no('few', TM.few);
      if (branchScenes(T.st, x.scene, x.n).has(to.scene)) no('inside', TM.inside);
    }
    const b = T.optBlock(x.scene, x.ch, x.n - 1);
    const dest = to.at < ct.options.length ? ct.options[to.at].line - 2 : T.optBlock(to.scene, ct, ct.options.length - 1).end;
    const rows = [];
    for (let i = b.start; i <= b.end; i++) { T.E.del.add(i); rows.push({ text: T.doc.lines[i].text, eol: T.doc.lines[i].eol, src: i }); }
    T.insAfter(dest, rows);
    const from = T.btnOrder(x.scene), id = x.scene + '#' + x.n;
    from.splice(from.indexOf(id), 1);
    T.btnOrder(to.scene).splice(to.scene === x.scene && to.at > x.n - 1 ? to.at - 1 : to.at, 0, id);
    return to.scene;
  },

  remove(T) {
    const { op } = T;
    if (op.what === 'arrow') {
      const s = T.srcAt(op.src);
      if (s.kind === 'option') no('option', TM.optArrow);
      if (s.kind === 'end') no('op', TM.endArrow);
      T.touch(s.scene);
      if (s.kind === 'cond') {
        const { its } = T.sceneOf(s.scene), sp = its.items[s.item];
        for (let i = sp.start; i < sp.own; i++) T.E.del.add(i);
      } else if (s.line != null) T.setLine(s.line, T.indent(s.line) + '[конец]');
      else T.appendLine(s.scene, '[конец]');
      return s.scene;
    }
    if (op.what === 'option' || op.what === 'branch') {
      const x = T.optAt(op.option);
      if (x.ch.options.length <= MIN_OPTIONS) no('few', TM.few);
      T.touch(x.scene);
      T.delOption(x);
      if (op.what === 'branch') {
        const set = branchScenes(T.st, x.scene, x.n);
        for (const k of set) if (T.isVoteScene(k) || H.afterVote(T.st, k)) no('vote', H.VOTE_MSG);
        for (const k of set) for (const y of T.incoming(k)) {
          if (set.has(y.scene) || (y.scene === x.scene && y.kind === 'option' && y.n === x.n)) continue;
          no('outside', TM.outside(T.name(k), T.name(y.scene)));
        }
        for (const k of T.st.sceneOrder) if (set.has(k)) T.dropScene(k);
      }
      return x.scene;
    }
    if (op.what === 'scene') {
      const k = op.scene, st = T.st;
      if (!T.real(k)) T.STALE();
      if (k === st.sceneOrder[0]) no('first', TM.first);
      if (T.isVoteScene(k) || H.afterVote(st, k)) no('vote', H.VOTE_MSG);
      T.read(k);
      const inc = T.incoming(k).filter((y) => y.scene !== k);
      if (inc.some((y) => y.kind === 'vote')) no('vote', H.VOTE_MSG);
      let into = op.into == null ? null : op.into;
      if (into !== null) {
        if (!T.real(into)) T.STALE();
        if (into === k) no('into', TM.into);
        T.read(into);
        if (H.afterVote(st, into)) no('dead', TM.toVote);
      } else {
        const e = exitsOf(st, k);
        if ((e.kind === 'jump' || e.kind === 'fall') && T.real(e.targets[0]) && e.targets[0] !== k) into = e.targets[0];
      }
      const after = T.fileNext(k);
      for (const y of inc) {
        const s = T.srcAt(y);
        if (into) {
          if (s.kind === 'next' && s.line == null && into === after) { T.touch(s.scene); continue; } // и так перейдёт по порядку
          T.point(s, T.name(into));
        } else if (s.kind === 'option' || s.kind === 'cond') no('into', TM.into);
        else if (s.line != null) { T.touch(s.scene); T.setLine(s.line, T.indent(s.line) + '[конец]'); }
        else T.appendLine(s.scene, '[конец]');
      }
      T.dropScene(k);
      return inc.length ? inc[0].scene : st.sceneOrder[0];
    }
    return no('op', 'Непонятная правка');
  },
};

// ---- Проверка результата (зовёт guardModel в verify.js; X – его помощники) ----
// Сцены, до которых можно дойти от начала и из которых не выйти к концу серии (те же правила, что targetsFor)
export function stuckScenes(story) {
  const real = (k) => own(story.scenes, k), g = new Map(), back = new Map(), exit = [];
  for (const k of story.sceneOrder) {
    const e = exitsOf(story, k), to = [...e.targets, ...e.cond.map((c) => c.target)].filter(real);
    g.set(k, to);
    for (const t of to) { if (!back.has(t)) back.set(t, []); back.get(t).push(k); }
    if (e.kind === 'end' || e.kind === 'none' || e.kind === 'vote') exit.push(k);
  }
  const walk = (start, next) => { const seen = new Set(start), q = [...start]; while (q.length) { const k = q.shift(); for (const t of next.get(k) || []) if (!seen.has(t)) { seen.add(t); q.push(t); } } return seen; };
  const reach = walk(story.sceneOrder.length ? [story.sceneOrder[0]] : [], g), out = walk(exit, back);
  return new Set([...reach].filter((k) => !out.has(k)));
}
// Сцены, до которых можно дойти от начала
export function reachable(story) {
  const seen = new Set(), q = story.sceneOrder.length ? [story.sceneOrder[0]] : [];
  for (const k of q) seen.add(k);
  while (q.length) { const k = q.shift(), e = exitsOf(story, k); for (const t of [...e.targets, ...e.cond.map((c) => c.target)]) if (own(story.scenes, t) && !seen.has(t)) { seen.add(t); q.push(t); } }
  return seen;
}

// Прежние сцены, из которых после правки не выйти к концу серии (а до правки было можно). Новые сцены не в счёт:
// вставленная в путь, который и так не кончается, хуже не делает
export function freshStuck(a, b) {
  const was = stuckScenes(a);
  return [...stuckScenes(b)].filter((k) => own(a.scenes, k) && !was.has(k));
}
// Ошибки разбора, которых не было (по коду и словам без цифр)
function newErrors(a, b) {
  const key = (e) => (e.code || '') + '|' + String(e.msg || '').replace(/\d+/g, '#'), left = new Map();
  for (const e of a) left.set(key(e), (left.get(key(e)) || 0) + 1);
  return b.filter((e) => { const k = key(e), n = left.get(k) || 0; if (n) { left.set(k, n - 1); return false; } return true; });
}

export function treeGuard(engine, oldParsed, newParsed, step, X) {
  const problems = [], info = step.info, a = oldParsed.story, b = newParsed.story;
  if (X.stable(X.remapLines(X.voteNodes(a), X.fwd)) !== X.stable(X.voteNodes(b))) problems.push({ code: 'vote', msg: H.VOTE_MSG });
  for (const n of b.charOrder || []) if (!own(a.characters || {}, n)) problems.push({ code: 'speaker', msg: `Новый участник «${n}» – такого героя нет в серии` });
  // прежние сцены – в прежнем порядке; добавлены и убраны только объявленные
  const removed = new Set(info.removed), added = new Set(info.added);
  const keep = a.sceneOrder.filter((k) => !removed.has(k)), now = b.sceneOrder.filter((k) => !added.has(k));
  if (X.stable(keep) !== X.stable(now) || b.sceneOrder.filter((k) => added.has(k)).length !== added.size || [...removed].some((k) => own(b.scenes, k))) {
    problems.push({ code: 'scenes', msg: 'Правка добавила или убрала не те главы' });
  } else {
    const exp = X.remapLines(a, X.fwd);
    for (const k of removed) delete exp.scenes[k];
    for (const k of info.scenes.concat(info.added)) if (own(b.scenes, k)) exp.scenes[k] = b.scenes[k];
    exp.sceneOrder = b.sceneOrder.slice();
    X.sameCast(exp, b);
    const where = X.firstDiff(exp, b);
    if (where) problems.push({ code: 'model', msg: 'Правка задела не только то, что задумано', path: where });
  }
  const bad = X.errorDiff(oldParsed.errors, newParsed.errors, X.map).added;
  if (bad.length) problems.push({ code: 'line', msg: TM.error(bad[0].msg) });
  const fresh = freshStuck(a, b);
  if (fresh.length) problems.push({ code: 'loop', msg: TM.loop(fresh.map((k) => b.scenes[k].name)) });
  return { ok: !problems.length, problems };
}

// ---- Для окна: что пропадёт и что изменится ----
// → { removed: [имена], orphans: [имена сцен, до которых больше не дойти], messages – сообщения удалённых сцен или, без них, под удалённой кнопкой }
export function treeReport(oldStory, newStory, step) {
  const was = reachable(oldStory), now = reachable(newStory), removed = step && step.removed ? step.removed : oldStory.sceneOrder.filter((k) => !own(newStory.scenes, k));
  return {
    removed: removed.map((k) => oldStory.scenes[k].name),
    orphans: [...was].filter((k) => own(newStory.scenes, k) && !now.has(k)).map((k) => newStory.scenes[k].name),
    // правка сама считает и сообщения под удалённой кнопкой (info.messages); без неё – по удалённым сценам
    messages: step && Number.isInteger(step.messages) ? step.messages : removed.reduce((n, k) => n + oldStory.scenes[k].items.filter((x) => innerNode(x).t === 'msg').length, 0),
  };
}
// обычный выбор сцены (не голосование и не его повтор) или null
function plainChoice(st, k) {
  const e = own(st.scenes, k) ? exitsOf(st, k) : null;
  return e && e.choice && !e.choice.vote && !isReplay(e.choice) ? e.choice : null;
}

// Соответствие кнопок до и после правки – по самой правке, а не по номерам строк:
// [{ from: { scene, n } | null, to: { scene, n } | null }]; кнопки, оставшиеся на своём месте своей сцены, не перечисляются.
// Сюда потом встанет закрепление кодов решений (шаг между правкой дерева и runOps)
function buttonMap(st, order) {
  const out = [];
  if (!order) return out;
  const kept = new Set();
  const at = (id) => { const i = id.lastIndexOf('#'); return { scene: id.slice(0, i), n: +id.slice(i + 1) }; };
  for (const [k, list] of order) list.forEach((id, i) => {
    const to = { scene: k, n: i + 1 };
    if (id === null) { out.push({ from: null, to }); return; }
    kept.add(id);
    if (id !== k + '#' + (i + 1)) out.push({ from: at(id), to });
  });
  for (const k of order.keys()) { const ch = plainChoice(st, k); if (ch) ch.options.forEach((_, i) => { if (!kept.has(k + '#' + (i + 1))) out.push({ from: { scene: k, n: i + 1 }, to: null }); }); }
  return out;
}
