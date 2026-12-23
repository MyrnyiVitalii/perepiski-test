// Живая переписка в редакторе (J2a): ход истории без экрана – до нужной строки текста и с тем же местом после правки.
// Чистый модуль: без страницы, работает и в Node. Экран – js/chat.js, мост с редактором – preview.js.
// Номера строк в строки ленты не пишем (они уходят в сохранения): они лежат рядом, в WeakMap (run.info).
import { StoryRunner } from '../js/narrative/runner.js';
import { replay, migrateCarry } from '../js/narrative/saves.js';
import { pathsTo } from './shared/testrun.js';

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const MAX_TAPS = 5000;   // столько нажатий подряд – похоже на круг
const MAX_TRIES = 100;   // сколько разных путей пробуем, если до строки не пускают условия
const START = '\u0000начало'; // служебная сцена: поиск пути не с начала серии, а с нынешнего места

export const splitLines = (text) => String(text).split(/\r?\n/);
// Что внутри «если …: если …: строка»
const inner = (n) => { while (n && n.t === 'cond') n = n.node; return n; };

// Строка прежнего текста → строка нового (номера с 1); null – строки больше нет.
// Общие начало и конец текста, в середине – одинаковые строки (сообщение перенесли), потом изменённые – по месту
export function lineMap(before, after) {
  const a = splitLines(before), b = splitLines(after);
  let p = 0, s = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const mid = new Map(), places = new Map(), used = new Set();
  for (let j = p; j < b.length - s; j++) { if (!b[j].trim()) continue; if (!places.has(b[j])) places.set(b[j], []); places.get(b[j]).push(j); }
  const lost = [];
  for (let i = p; i < a.length - s; i++) {
    const at = places.get(a[i]);
    if (at && at.length) { const j = at.shift(); mid.set(i + 1, j + 1); used.add(j); } else lost.push(i);
  }
  // изменённые строки: подряд идущие – на новые строки в том же промежутке (между теми же соседями), кнопка – только на кнопку
  const isBtn = (l) => l.trim().startsWith('?');
  const to = (i) => (i < p ? i : i >= a.length - s ? i + b.length - a.length : mid.has(i + 1) ? mid.get(i + 1) - 1 : null);
  for (let k = 0; k < lost.length;) {
    let e = k;
    while (e + 1 < lost.length && lost[e + 1] === lost[e] + 1) e++;
    let j = to(lost[k] - 1);
    j = j === null ? -1 : j;
    const group = lost.slice(k, e + 1);
    k = e + 1;
    for (const i of group) {
      let q = j + 1;
      while (q < b.length - s && !used.has(q) && q >= p && isBtn(b[q]) !== isBtn(a[i])) q++;
      if (q >= p && q < b.length - s && !used.has(q)) { mid.set(i + 1, q + 1); used.add(q); j = q; } else mid.set(i + 1, null);
    }
  }
  return (line) => {
    if (!(line > 0)) return null;
    if (line <= p) return line;
    if (line > a.length - s) return line + b.length - a.length;
    return mid.has(line) ? mid.get(line) : null;
  };
}

// Тёмный экран по эффектам – как chat.js runEffects и saves.js replay
function darkAfter(ctx, dark) {
  for (const n of (ctx && ctx.effects) || []) {
    if (n.startsWith('темнота-выбор')) dark = 'choices';
    else if (n.startsWith('темнот')) dark = true;
  }
  return dark;
}

