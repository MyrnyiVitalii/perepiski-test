// Дыры в своей истории: где читатель застрянет и что можно усилить. Берёт проверку сюжета приложения (narrative/analyzer.js)
// и добавляет своё: недописанные пути, пустые кнопки, пропавшие фото. Правила канала (N1, P3 и другие P) своих историй
// не касаются. Чистый модуль: без страницы.
import { analyzeSeries } from '../js/narrative/analyzer.js';
import { innerNode } from '../editor/shared/kinds.js';
import { exitsOf } from '../editor/shared/mapmodel.js';
import { isOpenEnd } from './info.js';
import { buildFeed, picksTo, soundName } from './model.js';
import { groupRows } from './rooms.js';
import { usedMedia, isSound } from './media.js';
import { safeSound } from './soundlist.js';
import { soundName as key } from '../js/storysounds.js';
import { T } from './texts.js';

const LONG = 3000; // столько мс ищем всего, на обоих экранах: в истории из сотен выборов – не всё, но экран не застынет
const FIRST = 1200, PATHS = 2600; // из них: недописанное и пропавшее; потом проверка сюжета; остаток – скучные куски
const CALM = 8; // столько сообщений подряд без событий – уже скучно
const WORDS = { L1: ['lock', T.hole.shut, T.hole.shutText], U1: ['group', T.hole.out, T.hole.outText], U2: ['exit', T.hole.alone, T.hole.aloneText], U3: ['one', T.hole.stranger, T.hole.strangerText], S5: ['again', T.hole.loop, T.hole.loopText] };

