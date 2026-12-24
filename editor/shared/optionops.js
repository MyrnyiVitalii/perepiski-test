// K5: карточка варианта выбора (макеты 03A, 03B) и условия «если» простыми словами. Одна правка
// { op: 'option', act, at: { scene, item, opt }, expect, … } = один «Шаг назад». expect – строки варианта («? …» и строки
// под ним) через \n; у act 'cond' – текст пункта (sceneItems) или строка перехода.
// Действия (act):
//   label { text } – надпись кнопки; desc { text } – пояснение мелко ('' – убрать);
//   send { mode: 'label' | 'none' | 'own', msgs: [слова] } – что Ира отправит в чат;
//   effects { effects: [{ op: 'add' | 'set', var, who?, value } | { op: 'kill', who }] } – строка «меняет:»;
//   memory { flags: [имена], remember: имя | '' } – «запомнить:» и «запомнится:»; новые имена – в «Флаги:» шапки;
//   sound { sounds: [имена] } – «звук:» при нажатии;
//   lock { need: условие | null } – замок «нужно:»: кнопка открывается не всем; null – снять вместе со словами. Доверия в
//     серии ещё нет – та же правка заводит его строкой «Переменные:» (scales.js);
//   why { text } – «замок:», слова на закрытой кнопке ('' – их скажет приложение);
//   scale { name, drop?, at?: { line }, lines? } – только строка числа в шапке (шаг назад за сохранение: scaleOps);
//   branch { who, text } – сообщение только после этой кнопки: «если <флаг кнопки>: Кто: слова» в начале сцены,
//     куда ведёт кнопка; флага у кнопки нет – он заводится из слов надписи;
//   cond { at: { scene, item }, cond | null } – условие «если …» у сообщения (через setItem) или у перехода;
//   flags { at: { line }, expect, text } – строка «Флаги:» шапки целиком (шаг назад за сохранение: flagLineOps).
// Куда ведёт кнопка, новые и удалённые кнопки – правки дерева (editor/shared/treeops.js, K6), здесь их нет.
// Голосование и его повтор не меняются вовсе (VOTE_MSG); вышедшая серия – только слова (WORD_ACTS, проверка в save.mjs).
// После правки: разбор без новых ошибок и вариант ровно такой, как просили, – иначе отказ словами.
// Чистый модуль: без страницы и без node:*. Помощники patch.js приходят через optionOps(H).
import { joinDoc, splitDoc } from './lines.js';
import { SUB_RE, sceneSpans } from './markup.js';
import { condText, effectText, toLine, innerNode, KindError } from './kinds.js';
import { scaleInsert, scaleDiff } from './scales.js';

export const OPTION_ACTS = ['label', 'desc', 'send', 'effects', 'memory', 'sound', 'branch', 'cond', 'flags', 'lock', 'why', 'scale'];
// в вышедшей серии после «Разблокировать» – только слова
export const WORD_ACTS = ['label', 'desc', 'send', 'why'];
// Постоянные коды решений (движок, aab24b1): когда правка меняет код решения кнопки, прежний закрепляется строкой
// «код: …». Пока выключено – движок ещё не принимает такие коды
export const PIN_CODES = false;

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isIdx = (x) => Number.isInteger(x) && x >= 0 && x < 100000;
// новое имя: с буквы, дальше буквы, цифры и «_»; имена, что уже есть в серии, – как есть (OLD_NAME_RE, бывают «-» и «.»)
const NAME_RE = /^\p{L}[\p{L}\p{N}_]{0,39}$/u;
const OLD_NAME_RE = /^[\p{L}\p{N}_.-]{1,40}$/u;
export const MAX_VALUE = 1000; // числа в «меняет:» и в условиях
const SOUND_RE = /^[\p{L}\p{N}-]{1,40}$/u;
const MAX_WORDS = 2000;

// Отказы словами
export const OM = {
  op: 'Непонятная правка варианта',
  noOpt: 'Такой кнопки нет',
  format: 'Кнопки старого формата меняют только в файле серии',
  trust: 'У этой кнопки строка «доверие:» старого вида – её меняют в файле серии',
  media: 'В этом ответе есть фото или видео – такой ответ пока меняют в файле серии',
  empty: 'Напишите слова',
  arrow: 'В словах нельзя писать «->»: так в файле обозначен переход',
  bracket: 'Скобки в конце надписи станут мелкой подписью – для неё есть отдельное поле',
  dash: 'Одна черточка в файле значит «ничего не отправляет» – напишите по-другому',
  cmd: 'Слова не могут начинаться с квадратной скобки: так в файле пишутся команды',
  descBr: 'В пояснении нельзя писать скобки',
  name: (x) => `«${x}» – так назвать нельзя: одно слово, с буквы, дальше буквы, цифры и «_»`,
  twice: (x) => `«${x}» уже есть у этой кнопки`,
  noFlags: 'В начале серии нет списка того, что история запоминает, – его добавляют в файле серии',
  sound: (x) => `Звука «${x}» нет – выберите из списка`,
  who: (x) => `Нет героя «${x}»`,
  me: 'Тот, кто держит телефон, пишет только кнопками',
  afterVote: 'После голосования сообщений не бывает – серия на нём заканчивается',
  noCond: 'Условие у этой строки не меняется',
  value: 'Число должно быть целым, от −1000 до 1000',
  lockCall: 'Под звонком замков не бывает: трубку можно и взять, и сбросить',
  lockOff: 'Замка на этой кнопке нет',
  lockNo: 'Открывать замок некому: добавьте героя, которого главный герой знает',
  error: (msg) => `После правки в серии появится ошибка: ${msg}`,
  syntax: 'Такую правку программа прочитает не так, как задумано, – напишите по-другому',
};

