// Проверки каждой правки перед записью (техзадание этапа 3, раздел 4.6 и 12.2 M3).
// G1 – байты: нетронутые строки на своих местах байт в байт, концы строк, BOM и перевод строки в конце как были,
//      порядок строк не меняется (новые номера строго растут), независимое сравнение не находит лишних отличий.
// G2 – смысл: разбор нового текста = разбор старого с той единственной переменой, которую разрешает правка;
//      голосования и повтор голосования не меняются никакой правкой («голосование меняет только Claude»).
// Плюс сравнение ошибок разбора (новые ошибки – только с подтверждения) и кодов решений.
// Каждая правка пункта сцены (setText, insertItem, …) объявляет, что она меняет: info.touch – старые строки файла,
// EXPECT[вид] – разбор; всё остальное обязано остаться равным. Слова, ставшие командой, – отказ словами (explain).
// Чистый модуль: без страницы и без node:*. Движок передаётся объектом engine.
import { splitDoc, joinDoc, finalNewline, rawLine } from './lines.js';
import { myersDiff, DiffTooBig } from './diff.js';
import { applyOp, VOTE_MSG, AFTER_VOTE } from './patch.js';
import { SUB_RE } from './markup.js';
import { sameNode, innerNode } from './kinds.js';
import { treeGuard } from './treeops.js';
import { peopleGuard } from './peopleops.js';
import { chatGuard } from './chatops.js';

export { VOTE_MSG };
export const MAX_OPS = 200; // правок за один раз

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

// JSON с ключами по алфавиту: одинаковые данные – одинаковая строка
export function stable(x) {
  if (x === null || typeof x !== 'object') return x === undefined || typeof x === 'function' ? 'null' : JSON.stringify(x);
  if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']';
  const keys = Object.keys(x).filter((k) => x[k] !== undefined && typeof x[k] !== 'function').sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}';
}

const LINE_KEYS = ['line', 'voteLine', 'headerLine'];
// Копия с новыми номерами строк: каждое поле из LINE_KEYS > 0 проходит через fwd (номер с 1 → номер с 1 или null)
export function remapLines(x, fwd) {
  if (Array.isArray(x)) return x.map((v) => remapLines(v, fwd));
  if (x && typeof x === 'object') {
    const o = Object.create(null);
    for (const k of Object.keys(x)) {
      const v = x[k];
      // номера строк – точный список полей движка (C15: voteLine у кнопок повтора голосования); новое поле строки
      // в движке – допишите сюда (иначе правка строк выше него даст отказ, а не испорченный файл)
      o[k] = LINE_KEYS.includes(k) && typeof v === 'number' && v > 0 ? fwd(v) : remapLines(v, fwd);
    }
    return o;
  }
  return x;
}

// Где первое отличие (путь вида scenes.огни.items.3.text) – для понятного сообщения
export function firstDiff(a, b, path = '') {
  if (stable(a) === stable(b)) return null;
  const objA = a && typeof a === 'object', objB = b && typeof b === 'object';
  if (!objA || !objB || Array.isArray(a) !== Array.isArray(b)) return path || '(всё)';
  const keys = [...new Set(Object.keys(a).concat(Object.keys(b)))].sort();
  for (const k of keys) {
    const r = firstDiff(a[k], b[k], path ? path + '.' + k : k);
    if (r) return r;
  }
  return path || '(всё)';
}

const fwdOf = (map) => (ln) => {
  const j = map[ln - 1];
  return j === null || j === undefined ? null : j + 1;
};
// Карта строк вместе с перенесёнными (в map у них null)
const fullMap = (map, moves) => (moves && moves.size ? map.map((j, i) => (moves.has(i) ? moves.get(i) : j)) : map);