// → { bad: [дыра], more: [можно усилить], part – есть, если время вышло и проверено не всё }; дыра – { icon, title, text, act: 'fix' | 'swap' | 'show', go }, go – куда вести:
// { picks, scene } – писать в конец этой сцены, { picks, row } – показать строку, { picks, sel } – выбрать её
export function findHoles(parsed, text, media) {
  const { story } = parsed, bad = [], more = [], seen = new Set(), t0 = Date.now();
  let part = false;
  const late = (ms = LONG) => { if (Date.now() - t0 <= ms) return false; part = true; return true; };
  const add = (to, k, x) => { if (seen.has(k)) return; seen.add(k); to.push(x); };
  const scenes = [];
  for (const k of story.sceneOrder) { if (late(FIRST / 2)) break; const picks = picksTo(story, k); if (picks) scenes.push({ k, picks }); }
  const feedOf = new Map();
  let kept = 0; // строк в готовых лентах: в огромной истории лент сотни, все разом – сотни мегабайт
  const feed = (picks) => { const n = JSON.stringify(picks); if (!feedOf.has(n)) { const f = buildFeed(story, picks); if ((kept += f.rows.length) > 60000) { feedOf.clear(); kept = f.rows.length; } feedOf.set(n, f); } return feedOf.get(n); };
  const any = scenes.some(({ k }) => story.scenes[k].items.some((n) => (innerNode(n) || {}).t === 'msg'));
  if (!any) return { bad: [{ icon: 'edit', title: T.hole.empty, text: T.hole.emptyText, act: 'fix', go: { picks: {} } }], more };

  // недописанное: путь или вся история
  for (const { k, picks } of scenes) {
    if (late(FIRST)) break;
    if (!story.scenes[k].items.some(isOpenEnd)) continue;
    const f = feed(picks), j = f.rows.findIndex((r) => r.t === 'fin' && r.scene === k), lane = f.laneOf.get(k);
    if (lane) { if (!lane.fresh) add(bad, 'e:' + k, { icon: 'fork', title: T.hole.way(lane.label), text: j > 0 && f.rows[j - 1].t === 'pick' || (f.rows[j - 1] || {}).t === 'opt' ? T.hole.wayText : T.hole.wayOpen, act: 'fix', go: { picks, scene: k } }); } else add(bad, 'e:' + k, { icon: 'flag', title: T.hole.end, text: T.hole.endText, act: 'fix', go: { picks, scene: k } });
  }
  // кнопки без слов, пропавшие файлы
  const have = new Set(media.map((m) => m.name)), mine = new Set(media.filter(isSound).map((m) => key(m.name.replace(/\.[^.]+$/, ''))));
  for (const { k, picks } of scenes) {
    if (late(FIRST)) break;
    story.scenes[k].items.forEach((n0, i) => {
      const n = innerNode(n0), sel = { picks, sel: `i:${k}:${i}` };
      if (!n) return;
      if (n.t === 'choice') { for (const o of feed(picks).rows.filter((r) => r.t === 'pick' && r.scene === k).flatMap((r) => r.options)) if (o.fresh) add(bad, `f:${k}:${o.n}`, { icon: 'fork', title: T.hole.fresh(o.n + 1), text: T.hole.freshText, act: 'fix', go: { picks: Object.assign({}, picks, { [k]: o.n }), top: 'p:' + k, pen: o.n } }); return; }
      if (n.t === 'msg' && n.file && !have.has(n.file)) add(bad, `m:${k}:${i}`, n.kind === 'audio' ? { icon: 'mic', title: T.hole.voice(n.who), text: T.hole.voiceText, act: 'swap', go: sel } : { icon: 'photo', title: T.hole.photo(n.who), text: T.photoGone, act: 'swap', go: sel });
      if (n.t === 'bg' && n.file && !have.has(n.file)) add(bad, `m:${k}:${i}`, { icon: 'bg', title: T.hole.back, text: T.photoGone, act: 'swap', go: sel });
      if (n.t === 'sound' && !safeSound(n.name) && !mine.has(key(n.name))) add(bad, `m:${k}:${i}`, { icon: 'sound', title: T.hole.sound(soundName(n.name)), text: T.soundGone, act: 'swap', go: sel });
    });
  }
  // «вернули», когда не удаляли, и «удалили» второй раз: читатель этого не увидит
  if (!late(FIRST)) for (const g of groupRows(story)) if (g.idle) { const at = scenes.find((x) => x.k === g.k); if (at) add(more, `g:${g.t}:${g.k}`, { icon: g.t === 'removed' ? 'exit' : 'group', title: g.t === 'removed' ? T.hole.idleOut : T.hole.idleIn, text: g.t === 'removed' ? T.hole.idleOutText : T.hole.idleInText, act: 'show', go: { picks: at.picks, sel: `i:${g.k}:${g.i}` } }); }
  // проверка сюжета: по строке находим место
  const byLine = new Map();
  for (const { k, picks } of scenes) story.scenes[k].items.forEach((n, i) => {
    const x = innerNode(n) || n, go = { picks, row: x.t === 'choice' ? 'p:' + k : `i:${k}:${i}` };
    for (const l of [n.line, x.line]) if (l) byLine.set(l, { go, node: x, k });
    if (x.t === 'choice') x.options.forEach((o, j) => { if (o.line) byLine.set(o.line, { go: { picks: Object.assign({}, picks, { [k]: j }), row: 'p:' + k }, node: x, k, opt: o }); });
  });
  let found = [];
  try { const a = analyzeSeries([{ n: 1, file: '', title: story.title, story, text, errors: [] }], { maxMs: Math.max(200, PATHS - (Date.now() - t0)), maxStates: 8000 }); found = a.problems; const cut = a.stats.episodes.some((x) => x.stopped); if (cut) part = true; found = found.filter((p) => p.code !== 'S5' || !(cut || /^На одном пути больше/.test(p.msg)) || !endAhead(story, p.line)); } catch (e) { found = []; }
  for (const p of found) {
    if (/^(N|P|R|V2|S6|G)/.test(p.code)) continue;
    const at = byLine.get(p.line) || (p.line ? null : { go: { picks: {} } });
    if (p.code === 'L2') { if (at && at.opt) { const never = !/открыта на всех/.test(p.msg); add(more, 'l:' + p.line, { icon: 'lock', title: T.hole.never(at.opt.label), text: never ? T.hole.neverText : T.hole.always, act: 'show', go: at.go }); } continue; }
    if (p.sev !== 'E') continue;
    const w = WORDS[p.code] || ['warn', T.hole.other, T.hole.otherText];
    // одна причина на несколько строк подряд – одна запись
    add(bad, p.code + ':' + (at ? at.k : p.line), { icon: w[0], title: w[1], text: w[2], act: 'show', go: at ? at.go : { picks: {} } });
  }
  // длинные куски без событий – по тем путям, что открываются первыми, и по каждой кнопке
  for (const picks of [{}, ...scenes.map((x) => x.picks)]) {
    if (late()) break;
    let run = [];
    const flush = () => { if (run.length >= CALM) add(more, 'c:' + run[0].id, { icon: 'sound', title: T.hole.calm(run.length), text: T.hole.calmText, act: 'show', go: { picks, row: run[Math.floor(run.length / 2)].id } }); run = []; };
    for (const r of feed(picks).rows) { if (r.look === 'msg' && !r.media) run.push(r); else if (!(r.t === 'item' && r.look === 'pill')) flush(); }
    flush();
  }
  return part ? { bad, more, part } : { bad, more };
}
// Проверили не все пути или кнопок на пути очень много: «ходит по кругу» верим, только если из этой сцены по стрелкам и правда нет дороги к концу
function endAhead(story, line) {
  const from = story.sceneOrder.filter((k) => story.scenes[k].line <= line).pop(), seen = new Set([from]), todo = from === undefined ? [] : [from];
  while (todo.length) {
    const k = todo.pop();
    if (story.scenes[k].items.some((n) => (innerNode(n) || n).t === 'end')) return true;
    for (const t of exitsOf(story, k).targets) if (!seen.has(t)) { seen.add(t); todo.push(t); }
  }
  return false;
}
// Здесь история просто не дописана – это не ошибка: телефон (check.js) и дерево (editor/owncheck.js) показывают такое спокойно
export const isUnwritten = (x) => x.act === 'fix';
// Есть ли в истории фото: про них – отдельные слова перед отправкой
export const hasPhotos = (story, media) => usedMedia(story, media).some((m) => !isSound(m));
