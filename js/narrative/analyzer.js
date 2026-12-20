// Проверка сюжета формата 2 (сюжетный движок, этап 1, техзадание 6 и 11.3 п. 2): каждый путь каждой серии
// проходится настоящим StoryRunner, observer видит каждую строку. Серия n+1 идёт от каждого разного конца серии n
// и от «без переноса» («До серии»). Правила этапа 1: S1–S5, V1–V4, P1, P2, P3, D1, G2, R1 (R1 – пока предупреждение).
// Остальные правила (D2, D3, G1, G3, N1, N2, R2, предел путей) – этап 4.
// Чистый модуль: без страницы и DOM; его зовут проверить_сюжет.mjs и проверить_приложение.mjs.
import { StoryRunner } from './runner.js';
import { hasKey, readsOf } from './rules.js';

const MAX_CHOICES_ON_PATH = 200; // больше кнопок на одном пути – значит, круг без выхода (S5)
const MAX_STATES = 20000;        // предел разных развилок на одну проверку сериала: дальше – предупреждение, а не зависание
const MAX_MS = 30000;            // и предел времени
const LOG_KEEP = 60;             // сколько последних сообщений ленты держит копия хода у развилки
const VISIBLE = ['msg', 'system', 'author', 'voice', 'date', 'react', 'edit', 'pin'];
const MESSAGE = ['msg', 'voice', 'author', 'system'];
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

// Ключ развилки: всё, от чего зависит дальнейший ход и проверка. Ключи объектов – по алфавиту:
// порядок, в котором ставили флаги и числа, не должен давать «разные» состояния
const sorted = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, o[k]]));
function forkKey(st, w) {
  const flags = Object.keys(st.flags || {}).filter((k) => st.flags[k]).sort();
  return [st.scene, st.index, st.time || '', sorted(st.chars), sorted(st.vars), JSON.stringify(flags),
    JSON.stringify([...w.pending.keys()].sort()), w.dark ? 1 : 0, w.label.join('|')].join('\n');
}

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
  return { pending: new Map(f.pending), label: f.label.slice(), dark: f.dark, sawEnd: false, picks: f.picks.slice() };
}

// Предел проверки: больше MAX_STATES разных развилок или дольше MAX_MS – стоп с предупреждением, а не зависание
function overBudget(ctx, line) {
  const b = ctx.budget;
  if (b.stopped) return true;
  if (b.states < b.max && Date.now() <= b.deadline) return false;
  b.stopped = true;
  ctx.add('S5', 'W', ctx.file, line || 0, `Проверка остановлена: больше ${b.max} разных развилок или дольше ${Math.round(b.ms / 1000)} с – проверены не все пути (похоже на число, которое растёт без предела, или на круг кнопок)`);
  return true;
}

// Все пути серии от одного начала. start = { carry, pending }: перенос из прошлой серии (или null)
// и «запомнится» прошлых серий, которые ещё ждут отдачи. Каждая развилка с тем же состоянием проходится один раз
// (ctx.memo, на всю серию): число путей считается сложением, а не перебором – две кнопки, которые сходятся
// в одну сцену с тем же состоянием, не удваивают работу. Ответ: { paths, ends }
function enumerate(story, start, ctx) {
  const run = new StoryRunner(story, null, start.carry);
  let w = { pending: new Map(start.pending), label: [], dark: false, sawEnd: false, picks: [] };
  run.observer = (n, st) => observe(story, run, w, n, st, ctx);
  const ends = [];
  const stack = [];
  // итог одного куска пути: конец – 1 путь; известная развилка – её число путей; та же развилка выше на этом
  // же пути – круг (0, путь повторяет уже пройденный); новая развилка – в стек (её пути прибавятся, когда пройдём)
  const enter = (r, parent) => {
    if (r.kind !== 'fork') {
      if (r.end) ends.push(r.end);
      if (parent) parent.entry.term = true;
      return 1;
    }
    const key = forkKey(run.state, w);
    if (parent) parent.entry.outs.push(key);
    const known = ctx.memo.get(key);
    if (known) return known.done ? known.count : 0;
    if (overBudget(ctx, r.ch.line)) return 0;
    if (stack.length >= MAX_CHOICES_ON_PATH) {
      ctx.add('S5', 'E', ctx.file, r.ch.line, `На одном пути больше ${MAX_CHOICES_ON_PATH} кнопок – похоже на круг без выхода`);
      if (parent) parent.entry.term = true;
      return 1;
    }
    const entry = { count: 0, done: false, line: r.ch.line, outs: [], term: false };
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
      if (stack.length) stack[stack.length - 1].entry.count += f.entry.count; else paths += f.entry.count;
      continue;
    }
    const i = f.i++;
    w = thaw(run, f.snap);
    const opt = f.ch.options[i];
    if (opt.remember) w.pending.set(opt.remember, { line: opt.line, file: ctx.file });
    if (opt.vote && !collapses(story, ctx.graph, f.ch, opt)) w.label.push(opt.vote.id + ':' + i);
    w.picks.push(i + 1);
    let r;
    try { run.choose(i); r = go(); } catch (e) { r = { kind: 'error' }; }
    f.entry.count += enter(r, f);
  }
  return { paths, ends };
}