let H = null; // помощники patch.js
// Подключение к patch.js: { option: функция правки }
export function optionOps(h) {
  H = h;
  return { option: (engine, doc, parsed, op) => applyOption(engine, doc, parsed, op) };
}
// R14: та же правка варианта для дерева («+» под кнопкой → сообщение только в этой ветке, editor/shared/treeops.js)
export const applyOptionOp = (engine, doc, parsed, op) => (H ? applyOption(engine, doc, parsed, op) : { ok: false, code: 'op', msg: 'Ядро правок не загружено' });

// ---- Строки варианта в файле ----
// Вариант: строка «? …» и строки под ней (текст:, меняет: …), пустые строки и заметки между ними тоже
export function optionBlock(doc, opt) {
  const first = opt.line - 1;
  let last = first;
  for (let j = first + 1; j < doc.lines.length; j++) {
    const t = doc.lines[j].text.trim();
    if (SUB_RE.test(t)) { last = j; continue; }
    if (t === '' || t.startsWith('//')) continue;
    break;
  }
  return { first, end: last + 1 };
}
const blockText = (doc, b) => doc.lines.slice(b.first, b.end).map((l) => l.text).join('\n');
const keyOf = (t) => { const m = t.trim().match(SUB_RE); return m ? m[1].toLowerCase() : ''; };
const subsOf = (doc, b, key) => { const out = []; for (let j = b.first + 1; j < b.end; j++) if (keyOf(doc.lines[j].text) === key) out.push(j); return out; };
const indentOf = (doc, b) => { for (let j = b.first + 1; j < b.end; j++) if (keyOf(doc.lines[j].text)) return doc.lines[j].text.match(/^\s*/)[0]; return '  '; };
// куда вставить новую строку под кнопкой: после последней строки варианта, кроме «голосование:» и «код:» (они – последние)
const insertAt = (doc, b) => { let at = b.first; for (let j = b.first + 1; j < b.end; j++) { const k = keyOf(doc.lines[j].text); if (k && k !== 'голосование' && k !== 'код') at = j; } return at; };

// Вариант правки: { st, key, choice, opt, o, b } или отказ
function openOption(engine, doc, parsed, op) {
  const at = op.at;
  if (!isObj(at) || typeof at.scene !== 'string' || !isIdx(at.item) || !isIdx(at.opt)) return H.refuse('op', OM.noOpt);
  const st = parsed.story, key = engine.sceneKey(at.scene);
  if (!own(st.scenes, key)) return H.refuse('scene', 'Такой главы в файле нет');
  const choice = st.scenes[key].items[at.item];
  if (!choice || choice.t !== 'choice' || !choice.options[at.opt]) return H.refuse('expect', H.STALE);
  if (H.isVoteChoice(choice) || choice.vote || choice.options.some((x) => x.vote)) return H.refuse('vote', H.VOTE_MSG);
  if (st.format !== 2) return H.refuse('format', OM.format);
  const o = choice.options[at.opt], b = optionBlock(doc, o);
  if (typeof op.expect !== 'string' || op.expect !== blockText(doc, b)) return H.refuse('expect', H.STALE);
  for (let j = b.first; j < b.end; j++) if (doc.lines[j].text.indexOf('\r') >= 0) return H.refuse('cr', 'В строке есть одиночный знак конца строки – исправьте в VS Code');
  if (subsOf(doc, b, 'доверие').length) return H.refuse('trust', OM.trust);
  return { ok: true, st, key, choice, opt: at.opt, o, b, item: at.item };
}

// Слова для строки файла: одна строка, не пусто, без «->», не команда
function words(s, { dash = false } = {}) {
  if (typeof s !== 'string') return { error: OM.empty };
  const t = s.replace(/\s+/g, ' ').trim();
  if (!t) return { error: OM.empty };
  if (t.length > MAX_WORDS) return { error: 'Слишком длинно' };
  if (t.includes('->')) return { error: OM.arrow };
  if (t.startsWith('[')) return { error: OM.cmd };
  if (!dash && t === '-') return { error: OM.dash };
  return { text: t };
}

// Правка строк: { repl: Map, del: Set, ins: Map } – как build() в patch.js
const edits = () => ({ repl: new Map(), del: new Set(), ins: new Map() });
const insAfter = (e, j, text) => { if (!e.ins.has(j)) e.ins.set(j, []); e.ins.get(j).push({ text }); };
// одна строка «ключ: …» под кнопкой: заменить первую, убрать лишние, нет – вставить; value '' – убрать все
function putSub(doc, b, e, key, value) {
  const list = subsOf(doc, b, key), ind = indentOf(doc, b);
  if (!value) { for (const j of list) e.del.add(j); return; }
  const line = ind + key + ': ' + value;
  if (list.length) { e.repl.set(list[0], line); for (const j of list.slice(1)) e.del.add(j); } else insAfter(e, insertAt(doc, b), line);
}

