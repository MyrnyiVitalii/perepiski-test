// Главы вместо сцен (техзадание 23, часть A): номер, путь и название для каждой сцены – только для экрана. В тексте истории
// имена сцен сами не меняются: на них держатся вышедшие серии, голосования и прочитанное у зрителей.
//   chaptersOf(story, { released }) → Map(сцена → { n, path, title })
//     n – номер: самая длинная дорога с начала, начало = 1; стрелки назад не считаются. Куда ничего не ведёт – в конце;
//     path – номер варианта, который открыл этот путь, 1…N; пути сошлись – 0. Внутри вложенного выбора – номер последнего,
//            а где сошёлся он – снова номер внешнего пути;
//     title – имя сцены; у имён, которые дало приложение («начало», «сцена 2», «путь 1»), – ''. released: true – всегда имя.
//   chapterName({ n, path, title }) → «Глава 2», «Глава 2, путь 1», «Глава 2 · Лестница»
//   pathColor(path, light) → цвет пути; 0 – серый. Номер пишем всегда: цвет – не единственный признак.
// Чистый модуль: без страницы и без node:*.
import { outsOf } from './mapmodel.js';
import { meetOf } from './pathops.js';

// 1 и 2 – из макета «Редактор_стекло»; третий там почти как красный ошибок, поэтому дальше – свои. Больше шести – по кругу
export const PATH_DARK = ['#3fc7b3', '#f0b045', '#bb96ff', '#f07fd0', '#c3d34f', '#5aa5ff'];
export const PATH_LIGHT = ['#0c7f71', '#9c5d00', '#6a45c9', '#a82a8a', '#5d6f00', '#2456b8'];
export const PATH_NONE = { dark: '#8aa2af', light: '#5f7885' };
export const ON_PATH = { dark: '#0b1317', light: '#ffffff' }; // цифра на кружке такого цвета
export const pathColor = (path, light = false) => { const list = light ? PATH_LIGHT : PATH_DARK; return path > 0 ? list[(path - 1) % list.length] : PATH_NONE[light ? 'light' : 'dark']; };

// Имена, которые сценам даёт само приложение: названием не считаются
const AUTO = /^(?:(?:начало|новая сцена|новая глава)(?: \d+)?|(?:сцена|глава|путь|дальше) \d+)$/i;
const plain = (name) => String(name == null ? '' : name).replace(/[_\s]+/g, ' ').trim();
export const isAutoName = (name) => { const s = plain(name); return !s || AUTO.test(s); };
const COMMON = /^дальше \d+$/;

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

// Порядок обхода из root по ещё не пройденным сценам: стрелка всегда от раньшей к поздней, кроме стрелок назад – они в back
function order(story, root, seen, back) {
  const post = [], on = new Set(), stack = [];
  const enter = (k) => { const e = outsOf(story, k), to = []; for (const t of [...e.first, ...e.targets]) if (typeof t === 'string' && own(story.scenes, t)) to.push(t); seen.add(k); on.add(k); stack.push({ k, to, i: 0 }); };
  enter(root);
  while (stack.length) {
    const s = stack[stack.length - 1];
    if (s.i < s.to.length) {
      const t = s.to[s.i++];
      if (on.has(t)) { if (!back.has(s.k)) back.set(s.k, new Set()); back.get(s.k).add(t); } else if (!seen.has(t)) enter(t);
    } else { stack.pop(); on.delete(s.k); post.push(s.k); }
  }
  return post.reverse();
}

// Путь – цепочка вариантов { up, scene, opt, depth }. Дошли двумя дорогами – общее у цепочек начало
function common(a, b) {
  while (a !== b) { if ((a ? a.depth : 0) >= (b ? b.depth : 0)) a = a.up; else b = b.up; }
  return a;
}

function count(story) {
  const out = new Map(), keys = (story.sceneOrder || []).filter((k) => own(story.scenes, k));
  const seen = new Set(), way = new Map(); // сцена → её цепочка вариантов
  let last = 0;
  const run = (root) => {
    const back = new Map(), list = order(story, root, seen, back), mine = new Set(list), first = last + 1;
    const num = new Map([[root, first]]);
    way.set(root, null);
    for (const k of list) {
      const n = num.get(k), no = back.get(k), e = outsOf(story, k);
      let w = way.get(k);
      // общее место выбора, куда пока дошёл один путь (остальные не дописаны): его узнают по имени, как и на телефоне
      if (w && COMMON.test(k)) { for (let x = w; x; x = x.up) if (meetOf(story, x.scene) === k) { w = x.up; break; } }
      last = Math.max(last, n);
      out.set(k, { n, path: w ? w.opt : 0 });
      const go = (t, to) => {
        if (!mine.has(t) || (no && no.has(t))) return;
        num.set(t, Math.max(num.get(t) || 0, n + 1));
        way.set(t, way.has(t) ? common(way.get(t), to) : to);
      };
      for (const t of e.first) go(t, w);
      e.targets.forEach((t, i) => go(t, e.choice ? { up: w, scene: k, opt: i + 1, depth: (w ? w.depth : 0) + 1 } : w));
    }
  };
  if (keys.length) run(keys[0]);
  // куда ничего не ведёт – в конце, по порядку файла; кольцо само в себя – со своей первой сцены
  const led = new Set();
  for (const k of keys) if (!seen.has(k)) { const e = outsOf(story, k); for (const t of [...e.first, ...e.targets]) if (t !== k) led.add(t); }
  for (const alone of [true, false]) for (const k of keys) if (!seen.has(k) && !(alone && led.has(k))) run(k);
  return out;
}

const known = new WeakMap(); // разобранная история не меняется – второй раз не считаем
export function chaptersOf(story, { released = false } = {}) {
  if (!known.has(story)) known.set(story, { base: count(story), by: new Map() });
  const { base, by } = known.get(story), r = !!released;
  if (!by.has(r)) by.set(r, new Map([...base].map(([k, c]) => { const name = story.scenes[k].name || k; return [k, { n: c.n, path: c.path, title: r || !isAutoName(name) ? plain(name) : '' }]; })));
  return by.get(r);
}

const big = (s) => { const c = [...s][0] || ''; return c.toUpperCase() + s.slice(c.length); };
export const chapterName = (c) => (c ? `Глава ${c.n}${c.path ? `, путь ${c.path}` : ''}${c.title ? ' · ' + big(c.title) : ''}` : 'Глава');
