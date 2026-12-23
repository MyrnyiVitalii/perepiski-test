// Реестр механик формата 2 (сюжетный движок, этап 1): действия и условия – в одном месте.
// Действия: [страх Инга +2], [страх Инга = 5], [погиб Дэн], [удалили из группы Рома], [вернули в группу Инга],
// «меняет: …» у кнопки, «До серии: …».
// Условия: «если жив Вики», «если страх Вики >= 5», «если живы >= 3 из …», «не …», «… и …».
// Новая механика = одна запись в EFFECTS или CONDITIONS + строка в обоих файлах формата.
// Чистый модуль: без страницы и DOM, работает и в Node. Ничего не импортирует.

// Ключ числа в состоянии: 'страх:Вики' (у каждого героя своё) или 'уровень' (одно на историю)
export const varKey = (name, who) => (who ? name + ':' + who : name);

// Своё поле объекта, без унаследованных: флаг «toString» или число «constructor» не должны читаться как есть
// (проверка безопасности 20.12.2026). Object.hasOwn нет на старых iPhone.
export const hasKey = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
// Служебные имена объектов JS (__proto__, constructor, toString…): так нельзя звать героя, число, флаг и код решения
export const BAD_NAMES = Object.getOwnPropertyNames(Object.prototype).concat(['__proto__', 'constructor', 'prototype']);
export const badName = (s) => BAD_NAMES.indexOf(s) >= 0;

// Число в пределах объявления «0–10»
export function clampVar(story, name, value) {
  const d = story && hasKey(story.vars, name) ? story.vars[name] : null;
  const v = Math.round(Number(value) || 0);
  return d ? Math.max(d.min, Math.min(d.max, v)) : v;
}

const startOf = (story, name) => (story && hasKey(story.vars, name) ? story.vars[name].start : 0);
const isAlive = (state, who) => !(hasKey(state.chars, who) && state.chars[who] && state.chars[who].alive === false);
const OPS = ['>=', '<=', '>', '<', '='];
function compare(a, op, b) {
  switch (op) {
    case '>=': return a >= b;
    case '<=': return a <= b;
    case '>': return a > b;
    case '<': return a < b;
    default: return a === b;
  }
}
// «слов_тревоги» → «слов тревоги»: имена чисел на экране – без подчёркиваний
const plain = (s) => String(s || '').replace(/_/g, ' ');
const genderOf = (story, who) => (story && hasKey(story.characters, who) ? story.characters[who].gender || '' : '');
const signed = (n) => (n >= 0 ? '+' + n : String(n));
const whoPart = (x) => (x.who ? ' ' + x.who : '');

// ---------- Действия ----------
// apply(state, e, story) меняет state и возвращает true, если что-то изменилось (повторная смерть – false)
export const EFFECTS = {
  add: {
    apply(state, e, story) {
      const k = varKey(e.var, e.who);
      const old = hasKey(state.vars, k) ? state.vars[k] : startOf(story, e.var);
      state.vars[k] = clampVar(story, e.var, old + e.value);
      return state.vars[k] !== old;
    },
    reads: (e) => ['var:' + varKey(e.var, e.who)],
    writes: (e) => ['var:' + varKey(e.var, e.who)],
    label: (e) => e.var + whoPart(e) + ' ' + signed(e.value),
  },
  set: {
    apply(state, e, story) {
      const k = varKey(e.var, e.who);
      const old = state.vars[k];
      state.vars[k] = clampVar(story, e.var, e.value);
      return state.vars[k] !== old;
    },
    reads: () => [],
    writes: (e) => ['var:' + varKey(e.var, e.who)],
    label: (e) => e.var + whoPart(e) + ' = ' + e.value,
  },
  kill: {
    // время смерти – время из [время] (по нему профиль покажет «был(а) в сети в …»), серия – номер этой серии
    apply(state, e, story) {
      if (!isAlive(state, e.who)) return false;
      state.chars[e.who] = { alive: false, at: state.time || '', ep: (story && story.episode) || 0 };
      return true;
    },
    reads: () => [],
    writes: (e) => ['char:' + e.who],
    label: (e) => 'погиб ' + e.who,
  },
  // [удалили из группы Рома] и [вернули в группу Инга] (22.12.2026): state.removed – кто удалил главного героя; поле есть,
  // только пока он вне группы. Повтор ничего не меняет
  removed: {
    apply(state, e) { if (state.removed) return false; state.removed = e.who; return true; },
    reads: () => [],
    writes: () => ['group'],
    label: (e) => 'удалили из группы ' + e.who,
  },
  returned: {
    apply(state) { if (!state.removed) return false; delete state.removed; return true; },
    reads: () => [],
    writes: () => ['group'],
    label: (e) => 'вернули в группу ' + e.who,
  },
};

