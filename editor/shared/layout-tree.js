// Дерево серии сверху вниз (макет 01A, план 10, раздел 2): сцена сверху, у каждого варианта свой столбик, ниже столбики
// сходятся у сцены, где встречаются ветки. Стрелки входят в карточку только сверху; назад и в соседнюю ветку – сбоку.
// Сами места не хранятся: та же история, та же ширина и те же раскрытые варианты дают то же дерево; карточки, которые
// переставили или растянули руками, – opts.hand (shared/handplace.js). Тесно – открытым остаётся один
// вариант, остальные сложены в узкие карточки «номер, надпись, «2 сцены»» (Правила_экранов.md, раздел 1; макет 12B).
// Высота карточек – прикидка по таблице ширин букв (cardsize.js); окно рисует карточки, меряет и даёт настоящие (opts.sizes).
// Что на карточке – node.view (данные), рисует editor/cards.js.
// Чистый модуль. Имена (id) карточек, стрелок и мест для «+» – в ПРОЧТИ.md, раздел «Дерево».
import { w as our } from './words.js';
import { treeCards, human, plural } from './treecards.js';
import { textW, wrapTo } from './textwidth.js';
import { sceneSize, optionSize, foldSize, voteSize, noteSize, pillSize } from './cardsize.js';
export { FOLD_MIN, FOLD_SHOW } from './cardsize.js';
import { route } from './route.js';
import { exitsOf } from './mapmodel.js';
import { chapterFull, chapterRef } from './chapterwords.js';
import { applyHand, cardOf, isOut, movePath, anyHand } from './handplace.js';

export const TL = {
  PAD: 22, SCENE: 500, SCENE_NARROW: 460, MIN: 240, FOLD: 132, FOLD_GAP: 13, RAD: 11, PILL: 30,
  SPLIT: 54, OWN: 48, NEXT: 46, MERGE: 34, STEM: 32,
};
// «+ вариант» в правке мышью: ширина и высота (в размерах дерева при масштабе до 100 %), отступ от последнего варианта
export const ADD_W = 92, ADD_H = 30, ADD_GAP = 20;
const PREF = [370, 370, 370, 290, 250], LANE_GAP = [64, 64, 64, 30, 20];
const pref = (n) => PREF[Math.min(n, 4)], laneGap = (n) => LANE_GAP[Math.min(n, 4)];
const r1 = (x) => Math.round(x * 10) / 10;
const base = (fs, lh) => (lh - 1.33 * fs) / 2 + 1.079 * fs; // базовая линия строки высотой lh (Segoe UI)

// ---------- линии ----------
// ветка: плавно из (x1, y1) в (x2, y2)
const bez = (x1, y1, x2, y2) => { const k = (y2 - y1) * 0.62; return `C${x1},${r1(y1 + k)} ${x2},${r1(y2 - k)} ${x2},${y2}`; };
// ломаная со скруглёнными углами; точки на одной прямой пропускаются
function poly(pts, rad = TL.RAD) {
  const same = (a, b, c) => (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y);
  const p = [];
  for (const q of pts) {
    if (p.length && p[p.length - 1].x === q.x && p[p.length - 1].y === q.y) continue;
    if (p.length > 1 && same(p[p.length - 2], p[p.length - 1], q)) p.pop();
    p.push(q);
  }
  let d = `M${r1(p[0].x)},${r1(p[0].y)}`;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    if (!c) { d += ` L${r1(b.x)},${r1(b.y)}`; break; }
    const l1 = Math.abs(b.x - a.x) + Math.abs(b.y - a.y), l2 = Math.abs(c.x - b.x) + Math.abs(c.y - b.y), k = Math.min(rad, l1 / 2, l2 / 2);
    const q = (z, l) => `${r1(b.x + (z.x - b.x) * k / l)},${r1(b.y + (z.y - b.y) * k / l)}`;
    d += ` L${q(a, l1)} Q${r1(b.x)},${r1(b.y)} ${q(c, l2)}`;
  }
  return d;
}

// Какие варианты раскрыть, чтобы увидеть сцену: Map(сцена → [[сцена с выбором, номер варианта], …] сверху вниз)
export function pathsTo(model) {
  const out = new Map();
  const walk = (line, way) => {
    for (const s of line.steps) {
      if (!out.has(s.key)) out.set(s.key, way);
      if (s.pocket) for (const r of s.pocket.rows) if (r.sub) walk(r.sub, way.concat([[s.pocket.from, r.n]]));
    }
  };
  walk(model, []);
  for (const l of model.looseLines || []) walk(l, []);
  for (const l of model.afterVote ? model.afterVote.values() : []) walk(l, out.get(l.steps[0].key) || []);
  return out;
}