// Флаги, которых нет в «Флаги:», – дописать в последнюю строку «Флаги:» шапки (до первой сцены)
function declareFlags(engine, doc, st, e, names) {
  const fresh = names.filter((x) => !(st.flagList || []).includes(x));
  if (!fresh.length) return { ok: true, added: [] };
  const sp = sceneSpans(doc, engine.sceneKey);
  const top = sp.length ? sp[0].start : doc.lines.length;
  let at = -1;
  for (let j = 0; j < top; j++) if (/^\s*флаги\s*:/i.test(doc.lines[j].text)) at = j;
  if (at < 0) {
    // строки «Флаги:» нет (новая история, R14): та же правка добавляет её в шапку – перед «До серии:», иначе в конец шапки
    let before = -1, last = -1;
    const head = sp.length ? sp[0].header : doc.lines.length; // до строки «== … ==» первой сцены
    for (let j = 0; j < head; j++) { const x = doc.lines[j].text; if (before < 0 && /^\s*до серии\s*:/i.test(x)) before = j; if (x.trim()) last = j; }
    if (before <= 0 && last < 0) return H.refuse('flags', OM.noFlags);
    if (before > 0) insAfter(e, before - 1, 'Флаги: ' + fresh.join(', '));
    else { insAfter(e, last, ''); insAfter(e, last, 'Флаги: ' + fresh.join(', ')); } // before = 0 сюда не доходит: первая строка – название
    return { ok: true, added: fresh };
  }
  const t = doc.lines[at].text.replace(/\s+$/, ''), tail = doc.lines[at].text.slice(t.length);
  e.repl.set(at, (/:\s*$/.test(t) ? t + ' ' : t + ', ') + fresh.join(', ') + tail);
  return { ok: true, added: fresh };
}

// Имя флага из слов надписи: «Сказать закрыть дверь» → «закрыть_дверь»; занято – с номером
export function flagFromLabel(label, taken) {
  const ws = String(label || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const skip = new Set(['сказать', 'написать', 'попросить', 'ответить']);
  let base = (ws.filter((w) => !skip.has(w)).slice(0, 3).join('_') || ws.slice(0, 3).join('_') || 'выбор').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 30);
  if (!/^\p{L}/u.test(base)) base = ('выбор_' + base).slice(0, 30); // имя – с буквы
  let name = base;
  for (let k = 2; taken.has(name.toLowerCase()); k++) name = base + '_' + k;
  return name;
}

// Закрепить прежний код решения, если правка его меняет. Одно место на все правки; пока выключено (PIN_CODES)
function pinCode(doc, b, e, choice, opt) {
  if (!PIN_CODES || choice.options[opt].code) return;
  // когда движок примет «код: <прежний>»: putSub(doc, b, e, 'код', choice.ids[opt])
}

const ctxOf = (st) => ({ story: st });
const errKey = (x) => (x.code || '') + '|' + String(x.msg || '').replace(/\d+/g, '#');
// Новые ошибки разбора (по коду и словам без чисел)
function newErrors(oldErrors, newErrors) {
  const left = new Map();
  for (const x of oldErrors) left.set(errKey(x), (left.get(errKey(x)) || 0) + 1);
  const out = [];
  for (const x of newErrors) { const k = errKey(x); if (left.get(k)) left.set(k, left.get(k) - 1); else out.push(x); }
  return out;
}

