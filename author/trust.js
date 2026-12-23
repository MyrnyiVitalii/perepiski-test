// Доверие в своей истории: кнопка, которая открывается не всем («нужно: доверие Гоша >= 7», «замок: …»), и кнопки, от
// которых доверие растёт или падает («меняет: доверие Гоша +2»). Число заводится само при первой такой кнопке.
// Здесь же – откроется ли замок: какое доверие бывает у выбора на всех путях. Чистый модуль: без страницы.
import { lineEdit } from './rooms.js';
import { optionBlock } from '../editor/shared/optionops.js';
import { innerNode } from '../editor/shared/kinds.js';
import { outsOf } from '../editor/shared/mapmodel.js';

export const TRUST = 'доверие', MIN = 0, MAX = 10, START = 5;
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
// Чьё доверие бывает: все, кроме главного героя и тех, кого он не знает
export const trusters = (story) => story.charOrder.filter((n) => n !== story.me && story.characters[n].declared && !story.characters[n].outside);
export const trustLine = (names) => `- ${TRUST}: у героев ${names.join(', ')}, ${MIN}–${MAX}, сначала ${START}`;
export const TRUST_RE = /^\s*-\s*доверие\s*:/i;

// Замок и изменения этой кнопки: { lock: { who, min, words } | null, gives: [{ who, delta }], odd } – odd: замок сложнее,
// чем умеет телефон (сделан на компьютере), его не трогаем
export function trustOf(opt) {
  const n = opt.need, one = n && n.type === 'var' && n.var === TRUST && n.who && (n.op === '>=' || n.op === '≥');
  return { lock: one ? { who: n.who, min: n.value, words: opt.lock || '' } : null, odd: !!n && !one,
    gives: (opt.effects || []).filter((e) => e.op === 'add' && e.var === TRUST && e.who).map((e) => ({ who: e.who, delta: e.value })) };
}

// x: { scene, i, opt, lock, gives } – lock и gives целиком, как должны стать; undefined – не трогать
export function setTrust(engine, text, x) {
  return lineEdit(engine, text, (doc, story, items, E, spans) => {
    const node = has(story.scenes, x.scene) && story.scenes[x.scene].items[x.i], o = node && node.t === 'choice' && node.options[x.opt];
    if (!o) return { ok: false, code: 'stale' };
    const b = optionBlock(doc, o), rows = [], key = (j) => (/^\s*([а-яё]+)\s*:/i.exec(doc.lines[j].text) || ['', ''])[1].toLowerCase();
    let last = b.first;
    for (let j = b.first + 1; j < b.end; j++) {
      const k = key(j), t = doc.lines[j].text;
      if (x.lock !== undefined && (k === 'нужно' || k === 'замок')) { E.del.add(j); continue; }
      if (x.gives !== undefined && k === 'меняет') {
        // остальное, что меняет эта кнопка, – как было
        const rest = t.replace(/^\s*меняет\s*:/i, '').split(',').map((s) => s.trim()).filter((s) => s && !/^доверие\s/i.test(s));
        if (rest.length) { E.repl.set(j, '  меняет: ' + rest.join(', ')); last = j; } else E.del.add(j);
        continue;
      }
      last = j;
    }
    if (x.gives && x.gives.length) rows.push('  меняет: ' + x.gives.map((g) => `${TRUST} ${g.who} ${g.delta < 0 ? '-' : '+'}${Math.abs(g.delta)}`).join(', '));
    if (x.lock) rows.push(`  нужно: ${TRUST} ${x.lock.who} >= ${x.lock.min}`, ...(x.lock.words ? [`  замок: ${x.lock.words}`] : []));
    if (rows.length) E.put(last, ...rows);
    if (rows.length && !has(story.vars, TRUST)) {
      const top = Math.min(...[...spans.values()].map((s) => s.header));
      let at = -1, end = 0;
      for (let j = 0; j < top; j++) { const t = doc.lines[j].text; if (/^\s*переменные(?:\s*:)?\s*$/i.test(t)) at = j; if (t.trim()) end = j; }
      if (at >= 0) E.put(at, trustLine(trusters(story))); else E.put(end, 'Переменные:', trustLine(trusters(story)));
    }
  });
}

