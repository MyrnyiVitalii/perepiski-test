// Состояние сюжета формата 2 (сюжетный движок, этап 1): кто жив, числа героев, флаги в начале серии.
// Начало серии: перенос из прошлой серии (carry), а если его нет – строка «До серии: …».
// Чистый модуль: без страницы и DOM. Копии – через JSON (structuredClone нет на старых iPhone).
import { varKey, clampVar, applyEffect, hasKey, badName } from './rules.js';

export { varKey, clampVar };

export const copyNarr = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

// Объявленные герои (из «Персонажи:»), по порядку
const declaredNames = (story) => story.charOrder.filter((n) => story.characters[n] && story.characters[n].declared);

// { chars, vars, flags } для начала серии.
//   chars – каждый объявленный герой: { alive: true } или { alive: false, at: 'ЧЧ:ММ', ep: номер серии };
//   vars  – все объявленные числа («у героев» – на каждого из d.heroes, их уже собрал format.js), значения «сначала …»;
//   flags – из переноса; без переноса пусто;
//   removed – кто удалил главного героя из группы (перенос или «До серии: удалили из группы Рома»); поле – только тогда;
//   met – незнакомцы, которые уже написали сами (только из переноса): { Сторож: true }; поле – только тогда.
// carry = { chars, vars, flags } из конца прошлой серии (уже проверенный saves.migrateCarry) или null.
// Без переноса – «До серии: …» (и в 1-й серии: там переноса не бывает, техзадание 11.9).
export function initState(story, carry = null) {
  const names = declaredNames(story);
  const chars = {};
  for (const n of names) chars[n] = { alive: true };
  const vars = {};
  for (const name of Object.keys(story.vars || {})) {
    const d = story.vars[name];
    if (d.per === 'char') for (const n of d.heroes || names) vars[varKey(name, n)] = d.start;
    else vars[name] = d.start;
  }
  const flags = {};
  const more = {}; // removed и met – только если есть что сказать
  if (carry && typeof carry === 'object') {
    // берём только то, что есть в этой серии: новый герой – жив, новое число – «сначала …»
    const cc = carry.chars && typeof carry.chars === 'object' ? carry.chars : {};
    for (const n of Object.keys(cc)) {
      const c = cc[n];
      if (hasKey(chars, n) && c && c.alive === false) chars[n] = { alive: false, at: typeof c.at === 'string' ? c.at : '', ep: c.ep | 0 };
    }
    const cv = carry.vars && typeof carry.vars === 'object' ? carry.vars : {};
    for (const k of Object.keys(cv)) {
      const v = cv[k];
      if (hasKey(vars, k) && typeof v === 'number' && isFinite(v)) vars[k] = clampVar(story, k.split(':')[0], v);
    }
    // флаги – по одному: служебные имена (__proto__ и др.) не берём, иначе подменился бы прототип объекта
    const cf = carry.flags && typeof carry.flags === 'object' ? carry.flags : {};
    for (const k of Object.keys(cf)) if (!badName(k) && cf[k] === true) flags[k] = true;
    if (typeof carry.removed === 'string' && carry.removed) more.removed = carry.removed;
    // с кем уже познакомились: только незнакомцы этой серии («не знакомы»)
    const cm = carry.met && typeof carry.met === 'object' ? carry.met : {};
    for (const k of Object.keys(cm)) if (cm[k] === true && hasKey(story.characters, k) && story.characters[k].stranger) more.met = Object.assign({}, more.met, { [k]: true });
  } else {
    // «До серии: погиб Дэн, страх Вики = 6» – когда серию открыли без прошлой
    // (необъявленные имена и числа пропускаем – о них уже сказала проверка в format.js)
    const st = { chars, vars, flags, time: '' };
    for (const e of story.before || []) {
      // смерть до серии: время неизвестно, серия – прошлая
      if (e.op === 'kill') { if (hasKey(chars, e.who)) chars[e.who] = { alive: false, at: '', ep: Math.max(0, (story.episode || 1) - 1) }; continue; }
      if (e.op === 'removed') { applyEffect(more, e, story); continue; }
      if (hasKey(vars, varKey(e.var, e.who))) applyEffect(st, e, story);
    }
  }
  return Object.assign({ chars, vars, flags }, more);
}

