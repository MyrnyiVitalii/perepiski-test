// Дерево серии сверху вниз (макет 01A, план 10, раздел 2): сцена сверху, у каждого варианта свой столбик, ниже столбики
// сходятся у сцены, где встречаются ветки. Стрелки входят в карточку только сверху; назад и в соседнюю ветку – сбоку.
// Места не хранятся: та же история, та же ширина и те же раскрытые варианты дают то же дерево. Тесно – открытым остаётся один
// вариант, остальные сложены в узкие карточки «номер, надпись, «2 сцены»» (Правила_экранов.md, раздел 1; макет 12B).
// Высота карточек – по таблице ширин букв, страница не нужна.
// Чистый модуль. Имена (id) карточек, стрелок и мест для «+» – в ПРОЧТИ.md, раздел «Дерево».
import { bgFlow, bgDraw } from './bgflow.js';
import { treeCards, human, plural } from './treecards.js';
import { textW, cutTo, wrapTo } from './textwidth.js';
import { route } from './route.js';
import { exitsOf } from './mapmodel.js';

export const TL = {
  PAD: 22, SCENE: 500, SCENE_NARROW: 460, MIN: 240, FOLD: 132, FOLD_GAP: 13, RAD: 11, PILL: 30,
  SPLIT: 42, OWN: 28, NEXT: 46, MERGE: 34, STEM: 32,
};
// «+ вариант» в правке мышью: ширина и высота (в размерах дерева при масштабе до 100 %), отступ от последнего варианта
export const ADD_W = 92, ADD_H = 30, ADD_GAP = 20;
const PREF = [370, 370, 370, 290, 250], LANE_GAP = [64, 64, 64, 30, 20];
const pref = (n) => PREF[Math.min(n, 4)], laneGap = (n) => LANE_GAP[Math.min(n, 4)];
const r1 = (x) => Math.round(x * 10) / 10;

// Базовая линия строки высотой lh (Segoe UI: 1,079 вверх и 0,251 вниз)
const base = (fs, lh) => (lh - 1.33 * fs) / 2 + 1.079 * fs;

// ---------- карточки: высота и строки (отступы – как в макете 01A) ----------
// Строка: { k: 't', x, y, c: класс, parts: [{ t, c }] }; ещё бывают 'num' (номер кнопки), 'rule' (черта), 'cross' (гибель)
const text = (x, y, c, parts) => ({ k: 't', x: r1(x), y: r1(y), c, parts });

// Слова подряд с переносом: items – [{ text, c, icon }]; → { y, draw }
function flow(items, x, y, w, fs, lh, gap) {
  const draw = [];
  let cx = x;
  for (const it of items) {
    const ic = it.icon ? 17 : 0, t = cutTo(it.text, w - ic, fs, 's'), tw = textW(t, fs, 's') + ic;
    if (cx > x && cx + tw > x + w) { cx = x; y += lh; }
    if (ic) draw.push({ k: it.icon, x: r1(cx), y: r1(y + lh / 2) });
    draw.push(text(cx + ic, y + base(fs, lh), it.c, [{ t }]));
    cx += tw + gap;
  }
  return { y: items.length ? y + lh : y, draw };
}

// «Аня: текст» – имя цветом героя, текст с переносом; → { y, draw }
function speech(m, x, y, w, lines, lh = 19.6) {
  const who = m.who ? m.who + ': ' : '', ww = textW(who, 14, 's');
  const ls = wrapTo(m.text, w, 14, lines, { first: Math.max(20, w - ww) });
  const draw = ls.map((t, i) => text(x, y + i * lh + base(14, lh), m.who ? 't-say' : 't-say quiet', i || !who ? [{ t }] : [{ t: who, c: 'who ' + m.color }, { t }]));
  return { y: y + ls.length * lh, draw };
}