// ---- Откроется ли ----
// Какое доверие героя who может быть, когда читатель дошёл до выбора в сцене scene: набор чисел.
// Кнопка с замком по этому же герою пропускает только тех, у кого хватает
// use.left – предел счёта: у доверия «от 0 до миллиарда» и круга с «+1» чисел без конца. Кончился – посчитано не всё
export function trustAt(story, scene, who, use = { left: 2e5 }) {
  const d = has(story.vars, TRUST) ? story.vars[TRUST] : { min: MIN, max: MAX, start: START };
  const seen = new Map(), work = [], fit = (v) => Math.max(d.min, Math.min(d.max, v));
  const put = (k, v) => { if (!has(story.scenes, k)) return; const s = seen.get(k) || new Set(); if (s.has(v)) return; s.add(v); seen.set(k, s); work.push([k, v]); };
  const out = new Set();
  put(story.sceneOrder[0], d.start);
  while (work.length && use.left > 0) {
    const [k, v0] = work.pop();
    use.left -= story.scenes[k].items.length + 1;
    let v = v0, stop = false;
    for (const n of story.scenes[k].items) {
      if (n.t === 'var' && n.var === TRUST && n.who === who) v = fit(n.op === 'set' ? n.value : v + n.value);
      if (n.t === 'jump') { put(n.target, v); if (!n.cond) { stop = true; break; } }
      if (n.t === 'choice') {
        if (k === scene) out.add(v);
        for (const o of n.options) {
          const t = trustOf(o);
          if (t.lock && t.lock.who === who && v < t.lock.min) continue;
          put(o.target, fit(v + t.gives.filter((g) => g.who === who).reduce((a, g) => a + g.delta, 0)));
        }
        stop = true; break;
      }
      if (n.t === 'end') { stop = true; break; }
    }
    if (!stop) for (const t of outsOf(story, k).targets) put(t, v);
  }
  return [...out].sort((a, b) => a - b);
}
// Кнопки, после которых герой верит больше, – те, что можно нажать до выбора в scene: [{ label, delta }]
export function trustFrom(story, scene, who) {
  // сцены, из которых можно дойти до этой, – одним обходом назад
  const back = new Map(), ahead = new Set(has(story.scenes, scene) ? [scene] : []), go = [...ahead];
  for (const k of Object.keys(story.scenes)) { const e = outsOf(story, k); for (const t of [...e.targets, ...e.first]) { if (!back.has(t)) back.set(t, []); back.get(t).push(k); } }
  while (go.length) for (const k of back.get(go.pop()) || []) if (!ahead.has(k)) { ahead.add(k); go.push(k); }
  const out = [];
  for (const k of story.sceneOrder) for (const n0 of story.scenes[k].items) {
    const n = innerNode(n0);
    if (!n || n.t !== 'choice') continue;
    for (const o of n.options) for (const g of trustOf(o).gives) if (g.who === who && g.delta > 0 && ahead.has(o.target)) out.push({ label: o.label, delta: g.delta });
  }
  return out;
}
// 'all' – откроют все, 'some' – кто как читал, 'none' – никто
export function lockState(story, scene, lock) {
  const use = { left: 2e5 }, v = trustAt(story, scene, lock.who, use);
  if (use.left <= 0) return 'some'; // чисел слишком много – точно не скажем
  if (!v.length) return 'none';
  const ok = v.filter((x) => x >= lock.min).length;
  return !ok ? 'none' : ok === v.length ? 'all' : 'some';
}
// Выборы, где не нажать ни одной кнопки: у каждой замок → [{ scene, i }]
export function shutChoices(story) {
  const out = [];
  for (const k of story.sceneOrder) story.scenes[k].items.forEach((n, i) => { if (n.t === 'choice' && n.options.length && n.options.every((o) => o.need)) out.push({ scene: k, i }); });
  return out;
}