// ---- Правка ----
function applyOption(engine, doc, parsed, op) {
  if (!isObj(op) || !OPTION_ACTS.includes(op.act)) return H.refuse('op', OM.op);
  if (op.act === 'cond') return setCond(engine, doc, parsed, op);
  if (op.act === 'flags') return setFlagLine(engine, doc, parsed, op);
  if (op.act === 'scale') return setScaleLine(engine, doc, parsed, op);
  const x = openOption(engine, doc, parsed, op);
  if (!x.ok) return x;
  const { st, key, choice, opt, o, b } = x;
  const e = edits();
  const info = { kind: 'option', act: op.act, scene: key, item: x.item, opt };
  let want; // как проверить новый вариант
  try {
    switch (op.act) {
      case 'label': {
        const w = words(op.text);
        if (w.error) return H.refuse('words', w.error);
        if (/\([^()]*\)\s*$/.test(w.text)) return H.refuse('words', OM.bracket);
        const line = doc.lines[b.first].text, m = line.match(/^(\s*\?\s*)(.*?)(\s*->.*)$/);
        if (!m) return H.refuse('parse', 'Не нашёл надпись кнопки – исправьте в VS Code');
        const br = m[2].match(/\s*\([^()]+\)\s*$/);
        e.repl.set(b.first, m[1] + w.text + (br && o.desc ? br[0] : '') + m[3]);
        want = (n) => n.label === w.text && n.desc === o.desc && n.target === o.target;
        break;
      }
      case 'desc': {
        const t = typeof op.text === 'string' ? op.text.replace(/\s+/g, ' ').trim() : null;
        if (t === null) return H.refuse('op', OM.op);
        if (/[()]/.test(t)) return H.refuse('words', OM.descBr);
        if (t.includes('->')) return H.refuse('words', OM.arrow);
        const line = doc.lines[b.first].text, m = line.match(/^(\s*\?\s*)(.*?)(\s*->.*)$/);
        if (!m) return H.refuse('parse', 'Не нашёл надпись кнопки – исправьте в VS Code');
        const sub = subsOf(doc, b, 'пояснение');
        const br = m[2].match(/^(.*?)(\s*)\(([^()]+)\)(\s*)$/);
        if (sub.length) putSub(doc, b, e, 'пояснение', t);
        else if (br && br[1]) e.repl.set(b.first, m[1] + br[1] + (t ? ' (' + t + ')' : '') + m[3]);
        else if (t) e.repl.set(b.first, m[1] + m[2] + ' (' + t + ')' + m[3]);
        want = (n) => n.desc === t && n.label === o.label && n.target === o.target;
        break;
      }
      case 'send': {
        if ((o.msgs || []).some((mm) => mm.kind !== 'text')) return H.refuse('media', OM.media);
        const list = subsOf(doc, b, 'текст'), ind = indentOf(doc, b);
        let lines, msgs;
        if (op.mode === 'label') { lines = []; msgs = null; }
        else if (op.mode === 'none') { lines = [ind + 'текст: -']; msgs = []; }
        else if (op.mode === 'own' && Array.isArray(op.msgs) && op.msgs.length && op.msgs.length <= 20) {
          msgs = [];
          for (const s of op.msgs) { const w = words(s); if (w.error) return H.refuse('words', w.error); msgs.push(w.text); }
          lines = msgs.map((t) => ind + 'текст: ' + t);
        } else return H.refuse('op', OM.op);
        const n = Math.min(list.length, lines.length);
        for (let k = 0; k < n; k++) e.repl.set(list[k], lines[k]);
        for (const j of list.slice(n)) e.del.add(j);
        for (const l of lines.slice(n)) insAfter(e, list.length ? list[list.length - 1] : b.first, l);
        want = (nn) => {
          if (nn.label !== o.label) return false;
          if (msgs === null) return !Array.isArray(nn.msgs);
          if (!msgs.length) return nn.text === '' && Array.isArray(nn.msgs) && !nn.msgs.length;
          return Array.isArray(nn.msgs) && nn.msgs.length === msgs.length && nn.msgs.every((mm, k) => mm.kind === 'text' && mm.text === msgs[k]);
        };
        break;
      }
      case 'effects': {
        if (!Array.isArray(op.effects) || op.effects.length > 20) return H.refuse('op', OM.op);
        const list = [];
        for (const f of op.effects) {
          if (!isObj(f) || !['add', 'set', 'kill'].includes(f.op)) return H.refuse('op', OM.op);
          if (f.op === 'kill') {
            if (typeof f.who !== 'string' || !own(st.characters, f.who)) return H.refuse('who', OM.who(String(f.who)));
            list.push({ op: 'kill', who: f.who });
            continue;
          }
          if (!Number.isInteger(f.value) || Math.abs(f.value) > MAX_VALUE) return H.refuse('value', OM.value);
          if (typeof f.var !== 'string' || !own(st.vars || {}, f.var)) return H.refuse('op', OM.op);
          if (f.who !== undefined && f.who !== '' && (typeof f.who !== 'string' || !own(st.characters, f.who))) return H.refuse('who', OM.who(String(f.who)));
          if (f.op === 'add' && f.value === 0) continue; // «+0» – ничего не меняет
          list.push(Object.assign({ op: f.op, var: f.var, value: f.value }, f.who ? { who: f.who } : {}));
        }
        putSub(doc, b, e, 'меняет', list.map((f) => effectText(f, ctxOf(st))).join(', '));
        const sig = (f) => [f.op, f.var || '', f.who || '', f.value === undefined ? '' : f.value].join('|');
        want = (n) => JSON.stringify((n.effects || []).map(sig)) === JSON.stringify(list.map(sig));
        break;
      }
      case 'memory': {
        const flags = Array.isArray(op.flags) ? op.flags : null, rem = typeof op.remember === 'string' ? op.remember.trim() : null;
        if (!flags || rem === null || flags.length > 10) return H.refuse('op', OM.op);
        const names = [], had = new Set((st.flagList || []).concat(o.flags || [], o.remember ? [o.remember] : []));
        for (const f of flags.concat(rem ? [rem] : [])) {
          if (typeof f !== 'string' || !(had.has(f.trim()) ? OLD_NAME_RE : NAME_RE).test(f.trim())) return H.refuse('name', OM.name(String(f)));
          if (names.includes(f.trim())) return H.refuse('name', OM.twice(f.trim()));
          names.push(f.trim());
        }
        const fl = names.slice(0, flags.length);
        putSub(doc, b, e, 'запомнить', fl.join(', '));
        putSub(doc, b, e, 'запомнится', rem);
        const d = declareFlags(engine, doc, st, e, names);
        if (!d.ok) return d;
        info.flagsAdded = d.added;
        pinCode(doc, b, e, choice, opt);
        want = (n) => JSON.stringify(n.flags || []) === JSON.stringify(fl) && (n.remember || '') === rem;
        break;
      }
      case 'sound': {
        if (!Array.isArray(op.sounds) || op.sounds.length > 10) return H.refuse('op', OM.op);
        const list = [];
        for (const s of op.sounds) {
          if (typeof s !== 'string' || !SOUND_RE.test(s.trim())) return H.refuse('sound', OM.sound(String(s)));
          list.push(s.trim().toLowerCase());
        }
        putSub(doc, b, e, 'звук', list.join(', '));
        want = (n) => JSON.stringify(n.sounds || []) === JSON.stringify(list);
        break;
      }
      case 'lock': {
        if (op.need === null) { // замка больше нет – и слов на нём
          putSub(doc, b, e, 'нужно', ''); putSub(doc, b, e, 'замок', '');
          want = (n) => !n.need && !n.lock;
          break;
        }
        if (!isObj(op.need)) return H.refuse('op', OM.op);
        if (!valuesOk(op.need)) return H.refuse('value', OM.value);
        if (underCall(st, key, x.item)) return H.refuse('call', OM.lockCall);
        // доверия в серии ещё нет – заводим
        const name = op.need.type === 'var' ? op.need.var : '';
        if (name && !own(st.vars || {}, name)) {
          const sp = sceneSpans(doc, engine.sceneKey), s = scaleInsert(st, doc.lines.slice(0, sp.length ? sp[0].header : 0).map((l) => l.text), name);
          if (!s) return H.refuse('who', OM.lockNo);
          for (const l of s.lines) insAfter(e, s.after, l);
          info.scale = name;
        }
        const text = condText(op.need, ctxOf(st));
        putSub(doc, b, e, 'нужно', text);
        want = (n, ns) => !!n.need && condText(n.need, ctxOf(ns)) === text && (n.lock || '') === (o.lock || '');
        break;
      }
      case 'why': {
        const t = typeof op.text === 'string' ? op.text.replace(/\s+/g, ' ').trim() : null;
        if (t === null) return H.refuse('op', OM.op);
        if (!o.need) return H.refuse('op', OM.lockOff);
        if (t) { const w = words(t); if (w.error) return H.refuse('words', w.error); }
        const had = subsOf(doc, b, 'замок').length, needs = subsOf(doc, b, 'нужно');
        // новые слова – сразу под условием замка
        if (t && !had && needs.length) insAfter(e, needs[needs.length - 1], indentOf(doc, b) + 'замок: ' + t);
        else putSub(doc, b, e, 'замок', t);
        want = (n) => (n.lock || '') === t && !!n.need;
        break;
      }
      case 'branch': {
        const w = words(op.text);
        if (w.error) return H.refuse('words', w.error);
        if (typeof op.who !== 'string' || !own(st.characters, op.who)) return H.refuse('who', OM.who(String(op.who)));
        if (op.who === st.me) return H.refuse('who', OM.me);
        if (!own(st.scenes, o.target)) return H.refuse('scene', 'Кнопка никуда не ведёт – сначала выберите главу');
        if (H.afterVote(st, o.target)) return H.refuse('dead', OM.afterVote);
        // свой флаг кнопки: его не ставит другая кнопка этого выбора
        const others = new Set(choice.options.filter((_, k) => k !== opt).flatMap((x) => (x.flags || []).concat(x.remember ? [x.remember] : [])));
        let flag = (o.flags || []).concat(o.remember ? [o.remember] : []).find((f) => !others.has(f));
        if (!flag) {
          const taken = new Set((st.flagList || []).concat(Object.keys(st.vars || {}), o.flags || []).map((x) => String(x).toLowerCase()));
          flag = flagFromLabel(o.label, taken);
          putSub(doc, b, e, 'запомнить', (o.flags || []).concat([flag]).join(', '));
          const d = declareFlags(engine, doc, st, e, [flag]);
          if (!d.ok) return d;
          info.flagsAdded = d.added;
          pinCode(doc, b, e, choice, opt);
        }
        // в начало сцены, после условных сообщений, что уже стоят там
        const t = H.openAt(engine, doc, parsed, st.scenes[o.target].name);
        if (!t.ok) return t;
        const items = t.scene.items;
        let after = -1;
        while (after + 1 < items.length && items[after + 1].t === 'cond') after++;
        const line = after < 0 ? t.spans.headEnd - 1 : t.spans.items[after].own - 1;
        const node = { t: 'cond', cond: { type: 'flag', name: flag, neg: false }, node: { t: 'msg', who: op.who, kind: 'text', text: w.text, file: '' } };
        insAfter(e, line, toLine(node, ctxOf(st)));
        info.branch = { scene: o.target, item: after + 1, flag };
        const fl = (o.flags || []).concat((o.flags || []).includes(flag) || o.remember === flag ? [] : [flag]);
        want = (n, ns) => {
          const it = ns.scenes[o.target] && ns.scenes[o.target].items[after + 1];
          return JSON.stringify(n.flags || []) === JSON.stringify(fl) && !!it && it.t === 'cond' && it.cond.type === 'flag' && it.cond.name === flag && !it.cond.neg
            && it.node.t === 'msg' && it.node.who === op.who && it.node.text === w.text;
        };
        break;
      }
      default: return H.refuse('op', OM.op);
    }
  } catch (err) {
    if (err instanceof KindError) return H.refuse('op', err.message);
    throw err;
  }
  const bad = H.checkLines([...e.repl.values()].concat([...e.ins.values()].flat().map((x) => x.text)));
  if (bad) return bad;
  const step = H.build(doc, e, info);
  if (!step.ok || !step.changedNew.size) return step;
  // проверка результата: разбор без новых ошибок, вариант ровно такой, как просили
  const next = engine.parseStory2(joinDoc(step.doc));
  const added = newErrors(parsed.errors, next.errors);
  if (added.length) return H.refuse('line', OM.error(added[0].msg));
  const nc = next.story.scenes[key] && next.story.scenes[key].items[x.item];
  if (!nc || nc.t !== 'choice' || !nc.options[opt] || !want(nc.options[opt], next.story)) return H.refuse('syntax', OM.syntax);
  return step;
}