// ---- G1: байты ----
export function guardBytes(oldDoc, newDoc, step) {
  const problems = [];
  const bad = (msg) => problems.push(msg);
  const { map, changedOld, changedNew } = step;
  if (oldDoc.bom !== newDoc.bom) bad('BOM изменился');
  if (finalNewline(oldDoc) !== finalNewline(newDoc)) bad('изменился перевод строки в конце файла');
  const text = joinDoc(newDoc);
  if (joinDoc(splitDoc(text)) !== text) bad('текст не собирается обратно');
  const again = splitDoc(text);
  if (again.lines.length !== newDoc.lines.length || again.lines.some((l, j) => rawLine(l) !== rawLine(newDoc.lines[j]))) {
    bad('строки нового текста делятся не так, как задумано (перевод строки внутри строки)');
  }
  if (map.length !== oldDoc.lines.length) bad('карта строк не той длины');
  let prev = -1;
  const images = new Set();
  for (let i = 0; i < map.length; i++) {
    const j = map[i];
    if (j === null) { if (!changedOld.has(i)) bad(`строка ${i + 1} пропала, но не помечена`); continue; }
    if (!Number.isInteger(j) || j < 0 || j >= newDoc.lines.length) { bad(`строка ${i + 1} уехала за конец файла`); continue; }
    if (j <= prev) bad(`порядок строк изменился у строки ${i + 1}`);
    prev = j;
    if (!changedOld.has(i)) {
      images.add(j);
      if (rawLine(oldDoc.lines[i]) !== rawLine(newDoc.lines[j])) bad(`нетронутая строка ${i + 1} изменилась`);
      if (changedNew.has(j)) bad(`строка ${i + 1} и нетронута, и изменена`);
    }
  }
  for (let j = 0; j < newDoc.lines.length; j++) {
    if (!images.has(j) && !changedNew.has(j)) bad(`новая строка ${j + 1} не объяснена правкой`);
  }
  // перенесённые строки: те же слова на новом месте
  const moves = step.moves || new Map(), landed = new Set(moves.values());
  for (const [i, j] of moves) {
    if (map[i] !== null || !changedOld.has(i) || !changedNew.has(j)) bad(`перенос строки ${i + 1} не объявлен`);
    if (!step.edited && oldDoc.lines[i].text !== newDoc.lines[j].text) bad(`строка ${i + 1} при переносе изменилась`);
  }
  if (landed.size !== moves.size) bad('две строки перенесены на одно место');
  // независимая проверка: сравнение строк целиком (текст + конец строки) не находит лишних отличий. У правок пунктов и
  // цепочек (loose) – только их число: у переноса сравнение может назвать «переехавшими» соседние строки
  const loose = !!(step.loose || (step.info && step.info.touch));
  const ed = myersDiff(oldDoc.lines.map(rawLine), newDoc.lines.map(rawLine));
  const delRaw = new Set([...changedOld].map((i) => rawLine(oldDoc.lines[i])));
  const insRaw = new Set([...changedNew].map((j) => rawLine(newDoc.lines[j])));
  let nd = 0, ni = 0;
  for (const e of ed) {
    if (e.t === '-') {
      nd++;
      if (!loose && !changedOld.has(e.i) && !delRaw.has(rawLine(oldDoc.lines[e.i]))) bad(`сравнение нашло лишнее отличие в старой строке ${e.i + 1}`);
    } else if (e.t === '+') {
      ni++;
      if (!loose && !changedNew.has(e.j) && !insRaw.has(rawLine(newDoc.lines[e.j]))) bad(`сравнение нашло лишнее отличие в новой строке ${e.j + 1}`);
    }
  }
  if (nd > changedOld.size || ni > changedNew.size) bad('сравнение нашло больше отличий, чем объявила правка');
  return { ok: !problems.length, problems, diff: { deleted: nd, inserted: ni } };
}

// ---- G2: смысл ----

// Голосования истории: команды [голосование …], кнопки голосования и кнопки повтора голосования
export function voteNodes(story) {
  const out = [];
  for (const key of story.sceneOrder || []) {
    if (!own(story.scenes, key)) continue;
    for (const n0 of story.scenes[key].items) {
      let n = n0;
      while (n && n.t === 'cond') n = n.node;
      if (n && n.t === 'vote') out.push({ scene: key, node: n0 });
      if (n0.t === 'choice' && (n0.vote || n0.options.some((o) => o.vote))) out.push({ scene: key, node: n0 });
    }
  }
  return out;
}

