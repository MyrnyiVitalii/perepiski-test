// Замок на кнопке: «нужно: доверие Рома >= 7», «замок: Рома тебе не верит» (план 16). Что показать на карточке кнопки:
// чьё доверие или страх, сколько нужно, какие слова увидит зритель, и откроется ли замок – от каких кнопок раньше растёт
// это доверие и какое оно бывает у этого выбора на всех путях. Точный ответ по всем сериям подряд даёт проверка сюжета
// (L1–L3, js/narrative/analyzer.js); здесь – подсказка на месте, сразу.
// Чистый модуль: без страницы и без node:*.
import { w as our } from './words.js';
import { innerNode } from './kinds.js';
import { outsOf } from './mapmodel.js';
import { chapterRef } from './chapterwords.js';
import { condWords, nameOf } from './condwords.js';
import { TRUST, FEAR, scaleOf, believers } from './scales.js';

export { TRUST, FEAR, scaleOf };
const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const plain = (s) => String(s == null ? '' : s).replace(/_/g, ' ');
// Чем можно закрыть кнопку: [{ var, heroes: [имена] | [''] }]; доверие – первым, есть всегда, если есть кому верить
export function lockScales(story) {
  const out = [], all = Object.keys(story.vars || {});
  for (const v of all) {
    const d = story.vars[v];
    const heroes = d.per === 'char' ? (d.heroes || []).filter((n) => v !== TRUST || n !== story.me) : [''];
    if (heroes.length) out.push({ var: v, heroes });
  }
  if (!all.includes(TRUST) && believers(story).length) out.push({ var: TRUST, heroes: believers(story), fresh: true });
  return out.sort((a, b) => (b.var === TRUST) - (a.var === TRUST) || (b.var === FEAR) - (a.var === FEAR));
}

// Условие замка ↔ { var, who, how: 'atLeast' | 'atMost', value }; сложнее – null (показываем словами, числа не трогаем)
export function partOfLock(c) {
  if (!c || c.type !== 'var') return null;
  const p = { var: c.var, who: c.who || '' };
  switch (c.op) {
    case '>=': return Object.assign(p, { how: 'atLeast', value: c.value });
    case '>': return Object.assign(p, { how: 'atLeast', value: c.value + 1 });
    case '<=': return Object.assign(p, { how: 'atMost', value: c.value });
    case '<': return Object.assign(p, { how: 'atMost', value: c.value - 1 });
    default: return null;
  }
}
export const condOfLock = (p) => Object.assign({ type: 'var', var: p.var }, p.who ? { who: p.who } : {}, { op: p.how === 'atMost' ? '<=' : '>=', value: p.value });

// Что увидит зритель, если своих слов у замка нет: whyNot – из движка (js/narrative/rules.js), словами и без чисел
export function autoWords(story, need, whyNot) {
  try {
    // состояние, при котором условие точно не выполнено: число – на другом краю
    const p = partOfLock(need), vars = Object.create(null);
    if (p) vars[p.who ? p.var + ':' + p.who : p.var] = p.how === 'atMost' ? p.value + 1 : p.value - 1;
    return whyNot({ vars, chars: {}, flags: {} }, need, story);
  } catch { return ''; }
}

// Замок кнопки: { on, odd, part, words – свои слова, auto – что увидит зритель без них, text – условие словами }
export function lockOf(story, o, whyNot) {
  if (!o || !o.need) return { on: false, odd: false, part: null, words: '', auto: '', text: '' };
  const part = partOfLock(o.need);
  return { on: true, odd: !part, part, words: o.lock || '', auto: whyNot ? autoWords(story, o.need, whyNot) : '', text: condWords(o.need, story) };
}