// Под звонком: выше в этой же сцене звонят – замков на «взять» и «сбросить» не бывает (движок их не закрывает, L3)
function underCall(st, key, item) {
  const items = st.scenes[key].items;
  for (let i = item - 1; i >= 0; i--) { const n = innerNode(items[i]); if (n && n.t === 'call') return true; }
  return false;
}

// ---- Условие «если …» у сообщения или перехода ----
// числа в условии – целые, не больше MAX_VALUE по модулю («и», «не» – внутрь)
function valuesOk(c, d = 0) {
  if (!isObj(c) || d > 10) return false;
  if (c.type === 'var') return Number.isInteger(c.value) && Math.abs(c.value) <= MAX_VALUE;
  if (c.type === 'and') return Array.isArray(c.parts) && c.parts.every((x) => valuesOk(x, d + 1));
  if (c.type === 'not') return valuesOk(c.c, d + 1);
  return true;
}
function setCond(engine, doc, parsed, op) {
  const at = op.at;
  if (!isObj(at) || typeof at.scene !== 'string' || !isIdx(at.item)) return H.refuse('op', OM.op);
  if (op.cond !== null && !isObj(op.cond)) return H.refuse('op', OM.op);
  const st = parsed.story, key = engine.sceneKey(at.scene);
  if (!own(st.scenes, key)) return H.refuse('scene', 'Такой главы в файле нет');
  const node = st.scenes[key].items[at.item];
  if (!node) return H.refuse('expect', H.STALE);
  if (st.format !== 2) return H.refuse('format', OM.format);
  if (op.cond && !valuesOk(op.cond)) return H.refuse('value', OM.value);
  let text = '';
  try { text = op.cond ? condText(op.cond, ctxOf(st)) : ''; } catch (err) {
    if (err instanceof KindError) return H.refuse('op', err.message);
    throw err;
  }
  if (node.t !== 'jump') {
    const inner = innerNode(node);
    if (!inner || inner.t === 'choice' || inner.t === 'jump' || inner.t === 'end') return H.refuse('op', OM.noCond);
    const step = H.setItem(engine, doc, parsed, { op: 'setItem', at: { scene: at.scene, item: at.item }, expect: op.expect, node: op.cond ? { t: 'cond', cond: op.cond, node: inner } : inner });
    if (step.ok) step.info.act = 'cond';
    return step;
  }
  // переход: «если … -> X» или «-> X»
  const idx = node.line - 1, line = doc.lines[idx] ? doc.lines[idx].text : null;
  if (line === null || op.expect !== line) return H.refuse('expect', H.STALE);
  const m = line.match(/^(\s*)(?:если\s+(.+?)\s*)?(->.*)$/i);
  if (!m) return H.refuse('parse', 'Не нашёл в строке, куда она ведёт – исправьте в VS Code');
  const next = m[1] + (text ? 'если ' + text + ' ' : '') + m[3];
  const bad = H.checkLines([next]);
  if (bad) return bad;
  const e = edits();
  e.repl.set(idx, next);
  const step = H.build(doc, e, { kind: 'option', act: 'cond', scene: key, item: at.item, replace: true });
  if (!step.ok || !step.changedNew.size) return step;
  const ps = engine.parseStory2(joinDoc(step.doc));
  const added = newErrors(parsed.errors, ps.errors);
  if (added.length) return H.refuse('line', OM.error(added[0].msg));
  const nn = ps.story.scenes[key] && ps.story.scenes[key].items[at.item];
  let same = false;
  try { same = !!nn && nn.t === 'jump' && nn.target === node.target && (nn.cond ? condText(nn.cond, ctxOf(ps.story)) : '') === text; } catch { same = false; }
  if (!same) return H.refuse('syntax', OM.syntax);
  return step;
}

