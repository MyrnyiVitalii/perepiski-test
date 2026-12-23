import { w as our } from './words.js';
// K5: условия «если» простыми словами из списков, без синтаксиса. Часть условия (part):
//   { kind: 'alive' | 'dead', who } – герой жив / погиб;
//   { kind: 'var', var, who?, how: 'atLeast' | 'below' | 'atMost' | 'equal', value } – «Ник верит не меньше чем на 3»;
//   { kind: 'flag' | 'noflag', name } – история запомнила / не запомнила.
// Несколько частей – «и». «Не меньше N» пишется «>= N»; «не больше» – только там, где в файле уже стоит «<=».
// condFromParts → условие движка; partsOfCond → части или null (такое условие словами не собрать – меняет Claude);
// sayCond и condWords → слова для экрана. Чистый модуль: без страницы и без node:*.
const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const plain = (s) => String(s == null ? '' : s).replace(/_/g, ' ');
const she = (story, who) => !!story && own(story.characters, who) && story.characters[who].gender === 'ж';

export const PART_KINDS = [
  { kind: 'alive', label: 'Герой жив' },
  { kind: 'dead', label: 'Герой погиб' },
  { kind: 'var', label: 'Число героя' },
  { kind: 'flag', label: 'История запомнила' },
  { kind: 'noflag', label: 'История не запомнила' },
];
export const HOW = [['atLeast', 'не меньше'], ['below', 'меньше'], ['equal', 'ровно']], HOW_MOST = ['atMost', 'не больше'];

function one(p) {
  if (!p || typeof p !== 'object') return null;
  switch (p.kind) {
    case 'alive': return { type: 'alive', who: p.who };
    case 'dead': return { type: 'dead', who: p.who };
    case 'flag': return { type: 'flag', name: p.name, neg: false };
    case 'noflag': return { type: 'flag', name: p.name, neg: true };
    case 'var': {
      if (!Number.isInteger(p.value) || Math.abs(p.value) > 1000) return null; // как в «меняет:»
      const c = { type: 'var', var: p.var };
      if (p.who) c.who = p.who;
      if (p.how === 'atLeast') return Object.assign(c, { op: '>=', value: p.value });
      if (p.how === 'below') return Object.assign(c, { op: '<', value: p.value });
      if (p.how === 'atMost') return Object.assign(c, { op: '<=', value: p.value });
      if (p.how === 'equal') return Object.assign(c, { op: '=', value: p.value });
      return null;
    }
    default: return null;
  }
}

// части → условие движка (или null, если часть непонятна). was – условие, которое меняют: часть с тем же смыслом остаётся,
// как её написал автор («> 3», а не «>= 4»)
export function condFromParts(parts, was = null) {
  if (!Array.isArray(parts) || !parts.length || parts.length > 6) return null;
  const list = parts.map(one);
  if (list.some((x) => !x)) return null;
  const same = (a, b) => ['kind', 'who', 'var', 'how', 'value', 'name'].every((k) => a[k] === b[k]);
  for (const o of was ? (was.type === 'and' ? was.parts : [was]) : []) { const p = partOf(o), i = p ? parts.findIndex((x) => same(x, p)) : -1; if (i >= 0) list[i] = o; }
  return list.length === 1 ? list[0] : { type: 'and', parts: list };
}

function partOf(c) {
  if (!c || typeof c !== 'object') return null;
  switch (c.type) {
    case 'alive': return { kind: 'alive', who: c.who };
    case 'dead': return { kind: 'dead', who: c.who };
    case 'flag': return { kind: c.neg ? 'noflag' : 'flag', name: c.name };
    case 'var': {
      const p = { kind: 'var', var: c.var };
      if (c.who) p.who = c.who;
      const v = c.value;
      if (c.op === '>') return Object.assign(p, { how: 'atLeast', value: v + 1 });
      if (c.op === '>=') return Object.assign(p, { how: 'atLeast', value: v });
      if (c.op === '<') return Object.assign(p, { how: 'below', value: v });
      if (c.op === '<=') return Object.assign(p, { how: 'atMost', value: v });
      if (c.op === '=') return Object.assign(p, { how: 'equal', value: v });
      return null;
    }
    default: return null;
  }
}

// условие движка → части (null – словами не собрать)
export function partsOfCond(c) {
  if (!c) return [];
  const list = c.type === 'and' ? c.parts.map(partOf) : [partOf(c)];
  return list.some((x) => !x) ? null : list;
}

// Имя в родительном падеже для «доверие Ника»: приблизительно, по последней букве
export function nameOf(who) {
  const w = String(who || '');
  if (!/^[А-Яа-яЁё]+$/.test(w)) return w;
  const last = w.slice(-1).toLowerCase(), prev = w.slice(-2, -1).toLowerCase();
  if ('бвгджзклмнпрстфхцчшщ'.includes(last)) return w + 'а';
  if (last === 'а') return w.slice(0, -1) + ('гкхжшчщ'.includes(prev) ? 'и' : 'ы');
  if (last === 'я' || last === 'й' || last === 'ь') return w.slice(0, -1) + (last === 'я' ? 'и' : 'я');
  return w;
}