// Строка сцены (R13): «если …: » приглушённо, «Аня: » цветом героя, слова с переносом; → { y, draw }
const ROW_LINES = 12; // одна строка сцены на карточке – не длиннее (дальше «…»)
// не сообщения (звук, фон, время, страх) – тише и мельче: глаз читает переписку
// R13, дополнение: у фото и видео – картинка (высота известна заранее, файл не ждём), у фона – поменьше, у звука – ▶
export const THUMB = { photo: [120, 80], video: [120, 80], sticker: [80, 80], bg: [66, 44] }, PLAY_W = 20;
function rowSpeech(r, x0, y, w0) {
  const msg = !!r.who, fs = msg ? 14 : 13, lh = msg ? 19.6 : 18.2;
  const play = r.sound ? PLAY_W : 0, x = x0 + play, w = w0 - play;
  const draw = [];
  if (play) draw.push({ k: 'play', x: x0 + 8, y: r1(y + lh / 2), name: r.sound, row: r.item });
  const who = r.who ? r.who + ': ' : '', pw = textW(r.pre, 13, 's') + textW(who, fs, 's');
  const own = pw > w - 60; // длинное «если …» – на своей строке
  if (own) { for (const t of wrapTo(r.pre + who, w, 13, 3)) { draw.push(Object.assign(text(x, y + base(13, lh), 't-pre', [{ t }]), { row: r.item })); y += lh; } }
  const ls = wrapTo(r.text, w, fs, ROW_LINES, { first: own ? w : Math.max(20, w - pw) });
  const c = (msg ? 't-say' : 't-row') + (r.c ? ' ' + r.c : '');
  ls.forEach((t, i) => {
    const parts = i || own ? [{ t }] : [].concat(r.pre ? [{ t: r.pre, c: 't-pre' }] : [], who ? [{ t: who, c: 'who ' + r.color }] : [], [{ t }]);
    draw.push(Object.assign(text(x, y + i * lh + base(fs, lh), c, parts), { row: r.item }));
  });
  y += ls.length * lh;
  const th = r.thumb && THUMB[r.thumb.kind];
  if (th) { draw.push({ k: 'thumb', x, y: r1(y + 3), w: th[0], h: th[1], file: r.thumb.file, kind: r.thumb.kind, hidden: !!r.thumb.hidden, row: r.item }); y += th[1] + 6; }
  return { y, draw };
}
export const FOLD_MIN = 6, FOLD_SHOW = 3; // длинная сцена (больше FOLD_MIN строк) сворачивается до FOLD_SHOW первых

// Карточка сцены: название, сколько сообщений, все строки по порядку (R13). folded – свёрнута до первых строк.
// rows: [{ item, y, h }] – где на карточке строка пункта item (щелчок по словам – правка на месте)
function sceneBox(sc, w, small, folded) {
  const X = 15.4, W = w - 2 * X, draw = [], rows = [];
  const nfs = small ? 15 : 16, nlh = nfs * 1.4;
  let y = small ? 9.4 : 11.4;
  const mw = sc.meta ? textW(sc.meta, 13) : 0, fits = mw + 100 < W;
  const name = cutTo(sc.name, W - 48 - (fits ? mw + 10 : 0), nfs, 'b');
  draw.push(text(X, y + base(nfs, nlh), 't-name', [{ t: name }]));
  if (sc.meta && fits) draw.push(text(w - X, y + base(nfs, nlh), 't-meta', [{ t: sc.meta }]));
  const nameEnd = r1(X + textW(name, nfs, 'b')), nameY = r1(y + nlh / 2 + 0.5);
  y += nlh;
  if (sc.meta && !fits) { draw.push(text(X, y + base(13, 18.2), 't-meta left', [{ t: cutTo(sc.meta, W, 13) }])); y += 18.2; }
  y += 3;
  const all = sc.rows || [], long = all.length > FOLD_MIN, list = long && folded ? all.slice(0, FOLD_SHOW) : all;
  if (!all.length) { const s = rowSpeech({ item: -1, who: '', pre: '', text: 'без сообщений', c: 'quiet' }, X, y, W); draw.push(...s.draw); y = s.y; }
  for (const r of list) {
    const y0 = y, s = rowSpeech(r, X, y, W);
    draw.push(...s.draw);
    rows.push({ item: r.item, y: r1(y0), h: r1(s.y - y0) });
    y = s.y + 2;
  }
  // свернуть / развернуть длинную сцену
  if (long) {
    const t = folded ? `ещё ${all.length - FOLD_SHOW} ${plural3(all.length - FOLD_SHOW)} – развернуть` : 'свернуть';
    draw.push(Object.assign(text(X, y + 2 + base(13, 18.2), 't-fold', [{ t }]), { fold: true }));
    y += 2 + 18.2;
  }
  return { h: Math.round(y + (small ? 10.4 : 12.4)), draw, nameEnd, nameY, rows, long };
}
const plural3 = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'строка' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 > 20) ? 'строки' : 'строк');

