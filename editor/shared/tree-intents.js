// K6, первая часть (R11): что можно делать мышью на дереве – без правок текста. Чисто: без DOM, проверяется в Node.
// Откуда тянется стрелка, куда её можно отпустить и почему нельзя, где «+», куда можно перенести ветку,
// что под мышью при любом масштабе. Сами правки делает ядро (patch.js) по намерениям – список в ПРОЧТИ.md.
import { exitsOf, outsOf, isReplay } from './mapmodel.js';

// Намерения: одно имя – одна правка ядра (K5/K6)
export const INTENTS = ['retarget', 'insertOnArrow', 'addOption', 'addBranch', 'moveBranch', 'joinBranches', 'remove'];
export const MAX_OPTIONS = 4, MIN_OPTIONS = 2;

const choiceOf = (story, key) => { const e = exitsOf(story, key); return e.kind === 'choice' || e.kind === 'vote' ? e.choice : null; };
const real = (story, key) => !!key && !!story.scenes[key];

// ---------- откуда стрелка ----------
// Узел дерева → что ведёт дальше одной стрелкой: { kind: option|cond|next|end, scene, n, line, to, broken, title }
// или { refuse: 'vote' } (кнопки голосования и повтор голосования – не здесь), или null (у узла нет одной стрелки)
export function sourceOfNode(L, story, id) {
  const n = L.byId.get(id);
  if (!n) return null;
  if (n.kind === 'voteopt' || n.kind === 'voteask' || n.kind === 'vote') return n.kind === 'vote' ? null : { refuse: 'vote' };
  if (n.kind === 'option') {
    if (n.folded) return null;
    const ch = choiceOf(story, n.scene), o = ch && ch.options[n.n - 1];
    if (!o) return null;
    if (ch.vote || isReplay(ch)) return { refuse: 'vote' };
    return { kind: 'option', from: id, scene: n.scene, n: n.n, line: o.line, to: real(story, o.target) ? o.target : null, broken: !real(story, o.target), title: String(o.label || '') };
  }
  if (n.kind === 'cond') {
    const e = exitsOf(story, n.scene), c = e.cond.find((q) => q.line === n.line);
    // «иначе» – обычный переход сцены
    if (!c && e.kind === 'jump' && e.line === n.line) return { kind: 'next', from: id, scene: n.scene, n: n.n, line: e.line, to: real(story, e.targets[0]) ? e.targets[0] : null, broken: !real(story, e.targets[0]), title: String(n.tip || '').split('\n')[0] };
    if (!c) return null;
    return { kind: 'cond', from: id, scene: n.scene, n: n.n, line: c.line, to: real(story, c.target) ? c.target : null, broken: !real(story, c.target), title: String(n.tip || '').split('\n')[0] };
  }
  if (!id.startsWith('s:') || !real(story, n.key)) return null;
  const e = exitsOf(story, n.key), title = String(story.scenes[n.key].name || n.key);
  if (e.kind === 'jump') return { kind: 'next', from: id, scene: n.key, line: e.line, to: real(story, e.targets[0]) ? e.targets[0] : null, broken: !real(story, e.targets[0]), title };
  if (e.kind === 'fall') return { kind: 'next', from: id, scene: n.key, line: null, to: e.targets[0], broken: false, title };
  if (e.kind === 'end' || e.kind === 'none') return { kind: 'end', from: id, scene: n.key, line: null, to: null, broken: false, title };
  return null;
}

// Стрелка дерева → её начало (sourceOfNode) и id стрелки; стрелки «сцена → её варианты», общие хвосты и голосование – null
export const sourceOf = (L, story, arrowId) => sourceAt(L, story, L.arrows.find((q) => q.id === arrowId));
function sourceAt(L, story, a) {
  if (!a || a.shared || ['vote', 'after'].includes(a.kind) || (a.kind === 'split' && !String(a.from).startsWith('c:'))) return null;
  const t = L.byId.get(a.to);
  if (t && !t.id.startsWith('s:') && !['end', 'broken', 'ref'].includes(t.kind)) return null; // сцена → её вариант
  const s = sourceOfNode(L, story, a.from);
  return s && !s.refuse ? Object.assign({ arrow: a.id }, s) : s;
}

// Все стрелки, которые можно тянуть: { id, src, a, b } (b – где конец, a – где начало)
export function dragArrows(L, story) {
  const out = [], first = new Map();
  for (const a of L.arrows) if (!first.has(a.id)) first.set(a.id, a);
  for (const a of L.arrows) {
    const s = sourceAt(L, story, first.get(a.id));
    if (s && !s.refuse) out.push({ id: a.id, src: s, a: a.a, b: a.b });
  }
  return out;
}