// Число словами. Доверие и страх – как говорит человек: «Рома верит не меньше чем на 4», «Рома боится меньше чем на 4»;
// другие числа – «голод Инги не меньше 5». «> 3» – то же, что «не меньше 4»: числа целые
const FEEL = { доверие: 'верит', страх: 'боится' };
const SAY = { atLeast: ['не меньше чем на ', 'не меньше '], below: ['меньше чем на ', 'меньше '], atMost: ['не больше чем на ', 'не больше '], equal: ['ровно на ', 'ровно '], other: ['не на ', 'не '] };
const TURN = { '>': '<=', '>=': '<', '<': '>=', '<=': '>', '=': '!=' };
const numOf = (v) => String(v).replace(/^-/, '–');
function sizeOf(op, v) {
  switch (op) {
    case '>=': return ['atLeast', v];
    case '>': return ['atLeast', v + 1];
    case '<': return ['below', v];
    case '<=': return ['atMost', v];
    case '=': return ['equal', v];
    case '!=': return ['other', v];
    default: return null;
  }
}
function numWords(c, op) {
  const s = Number.isFinite(c.value) ? sizeOf(op, c.value) : null, name = c.type === 'trust' ? 'доверие' : c.var;
  if (!s) return '';
  if (c.type === 'aliveCount') return `живы ${SAY[s[0]][1]}${numOf(s[1])} из: ${(c.of || []).map(plain).join(', ')}`;
  if (c.who && own(FEEL, name)) return `${c.who} ${FEEL[name]} ${SAY[s[0]][0]}${numOf(s[1])}`;
  return `${plain(name)}${c.who ? ' ' + nameOf(c.who) : ''} ${SAY[s[0]][1]}${numOf(s[1])}`;
}

// Условие движка → слова для экрана; одни на всех: карточки схемы, страница сцены, схема списком, полоса фона, замок.
// say.flag(имя, не) и say.life(кто, жив ли) – свои слова места; непонятное условие – ''
export function sayCond(c, story, say = {}, depth = 0) {
  if (!c || typeof c !== 'object' || depth > 20) return '';
  const life = say.life || ((who, on) => (on ? (she(story, who) ? 'жива' : 'жив') : she(story, who) ? 'погибла' : 'погиб') + ' ' + who);
  switch (c.type) {
    case 'flag': return say.flag ? say.flag(plain(c.name), !!c.neg) : (c.neg ? 'не ' : '') + plain(c.name);
    case 'alive': case 'dead': return life(c.who, c.type === 'alive');
    case 'var': case 'trust': case 'aliveCount': return numWords(c, c.op);
    case 'not': {
      const x = c.c || {};
      if (['var', 'trust', 'aliveCount'].includes(x.type)) return numWords(x, TURN[x.op]);
      if (x.type === 'flag') return sayCond(Object.assign({}, x, { neg: !x.neg }), story, say, depth + 1);
      const t = sayCond(x, story, say, depth + 1);
      return t && `неверно, что ${t}`;
    }
    case 'and': { const l = (c.parts || []).map((p) => sayCond(p, story, say, depth + 1)); return l.length && l.every(Boolean) ? l.join(' и ') : ''; }
    default: return '';
  }
}

// Условие замка словами
const LOCK_SAY = (story) => ({
  flag: (name, not) => `история ${not ? 'не ' : ''}запомнила: ${name}`,
  life: (who, on) => `${who} ${on ? (she(story, who) ? 'жива' : 'жив') : she(story, who) ? 'погибла' : 'погиб'}`,
});
export const condWords = (c, story) => sayCond(c, story, LOCK_SAY(story)) || our('условие, которое меняют в файле серии');

// Где условие «если …» читает имя name (то, что история запомнила): названия сцен по порядку. Обходит пункты сцен
// целиком – условие у сообщения, перехода и вложенное; «и», «не» – внутрь
export function flagReaders(story, name) {
  const reads = (c, d = 0) => !!c && typeof c === 'object' && d < 20 && (
    (c.type === 'flag' && c.name === name)
    || (Array.isArray(c.parts) && c.parts.some((x) => reads(x, d + 1)))
    || (c.type === 'not' && reads(c.c, d + 1)));
  const walk = (x, d) => {
    if (!x || typeof x !== 'object' || d > 12) return false;
    if (Array.isArray(x)) return x.some((y) => walk(y, d + 1));
    if ((x.cond && reads(x.cond)) || (x.need && reads(x.need))) return true; // «нужно:» у кнопки – тоже
    return Object.keys(x).some((k) => k !== 'cond' && typeof x[k] === 'object' && walk(x[k], d + 1));
  };
  return (story.sceneOrder || []).filter((k) => walk(story.scenes[k].items, 0)).map((k) => story.scenes[k].name);
}

// Условие на переходе i сцены key: если оно не выполнится, куда пойдёт история? Дальше в сцене есть кнопки, переход
// без условия или конец – null (никуда не проваливается); иначе – следующая по файлу сцена ({ name }) или конец ({ name: '' })
export function fallThrough(story, key, i) {
  const sc = story.scenes[key];
  if (!sc || !sc.items[i] || sc.items[i].t !== 'jump') return null;
  for (const n of sc.items.slice(i + 1)) {
    if (n.t === 'choice' || n.t === 'end' || (n.t === 'jump' && !n.cond)) return null;
  }
  const at = story.sceneOrder.indexOf(key), next = story.sceneOrder[at + 1];
  return { name: next ? story.scenes[next].name : '' };
}