// ---- Строка «Флаги:» шапки целиком: только объявления флагов, остальное в истории не меняется ----
const FLAGS_RE = /^\s*флаги\s*:/i;
const headEnd = (engine, doc) => { const sp = sceneSpans(doc, engine.sceneKey); return sp.length ? sp[0].start : doc.lines.length; };
function setFlagLine(engine, doc, parsed, op) {
  const at = op.at;
  if (!isObj(at) || !isIdx(at.line) || at.line < 1 || typeof op.text !== 'string' || typeof op.expect !== 'string') return H.refuse('op', OM.op);
  const idx = at.line - 1, end = headEnd(engine, doc), e = edits();
  if (op.lines !== undefined && op.lines !== 'add' && op.lines !== 'drop') return H.refuse('op', OM.op);
  if (op.lines !== undefined && op.blank !== undefined && typeof op.blank !== 'boolean') return H.refuse('op', OM.op);
  if (op.lines === 'drop') {
    // шаг назад: строка «Флаги:» уходит целиком (и пустая строка перед ней, если её добавляли вместе)
    if (op.text !== '' || idx >= end || !doc.lines[idx] || doc.lines[idx].text !== op.expect || !FLAGS_RE.test(op.expect)) return H.refuse('expect', H.STALE);
    if (op.blank && (idx < 1 || doc.lines[idx - 1].text.trim())) return H.refuse('expect', H.STALE);
    e.del.add(idx); if (op.blank) e.del.add(idx - 1);
  } else if (op.lines === 'add') {
    // строки «Флаги:» нет – встаёт после строки at.line шапки (expect – её текст)
    if (idx >= end || !doc.lines[idx] || doc.lines[idx].text !== op.expect || doc.lines.slice(0, end).some((l) => FLAGS_RE.test(l.text))) return H.refuse('expect', H.STALE);
    if (!FLAGS_RE.test(op.text)) return H.refuse('op', OM.op);
    const bad = H.checkLines([op.text]);
    if (bad) return bad;
    if (op.blank) insAfter(e, idx, '');
    insAfter(e, idx, op.text);
  } else {
    if (idx >= end || !doc.lines[idx] || doc.lines[idx].text !== op.expect || !FLAGS_RE.test(op.expect)) return H.refuse('expect', H.STALE);
    if (!FLAGS_RE.test(op.text)) return H.refuse('op', OM.op);
    const bad = H.checkLines([op.text]);
    if (bad) return bad;
    e.repl.set(idx, op.text);
  }
  const step = H.build(doc, e, { kind: 'option', act: 'flags', flags: true });
  if (!step.ok || !step.changedNew.size) return step;
  const ps = engine.parseStory2(joinDoc(step.doc));
  const added = newErrors(parsed.errors, ps.errors);
  if (added.length) return H.refuse('line', OM.error(added[0].msg));
  return step;
}
// Правки «Флаги:» от текста from к тексту to: шапки отличаются только строками «Флаги:» → [правки], иначе []
export function flagLineOps(engine, from, to) {
  const a = splitDoc(from), b = splitDoc(to), ea = headEnd(engine, a), eb = headEnd(engine, b);
  if (ea !== eb) return wholeFlagLine(a, b, ea, eb);
  const ops = [];
  for (let j = 0; j < ea; j++) {
    const x = a.lines[j], y = b.lines[j];
    if (x.text === y.text) continue;
    if (x.eol !== y.eol || !FLAGS_RE.test(x.text) || !FLAGS_RE.test(y.text)) return [];
    ops.push({ op: 'option', act: 'flags', at: { line: j + 1 }, expect: x.text, text: y.text });
  }
  return ops;
}

