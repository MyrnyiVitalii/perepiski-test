// Проверка сюжета формата 2 (сюжетный движок, этап 1, техзадание 6 и 11.3 п. 2): каждый путь каждой серии
// проходится настоящим StoryRunner, observer видит каждую строку. Серия n+1 идёт от каждого разного конца серии n
// и от «без переноса» («До серии»). Правила этапа 1: S1–S5, V1–V4, P1, P2, P3, D1, G2, R1 (R1 – пока предупреждение).
// Этап 2 (C15, техзадание 7, разделы 7, 8, 16.1): предел начал серии с выборкой (S6), P4 (повтор голосования прошлой
// серии), P6 (канон = утверждённый итог, opts.votes), N1 (концовки последней серии).
// Этап 3 (K7a): сжатие состояний – развилки сравниваются только по тому, что дальше ещё читают (liveSets).
// План 16 (22.12.2026): кнопки с замком – L1, L2, L3 (lockRules, lockEnd); главный герой вне группы и незнакомцы – U1, U2,
// U3 (observe, optionRules).
// Остальные правила (D2, D3, G1, G3, N2, R2, B1) – этап 4.
// Чистый модуль: без страницы и DOM; его зовут проверить_сюжет.mjs и проверить_приложение.mjs.
import { StoryRunner } from './runner.js';
import { hasKey, readsOf, writesOf, testCondition, WHY_COMMON } from './rules.js';
import { LETTERS, VOTES_SCHEMA, letterIndex, parseVotesFile, voteResult, voteId, voteProblem } from './votes.js';

const MAX_CHOICES_ON_PATH = 200; // больше кнопок на одном пути – значит, круг без выхода (S5)
const MAX_STATES = 20000;        // предел разных развилок на одну серию: дальше – предупреждение, а не зависание
const MAX_MS = 60000;            // и предел времени на весь сериал
const MAX_STARTS = 1000;         // больше начал у серии – проходится выборка из них (S6); в техзадании 300, поднято до 1000
                                 // (решение координатора 20.12)
const LOOP_AFTER = 256;          // после стольких шагов без кнопок начинаем искать повтор состояния (круг)
const STEPS_MAX = 5000;          // столько шагов подряд без кнопок – уже круг (в серии всего несколько сотен строк)
const LOOPS_MAX = 20000;         // сколько состояний кругов помнить на серию: дальше круг просто проходится ещё раз
const LIVE_WORK = 3000000;      // предел счёта живых чисел и флагов: больше – живым считается всё, что серии читают
const LOG_KEEP = 60;             // сколько последних сообщений ленты держит копия хода у развилки
const VISIBLE = ['msg', 'system', 'author', 'voice', 'date', 'react', 'edit', 'pin', 'result', 'because', 'removed', 'returned'];
const MESSAGE = ['msg', 'voice', 'author', 'system', 'result', 'because', 'removed', 'returned'];
const LOCK_LONG = 60; // причина на закрытой кнопке длиннее – на телефоне уже не читают (L2)
// виды концов пути (N1): хорошая концовка, плохая, всё остальное ([конец] без вида, голосование)
const KIND_GOOD = 1, KIND_BAD = 2, KIND_OTHER = 4;
const SPEAK = ['msg', 'react', 'edit', 'pin'];

const inner = (n) => { while (n && n.t === 'cond') n = n.node; return n; };

// Ход по сценам: куда можно попасть из сцены (переходы, кнопки, «провал» в следующую сцену)
function sceneGraph(story) {
  const g = {};
  story.sceneOrder.forEach((key, i) => {
    const out = new Set();
    let falls = true;
    for (const n0 of story.scenes[key].items) {
      const n = inner(n0);
      if (!n) continue;
      const uncond = n0.t !== 'cond' && !(n.t === 'jump' && n.cond);
      if (n.t === 'jump') { out.add(n.target); if (uncond) { falls = false; break; } }
      if (n.t === 'choice') { for (const o of n.options) out.add(o.target); falls = false; break; }
      if (n.t === 'end' && uncond) { falls = false; break; }
    }
    if (falls && i + 1 < story.sceneOrder.length) out.add(story.sceneOrder[i + 1]);
    g[key] = [...out].filter((t) => hasKey(story.scenes, t));
  });
  return g;
}

// Сцены, достижимые за depth шагов (с глубиной): { сцена: шаг }
function within(g, start, depth) {
  const d = { [start]: 1 };
  let front = [start];
  for (let k = 2; k <= depth; k++) {
    const next = [];
    for (const s of front) for (const t of g[s] || []) if (!hasKey(d, t)) { d[t] = k; next.push(t); }
    front = next;
  }
  return d;
}
const msgCount = (story, key) => story.scenes[key].items.filter((n) => { const x = inner(n); return x && x.t === 'msg'; }).length;

// ---------- Сжатие состояний (K7a) ----------
// «Живые» числа и флаги места (сцена, строка) – те, что ещё могут повлиять на ход или проверку после него:
//   – их читает условие, до которого отсюда можно дойти, и по пути их не переписывают ([страх Инга = 5], [флаг …]);
//   – их читают следующие серии (after – живые в начале следующей серии: туда идёт перенос);
//   – их меняют в круге сцен, до которого отсюда можно дойти: иначе круг с растущим числом выглядел бы как «вернулись
//     в то же место», и S5 «круг без выхода» и число путей были бы другими.
// Остальное ход не видит (правила D1, G2, N1, P2, R1 смотрят на живых и погибших, темноту, линии, «запомнится» – они
// в ключе целиком), поэтому два состояния, разные только в неживом, дают одни и те же строки, ошибки и концы.
// Считаем с запасом: условие «может выполниться» всегда, кнопка ведёт по любому варианту. Лишнее живое – только больше
// развилок, а не пропущенная ошибка. Доказательство сравнением с полным перебором – T23. Новое правило, которое смотрит
// на число или флаг не через условие, – добавить это число сюда
// Ответ: { place(scene, index), end, start } – списки { vars, flags } и Set 'var:…' | 'flag:…' в начале серии
// Круг, в котором состояние растёт без конца (число до 100 000, линии голосований), обрывается на MAX_CHOICES_ON_PATH
// кнопках: что нашлось до обрыва, зависит от порядка обхода. Такой сериал проверяем заново полным перебором (TOO_DEEP) –
// ответ тот же, что без сжатия
const TOO_DEEP = { tooDeep: true };
const isNarr = (x) => x.startsWith('var:') || x.startsWith('flag:');
const lists = (set) => ({
  vars: [...set].filter((x) => x.startsWith('var:')).map((x) => x.slice(4)).sort(),
  flags: [...set].filter((x) => x.startsWith('flag:')).map((x) => x.slice(5)).sort(),
});
// Что меняет строка (у выбора – все кнопки)
function writesAt(n) {
  if (!n) return [];
  if (n.t === 'var') return writesOf(n).filter(isNarr);
  if (n.t === 'flag') return ['flag:' + n.name];
  if (n.t !== 'choice') return [];
  const out = [];
  for (const o of n.options) {
    for (const e of o.effects || []) out.push(...writesOf(e).filter(isNarr));
    for (const f of o.flags || []) out.push('flag:' + f);
    if (o.remember) out.push('flag:' + o.remember);
  }
  return out;
}
// Сцены, из которых можно вернуться в них же: сцена → номер круга (сильная связность, два обхода без рекурсии)
function cyclesOf(order, g) {
  const rev = {}, done = new Set(), out = [];
  for (const k of order) rev[k] = [];
  for (const k of order) for (const t of g[k]) rev[t].push(k);
  for (const k0 of order) {
    if (done.has(k0)) continue;
    done.add(k0);
    const st = [[k0, 0]];
    while (st.length) {
      const top = st[st.length - 1], t = g[top[0]][top[1]++];
      if (t === undefined) { out.push(top[0]); st.pop(); } else if (!done.has(t)) { done.add(t); st.push([t, 0]); }
    }
  }
  const id = new Map();
  let n = 0;
  for (let i = out.length - 1; i >= 0; i--) {
    if (id.has(out[i])) continue;
    n++;
    const part = [out[i]];
    id.set(out[i], n);
    for (let j = 0; j < part.length; j++) for (const t of rev[part[j]]) if (!id.has(t)) { id.set(t, n); part.push(t); }
    if (part.length === 1 && g[out[i]].indexOf(out[i]) < 0) id.set(out[i], 0); // не круг
  }
  return id;
}
function liveSets(story, g, after) {
  const order = story.sceneOrder;
  // круги: всё, что в них меняют, – живое во всех их сценах
  const cyc = cyclesOf(order, g), inCycle = new Map();
  for (const key of order) {
    const c = cyc.get(key);
    if (!c) continue;
    if (!inCycle.has(c)) inCycle.set(c, new Set());
    for (const n of story.scenes[key].items) for (const x of writesAt(inner(n))) inCycle.get(c).add(x);
  }
  const NONE = new Set();
  const keepOf = (key) => inCycle.get(cyc.get(key)) || NONE;
  const starts = new Map(order.map((key) => [key, new Set(keepOf(key))])); // живое в начале сцены
  let work = 0;
  const join = (to, from) => { work += from.size; for (const x of from) to.add(x); };
  const enter = (key) => (starts.has(key) ? starts.get(key) : after); // нет такой сцены – ход кончается
  // живое перед строкой index сцены i: от конца сцены назад
  const back = (i, index) => {
    const key = order[i], items = story.scenes[key].items, keep = keepOf(key);
    let live = new Set(keep);
    join(live, i + 1 < order.length ? enter(order[i + 1]) : after);
    for (let j = items.length - 1; j >= index; j--) {
      work++;
      let n = items[j];
      const cond = n.t === 'cond';
      while (n && n.t === 'cond') { for (const x of readsOf(n.cond)) if (isNarr(x)) { work++; live.add(x); } n = n.node; }
      if (!n) continue;
      const sure = !cond && !(n.t === 'jump' && n.cond); // строка выполнится точно: дальше по сцене не пойдём
      if (n.t === 'jump' || n.t === 'choice' || n.t === 'end') {
        if (sure) live = new Set(keep);
        if (n.t === 'jump') join(live, enter(n.target));
        if (n.t === 'choice') for (const o of n.options) join(live, enter(o.target));
        if (n.t === 'end' || (n.t === 'choice' && n.vote)) join(live, after);
        if (n.t === 'jump' && n.cond) for (const x of readsOf(n.cond)) if (isNarr(x)) live.add(x);
        if (n.t === 'choice') for (const o of n.options) for (const x of readsOf(o.need)) if (isNarr(x)) { work++; live.add(x); }
      } else if (sure && ((n.t === 'var' && n.op === 'set') || n.t === 'flag')) {
        for (const x of writesAt(n)) if (!keep.has(x)) live.delete(x); // прежнее значение дальше не видно
      }
    }
    return live;
  };
  // до неподвижной точки: множества только растут
  let all = null;
  for (let changed = true; changed && !all;) {
    changed = false;
    for (let i = order.length - 1; i >= 0; i--) {
      const live = back(i, 0), was = starts.get(order[i]);
      if (live.size !== was.size) { starts.set(order[i], live); changed = true; }
      if (work > LIVE_WORK) {
        // слишком большая серия: живое – всё, что читает эта серия и следующие и что меняют в кругах
        all = new Set(after);
        const r = readsFor([{ story }]);
        for (const k of r.nums) all.add('var:' + k);
        for (const f of r.flags) all.add('flag:' + f);
        for (const w of inCycle.values()) for (const x of w) all.add(x);
        break;
      }
    }
  }
  const pos = new Map(order.map((key, i) => [key, i]));
  const memo = new Map(), whole = all ? lists(all) : null, end = lists(after);
  const place = (scene, index) => {
    if (!pos.has(scene)) return end;
    if (whole) return whole;
    if (!memo.has(scene)) memo.set(scene, new Map());
    const m = memo.get(scene);
    if (!m.has(index)) m.set(index, lists(back(pos.get(scene), index)));
    return m.get(index);
  };
  return { place, end, start: all || starts.get(order[0]) || after };
}