// ---- Какое число бывает у места ----
const test = (op, a, b) => (op === '>=' ? a >= b : op === '<=' ? a <= b : op === '>' ? a > b : op === '<' ? a < b : a === b);
// условие при значении v числа name героя who: true, false или null (зависит от другого)
function holds(c, name, who, v, d = 0) {
  if (!c || d > 12) return null;
  if (c.type === 'var') return c.var === name && (c.who || '') === who ? test(c.op, v, c.value) : null;
  if (c.type === 'not') { const x = holds(c.c, name, who, v, d + 1); return x === null ? null : !x; }
  if (c.type === 'and') { let r = true; for (const p of c.parts || []) { const x = holds(p, name, who, v, d + 1); if (x === false) return false; if (x === null) r = null; } return r; }
  return null;
}
const fits = (d, v) => Math.max(d.min, Math.min(d.max, v));
const applied = (d, list, name, who, v) => { for (const e of list || []) if (e.var === name && (e.who || '') === who) v = fits(d, e.op === 'set' ? e.value : v + e.value); return v; };
// Предел счёта: у числа «от 0 до миллиарда» и круга с «+1» значений без конца. MAX_WORK – на одно число одного героя,
// MAX_ALL – на всю серию; дальше ответа нет (null) – подсказка молчит
const MAX_WORK = 1e6, MAX_ALL = 1e6, memo = new WeakMap(); // разобранная серия не меняется: одно число считаем один раз
// чем серия начинается: первая – число из шапки и «До серии»; у следующих прошлое неизвестно – любое
function starts(story, name, who) {
  const d = scaleOf(story, name);
  const was = (story.before || []).filter((e) => e.var === name && (e.who || '') === who);
  if (was.length || !(story.episode > 1)) return [applied(d, was, name, who, d.start)];
  return d.max - d.min >= MAX_WORK ? null : Array.from({ length: d.max - d.min + 1 }, (_, i) => d.min + i);
}
// Значения числа name героя who у пункта item сцены key: на всех путях (условия про другое – и так, и так)
export const valuesAt = (story, key, item, name, who) => placeValues(story, key, item, name, who) || [];
// → [числа] или null – посчитать не успели
function placeValues(story, key, item, name, who) {
  if (!memo.has(story)) memo.set(story, { left: MAX_ALL, by: new Map() });
  const m = memo.get(story), ch = own(story.scenes, key) ? story.scenes[key].items[item] : null, id = name + '\u0001' + who;
  if (!ch || ch.t !== 'choice') { const all = everyValue(story, name, who, m, key, item); return all && [...all.get(key + '\u0001' + item) || []].sort((a, b) => a - b); }
  if (!m.by.has(id)) m.by.set(id, everyValue(story, name, who, m));
  const all = m.by.get(id), at = key + '\u0001' + item, v = all && (all.get(at) || []);
  if (v instanceof Set) all.set(at, Array.from(Float64Array.from(v).sort())); // замков на одном выборе несколько: по порядку – один раз
  return all && (all.get(at) || []);
}
const MOVES = new Set(['cond', 'jump', 'var', 'end', 'choice']);
// Все выборы серии (или один пункт item сцены key) → Map(сцена и пункт → числа); null – предел
function everyValue(story, name, who, m, key = null, item = -1) {
  const d = scaleOf(story, name), seen = new Map(), work = [], out = new Map(), from = starts(story, name, who);
  let left = Math.min(MAX_WORK, m.left);
  const all = left;
  if (!from) return null;
  const put = (k, v) => { if (!own(story.scenes, k)) return; let s = seen.get(k); if (!s) seen.set(k, s = new Set()); if (!s.has(v)) { s.add(v); work.push([k, v]); } };
  for (const v of from) put(story.sceneOrder[0], v);
  while (work.length) {
    const [k, v0] = work.pop(), items = story.scenes[k].items;
    let cur = new Set([v0]), stop = false;
    for (let i = 0; i < items.length && cur.size; i++) {
      if ((left -= cur.size) < 0) { m.left -= all; return null; }
      if (key === null ? items[i].t === 'choice' : k === key && i === item) { const p = k + '\u0001' + i; if (!out.has(p)) out.set(p, new Set()); for (const v of cur) out.get(p).add(v); }
      if (!MOVES.has(items[i].t)) continue; // слова и звуки число не трогают
      const next = new Set();
      let go = false;
      for (const v of cur) {
        let n = items[i], sure = true, on = true;
        while (n && n.t === 'cond') { const x = holds(n.cond, name, who, v); if (x === false) { on = false; break; } if (x === null) sure = false; n = n.node; }
        if (on && n && n.t === 'jump' && n.cond) { const x = holds(n.cond, name, who, v); if (x === false) on = false; else if (x === null) sure = false; }
        if (!on || !n) { next.add(v); continue; }
        if (n.t === 'var') { next.add(applied(d, [n], name, who, v)); if (!sure) next.add(v); continue; }
        if (n.t === 'jump') { put(n.target, v); if (!sure) next.add(v); else go = true; continue; }
        if (n.t === 'end') { if (!sure) next.add(v); else go = true; continue; }
        if (n.t === 'choice') {
          const open = n.options.filter((o) => holds(o.need, name, who, v) !== false);
          for (const o of open.length ? open : n.options.slice(-1)) put(o.target, applied(d, o.effects, name, who, v));
          go = true; continue;
        }
        next.add(v);
      }
      cur = next;
      if (go && !cur.size) stop = true;
    }
    if (!stop) { const e = outsOf(story, k); if (e.kind === 'fall') for (const t of e.targets) for (const v of cur) put(t, v); }
  }
  m.left -= all - left;
  return out;
}