// ---------- дерево ----------
// model – buildEpisodeMap, story – история движка, avail – ширина места под дерево
// open – какой вариант раскрыт там, где столбики сложены: Map(сцена → номер варианта); не указан – первый
// → { width, height, axis, nodes, arrows, gaps, labels, byId, hidden – Map(сцена, которую не видно → id сложенного варианта) }
// opts.chat – высота карточки «Чат» над первой сценой (chatcard.js): в списке карточек её нет, место – L.chat { x, y, w, h, d }
// opts.places – нужны только места карточек: обходы стрелок не считаем (примеряем, куда встанет карточка)
// opts.addopt – правка мышью: справа от каждого выбора место под «+ вариант» (ADD), раскладка его учитывает (QA K6)
export function layoutTree(model, story, avail = 1200, open = new Map(), opts = {}) {
  const T = treeCards(model, story);
  const nodes = [], arrows = [], gaps = [], labels = [], far = [], hidden = new Map(), adds = [];
  const ADD = opts && opts.addopt ? ADD_W + ADD_GAP : 0;
  const FOLDED = (opts && opts.folded) || new Set(); // свёрнутые длинные сцены (R13)
  const SIZES = (opts && opts.sizes) || null;         // Map(id → { h, rows }) – настоящие размеры, померенные в окне
  const HAND = opts && anyHand(opts.hand) ? opts.hand : null; // переставленное руками
  // ширина карточки на её месте в дереве: своя, если растянули
  const autos = new Map(); // ширина без растягивания
  const hw = (id, w) => { if (w) autos.set(id, w); const c = cardOf(HAND, id); return !c ? w : isOut(c) ? c.sw || w : c.w; };
  const real = new Map(); // стоит отдельно: настоящая высота (место в дереве – c.s)
  // выбор с кнопками (не «если» без кнопок) – у него «+ вариант»
  const plainPocket = (p) => !p.rows.some((r) => { const o = T.options.get(`${p.from}:${r.n}`); return o && o.cond; });
  const has = (k) => Object.prototype.hasOwnProperty.call(story.scenes, k);
  const sid = (k) => 's:' + k;
  // голосование, которое рисуется у этого шага: сам шаг «голосование» или сцена, после которой такого шага нет
  const voteAt = (line, i) => {
    const s = line.steps[i];
    if (s.kind === 'vote') { const v = model.votes.get(s.key); return v ? T.votes.get(v.scene) : null; }
    const next = line.steps[i + 1];
    return next && next.kind === 'vote' ? null : T.votes.get(s.key) || null;
  };

  // совсем узко («Рядом» на небольшом экране): карточки вариантов уже, чтобы три кнопки помещались рядом
  const TIGHT = avail < 720, MIN = TIGHT ? 210 : TL.MIN, FOLD = TIGHT ? 104 : TL.FOLD, GAP = TIGHT ? 10 : TL.FOLD_GAP;

  // --- сколько ширины нужно линии: min – меньше нельзя, side – столбики рядом при узких карточках, nat – как в макете
  const memo = new Map();
  const sum = (l) => l.reduce((a, x) => a + x, 0);
  // «Конец серии» и «никуда не ведёт» под карточкой – в том же столбике
  const handW = (id) => (HAND ? Math.max(hw(id, 0), hw('end:' + id, 0), hw('broken:' + id, 0)) : 0);
  const wider = (q, id) => { const w = handW(id); return w > q.min ? { min: w, side: Math.max(q.side, w), nat: Math.max(q.nat, w), own: true } : q; };
  const rowId = (p, r) => `${T.options.get(`${p.from}:${r.n}`).cond ? 'c' : 'o'}:${p.from}:${r.n}`;
  const cramped = (q) => Math.max(...q.map((l) => l.min)) + (q.length - 1) * (FOLD + GAP); // один открыт, остальные сложены
  function need(line) {
    if (!line || !line.steps.length) return { min: MIN, side: MIN, nat: 0 };
    if (memo.has(line)) return memo.get(line);
    const z = { min: MIN, side: MIN, nat: 0 };
    line.steps.forEach((s, i) => {
      if (HAND) { const w = handW(sid(s.key)); z.min = Math.max(z.min, w); z.side = Math.max(z.side, w); z.nat = Math.max(z.nat, w); }
      // правка мышью: кнопки сцены после голосования рисуются в той же полосе – их ширина (с «+ вариант») тоже нужна
      const after = ADD && s.kind === 'vote' && model.afterVote && model.afterVote.get(s.key);
      if (after) { const q2 = need(after); z.min = Math.max(z.min, q2.min); z.side = Math.max(z.side, q2.side); z.nat = Math.max(z.nat, q2.nat); }
      const v = voteAt(line, i), q = s.pocket ? s.pocket.rows.map((r) => wider(need(r.sub), HAND && rowId(s.pocket, r))) : v ? v.options.map((o) => wider(need(null), `v:${v.scene}:${o.n}`)) : [], n = q.length;
      if (!n) return;
      // «+ вариант» не прибавляется к min: тесно – он встаёт под сценой (under), и ветки выше не складываются из-за него;
      // но под сценой ему нужно место справа от стрелки
      const add = s.pocket && ADD && plainPocket(s.pocket) ? ADD : 0;
      z.min = Math.max(z.min, Math.min(q.some((l) => l.own) ? Infinity : cramped(q), sum(q.map((l) => l.min)) + 20 * (n - 1)), add ? 2 * (ADD_W + 24) : 0);
      z.side = Math.max(z.side, sum(q.map((l) => l.side)) + 20 * (n - 1) + add);
      z.nat = Math.max(z.nat, sum(q.map((l) => Math.max(pref(n), l.nat))) + laneGap(n) * (n - 1) + add);
    });
    memo.set(line, z);
    return z;
  }

  // Столбики: { w – ширина, at – середина, fold – сложен }. Рядом не помещаются – открыт один (open), остальные сложены
  function lanes(subs, W, key, ids) {
    const n = subs.length, q = subs.map((l, i) => wider(need(l), ids[i])), min = sum(q.map((l) => l.min)), nat = q.map((l) => Math.max(pref(n), l.nat));
    let w = q.map((l) => l.min), gap = GAP, on = -1;
    if (n > 1 && min + 20 * (n - 1) > W) {
      on = Math.min(n, Math.max(1, open.get(key) || 1)) - 1;
      const room = Math.max(q[on].min, W - (n - 1) * (FOLD + gap));
      w = q.map((l, i) => (i === on ? Math.floor(Math.min(room, Math.max(pref(2), l.nat))) : FOLD));
    } else {
      gap = n > 1 ? Math.floor(Math.min(laneGap(n), Math.max(20, (W - sum(nat)) / (n - 1)))) : 0;
      let rest = W - gap * (n - 1) - min;
      q.forEach((l, i) => { const up = l.side - w[i]; if (up > 0 && up <= rest) { w[i] += up; rest -= up; } });
      const want = nat.map((x, i) => Math.max(0, x - w[i])), all = sum(want);
      if (all > 0) want.forEach((x, i) => { w[i] = Math.floor(w[i] + (all <= rest ? x : rest * x / all)); });
    }
    let x = -(sum(w) + gap * (n - 1)) / 2;
    return w.map((v, i) => { const at = Math.round(x + v / 2); x += v + gap; return { w: v, at, fold: on >= 0 && i !== on }; });
  }

  // Что внутри сложенного варианта: сцены, куда ведут стрелки назад, дойдёт ли ветка до места, где все сходятся
  const joins = (r) => (r.sub && r.sub.steps.length ? lineJoins(r.sub) : !(r.end || r.broken || r.noTarget || r.link));
  // «fork» – выбор внутри ветки, его варианты сходятся там же, где варианты выше
  const lineJoins = (l) => (l.end.kind === 'merge' || l.end.kind === 'fork') && l.steps.every((s) => !s.pocket || s.pocket.rows.some(joins));
  function inside(r, into) {
    if (r.link) into.links.add(r.link);
    if (r.sub) insideLine(r.sub, into, false);
    return into;
  }
  // skip – первая сцена уже посчитана (сцена после голосования)
  function insideLine(l, into, skip) {
    if (l.end.kind === 'link') into.links.add(l.end.to);
    l.steps.forEach((s, i) => {
      if (!(skip && !i)) into.keys.push(s.key);
      if (s.pocket) for (const x of s.pocket.rows) inside(x, into);
      const after = s.kind === 'vote' && model.afterVote && model.afterVote.get(s.key);
      if (after) insideLine(after, into, true);
    });
  }

  // --- карточки и стрелки
  // out – точка внизу карточки, откуда тянут стрелку; in – точка сверху, куда стрелка входит
  function add(id, kind, cx, y, w, box, more) {
    const n = Object.assign({ id, kind, x: Math.round(cx - w / 2), y: Math.round(y), w, h: 0, cx }, box, more);
    measured(n);
    n.in = { x: cx, y: n.y };
    nodes.push(n);
    return n;
  }
  // померенная в окне высота карточки и места её строк
  function measured(n) {
    const z = SIZES && SIZES.get(n.id);
    if (z) { n.h = z.h; if (z.rows) n.rows = z.rows; }
    const c = cardOf(HAND, n.id);
    if (isOut(c)) { real.set(n, { h: n.h }); n.h = c.s; }
    n.out = { x: n.cx, y: n.y + n.h };
  }
  const pt = (p) => ({ x: r1(p.x), y: r1(p.y) });
  const arrow = (from, to, d, a, b, more) => arrows.push(Object.assign({ id: `a:${from}>${to}`, from, to, d, a: pt(a), b: pt(b), kind: 'branch', head: true }, more));
  // общий кусок нескольких веток (после того как они сошлись); своей стрелки у него нет
  const shared = (t, to, d, end, more) => arrows.push(Object.assign({ id: `j:${t.ids.join('+')}>${to}`, from: t.ids, to, d, a: pt(t), b: pt(end), kind: 'branch', head: false, shared: true }, more));

  // «Хвосты» – ветки, которые ждут следующую сцену: { ids, x, y, joined, lane }. Подвести их к верху карточки to
  function lead(t, to, y) {
    const d = `M${t.x},${t.y} V${y - 1}`, end = { x: t.x, y };
    if (t.joined) shared(t, to, d, end, { kind: 'next', head: true });
    else arrow(t.ids[0], to, d, t, end, { kind: t.split ? 'split' : t.lane ? 'branch' : 'next' });
  }
  // Столбики сошлись: все хвосты – в одну точку под ними; → один общий хвост
  function join(tails, bottom, cx, to) {
    const my = bottom + TL.MERGE;
    for (const t of tails) {
      const d = `M${t.x},${t.y} V${bottom} ${bez(t.x, bottom, cx, my)}`, end = { x: (t.x + cx) / 2, y: (bottom + my) / 2 };
      if (t.joined) shared(t, to, d, end); else arrow(t.ids[0], to, d, t, end, { head: false, merged: true, kind: t.split ? 'split' : 'branch' });
    }
    return { ids: tails.flatMap((t) => t.ids), x: cx, y: my, joined: true };
  }
  // Карточка под веткой: конец серии или стрелка в никуда; → низ
  function stop(from, cx, y, w0, kind, title, words, split, open) {
    const w = hw(`${kind}:${from}`, w0), plus = ADD && kind === 'end' && from.startsWith('s:'); // правка мышью: «+» – перед самым концом тоже
    const n = add(`${kind}:${from}`, kind, cx, y + (plus ? TL.NEXT : TL.OWN), w, noteSize(words, w), { owner: from, view: Object.assign({ t: 'note', end: kind === 'end', title, words }, open ? { open } : {}) });
    arrow(from, n.id, `M${cx},${y} V${n.y - 1}`, { x: cx, y }, { x: cx, y: n.y }, { kind: kind === 'broken' ? 'broken' : split ? 'split' : 'branch' });
    if (plus) gaps.push({ id: `g:${from}>end`, kind: 'between', from: [from], to: null, x: cx, y: r1((y + n.y) / 2 - 5) });
    return n.y + n.h;
  }
  const brokenBox = (from, cx, y, w, to) => stop(from, cx, y, w, 'broken', 'Стрелка никуда не ведёт', to ? `Главы «${human(to)}» нет.` : 'Не написано, какая глава дальше.');
  // Ветка уходит назад или в соседнюю ветку: слова и стрелка в обход карточек; → низ
  // t – ветки, которые сошлись под выбором и идут в эту плашку (тогда from – сцена с выбором)
  function refPill(from, cx, y, w, to, split, t) {
    const at = nodes.find((n) => n.id === sid(to));
    const b = pillSize(`${at && at.y < y ? 'Назад к' : 'Дальше –'} «${chapterFull(story, to)}»`, w);
    const n = add(`ref:${from}${t ? '+' : ''}`, 'ref', cx, y + (t ? TL.STEM : TL.OWN), b.w, { h: b.h }, { owner: from, to, view: { t: 'pill', text: b.text } });
    if (t) lead(t, n.id, n.y);
    else arrow(from, sid(to), `M${cx},${y} V${n.y - 1}`, { x: cx, y }, { x: cx, y: n.y }, { kind: split ? 'split' : 'branch', tid: n.id });
    far.push({ from, via: n.id, to: sid(to), start: { x: cx, y: n.y + n.h } });
    return n.y + n.h;
  }

  // «если … -> сцена» перед кнопками: такие стрелки идут сбоку
  // bad – наоборот, такие стрелки в сцены, которых нет
  function condBeforeChoice(key, bad) {
    const items = story.scenes[key].items, i = items.findIndex((n) => n.t === 'choice');
    return i < 0 ? [] : [...new Set(items.slice(0, i).filter((n) => n.t === 'jump' && n.cond && has(n.target) !== !!bad).map((n) => n.target))];
  }
  const condNowhere = []; // «если … -> сцена, которой нет» у сцены с кнопками: карточка «никуда не ведёт» – внизу, со стрелкой

  // Линия сцен сверху вниз от y; tail – ветка, которая ведёт в первую сцену (или null); cardW – ширина карточек
  // → { y – низ, tail – ветка, которую вести дальше, или null }
  // first – карточка первой сцены уже стоит (сцена после голосования: её кнопки рисуются под голосованием)
  // → { y – низ, tail – ветка, которую вести дальше, или null; tails – ветки выбора внутри ветки, которые сходятся выше }
  function placeLine(line, cx, y, W, depth, cardW, tail, first) {
    for (let i = 0; i < line.steps.length; i++) {
      const s = line.steps[i], id = sid(s.key), isVote = s.kind === 'vote', vote = first && !i ? (model.voteAfter && model.voteAfter.has(s.key) ? T.votes.get(s.key) : null) : voteAt(line, i);
      const w = hw(id, Math.min(W, cardW)), sc = T.scenes.get(s.key);
      const gap = !tail ? 0 : tail.joined ? TL.STEM : isVote ? TL.MERGE : tail.lane ? TL.OWN : TL.NEXT;
      const card = first && !i ? first : add(id, isVote ? 'vote' : depth ? 'chain' : 'spine', cx, y + gap, w, isVote ? voteSize(vote, w, sc) : sceneSize(sc, w, depth > 0, FOLDED.has(s.key)), { key: s.key, tip: isVote ? '' : sc.tip, view: isVote ? { t: 'vote', v: vote, sc } : { t: 'scene', sc, folded: FOLDED.has(s.key) } });
      if (tail) {
        lead(tail, id, card.y);
        gaps.push({ id: `g:>${id}`, kind: tail.joined ? 'merge' : 'between', from: tail.ids, to: id, x: cx, y: r1(tail.joined ? tail.y + 4 : (tail.y + card.y) / 2 - 5) });
      }
      if (!(first && !i)) y = card.y + card.h;
      if (!isVote) condBeforeChoice(s.key).forEach((t, k) => far.push({ from: id, to: sid(t), cond: true, start: { x: Math.round(cx + Math.min(60, w / 4) + k * 14), y } }));
      if (!isVote) condBeforeChoice(s.key, true).forEach((t, k) => condNowhere.push({ from: id, to: t, start: { x: Math.round(cx - Math.min(60, w / 4) - k * 14), y } }));
      if (vote) {
        // у сцены после голосования свои кнопки – под голосованием, их сыграют в следующей серии
        const after = isVote && model.afterVote && model.afterVote.get(s.key);
        y = placeVote(vote, card, isVote, cx, y, W, !!after);
        if (after) y = placeLine(after, cx, y + 10, W, depth, cardW, null, card).y;
        return { y, tail: null };
      }
      tail = { ids: [id], x: cx, y, lane: depth > 0 };
      if (!s.pocket) continue;
      const nextStep = line.steps[i + 1], next = nextStep ? nextStep.key : line.end.kind === 'merge' ? line.end.to : null;
      const r = placeChoice(s.pocket, card, cx, y, W, depth);
      y = r.y;
      if (next !== null && r.tails.length) { tail = join(r.tails, y, cx, sid(next)); y = tail.y; continue; }
      // дальше по линии есть сцена, а веток к ней нет: всё равно своей карточкой (стрелки к ней – сверка в конце)
      if (nextStep) { tail = null; y += TL.NEXT; continue; }
      if (line.end.kind === 'fork') return { y, tail: null, tails: r.tails };
      if (line.end.kind === 'link' && r.tails.length) { const t = join(r.tails, y, cx, `ref:${card.id}+`); return { y: refPill(card.id, cx, t.y, W, line.end.to, false, t), tail: null }; }
      return { y, tail: null };
    }
    const last = line.steps[line.steps.length - 1], k = line.end.kind;
    if (k === 'merge') return { y, tail };
    if (!last || last.pocket) return { y, tail: null };
    const from = sid(last.key);
    if (k === 'link') y = refPill(from, cx, y, W, line.end.to);
    else if (k === 'broken') y = brokenBox(from, cx, y, Math.min(W, cardW), line.end.to);
    else if (k === 'end' || k === 'none') {
      const e = T.ends.get(last.key) || { title: our('Конец серии'), text: '' };
      y = stop(from, cx, y, Math.min(W, cardW), 'end', e.title + (depth && !e.open ? ' на этой ветке' : ''), e.text, false, e.open);
    }
    return { y, tail: null };
  }

  // Выбор: варианты столбиками; → { y – низ самого длинного, tails – ветки, которые идут дальше }
  function placeChoice(p, card, cx, y, W, depth) {
    const split = p.rows.some((r) => T.options.get(`${p.from}:${r.n}`).cond), subs = p.rows.map((r) => r.sub);
    // место под «+ вариант» справа: столбики уже на ADD и сдвинуты влево на половину. Если из-за этого сложится
    // больше вариантов или столбики не влезут в оставшееся – «+ вариант» под сценой у развилки (under), столбики как без него
    // повтор голосования (кнопки «так решили зрители») не меняется – «+ вариант» там не предлагаем
    const replay = p.rows.some((r) => { const o = T.options.get(`${p.from}:${r.n}`); return o && o.vote; });
    const ids = p.rows.map((r) => rowId(p, r)), folds = (l) => l.filter((q) => q.fold).length, wide = ADD && !split && !replay ? lanes(subs, W, p.from, ids) : null, narrow = wide ? lanes(subs, W - ADD, p.from, ids) : null;
    const span = (l) => Math.max(...l.map((q) => q.at + q.w / 2)) - Math.min(...l.map((q) => q.at - q.w / 2));
    const under = !!wide && (folds(narrow) > folds(wide) || span(narrow) > W - ADD + 1), room = wide && !under ? ADD : 0;
    const n = p.rows.length, sp = wide ? (under ? wide : narrow) : lanes(subs, W, p.from, ids), tails = [];
    // кнопки – ровно под главой (вид по макету, S23); влево – только если «+ вариант» иначе не помещается
    const wOf = (r, i) => Math.min(r.sub && r.sub.steps.some((s) => s.pocket) ? TL.SCENE : pref(n < 3 || sp.some((q) => q.fold) ? 2 : n), sp[i].w), last = sp[n - 1];
    const cx0 = cx - Math.min(room / 2, Math.max(0, last.at + (last.fold ? last.w : wOf(p.rows[n - 1], n - 1)) / 2 + room - W / 2)), stem = under ? ADD_H + 10 : 0;
    let from = card.id;
    if (split) { // «если …» без кнопок: сначала пояснение
      const b = pillSize('Кнопок нет, история решает сама', W - 26);
      const q = add(`split:${p.from}`, 'split', cx, y + 22, b.w + 40, { h: 32 }, { scene: p.from, view: { t: 'split', text: 'Кнопок нет, история решает сама' } });
      arrow(from, q.id, `M${cx},${y} V${q.y}`, { x: cx, y }, { x: cx, y: q.y }, { kind: 'split', head: false });
      from = q.id;
      y = q.y + q.h;
    }
    const top = y + (split ? 38 : TL.SPLIT) + stem;
    let node = null, low = y;
    // стрелки вариантов выходят из своих точек, а не из одной; рядом стрелки «если …» – точки теснее
    const half = condBeforeChoice(p.from).length || condBeforeChoice(p.from, true).length ? 34 : Math.max(0, (split ? 120 : card.w) / 2 - 40), step = stem || n < 2 ? 0 : Math.min(34, half / ((n - 1) / 2));
    p.rows.forEach((r, i) => {
      const x0 = r1(cx + (i - (n - 1) / 2) * step);
      const { w, fold } = sp[i], x = cx0 + sp[i].at, o = T.options.get(`${p.from}:${r.n}`), id = `${o.cond ? 'c' : 'o'}:${p.from}:${r.n}`;
      const tip = [o.label, o.say ? `${o.say.who}: ${o.say.text}` : '', ...o.effects.map((e) => e.text), o.tip].filter(Boolean).join('\n');
      const more = { scene: p.from, n: r.n, line: o.line, tip }, kind = o.cond ? 'cond' : 'option', branch = (l) => ({ ids: l, x, y: node.y + node.h, lane: true, split: o.cond });
      if (fold) {
        const z = inside(r, { keys: [], links: new Set() }), k = z.keys.length;
        const inn = k ? plural(k, 'глава', 'главы', 'глав') : r.broken || r.noTarget ? 'никуда не ведёт' : r.end ? our('конец серии') : '';
        node = add(id, kind, x, top, w, foldSize(o, w, inn), Object.assign(more, { folded: true, hides: z.keys, view: { t: 'fold', o, note: inn, bad: !!(r.broken || r.noTarget) } }));
        for (const q of z.keys) hidden.set(q, id);
        for (const to of z.links) if (!z.keys.includes(to)) far.push({ from: id, to: sid(to), start: { x, y: node.y + node.h } });
        if (joins(r)) tails.push(branch([id]));
      } else {
        const auto = wOf(r, i);
        node = add(id, kind, x, top, hw(id, auto), null, Object.assign(more, { auto }));
        Object.assign(node, optionSize(o, node.w), { view: { t: 'option', o } });
        measured(node);
      }
      arrow(from, id, `M${x0},${y} ${stem ? `V${y + stem} ` : ''}${bez(x0, y + stem, x, top - 1)}`, { x: x0, y }, { x, y: top }, { split: true, kind: split ? 'split' : 'branch' });
      let b = node.y + node.h;
      if (!fold) {
        gaps.push({ id: `g:${id}`, kind: 'branch', from: [id], to: null, x, y: b + 19 });
        if (r.sub && r.sub.steps.length) {
          const z = placeLine(r.sub, x, b, w, depth + 1, node.auto, branch([id]));
          if (z.tail) tails.push(z.tail);
          if (z.tails) tails.push(...z.tails);
          b = z.y;
        } else if (r.end) b = stop(id, x, b, node.w, 'end', our('Конец серии на этой ветке'), '', split);
        else if (r.broken || r.noTarget) b = brokenBox(id, x, b, node.w, r.target);
        else if (r.link) b = refPill(id, x, b, w, r.link, split);
        else tails.push(branch([id]));
      } else if (r.broken || r.noTarget) b = brokenBox(id, x, b, w, r.target); // стрелка в никуда видна и у сложенного варианта
      low = Math.max(low, b);
    });
    if (!split && (room || under)) {
      let bx = node.x + node.w + ADD_GAP, by = top + 4;
      if (under) {
        // под сценой, справа от прямого куска стрелки; стрелки «если …» начинаются у низа сцены – правее (или левее) них
        const cw = Math.min(W, card.w), r = condBeforeChoice(p.from).length, l = condBeforeChoice(p.from, true).length;
        by = y + 5;
        bx = r ? Math.round(cx + Math.min(60, cw / 4) + (r - 1) * 14 + 16) : cx + 16;
        if (bx + ADD_W > cx + W / 2) bx = (l ? Math.round(cx - Math.min(60, cw / 4) - (l - 1) * 14 - 16) : cx - 16) - ADD_W;
      }
      adds.push({ id: `g:${from}+`, x: bx, y: by, w: ADD_W, h: ADD_H, under });
      gaps.push({ id: `g:${from}+`, kind: 'option', from: [from], to: null, x: bx + ADD_W / 2, y: by + ADD_H / 2, placed: true });
    } else if (!split && !replay) gaps.push({ id: `g:${from}+`, kind: 'option', from: [from], to: null, x: node.x + node.w + 74, y: top + 19 });
    return { y: low, tails };
  }

  // Голосование: вопрос и варианты, дальше – следующая серия; → низ
  // more – у сцены после голосования есть свои кнопки (рисуются ниже)
  function placeVote(v, card, isStep, cx, y, W, more) {
    let from = card.id;
    if (!isStep) { // после голосования нет одной общей сцены: вопрос – своей карточкой
      const qw = hw(`v:${v.scene}`, card.w), q = add(`v:${v.scene}`, 'voteask', cx, y + TL.MERGE, qw, voteSize(v, qw), { scene: v.scene, view: { t: 'vote', v, sc: null } });
      arrow(from, q.id, `M${cx},${y} V${q.y - 1}`, { x: cx, y }, { x: cx, y: q.y }, { kind: 'next' });
      from = q.id;
      y = q.y + q.h;
    }
    const n = v.options.length, sp = lanes(v.options.map(() => null), W, 'v:' + v.scene, v.options.map((o) => `v:${v.scene}:${o.n}`)), top = y + TL.SPLIT;
    let low = y;
    const ends = v.options.map((o, i) => {
      const { fold } = sp[i], w = fold ? sp[i].w : hw(`v:${v.scene}:${o.n}`, Math.min(pref(sp.some((q) => q.fold) ? 2 : n), sp[i].w)), x = cx + sp[i].at;
      const node = add(`v:${v.scene}:${o.n}`, 'voteopt', x, top, w, fold ? foldSize(o, w) : optionSize(o, w), { view: { t: fold ? 'fold' : 'option', o, note: '' }, scene: card.key, vote: v.scene, n: o.n, line: o.line, folded: fold, tip: [o.label, o.desc].filter(Boolean).join('\n') });
      arrow(from, node.id, `M${cx},${y} ${bez(cx, y, x, top - 1)}`, { x: cx, y }, { x, y: top }, { kind: 'vote', split: true });
      let b = node.y + node.h;
      if (!isStep) b = o.target && has(o.target) ? refPill(node.id, x, b, w, o.target) : brokenBox(node.id, x, b, w, o.target); // и у сложенного
      low = Math.max(low, b);
      return { node, x, b };
    });
    if (!isStep) return low;
    for (const z of ends) arrow(z.node.id, 'next', `M${z.x},${z.b} V${low + 26}`, { x: z.x, y: z.b }, { x: z.x, y: low + 26 }, { kind: 'after', head: false });
    const words = wrapTo(more ? `После голосования – начнётся следующая серия, с главы ${chapterRef(story, card.key)}` : 'Отсюда пойдёт следующая серия – по выбору большинства', W, 14, 3);
    words.forEach((t, i) => labels.push({ x: cx, y: r1(low + 30 + i * 19.6 + base(14, 19.6)), text: t, mid: true, w: textW(t, 14), of: ends[0].node.id }));
    return low + 30 + words.length * 19.6;
  }

  // --- всё вместе
  const main = { steps: model.steps, end: model.end || { kind: 'none', to: null } };
  const isLink = (l) => (l && l.end.kind === 'link' ? 1 : 0);
  const links = model.pockets.concat(model.loosePockets || []).reduce((a, p) => a + p.rows.reduce((b, r) => b + (r.link ? 1 : isLink(r.sub)), 0), 0)
    + (model.looseLines || []).reduce((a, l) => a + isLink(l), isLink(main));
  const gut = links ? 26 + Math.min(links, 5) * 9 : 0;
  const W = Math.max(need(main).min, Math.floor(avail) - 2 * TL.PAD - 2 * gut);
  // совсем мало места (открыт тест) – карточки сцен уже, чтобы целиком помещались на экране
  const sceneW = Math.min(avail < 800 ? TL.SCENE_NARROW : TL.SCENE, W, Math.max(TL.MIN, Math.floor(avail) - 2 * TL.PAD));
  let bottom = TL.PAD;
  if (main.steps.length) bottom = placeLine(main, 0, bottom, W, 0, sceneW, null).y;

  // «Отдельно»: сцены, до которых история не доходит, – своими маленькими деревьями в ряд
  const loose = model.looseLines || [];
  if (loose.length) {
    const half = Math.min(W, 804) / 2;
    let y = bottom + 64;
    for (const t of wrapTo('Отдельно – до этих глав история не доходит', 2 * half, 14, 3, { font: 's' })) { labels.push({ x: Math.round(-half), y: r1(y + base(14, 19.6)), text: t, w: textW(t, 14, 's') }); y += 19.6; }
    y += 14;
    let x = -half, low = y;
    for (const line of loose) {
      const q = need(line), w = Math.max(q.min, Math.min(W, Math.max(q.nat, 290)));
      if (x > -half && x + w > half + 1) { x = -half; y = low + 40; }
      const from = nodes.length, r = placeLine(line, Math.round(x + w / 2), y, w, 1, Math.min(w, 290), null);
      for (const n of nodes.slice(from)) if (n.kind === 'chain') n.kind = 'loose';
      low = Math.max(low, r.y);
      x += w + 30;
    }
    bottom = low;
  }

  // --- сверка с текстом серии: каждая сцена – карточка или внутри сложенного варианта, каждый переход – стрелка, плашка
  // «Дальше / Назад к …» или «Стрелка никуда не ведёт». Чего дерево не нарисовало – дорисовать внизу, а не потерять молча
  let at = new Map(nodes.map((n) => [n.id, n]));
  const lost = story.sceneOrder.concat(Object.keys(story.scenes)).filter((k, i, a) => has(k) && a.indexOf(k) === i && !at.has(sid(k)) && !hidden.has(k));
  const extra = [];
  let sx = 0, sy = 0, slow = 0;
  const sh = Math.min(W, 804) / 2;
  // место внизу под карточки сверки: заголовок раздела один раз, карточки в ряд
  const spot = (w) => {
    if (!extra.length) {
      sy = bottom + 64;
      for (const t of wrapTo(lost.length ? 'Не поместились в дерево – показаны здесь' : 'Стрелки, которые никуда не ведут', 2 * sh, 14, 3, { font: 's' })) { labels.push({ x: Math.round(-sh), y: r1(sy + base(14, 19.6)), text: t, w: textW(t, 14, 's') }); sy += 19.6; }
      sy += 14; sx = -sh; slow = sy;
    }
    if (sx > -sh && sx + w > sh + 1) { sx = -sh; sy = slow + 30; }
    const p = { x: Math.round(sx + w / 2), y: sy };
    sx += w + 30;
    return p;
  };
  const keep = (n) => { extra.push(n); slow = Math.max(slow, n.y + n.h); bottom = Math.max(bottom, slow); return n; };
  const nowhere = (from, t, start) => {
    const w = Math.min(W, 290), p = spot(w), words = t ? `Главы «${human(t)}» нет.` : 'Не написано, какая глава дальше.';
    const b = keep(add(`broken:${from}~${++nb}`, 'broken', p.x, p.y + TL.OWN, w, noteSize(words, w), { owner: from, view: { t: 'note', end: false, title: 'Стрелка никуда не ведёт', words } }));
    far.push({ from, to: b.id, start });
    return b;
  };
  let nb = 0;
  for (const c of condNowhere) nowhere(c.from, c.to, c.start);
  for (const k of lost) {
    const w = Math.min(W, 290), p = spot(w);
    keep(add(sid(k), 'loose', p.x, p.y, w, sceneSize(T.scenes.get(k), w, true, FOLDED.has(k)), { key: k, tip: T.scenes.get(k).tip, view: { t: 'scene', sc: T.scenes.get(k), folded: FOLDED.has(k) } }));
  }
  at = new Map(nodes.map((n) => [n.id, n]));
  const redirect = (to) => (at.has(to) ? to : hidden.get(to.slice(2)) || to);
  for (const f of far) f.to = redirect(f.to);
  const ownerOf = (id) => {
    let n = at.get(id);
    while (n && n.owner) n = at.get(n.owner);
    return !n ? null : n.id.startsWith('s:') ? n.key : n.id.startsWith('v:') ? n.id.split(':')[1] : n.scene || null;
  };
  // куда стрелки приводят на холсте: от карточки и от всех карточек сцены вместе – каждая цель один раз, стрелок бывают тысячи
  const fromCard = new Map(), fromScene = new Map();
  const goal = (m, k) => { if (!m.has(k)) m.set(k, { ids: new Set(), keys: new Set(), broken: false }); return m.get(k); };
  const link = (f, to) => {
    for (const g of [goal(fromCard, f), goal(fromScene, ownerOf(f))]) {
      if (g.ids.has(to)) continue;
      g.ids.add(to);
      const n = at.get(to);
      if (!n) continue;
      if (n.kind === 'ref') g.keys.add(n.to);
      if (n.hides) for (const k of n.hides) g.keys.add(k);
      if (n.kind === 'broken') g.broken = true;
    }
  };
  for (const a of arrows) for (const f of Array.isArray(a.from) ? a.from : [a.from]) link(f, a.to);
  for (const f of far) link(f.from, f.to);
  // сложенный вариант сам прячет сцену, куда ведёт, – переход виден
  for (const n of nodes) if (n.hides) for (const g of [goal(fromCard, n.id), goal(fromScene, ownerOf(n.id))]) for (const k of n.hides) g.keys.add(k);
  const shownFrom = (g, t) => !!g && (g.ids.has(sid(t)) || g.keys.has(t) || (g.broken && !has(t)));
  const many = new Set(model.pockets.concat(model.loosePockets || []).filter((p) => p.over).map((p) => p.from)); // строк «если …» тысячи – карточки не у всех
  const mended = lost.map((k) => 'глава ' + k);
  for (const k of Object.keys(story.scenes)) {
    if (!at.has(sid(k))) continue;
    const ex = exitsOf(story, k), need2 = [];
    if (!many.has(k)) for (const c of ex.cond) need2.push([null, c.target]);
    if (ex.kind === 'choice') ex.choice.options.forEach((o, i) => need2.push([at.has(`o:${k}:${i + 1}`) ? `o:${k}:${i + 1}` : null, o.target]));
    else for (const t of new Set(ex.targets)) need2.push([null, t]);
    for (const [src, t] of need2) {
      if (shownFrom(src ? fromCard.get(src) : fromScene.get(k), t)) continue;
      const from = src || sid(k), n = at.get(from), start = { x: Math.round(n.x + n.w - 18), y: n.y + n.h };
      mended.push(`${from} → ${t || ''}`);
      if (t && has(t)) { far.push({ from, to: redirect(sid(t)), start }); link(from, redirect(sid(t))); continue; }
      link(from, nowhere(from, t, start).id);
    }
  }
  // стрелка в плашку «Дальше / Назад к …», а её сцена сложена или не на месте: стрелка входит в плашку
  for (const a of arrows) {
    if (a.to === 'next' || at.has(a.to)) continue;
    const f = Array.isArray(a.from) ? a.from[0] : a.from, ref = nodes.find((n) => n.kind === 'ref' && n.owner === f && sid(n.to) === a.to);
    a.to = ref ? ref.id : redirect(a.to);
  }

  // стрелки назад и в соседнюю ветку – в обход карточек, по краю дерева; сцена сложена – стрелка входит в её вариант
  // переставленные руками – на свои места; стрелки и «+» – за ними
  const H = HAND ? applyHand({ nodes, arrows, gaps, labels, adds, far }, HAND, (n) => real.get(n) || { h: n.h }) : null, jobs = [];
  if (H) {
    arrows.splice(0, arrows.length, ...H.arrows);
    gaps.splice(0, gaps.length, ...H.gaps);
    for (const a of H.jobs) jobs.push({ from: a.from, to: a.tid || a.to, start: a.a, arrow: a });
  }
  // карточка «Чат» – над первой сценой, где бы та ни стояла; занято – ещё выше
  let chat = null;
  if (opts && opts.chat) {
    const n = nodes.find((q) => q.id === sid(main.steps.length ? main.steps[0].key : story.sceneOrder[0])), w = n ? Math.max(n.w, TL.MIN) : sceneW, cx = n ? n.cx : 0, top0 = n ? n.y : TL.PAD, G = 12;
    let y = top0 - TL.NEXT - opts.chat;
    for (let i = 0; i < 60; i++) { const q = nodes.concat(adds).find((b) => b !== n && b.x < cx + w / 2 + G && cx - w / 2 < b.x + b.w + G && b.y < y + opts.chat + G && y < b.y + b.h + G); if (!q) break; y = q.y - opts.chat - G; }
    chat = { id: 'chat', x: Math.round(cx - w / 2), y: r1(y), w, h: opts.chat, cx, to: n ? n.id : '', y2: r1(top0 - 1) };
  }
  let rough = 0;
  if (!(opts && opts.places)) for (const z of route(adds.length || chat ? nodes.concat(adds, chat || []) : nodes, far.concat(jobs))) {
    if (z.rough) rough++;
    if (z.job.arrow) { // обычная стрелка, но в обход карточек
      const a = z.job.arrow, g = gaps.find((q) => q.arrow === a.id), k = Math.max(1, z.pts.length >> 1), p = z.pts[k - 1], q = z.pts[k];
      Object.assign(a, { d: poly(z.pts), pts: z.pts, b: pt(z.end) });
      if (g) { g.x = r1((p.x + q.x) / 2); g.y = r1((p.y + q.y) / 2); }
      continue;
    }
    arrows.push({ id: `f:${z.from}>${z.to}`, from: z.from, to: z.to, d: poly(z.pts), pts: z.pts, a: pt(z.pts[0]), b: pt(z.end), kind: 'far', back: z.back, head: true });
  }

  // сдвиг: всё в пределах холста, линия серии – посередине, если помещается
  let lo = 0, hi = 0, low = bottom, up = TL.PAD;
  const seen = (a, b) => { lo = Math.min(lo, a); hi = Math.max(hi, b); };
  for (const n of nodes) { seen(n.x, n.x + n.w); low = Math.max(low, n.y + n.h); up = Math.min(up, n.y); }
  for (const b of adds) seen(b.x, b.x + b.w);
  if (chat) { seen(chat.x, chat.x + chat.w); up = Math.min(up, chat.y); }
  for (const l of labels) seen(l.mid ? l.x - l.w / 2 : l.x, l.mid ? l.x + l.w / 2 : l.x + l.w);
  for (const a of arrows) if (a.pts) for (const p of a.pts) { seen(p.x, p.x); low = Math.max(low, p.y); up = Math.min(up, p.y); }
  const half = Math.max(-lo, hi);
  if (2 * half + 2 * TL.PAD <= avail) { lo = -half; hi = half; }
  // карточку поставили выше первой – всё дерево на холсте ниже (oy)
  const dx = Math.ceil(TL.PAD - lo), oy = Math.ceil(TL.PAD - up), mv = (o) => { o.x = r1(o.x + dx); if (oy) o.y = r1(o.y + oy); };
  for (const n of nodes) { n.x += dx; n.cx += dx; if (oy) n.y = r1(n.y + oy); mv(n.in); mv(n.out); delete n.o; n.auto = autos.get(n.id) || n.w; }
  labels.forEach(mv);
  gaps.forEach(mv);
  adds.forEach(mv);
  if (chat) { mv(chat); chat.cx += dx; chat.y2 = r1(chat.y2 + oy); chat.d = `M${chat.cx},${r1(chat.y + chat.h)} V${chat.y2}`; }
  for (const a of arrows) { mv(a.a); mv(a.b); if (a.pts) a.pts = a.pts.map((p) => ({ x: r1(p.x + dx), y: r1(p.y + oy) })); a.d = movePath(a.d, dx, oy); }
  const out = { width: Math.ceil(hi - lo + 2 * TL.PAD), height: Math.ceil(low + oy + TL.PAD + 8), axis: dx, oy, avail, nodes, arrows, gaps, labels, byId: new Map(nodes.map((n) => [n.id, n])), hidden, mended, rough, adds };
  if (chat) out.chat = chat;
  return out;
}