// Новый ход с начала серии. opts – { carry – перенос из прошлой серии, votes – итоги голосований }, limit – срок (deadline).
// run.info: строка ленты → { line, scene, nodes } (nodes – всё, что сработало этим нажатием); run.picked – нажатые кнопки
// { line, len } по порядку решений; run.before – что сработало перед кнопками, которые появились без сообщения.
// Нажатия в самом чате идут через тот же runner и тоже записываются
export function makeRun(story, opts = {}, limit = null) {
  const runner = new StoryRunner(story, null, opts.carry ? migrateCarry(opts.carry) : null, { votes: opts.votes });
  const run = { story, opts, runner, info: new WeakMap(), picked: [], before: new Map(), limit, seen: [], taps: 0 };
  runner.observer = (node) => { if (run.limit) run.limit.tick(); run.seen.push({ node, scene: runner.state.scene }); };
  const base = StoryRunner.prototype;
  runner.step = () => {
    run.seen = [];
    const ctx = base.step.call(runner);
    if (!ctx) return ctx;
    const nodes = run.seen.map((x) => x.node), last = run.seen[run.seen.length - 1];
    if (ctx.item) {
      const scene = last ? last.scene : runner.state.scene, sc = story.scenes[scene];
      // конец, которого в тексте нет (сцены кончились), – последняя строка последней сцены
      const node = last && !(ctx.item.t === 'end' && inner(last.node).t !== 'end') ? last.node : sc && sc.items[sc.items.length - 1];
      run.info.set(ctx.item, { line: node ? node.line : sc ? sc.line : 0, scene, nodes });
    } else if (ctx.choice) run.before.set(runner.state.log.length, nodes);
    return ctx;
  };
  runner.choose = (i, typed, force) => {
    const ch = runner.currentChoice(), scene = runner.state.scene, opt = ch && ch.options[i];
    if (!opt) return null;
    run.seen = [];
    const ctx = base.choose.call(runner, i, typed, force);
    if (!ctx) return ctx;
    for (const it of ctx.items) run.info.set(it, { line: it.t === 'msg' && it.line ? it.line : opt.line, scene, nodes: [] });
    run.picked[runner.state.decisions.length - 1] = { line: opt.line, len: runner.state.log.length };
    return ctx;
  };
  return run;
}

// Номер кнопки в выборе ch: сначала та же строка текста (правка меняет автоматический код кнопки), потом код решения
function optionOf(ch, pick) {
  if (pick.line) { const i = ch.options.findIndex((o) => o.line === pick.line); if (i >= 0) return i; }
  if (pick.line === null) return -1; // эту кнопку убрали из текста
  return ch.ids ? ch.ids.indexOf(pick.id) : ch.options.findIndex((o, i) => String(i) === pick.id);
}

// Нажимать до места: picks – решения по порядку [{ id, line }]. until({ ctx, done }) → true – стоп; ctx – последнее нажатие
// (null – ещё не нажимали), done – все решения уже приняты. → 'hit' | 'choice' (решения кончились) | 'lost' (такой кнопки
// больше нет) | 'shut' (кнопка закрыта замком) | 'end' | 'limit'. old – столько первых решений уже были приняты: их замок
// не держит (как в приложении)
export function advance(run, picks, until, old = 0) {
  const { runner } = run;
  let k = 0;
  if (until({ ctx: null, done: !picks.length })) return 'hit';
  for (let n = 0; n < MAX_TAPS; n++) {
    if (run.limit) run.limit.check();
    const s = runner.state, ch = runner.currentChoice();
    let ctx;
    if (ch) {
      if (k >= picks.length) return 'choice';
      const i = optionOf(ch, picks[k]);
      if (i < 0) return 'lost';
      k++;
      ctx = runner.choose(i, undefined, k <= old);
      if (!ctx) return 'shut';
      if (s.dark === 'choices') s.dark = false; // после голосования серия в приложении не идёт – дальше обычный экран
    } else {
      if (s.ended !== null) return 'end';
      ctx = runner.step();
      if (!ctx) return 'end';
    }
    s.dark = darkAfter(ctx, s.dark);
    run.taps++;
    if (until({ ctx, done: k >= picks.length })) return 'hit';
  }
  return 'limit';
}

// Ход готов к показу: скрытое открыто, свои реакции и закреп – с чистого листа (как после повтора решений), срок снят
export function finish(run) {
  replay(run.runner, [], 0);
  run.limit = null;
  return run;
}

export const picksOf = (run) => run.runner.state.decisions.map((id, i) => ({ id, line: run.picked[i] ? run.picked[i].line : undefined }));

// Начало серии: первое сообщение уже на экране
export function firstRun(story, opts, limit) {
  const run = makeRun(story, opts, limit);
  advance(run, [], ({ ctx }) => !!ctx);
  return finish(run);
}