// Почему закрыта кнопка, когда условие на число не выполнено: словами зрителя. more – числу не хватает (true) или его
// слишком много. «Доверие» и «страх» – своими словами, другие числа – названием. Глаголы – без рода героя
function numWhy(c, more, story) {
  const me = !!c.who && (c.who === 'Я' || (story && c.who === story.me));
  if (c.var === 'доверие' && c.who && !me) return more ? c.who + ' тебе не верит' : c.who + ' слишком тебе верит';
  if (c.var === 'страх' && c.who) {
    if (me) return more ? 'Ты пока не боишься' : 'Ты слишком боишься';
    return c.who + (more ? ' пока не боится' : ' слишком боится');
  }
  const what = plain(c.var), who = c.who && !me ? c.who + ': ' : '';
  return who + (who ? (more ? 'не хватает – ' : 'слишком много – ') : (more ? 'Не хватает: ' : 'Слишком много: ')) + what;
}
// Не хватает ли числу: op и value условия, которое не выполнено при значении now
const needMore = (op, value, now) => op === '>=' || op === '>' || (op === '=' && now < value);

// ---------- Условия ----------
// why(state, c, story) – почему условие «нужно: …» не выполнено, для зрителя (кнопка с замком); '' – своих слов нет
export const CONDITIONS = {
  alive: {
    test: (state, c) => isAlive(state, c.who), reads: (c) => ['char:' + c.who], label: (c) => 'жив ' + c.who,
    why: (state, c, story) => { const g = genderOf(story, c.who); return c.who + (g === 'ж' ? ' погибла' : g === 'м' ? ' погиб' : ' – уже нет в живых'); },
  },
  dead: {
    test: (state, c) => !isAlive(state, c.who), reads: (c) => ['char:' + c.who], label: (c) => 'погиб ' + c.who,
    why: (state, c, story) => { const g = genderOf(story, c.who); return c.who + (g === 'ж' ? ' ещё жива' : g === 'м' ? ' ещё жив' : ' – ещё в живых'); },
  },
  var: {
    test(state, c, story) {
      const k = varKey(c.var, c.who);
      return compare(hasKey(state.vars, k) ? state.vars[k] : startOf(story, c.var), c.op, c.value);
    },
    reads: (c) => ['var:' + varKey(c.var, c.who)],
    label: (c) => c.var + whoPart(c) + ' ' + c.op + ' ' + c.value,
    why(state, c, story) {
      const k = varKey(c.var, c.who);
      return numWhy(c, needMore(c.op, c.value, hasKey(state.vars, k) ? state.vars[k] : startOf(story, c.var)), story);
    },
  },
  aliveCount: {
    test: (state, c) => compare(c.of.filter((n) => isAlive(state, n)).length, c.op, c.value),
    reads: (c) => c.of.map((n) => 'char:' + n),
    label: (c) => 'живы ' + c.op + ' ' + c.value + ' из ' + c.of.join(', '),
    why: (state, c) => (needMore(c.op, c.value, c.of.filter((n) => isAlive(state, n)).length) ? 'Вас осталось слишком мало' : 'Вас ещё слишком много'),
  },
  not: {
    test: (state, c, story) => !testCondition(state, c.c, story),
    reads: (c) => readsOf(c.c),
    label: (c) => 'не ' + (c.c.type === 'and' ? '(' + labelOf(c.c) + ')' : labelOf(c.c)),
    // «не страх Рома > 5» – то же, что «страх Рома <= 5»: переворачиваем и спрашиваем снова
    why(state, c, story) {
      const x = c.c, turn = { alive: 'dead', dead: 'alive' }[x.type];
      if (turn) return whyNot(state, { type: turn, who: x.who }, story);
      const op = { '>=': '<', '<': '>=', '>': '<=', '<=': '>' }[x.op];
      return op ? whyNot(state, Object.assign({}, x, { op }), story) : '';
    },
  },
  and: {
    test: (state, c, story) => c.parts.every((p) => testCondition(state, p, story)),
    reads(c) {
      // одним списком, без spread и concat в цикле: частей может быть очень много
      const all = [];
      for (const p of c.parts) for (const x of readsOf(p)) all.push(x);
      return all;
    },
    label: (c) => c.parts.map(labelOf).join(' и '),
    // причина – у первой части, которая не выполнена
    why: (state, c, story) => { const p = c.parts.find((x) => !testCondition(state, x, story)); return p ? whyNot(state, p, story) : ''; },
  },
};

