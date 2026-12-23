// Все виды строк сцены, которые понимает движок (parser.js + format.js), – одна таблица (план 3Б, раздел 1).
// Строка таблицы: id, label (как назвать в меню), group, cmds (слова команд движка), fields (поля формы),
// defaults (поля узла движка и их значения «ничего не указано»), toLine (узел → текст строки).
// Новая механика движка = новая строка здесь; тест k1_kinds сверяет таблицу со списком команд движка.
// Узел (node) – той же формы, что даёт разбор движка (без line). Текст с Enter – строки через \n: первая и «| …».
// Записанная строка всегда проверяется разбором движка (verify.js): слова, ставшие командой, – отказ.
// Чистый модуль: без страницы и без node:*.

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
export const MAX_DEPTH = 10; // «если а: если б: …» – не глубже

export class KindError extends Error { constructor(msg) { super(msg); this.name = 'KindError'; } }

// ---- Условия и действия словами формата (техзадание 4.4) ----
const she = (ctx, who) => {
  const c = ctx && ctx.story && own(ctx.story.characters, who) ? ctx.story.characters[who] : null;
  return !!c && c.gender === 'ж';
};
const whoPart = (x) => (x.who ? ' ' + x.who : '');

export function condText(c, ctx, depth = 0) {
  if (!isObj(c) || depth > MAX_DEPTH) throw new KindError('непонятное условие');
  switch (c.type) {
    case 'flag': return (c.neg ? 'не ' : '') + c.name;
    case 'alive': return (she(ctx, c.who) ? 'жива ' : 'жив ') + c.who;
    case 'dead': return (she(ctx, c.who) ? 'погибла ' : 'погиб ') + c.who;
    case 'var': return c.var + whoPart(c) + ' ' + c.op + ' ' + c.value;
    case 'aliveCount': return 'живы ' + c.op + ' ' + c.value + ' из ' + c.of.join(', ');
    case 'trust': return 'доверие ' + c.who + ' ' + c.op + ' ' + c.value; // формат 1
    case 'not':
      if (c.c && c.c.type === 'and') throw new KindError('«не» перед несколькими условиями сразу записать нельзя');
      return 'не ' + condText(c.c, ctx, depth + 1);
    case 'and': return c.parts.map((p) => condText(p, ctx, depth + 1)).join(' и ');
    default: throw new KindError('непонятное условие');
  }
}

export function effectText(e, ctx) {
  if (!isObj(e)) throw new KindError('непонятное изменение');
  const op = e.op || (e.t === 'kill' ? 'kill' : '');
  if (op === 'kill') return (she(ctx, e.who) ? 'погибла ' : 'погиб ') + e.who;
  if (op === 'add') return e.var + whoPart(e) + ' ' + (e.value < 0 ? '-' : '+') + Math.abs(e.value);
  if (op === 'set') return e.var + whoPart(e) + ' = ' + e.value;
  throw new KindError('непонятное изменение');
}

// ---- Кусочки строк ----
const cmd = (name, ...args) => '[' + [name].concat(args.filter((x) => x !== '' && x !== undefined && x !== null)).join(' ') + ']';
// слова с Enter: первая строка, дальше «| …»; пустой абзац – «|»
const folded = (text) => { const [a, ...rest] = String(text).split('\n'); return [a, rest.map((x) => '\n|' + (x ? ' ' + x : '')).join('')]; };

const MSG = { who: '', kind: 'text', text: '', file: '', hidden: '', replyTo: '', forwarded: '', edited: false, vanish: null };
const FILE_WORD = { photo: 'фото', audio: 'аудио', video: 'видео', sticker: 'стикер' };
// Тело сообщения: пометки, файл, слова (без «Имя: »)
function msgBody(n) {
  const marks = [];
  if (n.replyTo) marks.push(cmd('ответ', n.replyTo));
  if (n.forwarded) marks.push(cmd('переслано', n.forwarded));
  if (n.edited) marks.push('[изменено]');
  if (typeof n.vanish === 'number') marks.push(cmd('удалит', String(n.vanish)));
  if (n.kind === 'deleted') marks.push('[удалено]');
  else if (n.kind === 'photo' && n.hidden) marks.push(cmd('фото', 'скрыто' + (n.hidden === 'scary' ? '!' : ''), n.file));
  else if (n.kind !== 'text') { if (!own(FILE_WORD, n.kind)) throw new KindError('непонятный вид сообщения'); marks.push(cmd(FILE_WORD[n.kind], n.file)); }
  const [first, more] = folded(n.text || '');
  return marks.concat(first ? [first] : []).join(' ') + more;
}