// То же для числа, которое завёл первый замок («Переменные:»): правка «завести» или «убрать» или []
export function scaleOps(engine, from, to) {
  const a = splitDoc(from), b = splitDoc(to), ta = a.lines.slice(0, headEnd(engine, a)).map((l) => l.text), tb = b.lines.slice(0, headEnd(engine, b)).map((l) => l.text);
  const add = scaleDiff(ta, tb), drop = add ? null : scaleDiff(tb, ta);
  if (add && add.at > 0) return [{ op: 'option', act: 'scale', at: { line: add.at }, expect: ta[add.at - 1], name: add.name, lines: add.lines }];
  return drop ? [{ op: 'option', act: 'scale', at: { line: drop.at + 1 }, expect: drop.lines.join('\n'), name: drop.name, drop: true }] : [];
}
function setScaleLine(engine, doc, parsed, op) {
  const at = op.at, end = headEnd(engine, doc), e = edits();
  if (!isObj(at) || !isIdx(at.line) || at.line < 1 || at.line > end || typeof op.expect !== 'string' || typeof op.name !== 'string') return H.refuse('op', OM.op);
  const head = doc.lines.slice(0, end).map((l) => l.text), idx = at.line - 1;
  if (op.drop) {
    const n = op.expect.split('\n').length, rest = head.slice(0, idx).concat(head.slice(idx + n)), d = head.slice(idx, idx + n).join('\n') === op.expect ? scaleDiff(rest, head) : null;
    if (!d || d.name !== op.name || d.at !== idx) return H.refuse('expect', H.STALE);
    for (let j = 0; j < n; j++) e.del.add(idx + j);
  } else {
    if (head[idx] !== op.expect || !Array.isArray(op.lines) || op.lines.some((l) => typeof l !== 'string')) return H.refuse('expect', H.STALE);
    const d = scaleDiff(head, head.slice(0, idx + 1).concat(op.lines, head.slice(idx + 1)));
    if (!d || d.name !== op.name || own(parsed.story.vars || {}, op.name)) return H.refuse('op', OM.op);
    const bad = H.checkLines(op.lines);
    if (bad) return bad;
    for (const l of op.lines) insAfter(e, idx, l);
  }
  const step = H.build(doc, e, { kind: 'option', act: 'scale', scale: op.name, head: true });
  if (!step.ok || !step.changedNew.size && !step.changedOld.size) return step;
  const added = newErrors(parsed.errors, engine.parseStory2(joinDoc(step.doc)).errors);
  return added.length ? H.refuse('line', OM.error(added[0].msg)) : step;
}