// Тот же ход по новому тексту: те же кнопки, потом до того же сообщения. map – lineMap(старый, новый).
// Кнопки больше нет – стоп у этого выбора; сообщения нет – столько же нажатий, сколько было
export function sameRun(old, story, opts, map, limit) {
  const o = old.runner.state;
  const picks = picksOf(old).map((p) => (p.line === undefined ? p : { id: p.id, line: map(p.line) }));
  const lastPick = old.picked[o.decisions.length - 1];
  const tail = o.log.slice(o.decisions.length && lastPick ? lastPick.len : 0).filter((it) => old.info.has(it)).map((it) => old.info.get(it).line);
  // последнее сообщение, которое осталось в тексте, и какое оно по счёту с этой строкой (сцена могла повториться)
  let line = null, nth = 0;
  for (let i = tail.length - 1; i >= 0 && line === null; i--) {
    line = map(tail[i]);
    if (line !== null) nth = tail.slice(0, i + 1).filter((x) => x === tail[i]).length;
  }
  const lineOf = (run, ctx) => (ctx && ctx.item && run.info.has(ctx.item) ? run.info.get(ctx.item).line : 0);
  const go = (byLine) => {
    const run = makeRun(story, opts, limit);
    let n = 0, taps = 0;
    const res = advance(run, picks, ({ ctx, done }) => {
      if (!done) return false;
      if (!tail.length) return true;
      if (!byLine) return taps++ >= tail.length;
      if (ctx && !ctx.items && lineOf(run, ctx) === line) n++;
      return n >= nth;
    }, picks.length);
    return { run, res };
  };
  let r = go(line !== null);
  // до сообщения не дошли, хотя все кнопки на месте (стрелку или условие поменяли) – не убегаем вперёд
  if (r.res !== 'hit' && r.res !== 'lost' && line !== null && tail.length) r = go(false);
  // были кнопки или конец – и сейчас до них, если перед ними вставили новое (кнопки убрали из текста – стоим на месте)
  const ch = old.runner.currentChoice();
  if (r.res === 'hit' && (ch ? ch.options.some((x) => map(x.line) !== null) : o.ended !== null)) {
    let n = 0;
    advance(r.run, [], () => !!r.run.runner.currentChoice() || n++ > 50);
  }
  return finish(r.run);
}

// Где строка line: { scene, line, kind }. kind: 'node' – строка сцены (node – что должно сработать), 'choice' – кнопки
// (node – выбор, msg – сама строка «текст:» под кнопкой opt), 'scene' – в сцене ничего нет
export function targetOf(story, lines, line) {
  let key = null;
  for (const k of story.sceneOrder) if (story.scenes[k].line <= line && (key === null || story.scenes[k].line > story.scenes[key].line)) key = k;
  if (key === null) { key = story.sceneOrder[0]; line = story.scenes[key].line; }
  const items = story.scenes[key].items;
  let i = -1;
  while (i + 1 < items.length && items[i + 1].line <= line) i++;
  let node = items[i] || null;
  const raw = String(lines[line - 1] || '').trim();
  // продолжение сообщения («| …») и строки под кнопкой – их сообщение и их выбор; пустая строка, «//», «== сцена ==» – следующее
  if (!node || (node.line !== line && !raw.startsWith('|') && !(node.t === 'choice' && raw && !raw.startsWith('//')))) node = items[i + 1] || node;
  if (!node) return { scene: key, line, kind: 'scene' };
  if (node.t !== 'choice') return { scene: key, line: node.line, kind: 'node', node: inner(node), at: node };
  let opt = 0;
  node.options.forEach((o, k) => { if (o.line <= line) opt = k; });
  const msg = (node.options[opt].msgs || []).some((m) => m.line === line);
  return { scene: key, line: Math.max(line, node.line), kind: 'choice', node, opt, msg };
}