// Сложенный вариант: номер, надпись, сколько сцен внутри
function foldBox(o, w, note, bad) {
  const draw = [], lab = wrapTo(o.label, w - 16, 14, 4, { font: 'b' });
  const top = o.cond ? 11.4 : 36.4, mid = (y, c, t) => draw.push({ k: 't', x: w / 2, y: r1(y), c: c + ' mid', parts: [{ t }] });
  if (!o.cond) draw.push({ k: 'num', x: w / 2, y: 21, n: o.n });
  lab.forEach((t, i) => mid(top + i * 19 + base(14, 19), 't-opt', t));
  let y = top + lab.length * 19;
  if (note) { mid(y + 2 + base(13, 18.2), bad ? 't-dead' : 't-meta', cutTo(note, w - 12, 13)); y += 20.2; }
  return { h: Math.round(y + 12), draw };
}

function optionBox(o, w) {
  const X = o.cond ? 15.4 : 42.4, W = w - X - 13.4, draw = [];
  if (!o.cond) draw.push({ k: 'num', x: 23.9, y: 20.9, n: o.n });
  const lab = wrapTo(o.label, W, 14, 3, { font: 'b' });
  lab.forEach((t, i) => draw.push(text(X, 11.4 + i * 19.6 + base(14, 19.6), 't-opt', [{ t }])));
  let y = 10.4 + Math.max(21, 1 + lab.length * 19.6);
  if (o.desc) { const ls = wrapTo(o.desc, W, 13.5, 3); ls.forEach((t, i) => draw.push(text(X, y + 4 + i * 18.9 + base(13.5, 18.9), 't-desc', [{ t }]))); y += 4 + ls.length * 18.9; }
  if (o.say) { const s = speech(o.say, X, y + 4, W, 4); draw.push(...s.draw); y = s.y; }
  const ef = (o.effects || []).map((e) => ({ text: e.text, c: 't-eff ' + e.tone }));
  if (o.canon) ef.push({ text: 'так решили зрители', c: 't-eff up' });
  if (o.remember) ef.push({ text: '«Это решение запомнится»', c: 't-eff mem' });
  if (ef.length) { const f = flow(ef, X, y + 4, W, 14, 19.6, 12); draw.push(...f.draw); y = f.y; }
  if (o.own && o.own.length) {
    y += 6;
    draw.push({ k: 'rule', x: X, x2: r1(w - 13.4), y: r1(y + 0.5) });
    y += 6;
    draw.push(text(X, y + base(13, 18.2), 't-own', [{ t: cutTo('Только после этой кнопки', W, 13) }]));
    y += 18.2;
    const show = o.own.slice(0, o.own.length > 3 ? 2 : 3);
    for (const m of show) { const s = speech(m, X, y, W, 2); draw.push(...s.draw); y = s.y; }
    if (o.own.length > show.length) { draw.push(text(X, y + base(13, 18.2), 't-own', [{ t: `и ещё ${o.own.length - show.length}` }])); y += 18.2; }
  }
  return { h: Math.round(y + 11.4), draw };
}

