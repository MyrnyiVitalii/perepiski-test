// Проверка сюжета формата 2 (сюжетный движок, этап 1, техзадание 6 и 11.3 п. 2): каждый путь каждой серии
// проходится настоящим StoryRunner, observer видит каждую строку. Серия n+1 идёт от каждого разного конца серии n
// и от «без переноса» («До серии»). Правила этапа 1: S1–S5, V1–V4, P1, P2, P3, D1, G2, R1 (R1 – пока предупреждение).
// Остальные правила (D2, D3, G1, G3, N1, N2, R2, предел путей) – этап 4.
// Чистый модуль: без страницы и DOM; его зовут проверить_сюжет.mjs и проверить_приложение.mjs.
import { StoryRunner } from './runner.js';
import { hasKey, readsOf } from './rules.js';

const MAX_CHOICES_ON_PATH = 200; // больше кнопок на одном пути – значит, круг без выхода (S5)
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

// Все пути серии: перебор кнопок (каждая кнопка – развилка). start = { carry, pending }:
// перенос из прошлой серии (или null) и «запомнится» прошлых серий, которые ещё ждут отдачи
function enumerate(story, start, ctx) {
  const ends = [];
  const stack = [[]];
  let paths = 0;
  const forks = new Map(); // развилка (кнопки до неё) → { line, out }: дошёл ли отсюда хоть один путь до конца
  while (stack.length) {
    const prefix = stack.pop();
    const res = runPath(story, start, prefix, ctx);
    if (res.choice) {
      forks.set(prefix.join(','), { line: res.choice.line, out: false });
      for (let i = res.choice.options.length - 1; i >= 0; i--) stack.push(prefix.concat([i]));
      continue;
    }
    if (res.cycle) continue; // вернулись к той же развилке с тем же состоянием – этот путь уже пройден
    paths++;
    if (res.end) ends.push(res.end);
    for (let k = 0; k < prefix.length; k++) { const f = forks.get(prefix.slice(0, k).join(',')); if (f) f.out = true; }
  }
  // S5: от развилки все кнопки ведут по кругу назад – выхода нет
  for (const f of forks.values()) if (!f.out) ctx.add('S5', 'E', ctx.file, f.line, 'От этих кнопок ни один путь не доходит до конца или голосования – круг без выхода');
  return { paths, ends };
}