// Строки голосования (номера с 0): [голосование …], кнопки голосования и повтора с их уточнениями под ними,
// «голосование:», а также [итог …] и [потому что …]. Их правка не разрешена даже пробелом (ревью E1, QA c)
const VOTE_TEXT_RE = /^(?:\[\s*(?:голосование|итог|потому\s+что)(?:\s|\]|$)|голосование\s*:)/i;
export function voteLines(doc, story) {
  const out = new Set();
  const lines = doc.lines;
  const add = (ln) => { if (Number.isInteger(ln) && ln >= 1 && ln <= lines.length) out.add(ln - 1); };
  for (const v of voteNodes(story)) {
    let n = v.node;
    add(n.line);
    while (n && n.t === 'cond') { n = n.node; add(n && n.line); }
    if (!n || n.t !== 'choice') continue;
    for (const o of n.options || []) {
      if (!Number.isInteger(o.line)) continue;
      add(o.line);
      for (let j = o.line; j < lines.length && SUB_RE.test(lines[j].text.trim()); j++) out.add(j);
    }
  }
  lines.forEach((l, i) => { if (VOTE_TEXT_RE.test(l.text.trim())) out.add(i); });
  return out;
}

// Чем может отличаться новый разбор от старого после этой правки: ожидаемая история.
// Таблица: вид правки → что поменять в старом разборе; вида нет – не меняется ничего
const EXPECT = {
  retarget(exp, info, newStory, engine) {
    const sc = exp.scenes[info.scene];
    const node = sc && sc.items[info.item];
    if (!node) return;
    if (info.opt !== undefined) {
      node.options[info.opt].target = info.to;
      if (node.ids) {
        let k = 0;
        for (let x = 0; x < info.item; x++) if (sc.items[x].t === 'choice') k++;
        node.ids = engine.decisionIds(info.scene, k, node);
      }
    } else node.target = info.to;
  },
  sceneText(exp, info, newStory) {
    // сама сцена может измениться как угодно (кроме голосований – их сверяет voteNodes); всё остальное – нет
    if (own(exp.scenes, info.scene) && own(newStory.scenes, info.scene)) exp.scenes[info.scene].items = newStory.scenes[info.scene].items;
  },
  setText(exp, info) {
    const n = wordsOwner(exp, info);
    if (!n) return;
    if (info.label) { n.label = info.text; if (!n.msgs) n.text = info.text; return; } // нет «текст:» – Ира отправляет надпись
    n.text = info.text;
    if (info.opt !== undefined && info.msg === 0) exp.scenes[info.scene].items[info.item].options[info.opt].text = info.text;
  },
  // новый узел сверяет explain: он ровно такой, как просили
  insertItem(exp, info, newStory) { exp.scenes[info.scene].items.splice(info.item, 0, itemAt(newStory, info)); sameCast(exp, newStory); },
  setItem(exp, info, newStory) { exp.scenes[info.scene].items[info.item] = itemAt(newStory, info); sameCast(exp, newStory); },
  removeItem(exp, info, newStory) { exp.scenes[info.scene].items.splice(info.item, 1); sameCast(exp, newStory); },
  // новое имя сцены: ключ, имя, все стрелки и кнопки в неё; номера решений (ids) движок выводит из имён – из нового разбора
  renameScene(exp, info, newStory) {
    const from = info.scene, to = info.to, scenes = Object.create(null);
    for (const k of exp.sceneOrder) scenes[k === from ? to : k] = exp.scenes[k];
    exp.scenes = scenes;
    exp.sceneOrder = exp.sceneOrder.map((k) => (k === from ? to : k));
    exp.scenes[to].name = info.name;
    if (own(exp.scenes[to], 'key')) exp.scenes[to].key = to;
    for (const k of exp.sceneOrder) {
      exp.scenes[k].items.forEach((n, i) => {
        if (n.t === 'jump' && n.target === from) n.target = to;
        if (n.t === 'choice') {
          for (const o of n.options) if (o.target === from) o.target = to;
          const now = own(newStory.scenes, k) ? newStory.scenes[k].items[i] : null;
          if (now && now.t === 'choice') n.ids = now.ids;
        }
      });
    }
  },
  // K5, карточка варианта: меняется только этот вариант (и коды решений выбора), объявленные флаги дописываются в конец,
  // сообщение только после кнопки – новый пункт в начале сцены, куда она ведёт; условие перехода – сам переход
  option(exp, info, newStory) {
    if (info.flags) { exp.flagList = newStory.flagList; return; } // строка «Флаги:» – только объявления
    // первый замок завёл доверие: в шапке – только это число
    if (info.scale) { exp.vars = exp.vars || {}; if (newStory.vars && own(newStory.vars, info.scale)) exp.vars[info.scale] = newStory.vars[info.scale]; else delete exp.vars[info.scale]; }
    if (info.head) return;
    if (info.replace) { exp.scenes[info.scene].items[info.item] = itemAt(newStory, info); return; }
    const n = exp.scenes[info.scene].items[info.item], now = itemAt(newStory, info);
    if (!n || n.t !== 'choice' || !now || now.t !== 'choice') return;
    n.options[info.opt] = now.options[info.opt];
    n.ids = now.ids;
    if (info.flagsAdded && info.flagsAdded.length) exp.flagList = (exp.flagList || []).concat(info.flagsAdded);
    if (info.branch) exp.scenes[info.branch.scene].items.splice(info.branch.item, 0, itemAt(newStory, info.branch));
  },
  moveItem(exp, info, newStory) {
    const from = exp.scenes[info.scene].items, to = exp.scenes[info.to.scene].items, [n] = from.splice(info.item, 1);
    to.splice(info.to.after + 1 - (from === to && info.to.after >= info.item ? 1 : 0), 0, n);
    sameCast(exp, newStory);
  },
};
const itemAt = (story, info) => (own(story.scenes, info.scene) ? story.scenes[info.scene].items[info.item] : undefined);
// Узел, чьи слова меняет setText: сообщение под «если …», кнопка или её сообщение
function wordsOwner(story, info) {
  const n = itemAt(story, info);
  if (!n || info.opt === undefined) return innerNode(n);
  const o = n.t === 'choice' ? n.options[info.opt] : null;
  return !o || info.label ? o : (o.msgs || [])[info.msg];
}
// Герои, которых нет в «Персонажи:», появляются от своих сообщений: ушла последняя строка такого героя – ушёл и он,
// другой порядок строк – другой порядок и цвет таких героев. Объявленные герои не меняются
function sameCast(exp, story) {
  const free = (n) => own(exp.characters, n) && !exp.characters[n].declared && n !== exp.me;
  const now = new Set(story.charOrder);
  if (story.charOrder.some((n) => !own(exp.characters, n)) || exp.charOrder.some((n) => !now.has(n) && !free(n))) return;
  if (stable(exp.charOrder.filter((n) => !free(n))) !== stable(story.charOrder.filter((n) => !free(n)))) return;
  if (stable(exp.charOrder) === stable(story.charOrder)) return;
  for (const n of exp.charOrder) {
    if (!now.has(n)) delete exp.characters[n];
    else if (free(n)) exp.characters[n].color = story.characters[n].color;
  }
  exp.charOrder = story.charOrder.slice();
  exp.others = exp.charOrder.filter((n) => n !== exp.me);
}
function expectedStory(engine, oldStory, newStory, info, fwd) {
  const exp = remapLines(oldStory, fwd);
  if (own(EXPECT, info.kind)) EXPECT[info.kind](exp, info, newStory, engine);
  return exp;
}