// Сцены, из которых можно дойти до key (и она сама – если в неё возвращаются)
const ways = new WeakMap(); // сцена → откуда до неё доходят: замков на одном выборе бывает много
function before(story, key) {
  if (!ways.has(story)) ways.set(story, new Map());
  const m = ways.get(story);
  if (!m.has(key)) m.set(key, findBefore(story, key));
  return m.get(key);
}
function backOf(story) {
  const back = new Map();
  for (const k of story.sceneOrder) { const e = outsOf(story, k); for (const t of e.targets.concat(e.first)) { if (!back.has(t)) back.set(t, []); back.get(t).push(k); } }
  return back;
}
function findBefore(story, key) {
  const m = ways.get(story), back = m.back || (m.back = backOf(story)), out = new Set(), work = [key];
  while (work.length) for (const p of back.get(work.pop()) || []) if (!out.has(p)) { out.add(p); work.push(p); }
  return out;
}
// Что раньше этого места двигает число в нужную сторону: кнопки и строки сцен.
// → [{ label – надпись кнопки или '', delta, scene – имя сцены, key, item, opt? }]
export function sources(story, key, item, part) {
  const pre = before(story, key), out = [], up = part.how !== 'atMost';
  const mine = (e) => e.op === 'add' && e.var === part.var && (e.who || '') === part.who && (up ? e.value > 0 : e.value < 0);
  for (const k of story.sceneOrder) {
    if (k !== key && !pre.has(k)) continue;
    story.scenes[k].items.forEach((n0, i) => {
      if (k === key && !pre.has(k) && i >= item) return;
      const n = innerNode(n0), at = { scene: story.scenes[k].name, key: k, item: i };
      if (!n) return;
      if (n.t === 'var' && mine(n)) out.push(Object.assign({ label: '', delta: n.value }, at));
      if (n.t === 'choice') n.options.forEach((o, j) => {
        if (o.target !== key && !pre.has(o.target)) return;
        const d = (o.effects || []).filter(mine).reduce((a, e) => a + e.value, 0);
        if (d) out.push(Object.assign({ label: o.label || '', delta: d, opt: j }, at));
      });
    });
  }
  return out;
}
// Откроется ли замок: 'all' – у всех, 'some' – кто как читал, 'none' – ни у кого, '' – сюда не дойти или замок сложный
export function lockState(story, key, item, part) {
  if (!part) return '';
  const v = valuesAt(story, key, item, part.var, part.who), ok = v.filter((x) => (part.how === 'atMost' ? x <= part.value : x >= part.value)).length;
  return !v.length ? '' : !ok ? 'none' : ok === v.length ? 'all' : 'some';
}
// Могут ли закрыться сразу все кнопки: 'yes' – бывает, 'maybe' – замок на каждой, '' – одна всегда открыта
export function allShut(story, key, item) {
  const ch = story.scenes[key] && story.scenes[key].items[item];
  if (!ch || ch.t !== 'choice' || ch.vote || !ch.options.length || ch.options.some((o) => !o.need)) return '';
  const p = partOfLock(ch.options[0].need);
  if (!p || ch.options.some((o) => { const q = partOfLock(o.need); return !q || q.var !== p.var || q.who !== p.who; })) return 'maybe';
  const v = placeValues(story, key, item, p.var, p.who);
  if (!v) return 'maybe'; // не посчитали: замок на каждой
  return v.some((x) => ch.options.every((o) => holds(o.need, p.var, p.who, x) === false)) ? 'yes' : '';
}