const LETTERS = 'АБВГ'; // место варианта в прошлом голосовании: в файле – цифрой
const targetName = (key, ctx) => { const s = ctx && ctx.story && own(ctx.story.scenes, key) ? ctx.story.scenes[key] : null; return s ? s.name : key; };
const OPTION = { label: '', desc: '', target: '', msgs: null, trust: [], flags: [], sounds: [], remember: '', effects: [], need: null, lock: '', vote: null, code: '' };
function optionLines(o, ctx) {
  const out = [];
  const sub = (k, v) => out.push('  ' + k + ': ' + v);
  const inline = o.desc && !/[()]/.test(o.desc);
  out.push('? ' + o.label + (inline ? ' (' + o.desc + ')' : '') + ' -> ' + targetName(o.target, ctx));
  if (o.desc && !inline) sub('пояснение', o.desc);
  if (o.msgs) { if (o.msgs.length) for (const m of o.msgs) sub('текст', msgBody(m)); else sub('текст', '-'); }
  if (o.trust && o.trust.length) sub('доверие', o.trust.map((t) => t.who + ' ' + (t.delta < 0 ? '-' : '+') + Math.abs(t.delta)).join(', '));
  if (o.flags && o.flags.length) sub('запомнить', o.flags.join(', '));
  if (o.sounds && o.sounds.length) sub('звук', o.sounds.join(', '));
  if (o.remember) sub('запомнится', o.remember);
  if (o.effects && o.effects.length) sub('меняет', o.effects.map((e) => effectText(e, ctx)).join(', '));
  if (o.need) sub('нужно', condText(o.need, ctx)); // кнопка с замком: открывается не всем
  if (o.lock) sub('замок', o.lock);
  if (o.vote) sub('голосование', [o.vote.id, o.vote.letter ? String(LETTERS.indexOf(o.vote.letter) + 1) : '', o.vote.canon ? 'канон' : ''].filter(Boolean).join(' '));
  if (o.code) sub('код', o.code);
  return out;
}

// ---- Поля формы: name – поле узла, label – подпись, type – вид поля ----
// hero – герой; text – слова (Enter можно); line – одна строка; file; number; bool; pick – из options; cond; effect; node; options
const F = (name, label, type, more) => Object.assign({ name, label, type }, more || {});
const WHO = F('who', 'Кто', 'hero', { required: true });
const MARKS = [F('replyTo', 'Ответ на сообщение героя', 'hero'), F('forwarded', 'Переслано от', 'line'), F('edited', 'С пометкой «изменено»', 'bool'), F('vanish', 'Исчезнет через, секунд', 'number')];
const words = (label, more) => F('text', label, 'text', Object.assign({ required: true }, more || {}));
const msgRow = (id, label, kind, fields, fresh, more) => Object.assign({
  id, label, group: 'Сообщение', t: 'msg', cmds: [], defaults: MSG, fields: [WHO].concat(fields), words: 'text', fold: true, fresh: Object.assign({ kind }, fresh || {}),
  is: (n) => n.kind === kind && (n.hidden || '') === ((fresh && fresh.hidden) || ''),
  toLine: (n) => n.who + ': ' + msgBody(n),
}, more || {});
const caption = words('Подпись', { required: false });
const file = (label) => F('file', label, 'file', { required: true });

const row = (id, group, label, t, cmds, defaults, fields, toLine, more) => Object.assign({ id, group, label, t, cmds, defaults, fields, toLine, words: '', fold: false, fresh: {}, is: () => true }, more || {});
const TIME = 'Время и место', FX = 'Звук и эффекты', CHAT = 'Чат', HERO = 'Герои', VOTE = 'Голосование', TREE = 'Ветки';