// Голосование: заголовок, вопрос; ниже – остальные строки этой сцены (R13). Строка «голосование» – это и есть вопрос
function voteBox(v, w, sc) {
  const X = 15.4, title = cutTo('Голосование зрителей', w - 2 * X, 15, 'b'), draw = [text(X, 11.4 + base(15, 21), 't-vote', [{ t: title }])], rows = [];
  const ls = wrapTo(v ? v.question : '', w - 2 * X, 15, 3);
  ls.forEach((t, i) => draw.push(text(X, 34.4 + i * 21 + base(15, 21), 't-ask', [{ t }])));
  let y = 32.4 + (ls.length ? 2 + ls.length * 21 : 0);
  for (const r of (sc && sc.rows) || []) {
    if (r.c === 't-vote') { rows.push({ item: r.item, y: 32.4, h: r1(y - 32.4) }); draw.forEach((d, i) => { if (i && d.c === 't-ask') d.row = r.item; }); continue; }
    const y0 = y + 2, q = rowSpeech(r, X, y0, w - 2 * X);
    draw.push(...q.draw);
    rows.push({ item: r.item, y: r1(y0), h: r1(q.y - y0) });
    y = q.y;
  }
  return { h: Math.round(y + 11.4), draw, nameEnd: r1(X + textW(title, 15, 'b')), nameY: 22.4, rows };
}

// Конец серии (с флажком) и стрелка в никуда: заголовок и строка пояснения
function noteBox(title, words, w, end) {
  const X = end ? 39 : 14, draw = end ? [{ k: 'flag', x: 22, y: 21 }] : [];
  draw.push(text(X, 10.4 + base(15, 21), end ? 't-end' : 't-broken', [{ t: cutTo(title, w - X - 13, 15, 'b') }]));
  const ls = wrapTo(words, w - 27.4, 14, 3);
  ls.forEach((t, i) => draw.push(text(14, 32.4 + i * 19.6 + base(14, 19.6), end ? 't-desc' : 't-say', [{ t }])));
  return { h: Math.round(31.4 + (ls.length ? 1 + ls.length * 19.6 : 0) + 10.4), draw };
}

function pillBox(t, max) {
  const s = cutTo(t, max - 28, 13, 's');
  return { w: Math.ceil(textW(s, 13, 's') + 28), h: TL.PILL, draw: [text(14, base(13, TL.PILL), 't-pill', [{ t: s }])] };
}

