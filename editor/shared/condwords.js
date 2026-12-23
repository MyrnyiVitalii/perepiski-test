// K5: условия «если» простыми словами из списков, без синтаксиса. Часть условия (part):
//   { kind: 'alive' | 'dead', who } – герой жив / погиб;
//   { kind: 'var', var, who?, how: 'atLeast' | 'atMost' | 'equal', value } – «доверие Ника 3 и больше»;
//   { kind: 'flag' | 'noflag', name } – история запомнила / не запомнила.
// Несколько частей – «и». «N и больше» пишется «> N−1», «N и меньше» – «< N+1»: «>=» и «<=» движок main ещё не знает.
// condFromParts → условие движка; partsOfCond → части или null (такое условие словами не собрать – меняет Claude);
// condWords → слова для экрана. Чистый модуль: без страницы и без node:*.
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
export const HOW = [['atLeast', 'и больше'], ['atMost', 'и меньше'], ['equal', 'ровно']];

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
      if (p.how === 'atLeast') return Object.assign(c, { op: '>', value: p.value - 1 });
      if (p.how === 'atMost') return Object.assign(c, { op: '<', value: p.value + 1 });
      if (p.how === 'equal') return Object.assign(c, { op: '=', value: p.value });
      return null;
    }
    default: return null;
  }
}

// части → условие движка (или null, если часть непонятна)
export function condFromParts(parts) {
  if (!Array.isArray(parts) || !parts.length || parts.length > 6) return null;
  const list = parts.map(one);
  if (list.some((x) => !x)) return null;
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
      if (c.op === '<') return Object.assign(p, { how: 'atMost', value: v - 1 });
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

function partWords(p, story) {
  switch (p.kind) {
    case 'alive': return `${p.who} ${she(story, p.who) ? 'жива' : 'жив'}`;
    case 'dead': return `${p.who} ${she(story, p.who) ? 'погибла' : 'погиб'}`;
    case 'flag': return `история запомнила: ${plain(p.name)}`;
    case 'noflag': return `история не запомнила: ${plain(p.name)}`;
    case 'var': {
      const name = plain(p.var) + (p.who ? ' ' + nameOf(p.who) : '');
      return p.how === 'equal' ? `${name} ровно ${p.value}` : `${name} ${p.value} ${p.how === 'atLeast' ? 'и больше' : 'и меньше'}`;
    }
    default: return '…';
  }
}

// условие движка → слова для экрана
export function condWords(c, story) {
  const parts = partsOfCond(c);
  if (!parts) return 'условие, которое меняют в файле серии';
  return parts.map((p) => partWords(p, story)).join(' и ');
}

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
    if (x.cond && reads(x.cond)) return true;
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