// structure – ветки и кнопки (правит K5/K6, не insertItem/setItem); vote – голосование: меняет только Claude
export const KINDS = [
  msgRow('text', 'Сообщение', 'text', [words('Слова')].concat(MARKS)),
  msgRow('photo', 'Фото', 'photo', [file('Картинка'), caption].concat(MARKS), { hidden: '' }),
  msgRow('photo-hidden', 'Фото, которое открывают нажатием', 'photo', [file('Картинка'), caption].concat(MARKS), { hidden: 'soft' }),
  msgRow('photo-scary', 'Страшное фото, которое открывают нажатием', 'photo', [file('Картинка'), caption].concat(MARKS), { hidden: 'scary' }),
  msgRow('audio', 'Голосовое сообщение', 'audio', [file('Звук'), caption].concat(MARKS)),
  msgRow('video', 'Видео', 'video', [file('Видео'), caption].concat(MARKS)),
  msgRow('sticker', 'Стикер', 'sticker', [file('Картинка')].concat(MARKS), null, { words: '', fold: false }),
  msgRow('deleted', 'Удалённое сообщение', 'deleted', MARKS.slice(0, 2), null, { words: '', fold: false }),
  row('system', 'Сообщение', 'Служебная строка', 'system', ['система'], { text: '' }, [words('Слова')], (n) => cmd('система', n.text), { words: 'text' }),
  row('author', 'Сообщение', 'Слова автора', 'author', ['автор'], { text: '' }, [words('Слова')], (n) => { const [a, more] = folded(n.text); return cmd('автор', a) + more; }, { words: 'text', fold: true }),
  row('voice', 'Сообщение', 'Голос, который слышно', 'voice', ['голос'], { label: '', file: '', text: '' },
    [F('label', 'Откуда и чей', 'line', { required: true }), words('Что говорит'), F('file', 'Звук', 'file')],
    (n) => '[голос ' + [n.label].concat(n.file ? [n.file] : [], [n.text]).join(' | ') + ']', { words: 'text' }),
  row('time', TIME, 'Время', 'time', ['время'], { value: '' }, [F('value', 'Время', 'line', { required: true })], (n) => cmd('время', n.value)),
  row('date', TIME, 'Дата', 'date', ['дата'], { text: '' }, [words('Дата')], (n) => cmd('дата', n.text), { words: 'text' }),
  row('transition', TIME, 'Переход: место и время', 'transition', ['переход'], { text: '' }, [words('Место и время')], (n) => cmd('переход', n.text), { words: 'text' }),
  row('bg', TIME, 'Фон чата', 'bg', ['фон'], { file: '' }, [F('file', 'Картинка (пусто – убрать фон)', 'file')], (n) => cmd('фон', n.file || 'нет')),
  row('sound', FX, 'Звук', 'sound', ['звук'], { name: '' }, [F('name', 'Звук', 'sound', { required: true })], (n) => cmd('звук', n.name)),
  row('effect', FX, 'Эффект на экране', 'effect', ['эффект'], { name: '' }, [F('name', 'Эффект', 'effect', { required: true })], (n) => cmd('эффект', n.name)),
  row('vibrate', FX, 'Вибрация', 'vibrate', ['вибрация'], { pattern: [400, 150, 400] }, [F('pattern', 'Сколько, миллисекунд (пусто – два толчка)', 'pattern')],
    (n) => cmd('вибрация', n.pattern.length === 1 ? String(n.pattern[0]) : '')),
  row('typing', FX, 'Печатает…', 'typing', ['печатает'], { sec: 2 }, [F('sec', 'Секунд', 'number', { required: true })], (n) => cmd('печатает', String(n.sec))),
  row('call', CHAT, 'Входящий звонок', 'call', ['звонок'], { name: '', number: '' }, [F('name', 'Кто звонит', 'line', { required: true }), F('number', 'Номер', 'line')],
    (n) => cmd('звонок', n.name + (n.number ? ' · ' + n.number : ''))),
  row('room', CHAT, 'Открыть другой чат', 'room', ['чат'], { title: '', sub: '' }, [F('title', 'С кем (пусто – общий чат)', 'line'), F('sub', 'Строка под именем', 'line')],
    (n) => cmd('чат', (n.title || 'группа') + (n.sub ? ' · ' + n.sub : ''))),
  row('clear', CHAT, 'Очистить чат', 'clear', ['очистить'], {}, [], () => '[очистить чат]'),
  row('pin', CHAT, 'Закрепить сообщение', 'pin', ['закрепить'], { who: '' }, [F('who', 'Кто закрепил', 'hero')], (n) => cmd('закрепить', n.who)),
  row('unpin', CHAT, 'Открепить сообщение', 'unpin', ['открепить'], {}, [], () => '[открепить]'),
  row('edit', CHAT, 'Герой исправил сообщение', 'edit', ['изменить'], { who: '', text: '' }, [WHO, words('Новый текст')], (n) => '[изменить ' + n.who + ': ' + n.text + ']', { words: 'text' }),
  row('react', CHAT, 'Реакция', 'react', ['реакция'], { who: '', emoji: '' }, [WHO, F('emoji', 'Смайлик', 'line', { required: true })], (n) => cmd('реакция', n.who, n.emoji)),
  row('var', HERO, 'Меняется страх, доверие…', 'var', [], { op: 'add', var: '', who: '', value: 0 }, [F('effect', 'Что меняется', 'effect-var', { required: true })], (n, ctx) => '[' + effectText(n, ctx) + ']'),
  row('kill', HERO, 'Герой погиб', 'kill', ['погиб', 'погибла'], { op: 'kill', who: '' }, [WHO], (n, ctx) => '[' + effectText(n, ctx) + ']'),
  // [удалили из группы Рома], [вернули в группу Инга]: главный герой вне общего чата, пишут ему только лично
  row('removed', HERO, 'Удалили из чата', 'removed', ['удалили'], { op: 'removed', who: '' }, [F('who', 'Кто удалил', 'hero', { required: true })], (n) => cmd('удалили', 'из группы', n.who)),
  row('returned', HERO, 'Вернули в чат', 'returned', ['вернули'], { op: 'returned', who: '' }, [F('who', 'Кто вернул', 'hero', { required: true })], (n) => cmd('вернули', 'в группу', n.who)),
  row('phone', HERO, 'Пишут с телефона погибшего', 'phone', ['телефон'], { who: '' }, [F('who', 'Чей телефон', 'hero', { required: true })], (n) => cmd('телефон', n.who)),
  row('flashback', HERO, 'Воспоминание', 'flashback', ['воспоминание'], {}, [], () => '[воспоминание]'),
  row('flag', HERO, 'Запомнить решение', 'flag', ['запомнить', 'забыть'], { name: '', on: true }, [F('name', 'Что запомнить', 'flag', { required: true }), F('on', 'Запомнить (нет – забыть)', 'bool')], (n) => cmd(n.on ? 'запомнить' : 'забыть', n.name)),
  row('trust', HERO, 'Доверие (старый формат)', 'trust', ['доверие'], { who: '', delta: 0 }, [WHO, F('delta', 'На сколько', 'number', { required: true })],
    (n) => cmd('доверие', n.who, (n.delta < 0 ? '-' : '+') + Math.abs(n.delta)), { formats: [1] }),
  row('end', TREE, 'Конец серии', 'end', ['конец', 'концовка'], { title: '', kind: '' },
    [F('title', 'Надпись («-» – без надписи)', 'line'), F('kind', 'Концовка', 'pick', { options: [['', 'обычный конец'], ['good', 'хорошая'], ['bad', 'плохая']] })],
    (n) => (n.kind ? cmd('концовка', n.kind === 'good' ? 'хорошая' : 'плохая', n.title) : cmd('конец', n.title))),
  row('cond', TREE, 'Строка с условием «если …»', 'cond', [], { cond: null, node: null }, [F('cond', 'Условие', 'cond', { required: true }), F('node', 'Что показать', 'node', { required: true })],
    (n, ctx, depth) => 'если ' + condText(n.cond, ctx) + ': ' + toLine(n.node, ctx, depth + 1)),
  row('jump', TREE, 'Перейти в сцену', 'jump', [], { target: '', cond: null }, [F('target', 'В какую сцену', 'scene', { required: true }), F('cond', 'Условие', 'cond')],
    (n, ctx) => (n.cond ? 'если ' + condText(n.cond, ctx) + ' ' : '') + '-> ' + targetName(n.target, ctx), { structure: true }),
  row('choice', TREE, 'Выбор', 'choice', [], { options: [] }, [F('options', 'Кнопки', 'options', { required: true })],
    (n, ctx) => { if (!Array.isArray(n.options) || !n.options.length) throw new KindError('нет кнопок'); return n.options.map((o) => optionLines(o, ctx).join('\n')).join('\n'); }, { structure: true }),
  row('vote', VOTE, 'Голосование зрителей', 'vote', ['голосование'], { id: '', question: '' }, [F('id', 'Номер', 'line', { required: true }), F('question', 'Вопрос зрителям', 'line')], (n) => cmd('голосование', n.id, n.question), { vote: true }),
  row('result', VOTE, 'Итог голосования', 'result', ['итог'], { id: '' }, [F('id', 'Номер', 'line', { required: true })], (n) => cmd('итог', n.id), { vote: true }),
  row('because', VOTE, 'Расплата за прошлое решение', 'because', ['потому'], { text: '' }, [F('text', 'Потому что…', 'line', { required: true })], (n) => cmd('потому что', n.text), { vote: true }),
];