// Вид действия: у строки сцены [погиб …] – t 'kill', у остальных – op
const effOp = (e) => e.op || (e.t === 'kill' ? 'kill' : '');

const effDef = (e) => (hasKey(EFFECTS, effOp(e)) ? EFFECTS[effOp(e)] : null);
const condDef = (c) => (hasKey(CONDITIONS, c.type) ? CONDITIONS[c.type] : null);

export function applyEffect(state, e, story) {
  const def = effDef(e);
  return def ? def.apply(state, e, story) : false;
}

// Условие любого вида, в том числе старые «флаг» / «не флаг» внутри «и» и «не»
export function testCondition(state, c, story) {
  if (!c) return true;
  const def = condDef(c);
  if (def) return def.test(state, c, story);
  if (c.type === 'flag') return !!(hasKey(state.flags, c.name) && state.flags[c.name]) !== !!c.neg;
  return false; // 'invalid' – строка с ошибкой разбора
}

// Почему условие не выполнено – короткая причина для зрителя (кнопка с замком без строки «замок:»). У флагов своих слов
// нет (их имена – для автора): общая фраза, а проверка сюжета просит написать «замок:»
export const WHY_COMMON = 'Сейчас так нельзя';
export function whyNot(state, c, story) {
  const def = c ? condDef(c) : null;
  return (def && def.why ? def.why(state, c, story) : '') || WHY_COMMON;
}

// Для проверки сюжета: что читает и что меняет строка ('var:страх:Вики', 'char:Дэн', 'flag:имя')
export function readsOf(x) {
  if (!x) return [];
  if (x.type) {
    if (condDef(x)) return condDef(x).reads(x);
    return x.type === 'flag' ? ['flag:' + x.name] : [];
  }
  const def = effDef(x);
  return def ? def.reads(x) : [];
}
export function writesOf(x) {
  const def = x && !x.type ? effDef(x) : null;
  return def ? def.writes(x) : [];
}

// Подпись для тестовой панели: «страх Вики +2», «жив Вики и не позвала_помочь»
export function labelOf(x) {
  if (!x) return '';
  if (x.type) {
    if (condDef(x)) return condDef(x).label(x);
    if (x.type === 'flag') return (x.neg ? 'не ' : '') + x.name;
    return x.text || '';
  }
  const def = effDef(x);
  return def ? def.label(x) : '';
}

// ---------- Разбор текста ----------
// decl = { vars } – объявленные числа (story.vars). Имена героев здесь не проверяются – это делает format.js
// после разбора всего файла. Ответ: { effect } или { error, code }.
const KILL_RE = /^(погиб|погибла)\s+(.+)$/i;
// имя числа и герой не начинаются с «=», «+», «-»: иначе «шум = -1» читалось как герой «=» и «-1» (K7b)
const VAR_EFFECT_RE = /^([^\s=+-]+)(?:\s+([^\s=+-].*?))?\s*(?:([+-])\s*(\d+)|=\s*(-?\d+))$/;
const TRUST_HINT = 'В формате 2 доверие – обычное число: объявите «- доверие: у героев, 0–10, сначала 5» в блоке «Переменные:»';

export function parseEffect(text, decl) {
  const s = String(text).trim().replace(/\s+/g, ' ');
  let m = s.match(KILL_RE);
  if (m) return { effect: { op: 'kill', who: m[2].trim() } };
  m = s.match(VAR_EFFECT_RE);
  if (!m) return { error: `Не понял «${s}»: нужно «страх Вики +2», «страх Вики = 5» или «погибла Вики»`, code: 'S1' };
  const name = m[1].toLowerCase();
  const d = decl && hasKey(decl.vars, name) ? decl.vars[name] : null;
  if (!d) {
    if (name === 'доверие') return { error: TRUST_HINT, code: 'V4' };
    return { error: `Нет числа «${m[1]}»: его нужно объявить в блоке «Переменные:»`, code: 'V1' };
  }
  const who = (m[2] || '').trim();
  if (d.per === 'char' && !who) return { error: `«${name}» – у каждого героя своё: нужно имя («${name} Вики +1»)`, code: 'S1' };
  if (d.per !== 'char' && who) return { error: `«${name}» – одно число на всю историю, имя героя не нужно`, code: 'S1' };
  if (m[5] != null) return { effect: { op: 'set', var: name, who, value: parseInt(m[5], 10) } };
  return { effect: { op: 'add', var: name, who, value: (m[3] === '-' ? -1 : 1) * parseInt(m[4], 10) } };
}