// ---------- куда можно отпустить ----------
function edges(story) {
  const g = new Map(), exit = new Set();
  for (const k of story.sceneOrder) {
    const e = exitsOf(story, k);
    g.set(k, [...e.targets, ...e.cond.map((c) => c.target)].filter((t) => real(story, t)));
    if (e.kind === 'end' || e.kind === 'none' || e.kind === 'vote') exit.add(k);
  }
  return { g, exit };
}
// Граф после того, как стрелка src поведёт в to (null – конец серии)
function moved(story, src, to) {
  const { g, exit } = edges(story), e = exitsOf(story, src.scene);
  let list;
  if (src.kind === 'option') list = e.choice.options.map((o, i) => (i === src.n - 1 ? to : o.target));
  else if (src.kind === 'cond') list = [...e.targets, ...e.cond.map((c) => (c.line === src.line ? to : c.target))];
  else list = [to];
  if (src.kind !== 'cond') list = [...list, ...e.cond.map((c) => c.target)];
  g.set(src.scene, list.filter((t) => real(story, t)));
  const x = new Set(exit);
  if (src.kind === 'end' || src.kind === 'next') { if (to) x.delete(src.scene); else x.add(src.scene); }
  return { g, exit: x };
}
const reachExit = ({ g, exit }, from) => {
  const seen = new Set([from]), q = [from];
  while (q.length) { const k = q.shift(); if (exit.has(k)) return true; for (const t of g.get(k) || []) if (!seen.has(t)) { seen.add(t); q.push(t); } }
  return false;
};
// key → { ok, why }: why – same (уже ведёт сюда), loop (круг без выхода к концу серии)
export function targetsFor(story, src) {
  const out = new Map();
  for (const k of story.sceneOrder) {
    if (k === src.to && !src.broken) { out.set(k, { ok: false, why: 'same' }); continue; }
    out.set(k, reachExit(moved(story, src, k), k) ? { ok: true } : { ok: false, why: 'loop' });
  }
  return out;
}

// ---------- ветки ----------
const nexts = new WeakMap(); // сцена → куда из неё, каждая цель один раз: кнопок сотни, и для каждой обход свой
function nextOf(story, k, n) { // n – кнопка, которой будто нет (0 – все на месте)
  const e = outsOf(story, k);
  const list = e.kind === 'choice' || e.kind === 'vote' ? e.choice.options.filter((o, i) => i + 1 !== n).map((o) => o.target) : e.targets;
  return [...new Set([...list, ...e.first])].filter((t) => real(story, t));
}
const reach = (story, start, skip) => {
  let m = nexts.get(story);
  if (!m) nexts.set(story, m = new Map());
  const seen = new Set(start ? [start] : []);
  for (const k of seen) { // набор растёт на ходу – обход в ширину
    if (!m.has(k)) m.set(k, nextOf(story, k, 0));
    for (const t of skip && skip.scene === k ? nextOf(story, k, skip.n) : m.get(k)) seen.add(t);
  }
  return seen;
};
// Сцены ветки варианта: до них не дойти без этой кнопки
const branches = new WeakMap(); // разобранная история не меняется: ветку каждой кнопки считаем один раз
export function branchScenes(story, scene, n) {
  let m = branches.get(story);
  if (!m) branches.set(story, m = { all: reach(story, story.sceneOrder[0], null), by: new Map() });
  const id = n + ':' + scene;
  if (!m.by.has(id)) {
    const wo = m.all.has(scene) ? reach(story, story.sceneOrder[0], { scene, n }) : m.all; // до сцены не дойти – веток нет
    m.by.set(id, [...m.all].filter((k) => !wo.has(k)));
  }
  return new Set(m.by.get(id));
}
// Сцена → вариант, чья ветка её держит (самая маленькая ветка): { scene, n } или нет
export function branchOwners(story) {
  const own = new Map();
  for (const k of story.sceneOrder) {
    const ch = choiceOf(story, k);
    if (!ch || ch.vote || isReplay(ch)) continue;
    ch.options.forEach((o, i) => {
      const b = branchScenes(story, k, i + 1);
      for (const s of b) if (!own.has(s) || own.get(s).size > b.size) own.set(s, { scene: k, n: i + 1, size: b.size });
    });
  }
  return own;
}
// Отпустили стрелку на сцене: перевести стрелку или свести с чужой веткой (сцена внутри ветки, начало – вне её)
export function dropKind(story, src, to, owners = branchOwners(story)) {
  const o = owners.get(to);
  if (!o) return 'retarget';
  if (src.kind === 'option' && src.scene === o.scene && src.n === o.n) return 'retarget';
  return branchScenes(story, o.scene, o.n).has(src.scene) ? 'retarget' : 'joinBranches';
}