// Один путь по списку кнопок. Ответ: { choice } – дошли до новой развилки; { end } – путь кончился; {} – ошибка
function runPath(story, start, picks, ctx) {
  const run = new StoryRunner(story, null, start.carry);
  const file = ctx.file;
  let dark = false, sawEnd = false, pi = 0;
  const pending = new Map(start.pending); // «запомнится: F» → { line, file }: ждёт отдачи на этом пути
  const label = []; // P2: голосования, по которым пошли не по канону
  const seenAt = new Set(); // развилки на пути: сцена|строка|состояние – круг
  run.observer = (n, st) => {
    ctx.visited.add(st.scene);
    if (n.t === 'end') sawEnd = true;
    // G2: после [эффект темнота…] видно только конец и кнопки голосования
    if (dark && VISIBLE.indexOf(n.t) >= 0) ctx.add('G2', 'E', file, n.line, 'После [эффект темнота] на экране ничего не должно появляться (видно только конец или кнопки голосования)');
    if (n.t === 'effect' && /^темнот/.test(n.name)) dark = true;
    // D1: погибший пишет, ставит реакцию, правит, закрепляет
    if (SPEAK.indexOf(n.t) >= 0 && n.who && !run.isMe(n.who) && run.isDead(n.who) && !deadMay(story, st.scene, st.index, n.who)) {
      ctx.add('D1', 'E', file, n.line, `${n.who} погиб(ла), но ${n.t === 'msg' ? 'пишет' : n.t === 'react' ? 'ставит реакцию' : n.t === 'edit' ? 'правит сообщение' : 'закрепляет'} (нужно [телефон ${n.who}] или [воспоминание] выше в этой сцене)`);
    }
    if (n.t === 'room' && n.title && run.isDead(n.title) && !deadMay(story, st.scene, st.index, n.title, true)) {
      ctx.add('D1', 'W', file, n.line, `Личный чат с погибшим ${n.title} без [телефон ${n.title}]`);
    }
    // R1: отдача «запомнится» – условие верно именно потому, что флаг стоит
    if (pending.size && (n.t === 'cond' || (n.t === 'jump' && n.cond))) {
      const shown = n.t === 'jump' || MESSAGE.indexOf((inner(n.node) || {}).t) >= 0 || (inner(n.node) || {}).t === 'jump';
      if (shown && run.evalCond(n.cond)) {
        for (const f of [...pending.keys()]) {
          if (!st.flags[f] || readsOf(n.cond).indexOf('flag:' + f) < 0) continue;
          delete st.flags[f];
          const without = run.evalCond(n.cond);
          st.flags[f] = true;
          if (!without) pending.delete(f);
        }
      }
    }
  };
  try {
    for (let guard = 0; guard < 100000; guard++) {
      const s = run.state;
      ctx.visited.add(s.scene); // и пустая сцена, в которой observer ничего не видит
      if (s.voteAt) return finish('vote');
      if (s.ended !== null) {
        const sc = hasKey(story.scenes, s.scene) ? story.scenes[s.scene] : null;
        // переход в сцену, которой нет, – это уже S2 (ошибка разбора «Нет сцены»), второй раз не говорим
        if (!sawEnd && sc) ctx.add('S3', 'E', file, sc.line, `Путь кончается без [конец], [концовка] или голосования (сцена «${sc.name}», кнопки: ${picks.join('-') || 'нет'})`);
        return finish('end');
      }
      const ch = run.currentChoice();
      if (ch) {
        if (pi >= picks.length) {
          if (picks.length >= MAX_CHOICES_ON_PATH) { ctx.add('S5', 'E', file, ch.line, `На одном пути больше ${MAX_CHOICES_ON_PATH} кнопок – похоже на круг без выхода`); return {}; }
          // та же развилка с тем же состоянием уже была на этом пути – круг (например, неверный код), дальше не идём
          const key = s.scene + '|' + s.index + '|' + JSON.stringify([s.chars, s.vars, s.flags]);
          if (seenAt.has(key)) return { cycle: true };
          return { choice: ch };
        }
        seenAt.add(s.scene + '|' + s.index + '|' + JSON.stringify([s.chars, s.vars, s.flags]));
        const opt = ch.options[picks[pi]];
        if (opt.remember) pending.set(opt.remember, { line: opt.line, file });
        if (opt.vote && !collapses(story, ctx.graph, ch, opt)) label.push(opt.vote.id + ':' + picks[pi]);
        run.choose(picks[pi++]);
        continue;
      }
      run.step();
    }
    ctx.add('S5', 'E', file, 0, 'Путь не кончается – похоже на круг');
    return {};
  } catch (e) {
    ctx.add('S5', 'E', file, 0, `Ход упал: ${e.message} (кнопки: ${picks.join('-') || 'нет'})`);
    return {};
  }

  function finish(how) {
    return { end: { how, carry: run.carryOut(), pending: [...pending.entries()], label: label.join('|') } };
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
export function analyzeSeries(episodes) {
  const problems = [];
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
    const ctx = { file: ep.file, add, visited: new Set(), graph: g };
    let paths = 0;
    const next = new Map();
    const lines = new Set();
    for (const st of starts) {
      const r = enumerate(story, st, ctx);
      paths += r.paths;
      for (const e of r.ends) {
        lines.add(e.label);
        const k = JSON.stringify([e.carry.chars, e.carry.vars, e.carry.flags, e.pending.map((x) => x[0]).sort()]);
        if (!next.has(k)) next.set(k, { carry: e.carry, pending: e.pending });
      }
    }
    const later = afterVote(story, g);
    for (const key of story.sceneOrder) {
      if (reach.has(key) && !ctx.visited.has(key) && !later.has(key)) add('S4', 'W', ep.file, story.scenes[key].line, `Сцена «${story.scenes[key].name}» не встречается ни на одном пути`);
    }
    // P3: не последняя серия без голосования
    const hasVote = story.sceneOrder.some((k) => story.scenes[k].items.some((n) => n.t === 'vote'));
    const final = story.sceneOrder.some((k) => story.scenes[k].items.some((n) => { const x = inner(n); return x && x.t === 'end' && x.kind; }));
    if (!hasVote && !final) add('P3', 'W', ep.file, 0, 'Серия без голосования, хотя это не последняя серия (нет [концовка …])');
    // P2: в конце серии не больше двух главных линий
    if (lines.size > 2) add('P2', 'E', ep.file, 0, `В конце серии ${lines.size} главных линии (голосования, по которым пошли не по канону) – можно не больше двух`);
    stats.episodes.push({ file: ep.file, paths, ends: next.size, starts: starts.length });
    // последняя написанная серия: «запомнится» без отдачи – R1
    if (i === eps.length - 1) for (const e of next.values()) for (const [f, at] of e.pending) r1.set(at.file + '|' + at.line + '|' + f, { flag: f, line: at.line, file: at.file });
    starts = [{ carry: null, pending: [] }].concat([...next.values()]);
  });
  // R1 – пока предупреждение (этап 1); ошибкой станет, когда будут написаны серии n+1…n+2
  for (const x of r1.values()) {
    add('R1', 'W', x.file, x.line, `«Это решение запомнится» (${x.flag}): на каком-то пути в написанных сериях нет отдачи – условия «если ${x.flag}», которое что-то показывает`);
  }
  return { problems, stats };
}