// Замок по умолчанию: тот, чьё доверие раньше здесь растёт, и столько, чтобы открылось не всем
export function freshLock(story, key, item) {
  const scales = lockScales(story);
  if (!scales.length) return null;
  const s = scales[0], heroes = s.heroes.map((who) => ({ who, v: valuesAt(story, key, item, s.var, who) }));
  const x = heroes.find((q) => q.v.length > 1) || heroes[0], d = scaleOf(story, s.var);
  const value = x.v.length > 1 ? x.v[x.v.length - 1] : Math.min(d.max, (x.v.length ? x.v[0] : d.start) + 1);
  return { var: s.var, who: x.who, how: 'atLeast', value };
}

// ---- Слова подсказки под замком ----
const quote = (l) => l.map((x) => `«${x.label}» (${x.delta > 0 ? '+' : '–'}${Math.abs(x.delta)})`).join(', ');
// → { text, warn } – от каких кнопок зависит, или что замок не откроет никто
export function lockHint(story, key, item, part) {
  if (!part) return { text: '', warn: false };
  const st = lockState(story, key, item, part), src = sources(story, key, item, part), btns = src.filter((x) => x.label), rows = src.filter((x) => !x.label);
  const up = part.how !== 'atMost', later = story.episode > 1;
  const what = part.var === TRUST && part.who ? `${part.who} верит ${up ? 'больше' : 'меньше'}` : part.var === FEAR && part.who ? `${part.who} боится ${up ? 'больше' : 'меньше'}` : `${plain(part.var)}${part.who ? ' ' + nameOf(part.who) : ''} ${up ? 'больше' : 'меньше'}`;
  const from = [btns.length ? `после ${btns.length > 1 ? 'кнопок' : 'кнопки'} ${quote(btns.slice(0, 3))}${btns.length > 3 ? ` и ещё ${btns.length - 3}` : ''}` : '',
    rows.length ? `в ${rows.length > 1 ? 'главах' : 'главе'} ${[...new Set(rows.map((x) => chapterRef(story, x.key)))].slice(0, 3).join('; ')}` : ''].filter(Boolean).join(' и ');
  if (st === 'none') return { warn: true, text: src.length ? `Сейчас не откроет никто: столько не набрать. ${what} ${from}. ${our(up ? 'Уменьшите' : 'Увеличьте')} число`
    : `Сейчас не откроет никто. ${our('Добавьте')} кнопке выше: «Меняет: ${plain(part.var)}»${part.who ? `, ${part.who}` : ''}` };
  if (st === 'all') return { warn: true, text: `Сейчас откроют все, замка никто не увидит. ${our(up ? 'Увеличьте' : 'Уменьшите')} число` };
  if (!from) return { warn: false, text: later ? our('Зависит от прошлых серий') : '' };
  return { warn: false, text: `${what} ${from}${later ? our(' и в прошлых сериях') : ''}` };
}