// ---------- линии ----------
// ветка: плавно из (x1, y1) в (x2, y2)
const bez = (x1, y1, x2, y2) => { const m = r1((y1 + y2) / 2); return `C${x1},${m} ${x2},${m} ${x2},${y2}`; };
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
// сдвинуть путь вправо: пары «x,y»; у «V» – только y, его не трогаем
const shiftPath = (d, dx) => d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (m, x, y) => `${r1(+x + dx)},${y}`);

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
// opts.addopt – правка мышью: справа от каждого выбора место под «+ вариант» (ADD), раскладка его учитывает (QA K6)
export function layoutTree(model, story, avail = 1200, open = new Map(), opts = {}) {
  const T = treeCards(model, story);
  const nodes = [], arrows = [], gaps = [], labels = [], far = [], hidden = new Map(), adds = [];
  const ADD = opts && opts.addopt ? ADD_W + ADD_GAP : 0;
  const FOLDED = (opts && opts.folded) || new Set(); // свёрнутые длинные сцены (R13)
  const GROW = (opts && opts.grow) || null;           // { id, h } – открытая карточка выше, остальное дерево ниже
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

  // --- сколько ширины нужно линии: min – меньше нельзя, side – столбики рядом при узких карточках, nat – как в макете
  const memo = new Map();
  const sum = (l) => l.reduce((a, x) => a + x, 0);
  const cramped = (q) => Math.max(...q.map((l) => l.min)) + (q.length - 1) * (TL.FOLD + TL.FOLD_GAP); // один открыт, остальные сложены
  function need(line) {
    if (!line || !line.steps.length) return { min: TL.MIN, side: TL.MIN, nat: 0 };
    if (memo.has(line)) return memo.get(line);
    const z = { min: TL.MIN, side: TL.MIN, nat: 0 };
    line.steps.forEach((s, i) => {
      // правка мышью: кнопки сцены после голосования рисуются в той же полосе – их ширина (с «+ вариант») тоже нужна
      const after = ADD && s.kind === 'vote' && model.afterVote && model.afterVote.get(s.key);
      if (after) { const q2 = need(after); z.min = Math.max(z.min, q2.min); z.side = Math.max(z.side, q2.side); z.nat = Math.max(z.nat, q2.nat); }
      const v = voteAt(line, i), q = s.pocket ? s.pocket.rows.map((r) => need(r.sub)) : v ? v.options.map(() => need(null)) : [], n = q.length;
      if (!n) return;
      // «+ вариант» не прибавляется к min: тесно – он встаёт под сценой (under), и ветки выше не складываются из-за него;
      // но под сценой ему нужно место справа от стрелки
      const add = s.pocket && ADD && plainPocket(s.pocket) ? ADD : 0;
      z.min = Math.max(z.min, Math.min(cramped(q), sum(q.map((l) => l.min)) + 20 * (n - 1)), add ? 2 * (ADD_W + 24) : 0);
      z.side = Math.max(z.side, sum(q.map((l) => l.side)) + 20 * (n - 1) + add);
      z.nat = Math.max(z.nat, sum(q.map((l) => Math.max(pref(n), l.nat))) + laneGap(n) * (n - 1) + add);
    });
    memo.set(line, z);
    return z;
  }

  // Столбики: { w – ширина, at – середина, fold – сложен }. Рядом не помещаются – открыт один (open), остальные сложены
  function lanes(subs, W, key) {
    const n = subs.length, q = subs.map(need), min = sum(q.map((l) => l.min)), nat = q.map((l) => Math.max(pref(n), l.nat));
    let w = q.map((l) => l.min), gap = TL.FOLD_GAP, on = -1;
    if (n > 1 && min + 20 * (n - 1) > W) {
      on = Math.min(n, Math.max(1, open.get(key) || 1)) - 1;
      const room = Math.max(q[on].min, W - (n - 1) * (TL.FOLD + gap));
      w = q.map((l, i) => (i === on ? Math.floor(Math.min(room, Math.max(pref(2), l.nat))) : TL.FOLD));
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
    if (GROW && GROW.id === id && GROW.h > n.h) n.h = Math.round(GROW.h); // R13: строки сцены открыты поверх карточки
    n.out = { x: cx, y: n.y + n.h };
    n.in = { x: cx, y: n.y };
    nodes.push(n);
    return n;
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
  function stop(from, cx, y, w, kind, title, words, split) {
    const n = add(`${kind}:${from}`, kind, cx, y + TL.OWN, w, noteBox(title, words, w, kind === 'end'), { owner: from });
    arrow(from, n.id, `M${cx},${y} V${n.y - 1}`, { x: cx, y }, { x: cx, y: n.y }, { kind: kind === 'broken' ? 'broken' : split ? 'split' : 'branch' });
    return n.y + n.h;
  }
  const brokenBox = (from, cx, y, w, to) => stop(from, cx, y, w, 'broken', 'Стрелка никуда не ведёт', to ? `Сцены «${human(to)}» нет.` : 'Не написано, какая сцена дальше.');
  // Ветка уходит назад или в соседнюю ветку: слова и стрелка в обход карточек; → низ
  // t – ветки, которые сошлись под выбором и идут в эту плашку (тогда from – сцена с выбором)
  function refPill(from, cx, y, w, to, split, t) {
    const at = nodes.find((n) => n.id === sid(to));
    const b = pillBox(`${at && at.y < y ? 'Назад к' : 'Дальше –'} «${human(story.scenes[to].name)}»`, w);
    const n = add(`ref:${from}${t ? '+' : ''}`, 'ref', cx, y + (t ? TL.STEM : TL.OWN), b.w, b, { owner: from, to });
    if (t) lead(t, n.id, n.y);
    else arrow(from, sid(to), `M${cx},${y} V${n.y - 1}`, { x: cx, y }, { x: cx, y: n.y }, { kind: split ? 'split' : 'branch' });
    far.push({ from, to: sid(to), start: { x: cx, y: n.y + n.h } });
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
      const w = Math.min(W, cardW), sc = T.scenes.get(s.key);
      const gap = !tail ? 0 : tail.joined ? TL.STEM : isVote ? TL.MERGE : tail.lane ? TL.OWN : TL.NEXT;
      const card = first && !i ? first : add(id, isVote ? 'vote' : depth ? 'chain' : 'spine', cx, y + gap, w, isVote ? voteBox(vote, w, sc) : sceneBox(sc, w, depth > 0, FOLDED.has(s.key)), { key: s.key, tip: isVote ? '' : sc.tip });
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
      const e = T.ends.get(last.key) || { title: 'Конец серии', text: '' };
      y = stop(from, cx, y, Math.min(W, cardW), 'end', e.title + (depth ? ' на этой ветке' : ''), e.text);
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
    const folds = (l) => l.filter((q) => q.fold).length, wide = ADD && !split && !replay ? lanes(subs, W, p.from) : null, narrow = wide ? lanes(subs, W - ADD, p.from) : null;
    const span = (l) => Math.max(...l.map((q) => q.at + q.w / 2)) - Math.min(...l.map((q) => q.at - q.w / 2));
    const under = !!wide && (folds(narrow) > folds(wide) || span(narrow) > W - ADD + 1), room = wide && !under ? ADD : 0;
    const n = p.rows.length, sp = wide ? (under ? wide : narrow) : lanes(subs, W, p.from), tails = [];
    const cx0 = cx - room / 2, stem = under ? ADD_H + 10 : 0;
    let from = card.id;
    if (split) { // «если …» без кнопок: сначала пояснение
      const b = pillBox('Кнопок нет, история решает сама', W - 26);
      const q = add(`split:${p.from}`, 'split', cx, y + 22, b.w + 32, { h: 32, draw: [{ k: 'fork', x: 25, y: 16 }, text(40, base(14, 32), 't-split', [{ t: 'Кнопок нет, история решает сама' }])] }, { scene: p.from });
      arrow(from, q.id, `M${cx},${y} V${q.y}`, { x: cx, y }, { x: cx, y: q.y }, { kind: 'split', head: false });
      from = q.id;
      y = q.y + q.h;
    }
    const top = y + (split ? 38 : TL.SPLIT) + stem;
    let node = null, low = y;
    p.rows.forEach((r, i) => {
      const { w, fold } = sp[i], x = cx0 + sp[i].at, o = T.options.get(`${p.from}:${r.n}`), id = `${o.cond ? 'c' : 'o'}:${p.from}:${r.n}`;
      const tip = [o.label, o.say ? `${o.say.who}: ${o.say.text}` : '', ...o.effects.map((e) => e.text), o.tip].filter(Boolean).join('\n');
      const more = { scene: p.from, n: r.n, line: o.line, tip }, kind = o.cond ? 'cond' : 'option', branch = (l) => ({ ids: l, x, y: node.y + node.h, lane: true, split: o.cond });
      if (fold) {
        const z = inside(r, { keys: [], links: new Set() }), k = z.keys.length;
        node = add(id, kind, x, top, w, foldBox(o, w, k ? plural(k, 'сцена', 'сцены', 'сцен') : r.broken || r.noTarget ? 'никуда не ведёт' : r.end ? 'конец серии' : '', r.broken || r.noTarget), Object.assign(more, { folded: true, hides: z.keys }));
        for (const q of z.keys) hidden.set(q, id);
        for (const to of z.links) if (!z.keys.includes(to)) far.push({ from: id, to: sid(to), start: { x, y: node.y + node.h } });
        if (joins(r)) tails.push(branch([id]));
      } else {
        const nested = r.sub && r.sub.steps.some((s) => s.pocket);
        node = add(id, kind, x, top, Math.min(nested ? TL.SCENE : pref(n < 3 || sp.some((q) => q.fold) ? 2 : n), w), null, more);
        Object.assign(node, optionBox(o, node.w));
        node.out = { x, y: node.y + node.h };
      }
      arrow(from, id, `M${cx},${y} ${stem ? `V${y + stem} ` : ''}${bez(cx, y + stem, x, top - 1)}`, { x: cx, y }, { x, y: top }, { split: true, kind: split ? 'split' : 'branch' });
      let b = node.y + node.h;
      if (!fold) {
        gaps.push({ id: `g:${id}`, kind: 'branch', from: [id], to: null, x, y: b + 14 });
        if (r.sub && r.sub.steps.length) {
          const z = placeLine(r.sub, x, b, w, depth + 1, node.w, branch([id]));
          if (z.tail) tails.push(z.tail);
          if (z.tails) tails.push(...z.tails);
          b = z.y;
        } else if (r.end) b = stop(id, x, b, node.w, 'end', 'Конец серии на этой ветке', '', split);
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
      const q = add(`v:${v.scene}`, 'voteask', cx, y + TL.MERGE, card.w, voteBox(v, card.w), { scene: v.scene });
      arrow(from, q.id, `M${cx},${y} V${q.y - 1}`, { x: cx, y }, { x: cx, y: q.y }, { kind: 'next' });
      from = q.id;
      y = q.y + q.h;
    }
    const n = v.options.length, sp = lanes(v.options.map(() => null), W, 'v:' + v.scene), top = y + TL.SPLIT;
    let low = y;
    const ends = v.options.map((o, i) => {
      const { fold } = sp[i], w = Math.min(pref(sp.some((q) => q.fold) ? 2 : n), sp[i].w), x = cx + sp[i].at;
      const node = add(`v:${v.scene}:${o.n}`, 'voteopt', x, top, w, fold ? foldBox(o, w) : optionBox(o, w), { scene: card.key, vote: v.scene, n: o.n, line: o.line, folded: fold, tip: [o.label, o.desc].filter(Boolean).join('\n') });
      arrow(from, node.id, `M${cx},${y} ${bez(cx, y, x, top - 1)}`, { x: cx, y }, { x, y: top }, { kind: 'vote', split: true });
      let b = node.y + node.h;
      if (!isStep) b = o.target && has(o.target) ? refPill(node.id, x, b, w, o.target) : brokenBox(node.id, x, b, w, o.target); // и у сложенного
      low = Math.max(low, b);
      return { node, x, b };
    });
    if (!isStep) return low;
    for (const z of ends) arrow(z.node.id, 'next', `M${z.x},${z.b} V${low + 26}`, { x: z.x, y: z.b }, { x: z.x, y: low + 26 }, { kind: 'after', head: false });
    const words = wrapTo(more ? `После голосования – начнётся следующая серия, со сцены «${human(story.scenes[card.key].name)}»` : 'Отсюда пойдёт следующая серия – по выбору большинства', W, 14, 3);
    words.forEach((t, i) => labels.push({ x: cx, y: r1(low + 30 + i * 19.6 + base(14, 19.6)), text: t, mid: true, w: textW(t, 14) }));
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
    for (const t of wrapTo('Отдельно – до этих сцен история не доходит', 2 * half, 14, 3, { font: 's' })) { labels.push({ x: Math.round(-half), y: r1(y + base(14, 19.6)), text: t, w: textW(t, 14, 's') }); y += 19.6; }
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
    const w = Math.min(W, 290), p = spot(w), words = t ? `Сцены «${human(t)}» нет.` : 'Не написано, какая сцена дальше.';
    const b = keep(add(`broken:${from}~${++nb}`, 'broken', p.x, p.y + TL.OWN, w, noteBox('Стрелка никуда не ведёт', words, w, false), { owner: from }));
    far.push({ from, to: b.id, start });
    return b;
  };
  let nb = 0;
  for (const c of condNowhere) nowhere(c.from, c.to, c.start);
  for (const k of lost) {
    const w = Math.min(W, 290), p = spot(w);
    keep(add(sid(k), 'loose', p.x, p.y, w, sceneBox(T.scenes.get(k), w, true, FOLDED.has(k)), { key: k, tip: T.scenes.get(k).tip }));
  }
  at = new Map(nodes.map((n) => [n.id, n]));
  const redirect = (to) => (at.has(to) ? to : hidden.get(to.slice(2)) || to);
  for (const f of far) f.to = redirect(f.to);
  const ownerOf = (id) => {
    let n = at.get(id);
    while (n && n.owner) n = at.get(n.owner);
    return !n ? null : n.id.startsWith('s:') ? n.key : n.id.startsWith('v:') ? n.id.split(':')[1] : n.scene || null;
  };
  const reaches = (to, t) => {
    if (to === sid(t)) return true;
    const n = at.get(to);
    return !!n && ((n.kind === 'ref' && n.to === t) || (!!n.hides && n.hides.includes(t)) || (n.kind === 'broken' && !has(t)));
  };
  const links2 = arrows.flatMap((a) => (Array.isArray(a.from) ? a.from : [a.from]).map((f) => [f, a.to])).concat(far.map((f) => [f.from, f.to]));
  // сложенный вариант сам прячет сцену, куда ведёт, – переход виден
  const shownFrom = (ok, t) => links2.some(([f, to]) => ok(f) && reaches(to, t)) || nodes.some((n) => n.hides && ok(n.id) && n.hides.includes(t));
  const mended = lost.map((k) => 'сцена ' + k);
  for (const k of Object.keys(story.scenes)) {
    if (!at.has(sid(k))) continue;
    const ex = exitsOf(story, k), mine = (f) => ownerOf(f) === k, need2 = [];
    for (const c of ex.cond) need2.push([null, c.target]);
    if (ex.kind === 'choice') ex.choice.options.forEach((o, i) => need2.push([at.has(`o:${k}:${i + 1}`) ? `o:${k}:${i + 1}` : null, o.target]));
    else for (const t of new Set(ex.targets)) need2.push([null, t]);
    for (const [src, t] of need2) {
      if (shownFrom(src ? (f) => f === src : mine, t)) continue;
      const from = src || sid(k), n = at.get(from), start = { x: Math.round(n.x + n.w - 18), y: n.y + n.h };
      mended.push(`${from} → ${t || ''}`);
      if (t && has(t)) { far.push({ from, to: redirect(sid(t)), start }); links2.push([from, redirect(sid(t))]); continue; }
      links2.push([from, nowhere(from, t, start).id]);
    }
  }
  // стрелка в плашку «Дальше / Назад к …», а её сцена сложена или не на месте: стрелка входит в плашку
  for (const a of arrows) {
    if (a.to === 'next' || at.has(a.to)) continue;
    const f = Array.isArray(a.from) ? a.from[0] : a.from, ref = nodes.find((n) => n.kind === 'ref' && n.owner === f && sid(n.to) === a.to);
    a.to = ref ? ref.id : redirect(a.to);
  }

  // стрелки назад и в соседнюю ветку – в обход карточек, по краю дерева; сцена сложена – стрелка входит в её вариант
  let rough = 0;
  for (const z of route(adds.length ? nodes.concat(adds) : nodes, far)) {
    if (z.rough) rough++;
    arrows.push({ id: `f:${z.from}>${z.to}`, from: z.from, to: z.to, d: poly(z.pts), pts: z.pts, a: pt(z.pts[0]), b: pt(z.end), kind: 'far', back: z.back, head: true });
  }

  // сдвиг: всё в пределах холста, линия серии – посередине, если помещается
  let lo = 0, hi = 0, low = bottom;
  const seen = (a, b) => { lo = Math.min(lo, a); hi = Math.max(hi, b); };
  for (const n of nodes) { seen(n.x, n.x + n.w); low = Math.max(low, n.y + n.h); }
  for (const b of adds) seen(b.x, b.x + b.w);
  for (const l of labels) seen(l.mid ? l.x - l.w / 2 : l.x, l.mid ? l.x + l.w / 2 : l.x + l.w);
  for (const a of arrows) if (a.pts) for (const p of a.pts) { seen(p.x, p.x); low = Math.max(low, p.y); }
  const half = Math.max(-lo, hi);
  if (2 * half + 2 * TL.PAD <= avail) { lo = -half; hi = half; }
  const dx = Math.ceil(TL.PAD - lo), mv = (o) => { o.x = r1(o.x + dx); };
  for (const n of nodes) { n.x += dx; n.cx += dx; mv(n.in); mv(n.out); }
  labels.forEach(mv);
  gaps.forEach(mv);
  adds.forEach(mv);
  for (const a of arrows) { mv(a.a); mv(a.b); if (a.pts) a.pts = a.pts.map((p) => ({ x: r1(p.x + dx), y: p.y })); a.d = shiftPath(a.d, dx); }
  const out = { width: Math.ceil(hi - lo + 2 * TL.PAD), height: Math.ceil(low + TL.PAD + 8), axis: dx, nodes, arrows, gaps, labels, byId: new Map(nodes.map((n) => [n.id, n])), hidden, mended, rough, adds };
  out.bg = bgDraw(out, bgFlow(story), model); // R13: линии фона за перепиской
  return out;
}