// Кусок пути до развилки или до конца. Ответ: { kind: 'fork', ch } | { kind: 'end', end } | { kind: 'error' }
function advance(story, run, w, ctx) {
  for (let guard = 0; guard < 100000; guard++) {
    const s = run.state;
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
    if (ch) return { kind: 'fork', ch };
    run.step();
  }
  ctx.add('S5', 'E', ctx.file, 0, 'Путь не кончается – похоже на круг');
  return { kind: 'error' };
}

const finish = (run, w, how) => ({ how, carry: run.carryOut(), pending: [...w.pending.entries()], label: w.label.join('|') });

// Каждая строка сцены перед выполнением: G2, D1, R1
function observe(story, run, w, n, st, ctx) {
  const file = ctx.file;
  ctx.visited.add(st.scene);
  if (n.t === 'end') w.sawEnd = true;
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
      if (n.t === 'choice') for (const o of n.options) { for (const f of o.flags) put(writes, f, o.line); if (o.remember) put(writes, o.remember, o.line); }
    }
  }
  return { reads, writes };
}

// episodes: [{ file, story, errors }] одной истории (сериала), по номеру серии. Ответ: { problems, stats }
//   problems: [{ code, sev: 'E' | 'W', file, line, msg }]
//   opts: { maxStates, maxMs } – предел проверки (по умолчанию 20 000 развилок и 30 с на весь сериал)
export function analyzeSeries(episodes, opts = {}) {
  const problems = [];
  const max = opts.maxStates > 0 ? opts.maxStates : MAX_STATES, ms = opts.maxMs > 0 ? opts.maxMs : MAX_MS;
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

  // пути: серия n+1 – от каждого разного конца серии n и без переноса («До серии»)
  let starts = [{ carry: null, pending: [] }];
  const r1 = new Map(); // «запомнится» без отдачи на каком-то пути: файл|строка|флаг → { flag, line, file }
  eps.forEach((ep, i) => {
    const story = ep.story;
    if (story.format !== 2) return;
    const g = sceneGraph(story);
    const reach = staticRules(story, ep.file, add, g);
    rangeRules(story, ep.file, add);
    if (budget.stopped) { stats.episodes.push({ file: ep.file, paths: 0, ends: 0, starts: 0, stopped: true }); return; }
    const ctx = { file: ep.file, add, visited: new Set(), graph: g, memo: new Map(), s3: new Set(), crashed: new Set(), budget };
    let paths = 0;
    const next = new Map();
    const lines = new Set();
    for (const st of starts) {
      const r = enumerate(story, st, ctx);
      paths += r.paths;
      for (const e of r.ends) {
        lines.add(e.label);
        const fl = Object.keys(e.carry.flags).filter((f) => e.carry.flags[f]).sort();
        const k = JSON.stringify([sorted(e.carry.chars), sorted(e.carry.vars), fl, e.pending.map((x) => x[0]).sort()]);
        if (!next.has(k)) next.set(k, { carry: e.carry, pending: e.pending });
      }
    }
    // проверку остановил предел – пройдены не все пути: S4 и «круг без выхода» не говорим (были бы ложными)
    if (!budget.stopped) {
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
    // P3: не последняя серия без голосования
    const hasVote = story.sceneOrder.some((k) => story.scenes[k].items.some((n) => n.t === 'vote'));
    const final = story.sceneOrder.some((k) => story.scenes[k].items.some((n) => { const x = inner(n); return x && x.t === 'end' && x.kind; }));
    if (!hasVote && !final) add('P3', 'W', ep.file, 0, 'Серия без голосования, хотя это не последняя серия (нет [концовка …])');
    // P2: в конце серии не больше двух главных линий
    if (lines.size > 2) add('P2', 'E', ep.file, 0, `В конце серии ${lines.size} главных линии (голосования, по которым пошли не по канону) – можно не больше двух`);
    stats.episodes.push({ file: ep.file, paths, ends: next.size, starts: starts.length, forks: ctx.memo.size, stopped: budget.stopped });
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