// Условие. Ответ: { cond } | { error, code } | null.
// null – обычный флаг или «не флаг»: такие строки разбирает сам parser.js, как в формате 1.
export function parseCondition(text, decl) {
  const r = parseNeed(text, decl);
  return r.cond && r.cond.type === 'flag' ? null : r;
}
// То же условие, но и флаги – здесь: строка «нужно:» под кнопкой (кнопка с замком). Ответ: { cond } | { error, code }
export function parseNeed(text, decl) {
  const s = String(text).trim().replace(/\s+/g, ' ');
  const parts = s.split(/\s+и\s+/i);
  let r;
  if (parts.length > 1) {
    const list = [];
    for (const p of parts) {
      const one = condAtom(p, decl);
      if (one.error) return one;
      list.push(one.cond);
    }
    r = { cond: { type: 'and', parts: list } };
  } else r = condAtom(s, decl);
  return r;
}

const OP_RE = '(>=|<=|>|<|=)';
const ALIVE_COUNT_RE = new RegExp('^живы\\s*' + OP_RE + '\\s*(\\d+)\\s+из\\s+(.+)$', 'i');
// имя числа и герой не начинаются со знака сравнения: иначе «шум >= 2» читалось как герой «>» и «= 2», а «шум>=2» –
// как число «шум>» (K7b)
const VAR_COND_RE = new RegExp('^([^\\s<>=]+)(?:\\s+([^\\s<>=].*?))?\\s*' + OP_RE + '\\s*(-?\\d+)$');

// «не не жив Вики»: все «не» в начале снимаем сразу и считаем (чётное число – условие как есть).
// Без рекурсии: глубину не задаёт текст истории (тысячи «не» не уронят стек – проверка 20.12.2026)
function condAtom(s, decl) {
  s = s.trim();
  const nm = s.match(/^((?:не\s+)+)(\S.*)$/i);
  if (!nm) return condBase(s, decl);
  const neg = nm[1].trim().split(/\s+/).length % 2 === 1;
  const inner = condBase(nm[2].trim(), decl);
  if (inner.error || !neg) return inner;
  if (inner.cond.type === 'flag') return { cond: { type: 'flag', name: inner.cond.name, neg: !inner.cond.neg } };
  return { cond: { type: 'not', c: inner.cond } };
}

function condBase(s, decl) {
  let m = s.match(/^(жив|жива)\s+(.+)$/i);
  if (m) return { cond: { type: 'alive', who: m[2].trim() } };
  m = s.match(/^(погиб|погибла)\s+(.+)$/i);
  if (m) return { cond: { type: 'dead', who: m[2].trim() } };
  m = s.match(ALIVE_COUNT_RE);
  if (m) {
    const of = m[3].split(',').map((x) => x.trim()).filter(Boolean);
    if (!of.length) return { error: `Нет имён после «из»: «${s}»`, code: 'S1' };
    return { cond: { type: 'aliveCount', of, op: m[1], value: parseInt(m[2], 10) } };
  }
  m = s.match(VAR_COND_RE);
  if (m && OPS.indexOf(m[3]) >= 0) {
    const name = m[1].toLowerCase();
    const d = decl && hasKey(decl.vars, name) ? decl.vars[name] : null;
    if (!d) {
      if (name === 'доверие') return { error: TRUST_HINT, code: 'V4' };
      return { error: `Нет числа «${m[1]}»: его нужно объявить в блоке «Переменные:»`, code: 'V1' };
    }
    const who = (m[2] || '').trim();
    if (d.per === 'char' && !who) return { error: `«${name}» – у каждого героя своё: нужно имя («${name} Вики >= 3»)`, code: 'S1' };
    if (d.per !== 'char' && who) return { error: `«${name}» – одно число на всю историю, имя героя не нужно`, code: 'S1' };
    return { cond: { type: 'var', var: name, who, op: m[3], value: parseInt(m[4], 10) } };
  }
  if (/^\S+$/.test(s)) return { cond: { type: 'flag', name: s, neg: false } };
  return { error: `Не понял условие «${s}»`, code: 'S1' };
}