// Куда можно перенести ветку варианта: полоски между карточками вариантов других выборов и своего
// → [{ id, scene, at (0 – первым), x, y, h }]; why – почему никуда, кроме своего выбора
export function slotsFor(L, story, optionId) {
  const n = L.byId.get(optionId);
  if (!n || n.kind !== 'option') return { slots: [], why: 'vote' };
  const src = choiceOf(story, n.scene);
  if (!src || src.vote || isReplay(src)) return { slots: [], why: 'vote' };
  const inside = branchScenes(story, n.scene, n.n), slots = [];
  const byScene = new Map();
  for (const q of L.nodes) if (q.kind === 'option') { if (!byScene.has(q.scene)) byScene.set(q.scene, []); byScene.get(q.scene).push(q); }
  let why = '';
  for (const [k, list] of byScene) {
    const ch = choiceOf(story, k);
    if (!ch || ch.vote || isReplay(ch)) continue;
    const own = k === n.scene;
    if (!own) {
      if (inside.has(k)) continue;
      if (ch.options.length >= MAX_OPTIONS) continue;
      if (src.options.length <= MIN_OPTIONS) { why = 'few'; continue; }
    }
    const row = [...list].sort((p, q) => p.x - q.x), top = Math.min(...row.map((q) => q.y)), h = Math.max(...row.map((q) => q.y + q.h)) - top;
    for (let i = 0; i <= row.length; i++) {
      if (own && (i === n.n - 1 || i === n.n)) continue; // на своё же место
      const x = i === 0 ? row[0].x - 14 : i === row.length ? row[i - 1].x + row[i - 1].w + 14 : (row[i - 1].x + row[i - 1].w + row[i].x) / 2;
      slots.push({ id: `slot:${k}:${i}`, scene: k, at: i, x: Math.round(x), y: top, h });
    }
  }
  return { slots, why };
}

// ---------- «+» ----------
// Места L.gaps без двойников: «+» под вариантом и «+» перед первой сценой его ветки – одно место (то, что на стрелке);
// карточку сцены унесли от варианта (arrow) – место то же, просто стрелка длиннее
export function plusPoints(L) {
  const all = L.gaps.map((g) => Object.assign({}, g)), between = all.filter((g) => g.kind === 'between' || g.kind === 'merge'), out = [];
  for (const g of all) {
    if (g.kind === 'branch') {
      const twin = between.find((b) => b.from.length === 1 && b.from[0] === g.from[0] && (b.near === undefined && b.arrow ? b.kind === 'between' : Math.hypot(b.x - g.x, b.y - g.y) < 24));
      if (twin) { twin.after = g.from[0]; continue; }
    }
    out.push(g);
  }
  // «+ вариант» – справа от последней карточки варианта; в правке мышью место даёт сама раскладка (placed, L.adds)
  const right = new Map();
  for (const n of L.nodes) if (n.kind === 'option') { const k = 's:' + n.scene, r = right.get(k); if (!r || n.x + n.w > r.x) right.set(k, { x: n.x + n.w, y: n.y }); }
  for (const g of out) if (g.kind === 'option' && !g.placed && right.has(g.from[0])) { const r = right.get(g.from[0]); g.x = r.x + 74; g.y = r.y + 19; }
  return out.map((g) => ({ id: g.id, kind: g.kind, x: g.x, y: g.y, from: g.from, to: g.to ? (g.to.startsWith('s:') ? g.to.slice(2) : g.to) : null, after: g.after || (g.kind === 'branch' ? g.from[0] : null) }));
}

// Всё, что ловит мышь на дереве: «+» и точки на концах и в начале стрелок (в одном месте у одного начала – одна точка)
export function editPoints(L, story) {
  const arrows = dragArrows(L, story), plus = plusPoints(L).map((p) => Object.assign({ type: 'plus' }, p)), seen = new Set(), dots = [];
  for (const a of arrows) for (const [type, p] of [['end', a.b], ['start', a.a]]) {
    const k = Math.round(p.x) + ',' + Math.round(p.y) + ',' + a.src.from;
    if (seen.has(k)) continue;
    seen.add(k);
    dots.push({ type, x: p.x, y: p.y, arrow: a.id, src: a.src });
  }
  return { arrows, plus, dots, pts: [...plus, ...dots] };
}

// ---------- что под мышью ----------
// points: [{ x, y, ... }] в размерах дерева; (x, y) – мышь в размерах дерева; z – масштаб.
// Ближайшая точка не дальше r пикселей экрана (кружок 28 px при любом масштабе); равные – первая по списку
export function pickAt(points, x, y, z, r = 14) {
  let best = null, bd = Infinity;
  for (const p of points) {
    const d = Math.hypot((p.x - x) * z, (p.y - y) * z);
    if (d <= r && d < bd) { best = p; bd = d; }
  }
  return best;
}
// Сцена под мышью: карточка сцены, внутри которой (x, y)
export function sceneAt(L, x, y) {
  for (const n of L.nodes) if (n.id.startsWith('s:') && n.key && x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h) return n;
  return null;
}

// ---------- намерения ----------
// Начало стрелки для намерения: только то, что нужно ядру, без мест на экране
export const srcPart = (s) => ({ kind: s.kind, scene: s.scene, n: s.n || null, line: s.line == null ? null : s.line, to: s.to || null, broken: !!s.broken });
export function intent(type, fields) {
  if (!INTENTS.includes(type)) throw new Error('нет такого намерения: ' + type);
  return Object.assign({ type }, fields);
}