// Правка слов или пункта записалась не так, как просили: '' или { code, msg } словами (до общих проверок)
function explain(oldParsed, newParsed, step) {
  const { info } = step, st = newParsed.story;
  if (!['setText', 'insertItem', 'setItem'].includes(info.kind)) return null;
  const no = (code, msg) => ({ code, msg });
  const n = info.kind === 'setText' ? wordsOwner(st, info) : itemAt(st, info);
  const was = info.kind === 'setText' ? wordsOwner(oldParsed.story, info) : null;
  const words = info.kind === 'setText' ? info.text : String((innerNode(info.node) || {}).text || '');
  const ok = n && (was ? (info.label ? n.label === info.text && n.desc === was.desc && n.target === was.target : n.text === info.text && n.kind === was.kind) : sameNode(info.node, n));
  const bad = errorDiff(oldParsed.errors, newParsed.errors, fullMap(step.map, step.moves)).added[0];
  if (!ok) {
    if (bad && info.kind !== 'setText') return no('line', bad.msg); // движок сам сказал, что не так (нет такого числа…)
    if (info.label) return no('syntax', words.includes('->') ? 'В надписи кнопки нельзя писать «->»: так в файле обозначен переход' : 'Скобки в конце надписи программа прочитает как мелкую подпись – поставьте скобки в середину или уберите');
    if (info.opt !== undefined && words === '-') return no('syntax', 'Одна черточка в файле значит «ничего не отправляет» – напишите по-другому');
    if (/^\[/.test(words)) return no('syntax', `Слова «${words.split('\n')[0].slice(0, 40)}» программа прочитает как команду – уберите квадратную скобку в начале`);
    return no('syntax', 'Такие слова программа прочитает не так, как написано, – напишите по-другому');
  }
  // новая строка с ошибкой (нет такого числа, флага, героя) не записывается
  return bad ? no('line', bad.msg) : null;
}

export function guardModel(engine, oldParsed, newParsed, step) {
  const problems = [];
  const fwd = fwdOf(fullMap(step.map, step.moves));
  // правки дерева мышью (K6) меняют сцены целиком: своя проверка в treeops.js
  if (step.info && step.info.kind === 'tree') return treeGuard(engine, oldParsed, newParsed, step, { fwd, map: fullMap(step.map, step.moves), stable, remapLines, voteNodes, firstDiff, sameCast, errorDiff });
  // герои серии (R6): своя проверка в peopleops.js
  if (step.info && step.info.kind === 'people') return peopleGuard(engine, oldParsed, newParsed, step, { fwd, map: fullMap(step.map, step.moves), remapLines, firstDiff, errorDiff });
  // название и картинка чата: своя проверка в chatops.js
  if (step.info && step.info.kind === 'chat') return chatGuard(oldParsed, newParsed, step, { fwd, map: fullMap(step.map, step.moves), remapLines, firstDiff, errorDiff });
  const oldStory = oldParsed.story, newStory = newParsed.story;
  const vOld = stable(remapLines(voteNodes(oldStory), fwd));
  const vNew = stable(voteNodes(newStory));
  if (vOld !== vNew) problems.push({ code: 'vote', msg: VOTE_MSG });
  // новый участник переписки – почти всегда опечатка в имени героя
  const oldChars = oldStory.characters || {};
  for (const n of newStory.charOrder || []) {
    if (!own(oldChars, n)) problems.push({ code: 'speaker', msg: `Новый участник «${n}» – такого героя нет в серии (опечатка в имени?)` });
  }
  const order = step.info && step.info.kind === 'renameScene' ? oldStory.sceneOrder.map((k) => (k === step.info.scene ? step.info.to : k)) : oldStory.sceneOrder;
  if (stable(order) !== stable(newStory.sceneOrder)) {
    problems.push({ code: 'scenes', msg: 'Правка добавила или убрала главу – так можно только в VS Code' });
  }
  const exp = expectedStory(engine, oldStory, newStory, step.info, fwd);
  const where = firstDiff(exp, newStory);
  if (where) problems.push({ code: 'model', msg: 'Правка задела не только то, что задумано', path: where });
  return { ok: !problems.length, problems };
}

// ---- Ошибки разбора и коды решений ----
const normMsg = (m) => String(m || '').replace(/\d+/g, '#');

// Новые и исчезнувшие ошибки: сначала совпадение по коду, новой строке и тексту без цифр, потом – по коду и тексту
export function errorDiff(oldErrors, newErrors, map) {
  const fwd = fwdOf(map);
  const left = oldErrors.map((e) => ({ e, line: e.line > 0 ? fwd(e.line) : e.line, used: false }));
  const added = [];
  const rest = [];
  for (const n of newErrors) {
    const hit = left.find((o) => !o.used && o.e.code === n.code && o.line === n.line && normMsg(o.e.msg) === normMsg(n.msg));
    if (hit) hit.used = true; else rest.push(n);
  }
  for (const n of rest) {
    const hit = left.find((o) => !o.used && o.e.code === n.code && normMsg(o.e.msg) === normMsg(n.msg));
    if (hit) hit.used = true; else added.push(n);
  }
  return { added, removed: left.filter((o) => !o.used).map((o) => o.e) };
}

const allIds = (story) => {
  const out = [];
  for (const key of story.sceneOrder || []) {
    if (!own(story.scenes, key)) continue;
    for (const n of story.scenes[key].items) if (n.t === 'choice' && n.ids) out.push(...n.ids);
  }
  return out;
};

export function idDiff(oldStory, newStory) {
  const a = new Set(allIds(oldStory)), b = new Set(allIds(newStory));
  return { removed: [...a].filter((x) => !b.has(x)), added: [...b].filter((x) => !a.has(x)) };
}

// ---- Всё вместе: правки по очереди, каждая – с G1 и G2, потом G1 на весь путь ----
// Ответ: { ok, code?, msg?, index? (какая правка не прошла), text, doc, map, changedOld[], changedNew[], deleted[] (строк
// больше нет нигде; перенесённые сюда не входят), comments[] (убранные комментарии), travel[] (переехавшие с пунктом), errors: { added, removed }, ids, guards }
// Сцены после голосования, где есть что-то кроме «[эффект …]» или нет «[конец -]» (проверка результата любой правки)
export function badAfterVote(story) {
  const bad = new Set();
  for (const k of story.sceneOrder) {
    const led = story.sceneOrder.some((q) => story.scenes[q].items.some((n) => n.t === 'choice' && n.vote && n.options.some((x) => x.target === k)));
    if (!led) continue;
    const items = story.scenes[k].items;
    if (items.some((n) => n.t !== 'effect' && n.t !== 'end') || !items.some((n) => n.t === 'end' && n.title === '-')) bad.add(k);
  }
  return bad;
}

export function runOps(engine, text, ops) {
  if (!Array.isArray(ops) || !ops.length || ops.length > MAX_OPS) return { ok: false, code: 'op', msg: 'Нет правок или их слишком много' };
  const doc0 = splitDoc(text);
  const p0 = engine.parseStory2(text);
  let doc = doc0, parsed = p0;
  const cur = doc0.lines.map((_, i) => i);
  const touched = doc0.lines.map(() => false);
  let src = cur.slice();   // откуда строка: индекс в исходном файле или null (новая)
  const comments = [];     // убранные вместе с пунктом комментарии
  const travel = [];       // комментарии, которые переехали вместе с пунктом
  const guards = [];
  // сцены после голосования: was – нарушено ещё до правок (не мешает), broke – нарушила правка (номер правки)
  const was = badAfterVote(p0.story), broke = new Map();
  for (let index = 0; index < ops.length; index++) {
    const op = ops[index];
    let step, g1;
    try {
      step = applyOp(engine, doc, parsed, op);
      if (!step.ok) return { ok: false, index, code: step.code, msg: step.msg };
      g1 = guardBytes(doc, step.doc, step);
    } catch (e) {
      if (e instanceof DiffTooBig) return { ok: false, index, code: 'big', msg: e.message };
      throw e;
    }
    // правка пункта меняет только объявленные строки (и конец последней строки файла без перевода строки)
    if (step.info.touch) {
      const mine = (i) => step.info.touch.some(([a, b]) => i >= a && i < b) || (step.map[i] !== null && step.doc.lines[step.map[i]].text === doc.lines[i].text);
      for (const i of step.changedOld) if (!mine(i)) { g1.ok = false; g1.problems.push(`правка тронула строку ${i + 1}, которой не касается`); }
    }
    // строки голосования остаются байт в байт
    for (const i of voteLines(doc, parsed.story)) {
      if (step.changedOld.has(i) || step.map[i] === null || step.map[i] === undefined) return { ok: false, index, code: 'vote', msg: VOTE_MSG };
    }
    const next = engine.parseStory2(joinDoc(step.doc));
    // после голосования сообщений не бывает – смотрим на результат (ниже), здесь только запоминаем, какая правка нарушила
    const bad = badAfterVote(next.story);
    for (const k of bad) if (!was.has(k) && !broke.has(k)) broke.set(k, index);
    for (const k of [...broke.keys()]) if (!bad.has(k)) broke.delete(k);
    const why = g1.ok ? explain(parsed, next, step) : null;
    if (why) return { ok: false, index, code: why.code, msg: why.msg };
    const g2 = guardModel(engine, parsed, next, step);
    guards.push({ g1, g2 });
    if (!g1.ok) return { ok: false, index, code: 'g1', msg: 'Редактор не смог записать правку аккуратно', problems: g1.problems, guards };
    if (!g2.ok) {
      const v = g2.problems.find((p) => p.code === 'vote') || g2.problems.find((p) => p.code === 'speaker');
      return { ok: false, index, code: v ? v.code : 'g2', msg: (v || g2.problems[0]).msg, problems: g2.problems, guards };
    }
    for (let i = 0; i < cur.length; i++) {
      if (cur[i] === null) continue;
      if (step.changedOld.has(cur[i])) touched[i] = true;
      cur[i] = step.map[cur[i]];
    }
    const from = step.doc.lines.map(() => null);
    fullMap(step.map, step.moves).forEach((j, i) => { if (j !== null) from[j] = src[i]; });
    src = from;
    if (step.info.comments) comments.push(...step.info.comments);
    if (step.info.travel) travel.push(...step.info.travel);
    doc = step.doc; parsed = next;
  }
  // для всех видов правок, и текстом сцены тоже
  if (broke.size) return { ok: false, index: Math.min(...broke.values()), code: 'dead', msg: AFTER_VOTE };
  const changedOld = new Set();
  const images = new Set();
  cur.forEach((j, i) => { if (j === null || touched[i]) changedOld.add(i); else images.add(j); });
  const changedNew = new Set();
  for (let j = 0; j < doc.lines.length; j++) if (!images.has(j)) changedNew.add(j);
  // перенесённые строки всей цепочки; deleted – строки исходного файла, которых больше нет нигде
  const moves = new Map(), alive = new Set();
  src.forEach((i, j) => { if (i === null) return; alive.add(i); if (cur[i] === null) moves.set(i, j); });
  const deleted = cur.map((_, i) => i).filter((i) => !alive.has(i));
  const total = { map: cur, changedOld, changedNew, moves, edited: true, loose: ops.length > 1 || ops[0].op !== 'sceneText' };
  let g1;
  try { g1 = guardBytes(doc0, doc, total); } catch (e) {
    if (e instanceof DiffTooBig) return { ok: false, code: 'big', msg: e.message };
    throw e;
  }
  if (!g1.ok) return { ok: false, code: 'g1', msg: 'Редактор не смог записать правку аккуратно', problems: g1.problems, guards };
  // заметки «// …» – по всем правкам вместе (по словам и числу): переехала в другую сцену – не потеря
  const notes = (d) => { const m = new Map(); for (const l of d.lines) { const t = l.text.trim(); if (t.startsWith('//')) m.set(t, (m.get(t) || 0) + 1); } return m; };
  const had = notes(doc0), now = notes(doc), lost = [];
  for (const c of comments) { const t = c.trim(), left = (had.get(t) || 0) - (now.get(t) || 0); if (left > 0) { lost.push(c); had.set(t, had.get(t) - 1); } }
  comments.splice(0, comments.length, ...lost);
  return {
    ok: true, text: joinDoc(doc), doc, map: cur,
    changedOld: [...changedOld].sort((a, b) => a - b), changedNew: [...changedNew].sort((a, b) => a - b),
    deleted, comments, travel,
    errors: errorDiff(p0.errors, parsed.errors, fullMap(cur, moves)), ids: idDiff(p0.story, parsed.story),
    parsed, guards: guards.concat([{ g1 }]),
  };
}