// Что изменилось у героев за один шаг (тап или кнопка) – для плашки «Вики · страх ↑» (техзадание 11.10).
// before / after – state.vars до и после шага; chars – state.chars после шага.
// Только числа «у героев» (общие, вроде «уровень», – нет); погибшие не показываются; без чисел, только направление.
// Порядок – герои как в «Персонажи:», у одного героя – числа как в «Переменные:». Ответ: [{ hero, name, dir: 1 | -1 }]
export function heroChanges(story, before, after, chars) {
  const out = [];
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return out;
  const perChar = Object.keys(story.vars || {}).filter((name) => story.vars[name] && story.vars[name].per === 'char');
  for (const hero of story.charOrder || []) {
    if (hasKey(chars, hero) && chars[hero] && chars[hero].alive === false) continue;
    for (const name of perChar) {
      const k = varKey(name, hero);
      if (!hasKey(before, k) || !hasKey(after, k)) continue;
      const a = before[k], b = after[k];
      if (typeof a !== 'number' || typeof b !== 'number' || a === b) continue;
      out.push({ hero, name, dir: b > a ? 1 : -1 });
    }
  }
  return out;
}

// Плашка (C8b): новые изменения, пока плашка видна, идут в ту же плашку. Тот же герой и то же число – последнее
// направление на прежнем месте; новые – в конец. Ответ – новый список (старый не меняется)
export function mergeChanges(list, more) {
  const out = (list || []).map((c) => ({ hero: c.hero, name: c.name, dir: c.dir }));
  for (const c of more || []) {
    const old = out.find((x) => x.hero === c.hero && x.name === c.name);
    if (old) old.dir = c.dir;
    else out.push({ hero: c.hero, name: c.name, dir: c.dir });
  }
  return out;
}

// Строки плашки: не больше max, остальные – одной строкой «и ещё N» (техзадание 11.11). Ответ { rows, more }
export function bannerRows(list, max = 3) {
  const all = list || [];
  return all.length <= max ? { rows: all.slice(), more: 0 } : { rows: all.slice(0, max), more: all.length - max };
}

// Экран «Герои» (C8b): кого показать и что. Герой есть на экране, если он объявлен, не «не в чате», у него есть
// числа «у героев» и он уже писал в чат или погиб (будущих героев не выдаём). Порядок – как в «Персонажи:».
// Ответ: [{ name, alive, at, gender: 'ж' | 'м' | '', about, bars: [{ name, value, pct, dir }], last }];
// у погибшего bars пустой; dir – куда число сдвинулось последний раз (state.lastDir: 1, -1, 0 – не менялось);
// last – последнее сообщение героя (сама строка из state.log, не копия: только читать) или null
export function heroCards(story, state) {
  const s = state || {};
  const perChar = Object.keys(story.vars || {}).filter((n) => story.vars[n] && story.vars[n].per === 'char');
  const log = Array.isArray(s.log) ? s.log : [];
  const out = [];
  for (const name of story.charOrder || []) {
    const c = story.characters && story.characters[name];
    if (!c || !c.declared || c.outside) continue;
    const keys = perChar.filter((v) => hasKey(s.vars, varKey(v, name)));
    if (!keys.length) continue;
    const ch = hasKey(s.chars, name) ? s.chars[name] : null;
    const alive = !(ch && ch.alive === false);
    let last = null;
    for (let i = log.length - 1; i >= 0 && !last; i--) {
      const it = log[i];
      if (it && it.t === 'msg' && it.who === name) last = it;
    }
    if (alive && !last) continue;
    const bars = !alive ? [] : keys.map((v) => {
      const d = story.vars[v], value = s.vars[varKey(v, name)];
      const span = d.max - d.min;
      const dir = s.lastDir && hasKey(s.lastDir, varKey(v, name)) ? s.lastDir[varKey(v, name)] : 0;
      return { name: v, value, pct: span > 0 ? Math.max(0, Math.min(100, Math.round(((value - d.min) / span) * 100))) : 0, dir: dir === 1 || dir === -1 ? dir : 0 };
    });
    out.push({ name, alive, at: alive ? '' : (ch.at || ''), gender: c.gender === 'ж' || c.gender === 'м' ? c.gender : '', about: c.about || '', bars, last });
  }
  return out;
}