// Строка ленты для target в этом ходе (последняя такая) или null: само сообщение или то, что пришло тем же нажатием
export function itemOf(run, target) {
  const log = run.runner.state.log;
  for (let i = log.length - 1; i >= 0; i--) {
    const f = run.info.get(log[i]);
    if (!f || log[i].t === 'clear') continue;
    if (target.kind === 'node' ? f.nodes.indexOf(target.node) >= 0 : target.kind === 'choice' && f.line === target.line) return log[i];
  }
  return null;
}
// Стоит ли ход у кнопок target (и если строка – команда прямо перед кнопками)
export function atChoice(run, target) {
  const ch = run.runner.currentChoice();
  if (!ch || target.msg) return false;
  if (target.kind === 'choice') return ch === target.node;
  return (run.before.get(run.runner.state.log.length) || []).indexOf(target.node) >= 0;
}

// Ход до строки target: сначала с нынешними кнопками, потом – чем меньше новых решений, тем лучше, и коротким путём.
// Условие «если …» нигде не пускает – ближайшее место рядом (exact: false). null – на схеме туда нет пути
export function runTo(cur, target, limit) {
  const { story, opts } = cur;
  let near = null, tries = 0;
  const seen = new Set();
  const hit = (run, ctx) => {
    if (target.kind === 'choice') return run.runner.currentChoice() === target.node;
    if (target.kind === 'scene') return run.runner.state.scene === target.scene;
    return !!ctx && !ctx.items && run.seen.some((x) => x.node === target.node);
  };
  // прошли мимо: условие не выполнено или строка ниже уже сработала
  const passed = (run, ctx) => !!ctx && run.seen.some((x) => x.scene === target.scene && x.node.line >= target.line);
  const shut = []; // дороги, где новая кнопка закрыта замком: последними – их открывает автор
  const attempt = (picks, old) => {
    const run = makeRun(story, opts, limit);
    let nearTaps = -1;
    let res;
    try {
      res = advance(run, picks, ({ ctx }) => {
        if (hit(run, ctx)) return true;
        if (nearTaps < 0 && passed(run, ctx)) nearTaps = run.taps;
        return false;
      }, old);
      if (res === 'shut') { if (shut.length < MAX_TRIES / 4) shut.push(picks); return null; }
      if (res === 'hit' && target.msg) {
        run.runner.choose(target.opt, undefined, true);
        if (run.runner.state.dark === 'choices') run.runner.state.dark = false;
      }
    } catch (e) { if (e && e.name === 'TestTimeout') throw e; return null; } // этот путь упал – другой может дойти
    if (res === 'hit') { run.exact = true; return run; }
    if (nearTaps >= 0 && !near) near = { picks, taps: nearTaps, old };
    return null;
  };
  const picks = picksOf(cur);
  try {
    const first = attempt(picks, picks.length);
    if (first) return finish(first);
    seen.add(picks.map((p) => p.id).join('\n'));
    for (let k = picks.length; k >= 0; k--) {
      // где стоим после k решений
      const pre = makeRun(story, opts, limit), head = picks.slice(0, k);
      try { if (advance(pre, head, ({ done }) => done, k) !== 'hit') continue; } catch (e) { if (e && e.name === 'TestTimeout') throw e; continue; }
      const from = pre.runner.state.scene;
      if (!own(story.scenes, from)) continue;
      const map = { sceneOrder: [START].concat(story.sceneOrder), scenes: Object.assign({ [START]: { items: [{ t: 'jump', target: from, line: 0 }] } }, story.scenes) };
      let here = 0;
      for (const path of pathsTo(map, target.scene, limit)) {
        const all = head.concat(path.decisions.map((id) => ({ id })));
        const key = all.map((p) => p.id).join('\n');
        if (seen.has(key)) continue;
        seen.add(key);
        if (++here > MAX_TRIES / 4 || ++tries > MAX_TRIES) break;
        const run = attempt(all, k);
        if (run) return finish(run);
      }
      if (tries > MAX_TRIES) break;
    }
    for (const all of shut) { const run = attempt(all, all.length); if (run) { run.forced = true; return finish(run); } }
  } catch (e) { if (!e || e.name !== 'TestTimeout' || !near) throw e; }
  if (!near) return null;
  const run = makeRun(story, opts, null);
  advance(run, near.picks, () => run.taps >= near.taps, near.old);
  run.exact = false;
  return finish(run);
}