// Строка «Флаги:» есть только в одной шапке (её добавила первая нужда в флаге, R14): одна правка «добавить» или «убрать»
function wholeFlagLine(a, b, ea, eb) {
  const drop = ea > eb, long = drop ? a : b, short = drop ? b : a, k = Math.abs(ea - eb), le = Math.max(ea, eb);
  if (k > 2) return [];
  const f = long.lines.slice(0, le).findIndex((l) => FLAGS_RE.test(l.text));
  if (f < k - 1 || short.lines.slice(0, Math.min(ea, eb)).some((l) => FLAGS_RE.test(l.text))) return [];
  if (k === 2 && long.lines[f - 1].text.trim()) return [];
  // шапки (до первой сцены) без этих строк совпадают; тела сцен сверяют другие шаги
  const rest = long.lines.slice(0, le).filter((_, j) => j !== f && !(k === 2 && j === f - 1)), sh = short.lines.slice(0, Math.min(ea, eb));
  if (rest.length !== sh.length || rest.some((l, j) => l.text !== sh[j].text || l.eol !== sh[j].eol)) return [];
  if (drop) return [{ op: 'option', act: 'flags', at: { line: f + 1 }, expect: long.lines[f].text, text: '', lines: 'drop', blank: k === 2 }];
  const after = f - k; // строка короткой шапки, после которой встаёт новая
  if (after < 0) return [];
  return [{ op: 'option', act: 'flags', at: { line: after + 1 }, expect: short.lines[after].text, text: long.lines[f].text, lines: 'add', blank: k === 2 }];
}

// Текст to со шапкой из from, если шапки отличаются только строками «Флаги:» или числом первого замка (иначе to как есть)
export function withHead(engine, from, to) {
  if (!flagLineOps(engine, from, to).length && !scaleOps(engine, from, to).length) return to;
  const a = splitDoc(from), b = splitDoc(to), e = headEnd(engine, a);
  return joinDoc({ bom: b.bom, lines: a.lines.slice(0, e).concat(b.lines.slice(headEnd(engine, b))) });
}

// ---- Для окна: вариант словами и готовые expect ----
// → { expect, label, desc, send: { mode, msgs }, effects, flags, remember, sounds, target, code, branch: [{ item, who, text, expect }],
//     can: { words, more } } или null
export function optionView(engine, doc, parsed, scene, item, opt, itemsOf) {
  const st = parsed.story, key = engine.sceneKey(scene);
  const choice = own(st.scenes, key) ? st.scenes[key].items[item] : null;
  if (!choice || choice.t !== 'choice' || !choice.options[opt]) return null;
  const o = choice.options[opt], b = optionBlock(doc, o);
  const vote = !!(choice.vote || choice.options.some((x) => x.vote) || (H && H.isVoteChoice(choice)));
  const mine = (o.flags || []).concat(o.remember ? [o.remember] : []);
  // сообщения только после этой кнопки: «если <флаг кнопки>: …» в начале сцены, куда она ведёт
  const branch = [];
  const ts = own(st.scenes, o.target) ? st.scenes[o.target] : null;
  if (ts) {
    const list = itemsOf ? itemsOf(ts.name) : null;
    for (let i = 0; i < ts.items.length && ts.items[i].t === 'cond'; i++) {
      const n = ts.items[i];
      if (n.cond.type === 'flag' && !n.cond.neg && mine.includes(n.cond.name) && n.node.t === 'msg') {
        branch.push({ item: i, who: n.node.who, text: n.node.text, expect: list && list.items[i] ? list.items[i].expect : null, scene: ts.name });
      }
    }
  }
  const text = (o.msgs || []).every((m) => m.kind === 'text');
  return {
    expect: blockText(doc, b), label: o.label, desc: o.desc || '',
    send: !Array.isArray(o.msgs) ? { mode: 'label', msgs: [] } : !o.msgs.length ? { mode: 'none', msgs: [] } : { mode: 'own', msgs: o.msgs.map((m) => m.text || ''), media: !text },
    effects: (o.effects || []).map((f) => Object.assign({}, f)), flags: (o.flags || []).slice(), remember: o.remember || '', sounds: (o.sounds || []).slice(),
    target: o.target, code: o.code || '', branch, need: o.need || null, lock: o.lock || '',
    can: { words: !vote && st.format === 2, more: !vote && st.format === 2 && !subsOf(doc, b, 'доверие').length, call: underCall(st, key, item) },
  };
}