// Ключ развилки: всё, от чего зависит дальнейший ход и проверка (live – живые числа и флаги этого места; null – все,
// opts.project: false). Ключи объектов – по алфавиту: порядок, в котором ставили флаги и числа, не должен давать
// «разные» состояния. «Запомнится» – со строкой: R1 называет строку кнопки
const sorted = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, o[k]]));
const narrKey = (vars, flags, live) => (live
  ? JSON.stringify([live.vars.map((k) => (hasKey(vars, k) ? vars[k] : null)), live.flags.filter((k) => hasKey(flags, k) && flags[k])])
  : JSON.stringify([sorted(vars), Object.keys(flags || {}).filter((k) => flags[k]).sort()]));
const pendingKey = (list) => JSON.stringify(list.map(([f, at]) => [f, at.file, at.line]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
function forkKey(st, w, ctx) {
  const live = ctx.live;
  return [st.scene, st.index, st.time || '', sorted(st.chars), narrKey(st.vars, st.flags, live && live.place(st.scene, st.index)),
    pendingKey([...w.pending.entries()]), w.dark ? 1 : 0, w.label.join('|')].join('\n') + groupKey(st)
    // какой чат на экране – важно, только пока главный герой вне группы (U1) или есть незнакомцы (U3)
    + ((st.removed || ctx.strangers) && st.room ? '\nчат ' + st.room.title : '');
}
// Главный герой вне группы ([удалили из группы …]) и незнакомцы, которые уже написали: дальше ход и проверка идут иначе.
// У остальных историй ключ прежний
const groupKey = (x) => (x.removed ? '\nвне группы ' + x.removed : '') + (x.met ? '\nзнакомы ' + JSON.stringify(Object.keys(x.met).sort()) : '');

// Копия хода у развилки (вернуться к ней за следующей кнопкой). Лента – только хвост: дальше ход смотрит
// лишь на недавние сообщения (ответ, правка, закреп), а полная лента делала бы копии всё дороже
function freeze(run, w) {
  const st = run.state, log = st.log;
  st.log = log.slice(-LOG_KEEP);
  const json = JSON.stringify(st);
  st.log = log;
  return { json, pending: [...w.pending.entries()], label: w.label.slice(), dark: w.dark, picks: w.picks.slice() };
}
function thaw(run, f) {
  run.state = JSON.parse(f.json);
  run.snapshots = [];
  return { pending: new Map(f.pending), label: f.label.slice(), dark: f.dark, sawEnd: false, picks: f.picks.slice(), endKind: '', endLine: 0 };
}

// Предел проверки: больше MAX_STATES разных развилок в серии или дольше MAX_MS на сериал – стоп с предупреждением
function overBudget(ctx, line) {
  const b = ctx.budget;
  if (b.stopped) return true;
  if (b.states < b.max && Date.now() <= b.deadline) return false;
  b.stopped = true;
  ctx.add('S5', 'W', ctx.file, line || 0, `Проверка остановлена: больше ${b.max} разных развилок в серии или дольше ${Math.round(b.ms / 1000)} с на сериал – проверены не все пути (похоже на число, которое растёт без предела, или на круг кнопок)`);
  return true;
}

// Все пути серии от одного начала. start = { carry, pending }: перенос из прошлой серии (или null)
// и «запомнится» прошлых серий, которые ещё ждут отдачи. Каждая развилка с тем же состоянием проходится один раз
// (ctx.memo, на всю серию): число путей считается сложением, а не перебором – две кнопки, которые сходятся
// в одну сцену с тем же состоянием, не удваивают работу. Ответ: { paths, ends, kinds, tops }; kinds – виды концов
// (KIND_GOOD | KIND_BAD | KIND_OTHER), до которых начало доходит без кнопок; tops – его первые развилки. У развилки
// kinds – только концы сразу за её кнопками; всё, до чего доходит развилка, считает kindsClosure (K7a: раньше виды
// складывались, как число путей, и в круге у развилки не было концов, до которых шли через ещё открытую развилку
// выше по пути, – другое начало, пришедшее в неё, их теряло)
function enumerate(story, start, ctx) {
  const run = new StoryRunner(story, null, start.carry);
  let w = { pending: new Map(start.pending), label: [], dark: false, sawEnd: false, picks: [], endKind: '', endLine: 0 };
  run.observer = (n, st) => observe(story, run, w, n, st, ctx);
  const ends = [];
  const stack = [];
  let kinds = 0;
  const tops = [];
  // итог одного куска пути: конец – 1 путь; известная развилка – её число путей; та же развилка выше на этом
  // же пути – круг (0, путь повторяет уже пройденный); новая развилка – в стек (её пути прибавятся, когда пройдём)
  const enter = (r, parent) => {
    if (r.kind !== 'fork') {
      let b = 0;
      if (r.end) { ends.push(r.end); b = endRule(ctx, r.end, w); }
      if (parent) { parent.entry.term = true; parent.entry.kinds |= b; } else kinds |= b;
      return 1;
    }
    lockRules(story, run, w, r.ch, ctx);
    const key = forkKey(run.state, w, ctx);
    if (parent) parent.entry.outs.push(key); else tops.push(key);
    const known = ctx.memo.get(key);
    if (known) return known.done ? known.count : 0;
    if (overBudget(ctx, r.ch.line)) return 0;
    if (stack.length >= MAX_CHOICES_ON_PATH) {
      if (ctx.live) throw TOO_DEEP;
      ctx.add('S5', 'E', ctx.file, r.ch.line, `На одном пути больше ${MAX_CHOICES_ON_PATH} кнопок – похоже на круг без выхода`);
      if (parent) parent.entry.term = true;
      return 1;
    }
    const entry = { count: 0, done: false, line: r.ch.line, outs: [], term: false, kinds: 0 };
    ctx.memo.set(key, entry);
    ctx.budget.states++;
    stack.push({ entry, snap: freeze(run, w), ch: r.ch, i: 0 });
    return 0;
  };
  const go = () => {
    try { return advance(story, run, w, ctx); } catch (e) {
      if (!ctx.crashed.has(e.message)) { ctx.crashed.add(e.message); ctx.add('S5', 'E', ctx.file, 0, `Ход упал: ${e.message} (кнопки: ${w.picks.join('-') || 'нет'})`); }
      return { kind: 'error' };
    }
  };
  let paths = enter(go(), null);
  while (stack.length) {
    if (overBudget(ctx, 0)) break;
    const f = stack[stack.length - 1];
    if (f.i >= f.ch.options.length) {
      stack.pop();
      f.entry.done = true;
      if (stack.length) {
        const up = stack[stack.length - 1].entry;
        up.count += f.entry.count;
      } else paths += f.entry.count;
      continue;
    }
    const i = f.i++;
    w = thaw(run, f.snap);
    const opt = f.ch.options[i];
    if (opt.need && run.locks(f.ch)[i]) continue; // кнопка здесь закрыта – этого пути нет
    optionRules(story, run, opt, ctx);
    if (opt.remember) w.pending.set(opt.remember, { line: opt.line, file: ctx.file });
    if (opt.vote && !collapses(story, ctx.graph, f.ch, opt)) w.label.push(opt.vote.id + ':' + i);
    w.picks.push(i + 1);
    let r;
    try { run.choose(i); r = go(); } catch (e) { r = { kind: 'error' }; }
    f.entry.count += enter(r, f);
  }
  return { paths, ends, kinds, tops };
}

// Виды концов, до которых доходит каждая развилка серии (через любые кнопки, и по кругу): развилка → KIND_*
function kindsClosure(memo) {
  const all = new Map(), rev = new Map(), q = [];
  for (const [k, e] of memo) {
    all.set(k, e.kinds);
    for (const o of e.outs) { if (!rev.has(o)) rev.set(o, []); rev.get(o).push(k); }
    if (e.kinds) q.push(k);
  }
  while (q.length) {
    const k = q.pop(), b = all.get(k);
    for (const p of rev.get(k) || []) if ((all.get(p) | b) !== all.get(p)) { all.set(p, all.get(p) | b); q.push(p); }
  }
  return all;
}

// Вид конца пути (KIND_*). В серии с концовками (ctx.final) каждый путь кончается [концовка хорошая|плохая] – N1;
// путь, упавший с конца файла, – уже S3, второй раз не говорим
function endRule(ctx, end, w) {
  if (end.kind === 'good') return KIND_GOOD;
  if (end.kind === 'bad') return KIND_BAD;
  if (ctx.final && end.kind && !ctx.n1.has(end.line)) {
    ctx.n1.add(end.line);
    ctx.add('N1', 'E', ctx.file, end.line, `В серии с концовками путь кончается ${end.kind === 'vote' ? 'голосованием' : '[конец] без вида'} – нужно [концовка хорошая …] или [концовка плохая …] (например кнопки: ${w.picks.join('-') || 'нет'})`);
  }
  return KIND_OTHER;
}

// Кусок пути до развилки или до конца. Ответ: { kind: 'fork', ch } | { kind: 'end', end } | { kind: 'error' }
// Срок проверки смотрим и внутри длинного куска без кнопок (каждые 1024 шага): иначе длинный круг шёл бы
// мимо срока. Круг: без кнопок ход зависит только от состояния (forkKey – сцена, место, числа,
// флаги), поэтому то же состояние второй раз – путь не кончится. Ищем повтор после LOOP_AFTER шагов (обычный кусок
// короче). Состояния круга помним (ctx.loops): то же состояние второй раз не проходится, а другое начало, которое
// идёт через ту же сцену с другими флагами или числами, проходится как обычно
function advance(story, run, w, ctx) {
  let scene = null, index = 0;
  const seen = new Map(); // состояние у входа в сцену → сцена, по порядку
  for (let guard = 0; guard < STEPS_MAX; guard++) {
    const s = run.state;
    if ((guard & 1023) === 1023 && overBudget(ctx, 0)) return { kind: 'error' };
    if ((ctx.loops.size || guard >= LOOP_AFTER) && (s.scene !== scene || s.index <= index)) {
      const key = forkKey(s, w, ctx);
      if (ctx.loops.has(key)) return { kind: 'error' };
      if (guard >= LOOP_AFTER) {
        if (seen.has(key)) return loopFound(story, ctx, seen, key);
        seen.set(key, s.scene);
      }
    }
    scene = s.scene; index = s.index;
    ctx.visited.add(s.scene); // и пустая сцена, в которой observer ничего не видит
    if (s.voteAt) return { kind: 'end', end: finish(run, w, 'vote') };
    if (s.ended !== null) {
      const sc = hasKey(story.scenes, s.scene) ? story.scenes[s.scene] : null;
      // переход в сцену, которой нет, – это уже S2 (ошибка разбора «Нет сцены»), второй раз не говорим;
      // одна и та же дыра – одна строка, а не по строке на каждый путь
      if (!w.sawEnd && sc && !ctx.s3.has(sc.line)) {
        ctx.s3.add(sc.line);
        ctx.add('S3', 'E', ctx.file, sc.line, `Путь кончается без [конец], [концовка] или голосования (сцена «${sc.name}», например кнопки: ${w.picks.join('-') || 'нет'})`);
      }
      return { kind: 'end', end: finish(run, w, 'end') };
    }
    const ch = run.currentChoice();
    if (ch) { resultShown(run, w, ch, ctx); return { kind: 'fork', ch }; }
    run.step();
  }
  // STEPS_MAX шагов без повтора состояния (число растёт очень долго) – тоже круг
  return loopFound(story, ctx, seen, null);
}

// P4 (C16b): [итог vN] стоит только под «если …:», а на этом пути до повтора голосования (первые кнопки серии) карточка
// не показана – условие не выполнено. Запоминаем, у каких начал (перенос или «без переноса»); скажет resultRule
function resultShown(run, w, ch, ctx) {
  const r = ch.replay;
  if (!r || !r.canon || w.picks.length || !ctx.condResults.has(r.id)) return;
  if (run.state.log.some((x) => x.notice === 'result' && x.vote === r.id)) return;
  if (!ctx.p4.has(ch.line)) ctx.p4.set(ch.line, { id: r.id, carry: false, none: false });
  ctx.p4.get(ch.line)[run.carry ? 'carry' : 'none'] = true;
}
// Одна строка на выбор. Карточки нет только у начала «без переноса» (а переносы есть, real) – так и говорим
function resultRule(ctx, real) {
  for (const [line, x] of ctx.p4) {
    const fix = `добавьте вторую строку «если не …: [итог ${x.id}]» или уберите условие`;
    if (real && !x.carry) ctx.add('P4', 'W', ctx.file, line, `Перед повтором голосования ${x.id} нет карточки только без переноса (кто открыл серию без прошлой): [итог ${x.id}] стоит под «если …:», а по «До серии:» условие не выполнено – ${fix}`);
    else ctx.add('P4', 'W', ctx.file, line, `Не на всех путях перед повтором голосования ${x.id} есть карточка: [итог ${x.id}] стоит только под «если …:» – ${fix}`);
  }
}

// Голосования, у которых в серии все [итог vN] – под условием
function condResultsOf(story) {
  const cond = new Set(), plain = new Set();
  for (const key of story.sceneOrder) for (const n0 of story.scenes[key].items) {
    const n = inner(n0);
    if (n && n.t === 'result') (n0.t === 'cond' ? cond : plain).add(n.id);
  }
  for (const id of plain) cond.delete(id);
  return cond;
}

// Круг найден: состояния от key до конца seen – в память, ошибка – одна на круг. Круг называем по его первой сцене
// в файле: с какой сцены в него вошли, не важно. key null – повтора состояния не было: круг – сцены, в которые
// входили больше одного раза; такие состояния не запоминаем (второй раз не встретятся, а память съедят)
function loopFound(story, ctx, seen, key) {
  const times = new Map();
  if (key === null) for (const scene of seen.values()) times.set(scene, (times.get(scene) || 0) + 1);
  let inLoop = false, at = null;
  for (const [k, scene] of seen) {
    if (k === key) inLoop = true;
    if (key === null ? times.get(scene) < 2 : !inLoop) continue;
    if (key !== null && ctx.loops.size < LOOPS_MAX) ctx.loops.add(k);
    if (hasKey(story.scenes, scene) && (!at || story.scenes[scene].line < at.line)) at = story.scenes[scene];
  }
  ctx.add('S5', 'E', ctx.file, at ? at.line : 0, 'Путь не кончается – похоже на круг' + (at ? ` (сцена «${at.name}»)` : ''));
  return { kind: 'error' };
}

// kind: 'good' | 'bad' – концовка, 'plain' – [конец] без вида, 'vote' – голосование, '' – путь упал с конца файла (S3)
const finish = (run, w, how) => ({ how, carry: run.carryOut(), pending: [...w.pending.entries()], label: w.label.join('|'),
  kind: how === 'vote' ? 'vote' : w.sawEnd ? w.endKind || 'plain' : '', line: w.endLine });

// Развилка с замками («нужно: …»), до сравнения с пройденными. L1: закрыты все кнопки – с путём к этому месту.
// L3: замок под звонком. Что открывалось и закрывалось – в ctx.locks (L2 скажет lockEnd). R1: кнопка открылась или
// закрылась из-за «запомнится» – зритель это видит, решение отдано
function lockRules(story, run, w, ch, ctx) {
  const opts = ch.options;
  if (!opts.some((o) => o.need) || ch.vote) return;
  const st = run.state;
  if (st.call) for (const o of opts) if (o.need) ctx.add('L3', 'E', ctx.file, o.line, 'Под [звонок …] закрытых кнопок не бывает (трубку можно и взять, и сбросить): уберите «нужно:»');
  const why = run.locks(ch, true);
  opts.forEach((o, i) => {
    if (!o.need) return;
    if (!ctx.locks.has(o)) ctx.locks.set(o, { open: false, shut: false });
    ctx.locks.get(o)[why[i] ? 'shut' : 'open'] = true;
    for (const f of [...w.pending.keys()]) if (readsOf(o.need).indexOf('flag:' + f) >= 0 && byFlag(run, f, () => testCondition(st, o.need, story))) w.pending.delete(f);
  });
  if (!why.every(Boolean) || ctx.l1.has(ch.line)) return;
  ctx.l1.add(ch.line);
  // всё, от чего зависят замки, – как оно в этом месте
  const now = [];
  for (const o of opts) {
    for (const r of readsOf(o.need)) {
      const at = r.indexOf(':'), kind = r.slice(0, at), k = r.slice(at + 1);
      const s = kind === 'var' ? k.replace(':', ' ') + ' = ' + st.vars[k] : kind === 'char' ? k + (run.isDead(k) ? ' – погиб(ла)' : ' – в живых') : k + (st.flags[k] ? ' – есть' : ' – нет');
      if (now.indexOf(s) < 0) now.push(s);
    }
  }
  ctx.add('L1', 'E', ctx.file, ch.line, `Здесь могут закрыться все кнопки – зрителю нечего нажать. Как сюда попасть: ${w.picks.length ? 'кнопки ' + w.picks.join('-') : 'кнопок раньше нет'}${run.carry ? ' после прошлой серии' : ''}; ${now.join(', ')}. Нужна кнопка, открытая всегда: без «нужно:»`);
}

// Меняет ли что-то флаг f («запомнится»), который сейчас стоит: test() с ним и без него
function byFlag(run, f, test) {
  const fl = run.state.flags;
  if (!fl[f]) return false;
  const on = test();
  delete fl[f];
  const off = test();
  fl[f] = true;
  return on !== off;
}

// L2, когда пройдены все пути: замок, который никогда не открывается, и замок, которого никто не увидит
function lockEnd(ctx) {
  for (const [o, x] of ctx.locks) {
    if (!x.open) ctx.add('L2', 'W', ctx.file, o.line, `Кнопка «${o.label}» закрыта на всех путях: «нужно:» нигде не выполняется – её никто не нажмёт`);
    else if (!x.shut) ctx.add('L2', 'W', ctx.file, o.line, `Кнопка «${o.label}» открыта на всех путях: замка никто не увидит – «нужно:» можно убрать`);
  }
}

// U4: «удалили» и «вернули», которые ни на одном пути не сработали: повтор или возвращать некого
function groupEnd(ctx) {
  for (const [n, works] of ctx.inOut) {
    if (works) continue;
    ctx.add('U4', 'W', ctx.file, n.line, n.t === 'removed' ? `«Удалили из группы ${n.who}»: главного героя в группе уже нет – второй раз не удалят, зритель ничего не увидит. Уберите строку или сначала верните его: [вернули в группу …]`
      : `«Вернули в группу ${n.who}»: главного героя из группы не удаляли – зритель ничего не увидит. Уберите строку или поставьте выше [удалили из группы …]`);
  }
}

// Личный чат на экране – с кем (в личной истории – с её героем); '' – группа
const roomWith = (story, run) => (run.state.room ? run.state.room.title : story.isGroup ? '' : (story.others && story.others[0]) || '');
const wrote = { 'ж': 'не писала', 'м': 'не писал', '': 'не писал(а)' };
const strangerSays = (story, who, what) => `${what}, но они не знакомы: ${who} ещё ни разу ${wrote[story.characters[who].gender || '']}. Пусть сначала напишет ${who} – или уберите у героя «не знакомы»`;

// Своё сообщение кнопки: в группу, из которой удалили (U1), или незнакомцу (U3)
function optionRules(story, run, o, ctx) {
  if (!o.text && !(o.msgs && o.msgs.length)) return;
  if (run.groupClosed()) ctx.add('U1', 'E', ctx.file, o.line, `Кнопка «${o.label}» пишет в группу, а главного героя там нет (удалил(а) ${run.state.removed}). Сначала [чат …] или [вернули в группу …], либо «текст: -»`);
  const who = roomWith(story, run);
  if (who && !run.knows(who)) ctx.add('U3', 'E', ctx.file, o.line, strangerSays(story, who, `Кнопка «${o.label}» пишет в личный чат (${who})`));
}

// Каждая строка сцены перед выполнением: G2, D1, U1–U3, R1
function observe(story, run, w, n, st, ctx) {
  const file = ctx.file;
  ctx.visited.add(st.scene);
  if (n.t === 'end') { w.sawEnd = true; w.endKind = n.kind || ''; w.endLine = n.line; }
  if (n.t === 'vote') w.endLine = n.line;
  // G2: после [эффект темнота…] видно только конец и кнопки голосования
  if (w.dark && VISIBLE.indexOf(n.t) >= 0) ctx.add('G2', 'E', file, n.line, 'После [эффект темнота] на экране ничего не должно появляться (видно только конец или кнопки голосования)');
  if (n.t === 'effect' && /^темнот/.test(n.name)) w.dark = true;
  // D1: погибший пишет, ставит реакцию, правит, закрепляет
  if (SPEAK.indexOf(n.t) >= 0 && n.who && !run.isMe(n.who) && run.isDead(n.who) && !deadMay(story, st.scene, st.index, n.who)) {
    ctx.add('D1', 'E', file, n.line, `${n.who} погиб(ла), но ${n.t === 'msg' ? 'пишет' : n.t === 'react' ? 'ставит реакцию' : n.t === 'edit' ? 'правит сообщение' : 'закрепляет'} (нужно [телефон ${n.who}] или [воспоминание] выше в этой сцене)`);
  }
  if (n.t === 'room' && n.title && run.isDead(n.title) && !deadMay(story, st.scene, st.index, n.title, true)) {
    ctx.add('D1', 'W', file, n.line, `Личный чат с погибшим ${n.title} без [телефон ${n.title}]`);
  }
  if ((n.t === 'removed' || n.t === 'returned') && run.isDead(n.who) && !deadMay(story, st.scene, st.index, n.who)) {
    ctx.add('D1', 'E', file, n.line, `${n.who} погиб(ла), но ${n.t === 'removed' ? 'удаляет из группы' : 'возвращает в группу'} (нужно [телефон ${n.who}] или [воспоминание] выше в этой сцене)`);
  }
  // U1: пишут в группу, пока главного героя в ней нет, – зритель этого не увидит
  if (SPEAK.indexOf(n.t) >= 0 && run.groupClosed()) {
    ctx.add('U1', 'E', file, n.line, `${n.t === 'msg' ? 'Пишут в группу' : n.t === 'react' ? 'Реакция в группе' : n.t === 'edit' ? 'Правка сообщения в группе' : 'Закреп в группе'}, а главного героя там нет (удалил(а) ${st.removed}) – зритель этого не увидит. Сначала [чат …] или [вернули в группу …]`);
  }
  // U4: сработает ли хоть на одном пути (groupEnd); удаляет тот, кого в группе нет
  if (n.t === 'removed' || n.t === 'returned') {
    ctx.inOut.set(n, !!ctx.inOut.get(n) || !!st.removed === (n.t === 'returned'));
    if (n.t === 'removed' && story.characters[n.who] && story.characters[n.who].outside) ctx.add('U4', 'W', file, n.line, `Из группы удаляет ${n.who}, а этого героя в ней нет (у него «не в чате» или «не знакомы»). Пусть удалит тот, кто в группе`);
  }
  // U2: удаляют из группы, а личных чатов не осталось
  if (n.t === 'removed' && !st.removed && !run.friends().length) ctx.add('U2', 'E', file, n.line, `Главного героя удаляют из группы, а написать ему больше некому: все погибли или незнакомы (например кнопки: ${w.picks.join('-') || 'нет'}). Там это событие не сработает – поставьте его под «если жив …:»`);
  // U3: главный герой пишет незнакомцу первым
  if (n.t === 'msg' && run.isMe(n.who)) {
    const who = roomWith(story, run);
    if (who && !run.knows(who)) ctx.add('U3', 'E', file, n.line, strangerSays(story, who, `Главный герой пишет в личный чат (${who})`));
  }
  // R1: отдача «запомнится» – условие верно именно потому, что флаг стоит
  if (w.pending.size && (n.t === 'cond' || (n.t === 'jump' && n.cond))) {
    const shown = n.t === 'jump' || MESSAGE.indexOf((inner(n.node) || {}).t) >= 0 || (inner(n.node) || {}).t === 'jump';
    if (shown && run.evalCond(n.cond)) {
      for (const f of [...w.pending.keys()]) {
        if (!st.flags[f] || readsOf(n.cond).indexOf('flag:' + f) < 0) continue;
        delete st.flags[f];
        const without = run.evalCond(n.cond);
        st.flags[f] = true;
        if (!without) w.pending.delete(f);
      }
    }
  }
}

// Точное значение вне пределов числа: [страх Ник = 15] при 0–10 – станет 10 (предупреждение)
function rangeRules(story, file, add) {
  const check = (e, line, where) => {
    if (!e || e.op !== 'set' || !hasKey(story.vars, e.var)) return;
    const d = story.vars[e.var];
    if (e.value >= d.min && e.value <= d.max) return;
    add('V1', 'W', file, line || 0, `${where}«${e.var}${e.who ? ' ' + e.who : ''} = ${e.value}» – вне пределов ${d.min}–${d.max}: станет ${e.value < d.min ? d.min : d.max}`);
  };
  for (const e of story.before || []) check(e, 0, '«До серии»: ');
  for (const key of story.sceneOrder) {
    for (const n0 of story.scenes[key].items) {
      const n = inner(n0);
      if (!n) continue;
      if (n.t === 'var') check(n, n.line, '');
      if (n.t === 'choice') for (const o of n.options) for (const e of o.effects || []) check(e, o.line, '«меняет:» ');
    }
  }
}

// L2: слова на закрытой кнопке – условие с флагом, а «замок:» нет (своих слов у флага нет); причина длинная
function lockWords(story, file, add) {
  for (const n of nodesOf(story)) {
    if (n.t !== 'choice') continue;
    for (const o of n.options) {
      if (!o.need) continue;
      if (!o.lock && readsOf(o.need).some((r) => r.startsWith('flag:'))) add('L2', 'W', file, o.line, `У кнопки «${o.label}» в «нужно:» флаг, а слов для зрителя нет: он увидит «${WHY_COMMON}». Добавьте «замок: …» – почему закрыто`);
      if (o.lock && o.lock.length > LOCK_LONG) add('L2', 'W', file, o.line, `Причина на закрытой кнопке длинная (${o.lock.length} знаков): на телефоне читаются 2–5 слов`);
    }
  }
}

// P2: вариант голосования «сливается» с каноном – доходит до сцены канона за 1 сцену, не больше 3 сообщений, без кнопок
function collapses(story, g, ch, opt) {
  const canon = ch.options.find((o) => o.vote && o.vote.canon);
  if (!canon || opt === canon || opt.target === canon.target) return true;
  if (!hasKey(story.scenes, opt.target)) return false;
  const items = story.scenes[opt.target].items;
  const hasChoice = items.some((n) => { const x = inner(n); return x && x.t === 'choice'; });
  return !hasChoice && msgCount(story, opt.target) <= 3 && (g[opt.target] || []).indexOf(canon.target) >= 0;
}

// Можно ли погибшему писать: [телефон X] / [воспоминание] выше в этой сцене (chatOnly – только [телефон X])
function deadMay(story, scene, index, who, phoneOnly = false) {
  const items = story.scenes[scene].items;
  for (let i = 0; i < index && i < items.length; i++) {
    const n = inner(items[i]);
    if (n && ((n.t === 'flashback' && !phoneOnly) || (n.t === 'phone' && n.who === who))) return true;
  }
  return false;
}

// Сцены после кнопок голосования: на этапе 1 путь там кончается, их не проходят (не S4)
function afterVote(story, g) {
  const seen = new Set();
  const q = [];
  for (const key of story.sceneOrder) for (const n of story.scenes[key].items) if (n.t === 'choice' && n.vote) for (const o of n.options) q.push(o.target);
  while (q.length) { const t = q.shift(); if (seen.has(t)) continue; seen.add(t); for (const x of g[t] || []) q.push(x); }
  return seen;
}

// Статические правила одной серии: S4, P1, P3
function staticRules(story, file, add, g) {
  // S4: сцена, до которой не дойти по переходам
  const reach = new Set([story.sceneOrder[0]]);
  const q = [story.sceneOrder[0]];
  while (q.length) for (const t of g[q.shift()] || []) if (!reach.has(t)) { reach.add(t); q.push(t); }
  for (const key of story.sceneOrder) if (!reach.has(key)) add('S4', 'E', file, story.scenes[key].line, `До сцены «${story.scenes[key].name}» не дойти: на неё нет ни перехода, ни кнопки`);
  // P3: больше одного голосования
  const votes = [];
  for (const key of story.sceneOrder) for (const n of story.scenes[key].items) if (n.t === 'vote') votes.push(n);
  if (votes.length > 1) for (const v of votes.slice(1)) add('P3', 'E', file, v.line, 'В серии больше одного [голосование]');
  for (const key of story.sceneOrder) {
    for (const n of story.scenes[key].items) {
      if (n.t !== 'choice') continue;
      if (n.vote) {
        // P3: после голосования – ни сообщения Иры, ни чего-то видимого до конца
        for (const o of n.options) if (o.text || (o.msgs && o.msgs.length)) add('P3', 'E', file, o.line, 'Кнопка голосования не должна писать в чат (нужно «текст: -»)');
        const seen = new Set();
        const qq = n.options.map((o) => o.target);
        while (qq.length) {
          const t = qq.shift();
          if (seen.has(t) || !hasKey(story.scenes, t)) continue;
          seen.add(t);
          for (const x0 of story.scenes[t].items) {
            const x = inner(x0);
            if (x && (MESSAGE.indexOf(x.t) >= 0 || x.t === 'choice')) { add('P3', 'E', file, x.line, 'После голосования в чате ничего не должно появляться'); break; }
          }
          for (const nx of g[t] || []) qq.push(nx);
        }
        continue;
      }
      if (n.options.length < 2) continue;
      // P1: варианты сходятся в общей сцене за 3 сцены; «карман» длиннее 8 сообщений – предупреждение
      const ds = n.options.map((o) => (hasKey(story.scenes, o.target) ? within(g, o.target, 3) : {}));
      let best = null;
      for (const sc of Object.keys(ds[0])) {
        if (!ds.every((d) => hasKey(d, sc))) continue;
        const worst = Math.max(...ds.map((d) => d[sc]));
        if (!best || worst < best.worst) best = { sc, worst };
      }
      if (!best) {
        // развилка концовок (каждый вариант за 3 сцены доходит до [конец] / [концовка]) – так и задумано
        const endsSoon = ds.every((d) => Object.keys(d).some((sc) => story.scenes[sc].items.some((x0) => { const x = inner(x0); return x && x.t === 'end'; })));
        if (!endsSoon) add('P1', 'E', file, n.line, 'Варианты этой кнопки не сходятся в общей сцене за 3 сцены');
        continue;
      }
      n.options.forEach((o, i) => {
        // сообщения кармана: сцены до общей (по кратчайшему пути)
        let count = 0;
        const d = ds[i];
        for (const sc of Object.keys(d)) if (sc !== best.sc && d[sc] < d[best.sc]) count += msgCount(story, sc);
        if (count > 8) add('P1', 'W', file, o.line, `«Карман» после кнопки «${o.label}» – ${count} сообщений (больше 8)`);
      });
    }
  }
  return reach;
}

// Все строки серии по порядку, условия «если …:» развёрнуты (внутренняя строка)
function nodesOf(story) {
  const out = [];
  for (const key of story.sceneOrder) for (const n0 of story.scenes[key].items) { const n = inner(n0); if (n) out.push(n); }
  return out;
}
const digitOf = (letter) => { const i = letterIndex(letter); return i >= 0 ? LETTERS[i].digit : '?'; };

// P4 и P6 у одного выбора-повтора (у кнопок «голосование: vN <номер>»). known – голосования сериала: код → кнопок
function replayRules(n, story, file, add, known, votes, raw) {
  const opts = n.options;
  if (opts.length < 2) add('P4', 'E', file, n.line, 'Повтор голосования из одной кнопки: нужны кнопки всех вариантов голосования');
  const ids = [];
  for (const o of opts) {
    if (!o.vote) add('P4', 'E', file, o.line, 'У кнопки нет «голосование: vN <номер>»: в повторе голосования оно нужно у каждой кнопки');
    else if (ids.indexOf(o.vote.id) < 0) ids.push(o.vote.id);
  }
  if (ids.length > 1) add('P4', 'E', file, n.line, `У кнопок одного выбора разные голосования: ${ids.join(', ')} – выбор повторяет одно голосование`);
  const seen = {};
  let canon = null;
  for (const o of opts) {
    if (!o.vote) continue;
    const v = o.vote, vl = o.voteLine || o.line; // строка «голосование:» (format.js), иначе строка кнопки
    if (!v.letter) add('P4', 'E', file, vl, `Нет номера варианта: нужно «голосование: ${v.id} 2 канон» или «голосование: ${v.id} 1» (цифра – место варианта в голосовании прошлой серии, 1 – первая кнопка)`);
    else if (hasKey(seen, v.letter)) add('P4', 'E', file, vl, `Номер ${digitOf(v.letter)} уже у кнопки в строке ${seen[v.letter]}: у каждого варианта голосования одна кнопка`);
    else seen[v.letter] = vl;
    if (!v.canon) continue;
    if (canon) add('P4', 'E', file, vl, `Второй «канон» (первый – в строке ${canon.voteLine || canon.line}): канон один`);
    else canon = o;
  }
  if (!canon) add('P4', 'E', file, n.line, 'Нет «канон»: у одной кнопки повтора должно быть «канон» – по ней идёт сюжет');
  if (ids.length !== 1) return;
  const id = ids[0];
  // P6: канон – как утверждённый итог (только если итоги переданы: проверить_сюжет.mjs --голоса, проверить_приложение.mjs)
  if (votes && canon && canon.vote.letter) {
    const r = voteResult(votes, story.series, id);
    // файл есть, а итога нет: сказать почему (чужая schema, черновик, против большинства …) – QA C15
    const why = r ? '' : voteProblem(raw, story.series, id);
    if (!r && why) add('P6', 'W', file, n.line, `votes.json: итог ${id} не принят (${why}) – как будто итога нет, «канон» не с чем сравнить (при публикации – ошибка)`);
    else if (!r) add('P6', 'W', file, n.line, `Нет утверждённого итога голосования ${id}: «канон» не с чем сравнить (при публикации – ошибка)`);
    else if (r.letter !== canon.vote.letter) add('P6', 'E', file, canon.line, `«канон» – вариант ${digitOf(canon.vote.letter)}, а зрители выбрали ${r.digit} («${r.label}»): канон должен совпадать с итогом голосования`);
  }
  const k = known.get(id) || 0;
  if (!k) return; // голосования нет в проверяемых сериях (или кнопки к нему не привязались – это уже S1)
  for (const o of opts) {
    if (o.vote && o.vote.letter && letterIndex(o.vote.letter) >= k) add('P4', 'E', file, o.voteLine || o.line, `В голосовании ${id} только ${k} варианта – номера ${digitOf(o.vote.letter)} в нём нет`);
  }
  for (let j = 0; j < k && j < LETTERS.length; j++) {
    if (!hasKey(seen, LETTERS[j].letter)) add('P4', 'E', file, n.line, `Нет кнопки с номером ${LETTERS[j].digit} (вариант ${LETTERS[j].digit} голосования ${id})`);
  }
}

// P4: повтор голосования прошлой серии; [итог vN] без такого голосования в сериале (опечатка) – предупреждение.
// Серия N+1 после серии N с голосованием vN: первый выбор – повтор vN, перед ним [итог vN] (иначе предупреждение).
// Код голосования – только v1…v999 без нуля впереди (votes.js → voteId): иначе свой выбор зрителя не сохранить
// и итог не найти
function voteRules(eps, add, votes, raw) {
  const known = new Map(); // код голосования → кнопок в нём (0 – кнопки к [голосование] не привязались)
  for (const ep of eps) {
    if (ep.story.format !== 2) continue;
    for (const n of nodesOf(ep.story)) {
      if (n.t === 'vote' && !known.has(n.id)) known.set(n.id, 0);
      if (n.t === 'choice' && n.vote && !known.get(n.vote.id)) known.set(n.vote.id, n.options.length);
    }
  }
  const badId = (id, file, line) => { if (voteId(id) !== id) add('P4', 'E', file, line, `Код голосования «${id}»: нужно v1…v999 без нуля впереди (v1, v2 …)`); };
  eps.forEach((ep, i) => {
    const story = ep.story, file = ep.file;
    if (story.format !== 2) return;
    const all = nodesOf(story);
    for (const n of all) {
      if (n.t === 'vote' || n.t === 'result') badId(n.id, file, n.line);
      if (n.t === 'choice') for (const o of n.options) if (o.vote) badId(o.vote.id, file, o.voteLine || o.line);
      if (n.t === 'result' && !known.has(n.id)) add('P4', 'W', file, n.line, `[итог ${n.id}]: голосования ${n.id} нет ни в одной проверенной серии сериала – опечатка?`);
      if (n.t === 'choice' && n.options.some((o) => o.vote)) replayRules(n, story, file, add, known, votes, raw);
    }
    const prev = i > 0 ? eps[i - 1] : null;
    if (!prev || prev.story.format !== 2) return;
    const a = prev.story.episode || 0, b = story.episode || 0;
    if (a && b && b !== a + 1) return; // между ними пропущена серия – не проверяем
    const pv = nodesOf(prev.story).find((n) => n.t === 'vote');
    if (!pv) return;
    const first = all.find((n) => n.t === 'choice');
    if (!first) { add('P4', 'E', file, 0, `В серии нет кнопок, а первый выбор должен повторять голосование ${pv.id} прошлой серии`); return; }
    const ids = [];
    for (const o of first.options) if (o.vote && ids.indexOf(o.vote.id) < 0) ids.push(o.vote.id);
    if (!ids.length) add('P4', 'E', file, first.line, `Первый выбор серии должен повторять голосование ${pv.id} прошлой серии: у каждой кнопки «голосование: ${pv.id} <номер>», у одной – «канон»`);
    else if (ids.some((x) => x !== pv.id)) add('P4', 'E', file, first.line, `Первый выбор повторяет ${ids.join(', ')}, а голосование прошлой серии – ${pv.id}`);
    else if (!all.some((n) => n.t === 'result' && n.id === pv.id && n.line < first.line)) add('P4', 'W', file, first.line, `Перед повтором голосования ${pv.id} нет [итог ${pv.id}]: зритель не увидит, что выбрали зрители`);
  });
}

// Что читают условия серий (для выборки начал): числа 'страх:Вики', 'уровень' и флаги. { nums, flags }
function readsFor(eps) {
  const out = new Set(), fl = new Set();
  const take = (c) => {
    for (const r of readsOf(c)) {
      if (r.startsWith('var:')) out.add(r.slice(4));
      else if (r.startsWith('flag:')) fl.add(r.slice(5));
    }
  };
  for (const ep of eps) {
    if (ep.story.format !== 2) continue;
    for (const key of ep.story.sceneOrder) {
      for (const n0 of ep.story.scenes[key].items) {
        let n = n0;
        while (n && n.t === 'cond') { take(n.cond); n = n.node; }
        if (n && n.t === 'jump' && n.cond) take(n.cond);
        if (n && n.t === 'choice') for (const o of n.options) take(o.need);
      }
    }
  }
  return { nums: [...out].sort(), flags: [...fl].sort() };
}

// Зерно выборки – от имени сериала (FNV-1a), случайные числа по зерну (mulberry32): тот же сериал – та же выборка
function seedOf(s) {
  let h = 0x811c9dc5;
  for (let k = 0; k < s.length; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
function random(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Выборка начал: всегда «без переноса»; начала с самым малым и самым большим значением каждого читаемого числа;
// для каждого читаемого флага – начало, где он стоит, а других стоит меньше всего (флаг «один»), и где его нет,
// а других больше всего (QA C15: ловушка на сочетание флагов); начала с наибольшим и наименьшим числом флагов;
// остальное – по зерну до max. Порядок – как в списке начал. Все сочетания этим не покрыть – S6 так и говорит
function sampleStarts(starts, max, seed, reads, story) {
  const pick = new Set([0]);
  const nums = reads.nums, flags = reads.flags;
  const val = (st, k) => {
    if (hasKey(st.carry.vars, k)) return st.carry.vars[k];
    const name = k.split(':')[0];
    return hasKey(story.vars, name) ? story.vars[name].start : 0;
  };
  for (const k of nums) {
    let lo = -1, hi = -1;
    starts.forEach((st, j) => {
      if (!st.carry) return;
      const v = val(st, k);
      if (lo < 0 || v < val(starts[lo], k)) lo = j;
      if (hi < 0 || v > val(starts[hi], k)) hi = j;
    });
    if (lo >= 0) pick.add(lo);
    if (hi >= 0) pick.add(hi);
  }
  if (flags.length) {
    const on = (st, f) => !!(st.carry.flags && hasKey(st.carry.flags, f) && st.carry.flags[f]);
    const count = starts.map((st) => (st.carry ? flags.filter((f) => on(st, f)).length : -1));
    const best = (ok, better) => {
      let b = -1;
      starts.forEach((st, j) => { if (st.carry && ok(st) && (b < 0 || better(count[j], count[b]))) b = j; });
      if (b >= 0) pick.add(b);
    };
    const fewer = (x, y) => x < y, more = (x, y) => x > y;
    best(() => true, more);
    best(() => true, fewer);
    for (const f of flags) {
      best((st) => on(st, f), fewer);
      best((st) => !on(st, f), more);
    }
  }
  const rest = [];
  for (let j = 1; j < starts.length; j++) if (!pick.has(j)) rest.push(j);
  const rnd = random(seed);
  for (let j = rest.length - 1; j > 0; j--) {
    const r = Math.floor(rnd() * (j + 1));
    const t = rest[j]; rest[j] = rest[r]; rest[r] = t;
  }
  for (const j of rest) { if (pick.size >= max) break; pick.add(j); }
  return [...pick].sort((x, y) => x - y).map((j) => starts[j]);
}

// Флаги серии: кто читает, кто ставит (V2)
function flagUse(story) {
  const reads = new Map(), writes = new Map();
  const put = (m, f, line) => { if (!m.has(f)) m.set(f, line); };
  const condFlags = (c, line) => { for (const r of readsOf(c)) if (r.startsWith('flag:')) put(reads, r.slice(5), line); };
  for (const key of story.sceneOrder) {
    for (const n0 of story.scenes[key].items) {
      let n = n0;
      while (n && n.t === 'cond') { condFlags(n.cond, n.line); n = n.node; }
      if (!n) continue;
      if (n.t === 'jump' && n.cond) condFlags(n.cond, n.line);
      if (n.t === 'flag' && n.on) put(writes, n.name, n.line);
      if (n.t === 'choice') for (const o of n.options) { condFlags(o.need, o.line); for (const f of o.flags) put(writes, f, o.line); if (o.remember) put(writes, o.remember, o.line); }
    }
  }
  return { reads, writes };
}

// N1: в серии с концовками достижимы и хорошая, и плохая. reached – [{ carry, kinds }] по началам; real – «без
// переноса» не в счёт (есть прошлая серия); sampled – проверены не все начала: «не достичь» тогда только предупреждение
function n1Reach(story, file, add, reached, real, sampled) {
  const ends = nodesOf(story).filter((n) => n.t === 'end' && n.kind);
  for (const [bit, kind, name] of [[KIND_GOOD, 'good', 'хорошая'], [KIND_BAD, 'bad', 'плохая']]) {
    const first = ends.find((n) => n.kind === kind);
    if (!first) { add('N1', 'E', file, 0, `В серии с концовками нет [концовка ${name} …]: нужна хотя бы одна хорошая и одна плохая`); continue; }
    if (reached.some((x) => (x.carry || !real) && (x.kinds & bit))) continue;
    if (reached.some((x) => x.kinds & bit)) add('N1', 'W', file, first.line, `До ${name === 'хорошая' ? 'хорошей' : 'плохой'} концовки доходят только без переноса (кто не смотрел прошлую серию): из концов прошлой серии её не достичь` + (sampled ? ' (проверены не все начала – выборка)' : ''));
    else add('N1', sampled ? 'W' : 'E', file, first.line, `Ни один путь не доходит до ${name === 'хорошая' ? 'хорошей' : 'плохой'} концовки` + (sampled ? ' (проверены не все начала – выборка)' : ''));
  }
}

// episodes: [{ file, story, errors }] одной истории (сериала), по номеру серии. Ответ: { problems, stats }
//   problems: [{ code, sev: 'E' | 'W', file, line, msg }]
//   stats.episodes: [{ file, paths, ends, starts, startsAll, forks, stopped, ms }] – starts проверено из startsAll
//     (начала, концы и развилки – после сжатия K7a: разные только в том, чего дальше не читают, – одно; paths – сумма по
//     этим началам)
//   opts: { maxStates, maxMs } – предел проверки (по умолчанию 20 000 развилок на серию и 60 с на весь сериал);
//   project: false – без сжатия состояний (K7a): полный перебор, для сравнения в тестах;
//   maxStarts – больше начал у серии – выборка (по умолчанию 1000, S6); votes – итоги голосований для P6 (файл
//   votes.json целиком или ответ parseVotesFile; ещё раз через parseVotesFile). Без votes P6 не проверяется
export function analyzeSeries(episodes, opts = {}) {
  if (opts.project === false) return analyze(episodes, opts);
  const t0 = Date.now();
  try { return analyze(episodes, opts); } catch (e) {
    if (e !== TOO_DEEP) throw e;
    // второй раз – в тот же срок, если он задан: «Проверка истории» в телефоне ждать вдвое дольше не должна
    return analyze(episodes, Object.assign({}, opts, { project: false }, opts.maxMs > 0 ? { maxMs: Math.max(1, opts.maxMs - (Date.now() - t0)) } : {}));
  }
}
function analyze(episodes, opts) {
  const problems = [];
  const max = opts.maxStates > 0 ? opts.maxStates : MAX_STATES, ms = opts.maxMs > 0 ? opts.maxMs : MAX_MS;
  const maxStarts = opts.maxStarts > 0 ? opts.maxStarts : MAX_STARTS;
  const v = opts.votes;
  // файл целиком (есть schema – даже чужая: тогда итогов нет, и P6 скажет почему) или уже разобранный ответ
  const raw = v && typeof v === 'object' && !Array.isArray(v) ? (hasKey(v, 'schema') ? v : { schema: VOTES_SCHEMA, votes: v }) : null;
  const votes = raw ? parseVotesFile(raw) : null;
  const budget = { states: 0, max, ms, deadline: Date.now() + ms, stopped: false };
  const keyset = new Set();
  const add = (code, sev, file, line, msg) => {
    const k = code + '|' + sev + '|' + file + '|' + line + '|' + msg;
    if (keyset.has(k)) return;
    keyset.add(k);
    problems.push({ code, sev, file, line: line || 0, msg });
  };
  const eps = episodes.slice().sort((a, b) => (a.story.episode || 0) - (b.story.episode || 0));
  const stats = { episodes: [] };
  // S1 / V1 / V4 / G4 – ошибки разбора; «Нет сцены» – S2
  for (const ep of eps) {
    for (const e of ep.errors || []) add(/^Нет сцены/.test(e.msg) ? 'S2' : e.code || 'S1', 'E', ep.file, e.line, e.msg);
  }
  // V3: одно и то же число объявлено по-разному в сериях одного сериала
  const declared = {};
  for (const ep of eps) {
    for (const name of Object.keys(ep.story.vars || {})) {
      const d = ep.story.vars[name];
      const sig = JSON.stringify([d.per, d.heroes, d.min, d.max, d.start]);
      if (!hasKey(declared, name)) declared[name] = { sig, file: ep.file };
      else if (declared[name].sig !== sig) add('V3', 'E', ep.file, d.line, `Число «${name}» объявлено не так, как в ${declared[name].file}: в сериях одного сериала объявления должны совпадать`);
    }
  }
  // V2: флаг читают, а не ставят ни в этой, ни в прошлых сериях; ставят и не читают; объявлен и не нужен
  const uses = eps.map((ep) => flagUse(ep.story));
  eps.forEach((ep, i) => {
    const before = new Set();
    for (let j = 0; j <= i; j++) for (const f of uses[j].writes.keys()) before.add(f);
    for (const [f, line] of uses[i].reads) if (!before.has(f)) add('V2', 'E', ep.file, line, `Флаг «${f}» проверяется, но нигде раньше не ставится`);
    for (const [f, line] of uses[i].writes) {
      let read = false;
      for (let j = i; j < eps.length; j++) if (uses[j].reads.has(f)) read = true;
      if (!read) add('V2', 'W', ep.file, line, `Флаг «${f}» ставится, но нигде дальше не проверяется` + (i === eps.length - 1 ? ' (может, в следующей серии)' : ''));
    }
    for (const f of ep.story.flagList || []) if (!uses[i].reads.has(f) && !uses[i].writes.has(f)) add('V2', 'W', ep.file, 0, `Флаг «${f}» объявлен, но в серии не используется`);
  });
  // P4, P6: повтор голосования прошлой серии, [итог vN]
  voteRules(eps, add, votes, raw);
  const seed = seedOf(String(eps.length ? eps[0].story.series || eps[0].file : '').normalize('NFC').trim().toLowerCase());

  // живые числа и флаги (K7a) – с последней серии: что читает следующая, живое в конце этой
  const graphs = eps.map((ep) => (ep.story.format === 2 ? sceneGraph(ep.story) : null)), lives = eps.map(() => null);
  if (opts.project !== false) {
    let after = new Set();
    for (let i = eps.length - 1; i >= 0; i--) if (graphs[i]) { lives[i] = liveSets(eps[i].story, graphs[i], after); after = lives[i].start; }
  }

  // пути: серия n+1 – от каждого разного конца серии n и без переноса («До серии»)
  let starts = [{ carry: null, pending: [] }];
  const r1 = new Map(); // «запомнится» без отдачи на каком-то пути: файл|строка|флаг → { flag, line, file }
  eps.forEach((ep, i) => {
    const story = ep.story;
    if (story.format !== 2) return;
    const g = graphs[i];
    const reach = staticRules(story, ep.file, add, g);
    rangeRules(story, ep.file, add);
    if (budget.stopped) { stats.episodes.push({ file: ep.file, paths: 0, ends: 0, starts: 0, startsAll: starts.length, stopped: true }); return; }
    // серия с концовками (последняя): каждый путь – к [концовка хорошая|плохая] (N1)
    const final = story.sceneOrder.some((k) => story.scenes[k].items.some((n) => { const x = inner(n); return x && x.t === 'end' && x.kind; }));
    const ctx = { file: ep.file, add, visited: new Set(), graph: g, live: lives[i], memo: new Map(), s3: new Set(), crashed: new Set(), budget, final, n1: new Set(), loops: new Set(), p4: new Map(), condResults: condResultsOf(story), locks: new Map(), inOut: new Map(), l1: new Set(), strangers: story.charOrder.some((n) => story.characters[n].stranger) };
    lockWords(story, ep.file, add);
    budget.states = 0; // предел развилок – на каждую серию свой
    const t0 = Date.now();
    // предел начал: больше maxStarts – выборка по зерну (S6)
    let list = starts;
    if (starts.length > maxStarts) {
      list = sampleStarts(starts, maxStarts, seed, readsFor(eps.slice(i)), story);
      add('S6', 'W', ep.file, 0, `Проверены ${list.length} из ${starts.length} начал серии ${story.episode || i + 1} – не все сочетания флагов и чисел проверены (выборка: «без переноса», крайние значения чисел, каждый флаг с ним и без него; зерно ${seed})`);
    }
    let paths = 0;
    const next = new Map();
    const lines = new Set();
    const reached = []; // N1: { carry, kinds } по каждому началу
    for (const st of list) {
      if (overBudget(ctx, 0)) break; // срок вышел – следующие начала не проходим
      const r = enumerate(story, st, ctx);
      reached.push({ carry: !!st.carry, kinds: r.kinds, tops: r.tops });
      paths += r.paths;
      for (const e of r.ends) {
        lines.add(e.label);
        const k = JSON.stringify([sorted(e.carry.chars), narrKey(e.carry.vars, e.carry.flags, lives[i] && lives[i].end), pendingKey(e.pending)]) + groupKey(e.carry);
        if (!next.has(k)) next.set(k, { carry: e.carry, pending: e.pending });
      }
    }
    resultRule(ctx, reached.some((x) => x.carry));
    // проверку остановил предел – пройдены не все пути: S4 и «круг без выхода» не говорим (были бы ложными)
    if (!budget.stopped) {
      if (list.length === starts.length) { lockEnd(ctx); groupEnd(ctx); }
      const later = afterVote(story, g);
      for (const key of story.sceneOrder) {
        if (reach.has(key) && !ctx.visited.has(key) && !later.has(key)) add('S4', 'W', ep.file, story.scenes[key].line, `Сцена «${story.scenes[key].name}» не встречается ни на одном пути`);
      }
      // S5: развилка, от которой ни одна цепочка кнопок не доходит до конца или голосования (все ведут назад по кругу)
      const exit = new Set(), rev = new Map(), q = [];
      for (const [k, e] of ctx.memo) {
        for (const o of e.outs) { if (!rev.has(o)) rev.set(o, []); rev.get(o).push(k); }
        if (e.term) { exit.add(k); q.push(k); }
      }
      while (q.length) for (const p of rev.get(q.pop()) || []) if (!exit.has(p)) { exit.add(p); q.push(p); }
      for (const [k, e] of ctx.memo) if (!exit.has(k)) add('S5', 'E', ep.file, e.line, 'От этих кнопок ни один путь не доходит до конца или голосования – круг без выхода');
    }
    // N1: хорошая и плохая концовки достижимы из настоящих начал (концов прошлой серии); «без переноса» не в счёт –
    // кроме первой проверяемой серии: у неё другого начала нет. Только без переноса – предупреждение
    if (final && !budget.stopped) {
      const kc = kindsClosure(ctx.memo);
      for (const x of reached) for (const k of x.tops) x.kinds |= kc.get(k) || 0;
    }
    if (final && !budget.stopped) n1Reach(story, ep.file, add, reached, i > 0, list.length < starts.length);
    // P3: не последняя серия без голосования
    const hasVote = story.sceneOrder.some((k) => story.scenes[k].items.some((n) => n.t === 'vote'));
    if (!hasVote && !final) add('P3', 'W', ep.file, 0, 'Серия без голосования, хотя это не последняя серия (нет [концовка …])');
    // P2: в конце серии не больше двух главных линий
    if (lines.size > 2) add('P2', 'E', ep.file, 0, `В конце серии ${lines.size} главных линии (голосования, по которым пошли не по канону) – можно не больше двух`);
    stats.episodes.push({ file: ep.file, paths, ends: next.size, starts: list.length, startsAll: starts.length, forks: ctx.memo.size, stopped: budget.stopped, ms: Date.now() - t0 });
    // последняя написанная серия: «запомнится» без отдачи – R1
    if (i === eps.length - 1 && !budget.stopped) for (const e of next.values()) for (const [f, at] of e.pending) r1.set(at.file + '|' + at.line + '|' + f, { flag: f, line: at.line, file: at.file });
    starts = [{ carry: null, pending: [] }].concat([...next.values()]);
  });
  // R1 – пока предупреждение (этап 1); ошибкой станет, когда будут написаны серии n+1…n+2
  for (const x of r1.values()) {
    add('R1', 'W', x.file, x.line, `«Это решение запомнится» (${x.flag}): на каком-то пути в написанных сериях нет отдачи – условия «если ${x.flag}», которое что-то показывает`);
  }
  return { problems, stats };
}