const BY_ID = new Map(KINDS.map((k) => [k.id, k]));
export const kindById = (id) => BY_ID.get(id) || null;
// Строка таблицы для узла движка (или null – такого вида редактор не знает)
export function kindOf(node) {
  if (!isObj(node)) return null;
  return KINDS.find((k) => k.t === node.t && k.is(node)) || null;
}

// Новый узел вида id со значениями «пусто» – для меню «+»
export function newNode(id, values) {
  const k = kindById(id);
  if (!k) throw new KindError('нет такого вида строки');
  const n = { t: k.t };
  for (const f of Object.keys(k.defaults)) if (k.defaults[f] !== null) n[f] = Array.isArray(k.defaults[f]) ? k.defaults[f].slice() : k.defaults[f];
  return Object.assign(n, k.fresh, values || {});
}

// Узел → текст строки файла (несколько строк – через \n). ctx = { story } – имена сцен и род героев
export function toLine(node, ctx, depth = 0) {
  if (depth > MAX_DEPTH) throw new KindError('слишком много условий подряд');
  const k = kindOf(node);
  if (!k) throw new KindError('такого вида строки редактор не знает');
  return k.toLine(node, ctx || {}, depth);
}

// ---- Один и тот же узел? Сравниваются только поля таблицы; незнакомое поле движка – всегда «нет» ----
const DERIVED = ['t', 'line', 'voteLine']; // номера строк
const fill = (n, defaults, skip) => {
  const o = {};
  for (const k of Object.keys(defaults)) o[k] = n[k] === undefined ? defaults[k] : n[k];
  for (const k of Object.keys(n)) if (!own(defaults, k) && !skip.includes(k) && n[k] !== undefined) o['?' + k] = 1;
  return o;
};
const canonOption = (o) => {
  const c = fill(o, OPTION, ['line', 'voteLine', 'text', 'msgsFromText']);
  if (Array.isArray(c.msgs)) c.msgs = c.msgs.map((m) => canon(Object.assign({}, m, { who: '' })));
  return c;
};
export function canon(node, depth = 0) {
  const k = kindOf(node);
  if (!k || depth > MAX_DEPTH) return { bad: true, depth };
  // vote, ids и replay у выбора движок выводит сам из соседних строк
  const c = fill(node, k.defaults, k.t === 'choice' ? DERIVED.concat(['vote', 'ids', 'replay']) : DERIVED);
  if (k.t === 'cond') c.node = canon(node.node, depth + 1);
  if (k.t === 'choice') c.options = Array.isArray(c.options) ? c.options.map((o) => canonOption(isObj(o) ? o : {})) : [];
  return Object.assign(c, { t: k.t });
}

