// Чтение своей истории: ход StoryRunner от начала до нужного места – то же место, что на экране редактора.
// Чистый модуль: без страницы.
import { StoryRunner } from '../js/narrative/runner.js';
import { replay } from '../js/narrative/saves.js';
import { isFresh } from './model.js';
import { innerNode } from '../editor/shared/kinds.js';

const MAX_TAPS = 20000; // столько нажатий – значит, история ходит по кругу
const MAX_READ = 5e6; // и столько работы (буквы, числа героев, на каждое сообщение и действие – ещё сто): самая длинная история впятеро
// короче, а круг из длинных строк идёт долго

// Кнопка, которой ещё не дали слов: нажать можно, но «Кнопка 2» от имени героя в чат не уходит – как и в редакторе,
// и на самой кнопке – «…»
export function calm(story) {
  const fresh = (n) => n.t === 'choice' && n.options.some((o) => isFresh(o) && !o.msgs), keys = story.sceneOrder.filter((k) => story.scenes[k].items.some(fresh));
  if (!keys.length) return story;
  const scenes = Object.assign(Object.create(null), story.scenes);
  for (const k of keys) scenes[k] = Object.assign({}, scenes[k], { items: scenes[k].items.map((n) => (fresh(n) ? Object.assign({}, n, { options: n.options.map((o) => (isFresh(o) && !o.msgs ? Object.assign({}, o, { label: '…', msgs: [], text: '' }) : o)) }) : n)) });
  return Object.assign({}, story, { scenes });
}

// Своя история и история друга: ни переноса между сериями, ни голосований зрителей; звук не из списка и не свой – тишина.
// has(имя) – чем играть, есть. Меняет разобранную историю на месте
export function hush(story, has) {
  story.series = ''; story.episode = 0;
  for (const k of story.sceneOrder) for (const x of story.scenes[k].items) {
    const n = innerNode(x);
    if (n && n.t === 'sound' && !has(n.name)) n.name = '';
    if (n && n.t === 'choice') for (const o of n.options) o.sounds = (o.sounds || []).filter(has);
  }
  return story;
}

// run.info: строка переписки → { scene, i, opt? } – откуда она в истории; run.way – какие кнопки нажали, по порядку;
// run.taps – сколько раз нажали всего
export function makeRun(story) {
  story = calm(story);
  const runner = new StoryRunner(story, null, null, { votes: {} });
  // ход помнит числа всех героев и на каждой кнопке кладёт их в память ещё раз: сто чисел на сорок героев – тоже работа
  const nums = Object.values(story.vars || {}).reduce((n, v) => n + (v.per ? Math.max(1, v.heroes && v.heroes.length || story.charOrder.length) : 1), 0);
  const run = { story, runner, info: new WeakMap(), way: [], picks: {}, taps: 0, read: 0 };
  let seen = [];
  runner.observer = (node, state) => { const i = story.scenes[state.scene].items.indexOf(node); if (i >= 0) seen.push({ scene: state.scene, i }); };
  const base = StoryRunner.prototype;
  runner.step = () => {
    seen = [];
    const ctx = base.step.call(runner);
    if (!ctx) return ctx;
    run.taps++;
    run.read += nums + sizeOf(ctx.item);
    run.seen = seen;
    if (ctx.item && seen.length) run.info.set(ctx.item, seen[seen.length - 1]);
    return ctx;
  };
  runner.choose = (n, typed, force) => {
    const scene = runner.state.scene, ch = runner.currentChoice();
    seen = [];
    const ctx = base.choose.call(runner, n, typed, force);
    if (!ctx) return ctx;
    run.taps++;
    for (const it of ctx.items) run.read += sizeOf(it);
    run.read += 8 * nums + 100 * (ch.options[n].effects.length + ch.options[n].flags.length);
    run.way.push(n);
    run.picks[scene] = n;
    const i = story.scenes[scene].items.indexOf(ch);
    ctx.items.forEach((it, m) => run.info.set(it, { scene, i, opt: n, m }));
    return ctx;
  };
  return run;
}
const sizeOf = (it) => 100 + (it && it.text ? it.text.length : 0);
const finish = (run) => { replay(run.runner, [], 0); return run; };

// Идём, пока stop не скажет «здесь»; кнопку выбирает pick(сцена) – номер или -1: дальше не идём
function walk(run, pick, stop) {
  const { runner } = run, s = runner.state;
  while (run.taps < MAX_TAPS && run.read < MAX_READ && s.ended === null) {
    const ch = runner.currentChoice();
    if (ch) {
      const n = pick(s.scene);
      if (n < 0 || !ch.options[n]) return;
      // место может быть и за закрытой кнопкой; не нажалась совсем – стоим здесь, иначе круг без конца
      if (!runner.choose(n, undefined, true)) return;
      s.dark = false;
      run.seen = [];
      if (stop({ scene: s.scene, chose: run.way.length })) return;
      continue;
    }
    if (!runner.step()) return;
    if (stop({})) return;
  }
}

// До строки ленты редактора row (item, opt, pick, end…) с открытыми сейчас кнопками picks; row нет – самое начало
export function runTo(story, row, picks = {}) {
  const run = makeRun(story), of = (k) => Math.max(0, picks[k] || 0);
  if (!row) { run.runner.step(); return finish(run); }
  let chosen = false;
  walk(run, (k) => {
    if (row.t === 'pick' && k === row.scene) return -1;
    if (row.t === 'opt' && k === row.scene) chosen = true;
    return of(k);
  }, () => chosen || (row.t === 'item' || row.t === 'end') && run.seen.some((x) => x.scene === row.scene && x.i >= row.i)
    || ((row.t === 'fin' || row.t === 'meet') && run.seen.some((x) => x.scene === row.scene)));
  if (!run.runner.state.log.length) run.runner.step();
  return finish(run);
}
// Непрочитанная: ни одного нажатия – чат откроется со «Старт», как серия
export const runFresh = (story) => finish(makeRun(story));
// Продолжить с сохранённого места: { way, taps }
export function runAt(story, place) {
  const run = makeRun(story), way = place && Array.isArray(place.way) ? place.way.filter((n) => Number.isInteger(n) && n >= 0).slice(0, 500) : [], taps = Math.min(MAX_TAPS, Math.max(1, (place && place.taps) | 0));
  walk(run, () => (run.way.length < way.length ? way[run.way.length] : -1), () => run.taps >= taps);
  if (!run.runner.state.log.length && !run.runner.currentChoice()) run.runner.step();
  return finish(run);
}
export const placeOf = (run) => ({ way: run.way.slice(), taps: run.taps });
// Место в истории, где остановились: последняя прочитанная строка и какие кнопки нажаты
export function whereNow(run) {
  const log = run.runner.state.log;
  let last = null;
  for (let j = log.length - 1; j >= 0 && !last; j--) last = run.info.get(log[j]) || null;
  const ch = run.runner.currentChoice(), scene = run.runner.state.scene;
  if (ch) last = { scene, i: run.story.scenes[scene].items.indexOf(ch), pick: true };
  return { row: last, picks: Object.assign({}, run.picks) };
}