const flat = (x) => JSON.stringify(x, (k, v) => (isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((n) => [n, v[n]])) : v));
// a – узел правки (проверен badFields), b – узел движка
export const sameNode = (a, b) => !!kindOf(a) && !!kindOf(b) && flat(canon(a)) === flat(canon(b));

// Поля узла из запроса – нужных видов? '' или что не так
export function badFields(node, depth = 0) {
  const k = kindOf(node);
  if (!k) return 'такого вида строки редактор не знает';
  if (depth > MAX_DEPTH) return 'слишком много условий подряд';
  for (const f of Object.keys(k.defaults)) {
    const v = node[f], d = k.defaults[f];
    if (v === undefined || v === null) continue;
    const ok = f === 'cond' || f === 'node' ? isObj(v) : f === 'vanish' || typeof d === 'number' ? Number.isFinite(v)
      : Array.isArray(d) ? Array.isArray(v) : typeof v === typeof d;
    if (!ok) return `непонятное поле «${f}»`;
  }
  for (const f of k.fields) {
    if (!f.required || !own(k.defaults, f.name)) continue;
    const v = node[f.name];
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return `не заполнено: ${f.label}`;
  }
  return k.t === 'cond' ? badFields(node.node, depth + 1) : '';
}

// Самый внутренний узел: «если а: если б: Ник: привет» → сообщение Ника
export function innerNode(node) {
  let n = node;
  while (n && n.t === 'cond') n = n.node;
  return n;
}
