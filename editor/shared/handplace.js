// Карточки, которые переставили руками (техзадание 17, раздел З): место и ширина поверх раскладки. Только картинка дерева –
// в тексте серии ничего не меняется. Запись: { v: 1, avail, cards: { id: { w } | { x, y, w, ref, d, g, s, sw } } }.
// Только w – карточка на своём месте в дереве, но шире или уже. С x – стоит отдельно: x – левый край от главной линии,
// высота – от низа карточки ref, что была над ней (d ниже неё): та выросла – и эта съехала на столько же; ref нет – y от верха
// дерева. Своё место в дереве остаётся за карточкой (s – высота, sw – ширина места): остальные не прыгают, когда её унесли.
// g – промежуток до следующей ниже: карточка выросла – нижние сдвигаются на столько же. avail – ширина, под которую дерево
// разложено: с расставленными карточками оно не перекладывается от ширины окна.
// Чистый модуль: без страницы и без node:*.

export const W_MIN = 280, W_MAX = 900, GAP = 12;
const FAR = 20000, MAX_CARDS = 500, STEP = 46;
const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const r1 = (x) => Math.round(x * 10) / 10;
export const cardOf = (hand, id) => (hand && own(hand.cards, id) ? hand.cards[id] : null);
export const isOut = (c) => !!c && c.x !== undefined;
export const clampW = (w) => Math.round(Math.max(W_MIN, Math.min(W_MAX, w)));
export const anyHand = (hand) => !!hand && Object.keys(hand.cards).length > 0;

// Чужая или битая запись → null (дерево раскладывается само); лишнего и странных чисел не пропускаем
export function cleanHand(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1 || !o.cards || typeof o.cards !== 'object' || Array.isArray(o.cards)) return null;
  const num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b, ids = Object.keys(o.cards), out = {};
  if (ids.length > MAX_CARDS || !num(o.avail, 100, FAR)) return null;
  for (const id of ids) {
    const c = o.cards[id], n = {};
    if (id.length > 300 || !/^(s|o|c|v|end|broken|ref|split):/.test(id) || !c || typeof c !== 'object') return null;
    if (c.w !== undefined) { if (!num(c.w, 60, W_MAX)) return null; n.w = c.w; }
    if (c.x !== undefined) {
      if (!num(c.x, -FAR, FAR) || !num(c.y, -FAR, 1e6) || !num(c.d, -FAR, 1e6) || !num(c.g, 0, 400) || !num(c.s, 0, 1e5) || c.w === undefined) return null;
      if (c.ref !== '' && (typeof c.ref !== 'string' || c.ref.length > 300)) return null;
      Object.assign(n, { x: c.x, y: c.y, ref: c.ref, d: c.d, g: c.g, s: c.s });
      if (c.sw !== undefined) { if (!num(c.sw, 60, W_MAX)) return null; n.sw = c.sw; }
    } else if (n.w === undefined) return null;
    out[id] = n;
  }
  return { v: 1, avail: Math.round(o.avail), cards: out };
}

// ---------- раскладка ----------
const bezD = (a, b) => { const m = r1((a.y + b.y) / 2); return `M${r1(a.x)},${r1(a.y)} C${r1(a.x)},${m} ${r1(b.x)},${m} ${r1(b.x)},${r1(b.y - 1)}`; };
// сдвинуть путь целиком: пары «x,y» и одиночные «V y»
export const movePath = (d, dx, dy) => d.replace(/V\s*(-?[\d.]+)|(-?[\d.]+),(-?[\d.]+)/g, (m, v, x, y) => (v !== undefined ? `V${r1(+v + dy)}` : `${r1(+x + dx)},${r1(+y + dy)}`));
const crossX = (a, b, g) => a.x < b.x + b.w + g && b.x < a.x + a.w + g;
const crossY = (a, b, g) => a.y < b.y + b.h + g && b.y < a.y + a.h + g;

// Поставить расставленные руками карточки: nodes уже разложены деревом (координаты от главной линии).
// Наезжает – нижняя уходит вниз, и всё дерево ниже неё – вместе с ней: порядок на глаз тот же.
// → null (отдельно стоящих нет) или { arrows, gaps, jobs – стрелки в обход карточек }
export function applyHand(L, hand, real) {
  const { nodes, labels, adds } = L, by = new Map(nodes.map((n) => [n.id, n])), C = (n) => cardOf(hand, n.id);
  const loose = new Set(nodes.filter((n) => isOut(C(n)) && !n.folded));
  if (!loose.size) return null;
  const root = new Map(); // «Конец серии», «Назад к …», «никуда не ведёт» – едут за своей карточкой, если их не ставили сами
  for (const n of nodes) {
    n.o = { x: n.x, y: n.y, w: n.w, h: n.h, cx: n.cx };
    if (loose.has(n)) { const z = real(n), c = C(n); n.h = z.h; n.w = c.w; n.x = c.x; n.cx = r1(c.x + c.w / 2); continue; }
    const p = by.get(n.owner || (n.kind === 'split' ? 's:' + n.scene : ''));
    if (p && (loose.has(p) || root.has(p))) { root.set(n, p); n.x = Math.round(p.cx - n.w / 2); n.cx = p.cx; }
  }
  const push = [], extra = new Map(), under = (p, n) => { for (let q = root.get(n); q; q = root.get(q)) if (q === p) return true; return false; };
  const down = (y) => push.reduce((s, p) => (y >= p.t ? s + p.d : s), 0);
  const free = nodes.filter((n) => loose.has(n) || root.has(n));
  function heights() {
    const at = new Map(), busy = new Set();
    const y = (n) => {
      if (at.has(n)) return at.get(n);
      let v;
      if (loose.has(n)) {
        const c = C(n), r = c.ref ? by.get(c.ref) : null;
        if (r && r !== n && !busy.has(r)) { busy.add(n); v = y(r) + r.h + c.d; busy.delete(n); } else v = c.y + down(c.y);
        v += extra.get(n) || 0;
      } else if (root.has(n)) { const p = root.get(n); v = y(p) + p.h + (n.o.y - p.o.y - p.o.h); } else v = n.o.y + down(n.o.y);
      at.set(n, v);
      return v;
    };
    for (const n of nodes) n.y = r1(y(n));
  }
  for (let k = 0; k < 400; k++) {
    heights();
    let hit = null;
    for (const a of free) for (const b of nodes) {
      if (a === b || under(a, b) || under(b, a)) continue;
      const [u, l] = a.y < b.y || (a.y === b.y && !loose.has(b)) ? [a, b] : [b, a], g = loose.has(u) && u.x < l.x + l.w && l.x < u.x + u.w ? Math.max(GAP, C(u).g) : GAP;
      if (!crossX(u, l, GAP - 1) || l.y >= u.y + u.h + g - 0.5) continue;
      if (!hit || l.y < hit.l.y) hit = { l, d: u.y + u.h + g - l.y };
    }
    if (!hit) break;
    let l = hit.l;
    while (root.has(l)) l = root.get(l);
    if (loose.has(l)) extra.set(l, (extra.get(l) || 0) + hit.d); else push.push({ t: l.o.y, d: hit.d });
  }
  for (const n of nodes) { n.in = { x: n.cx, y: n.y }; n.out = { x: n.cx, y: r1(n.y + n.h) }; }
  for (const l of labels) l.y = r1(l.y + down(l.y));
  const res = relink(L.arrows, L.gaps, by, nodes);
  // «+ вариант» – за последним вариантом; место занято – под сценой
  for (const b of adds) {
    const g = res.gaps.find((q) => q.id === b.id), card = by.get(g.from[0]), last = nodes.filter((n) => n.kind === 'option' && n.scene === card.key).pop();
    if (b.under || !last) { b.x = r1(b.x + card.cx - card.o.cx); b.y = r1(b.y + card.out.y - card.o.y - card.o.h); }
    else { b.x = r1(b.x + last.x + last.w - last.o.x - last.o.w); b.y = r1(b.y + last.y - last.o.y); }
    if (nodes.some((n) => crossX(n, b, 4) && crossY(n, b, 4))) { b.x = r1(card.cx + 16); b.y = r1(card.out.y + 5); }
    g.x = r1(b.x + b.w / 2); g.y = r1(b.y + b.h / 2);
  }
  for (const f of L.far) { const n = by.get(f.via || f.from); if (n) f.start = { x: r1(f.start.x + n.cx - n.o.cx), y: r1(f.start.y + n.out.y - n.o.y - n.o.h) }; }
  return res;
}

// Стрелки и «+» после того, как карточки сдвинулись (n.o – где была, n – где теперь): оба конца уехали одинаково – та же
// стрелка целиком; по-разному – прямая от карточки к карточке, а не через общий хвост. Нижняя выше верхней или по дороге
// чужая карточка – в jobs: поведёт обход (route.js)
export function relink(arrows, gaps, by, nodes, quick) {
  const S = (n) => (n && n.o ? [r1(n.cx - n.o.cx), r1(n.y + n.h - n.o.y - n.o.h)] : [0, 0]), T = (n) => (n && n.o ? [r1(n.cx - n.o.cx), r1(n.y - n.o.y)] : [0, 0]);
  const from = (a) => (Array.isArray(a.from) ? a.from : [a.from]), end = (a) => by.get(a.tid || a.to);
  const same = (a) => { const t = end(a), l = from(a).map((i) => S(by.get(i))); if (t) l.push(T(t)); return l.every((q) => q[0] === l[0][0] && q[1] === l[0][1]) ? l[0] : null; };
  const group = (a) => a.merged || a.shared, broken = new Set(arrows.filter((a) => group(a) && !same(a)).map((a) => a.to));
  const out = [], jobs = [], put = (a, src, t) => {
    const p = src.out || { x: src.cx, y: src.y + src.h }, q = { x: t.cx, y: t.y }, n = Object.assign({}, a, { from: src.id, d: bezD(p, q), a: { x: r1(p.x), y: r1(p.y) }, b: { x: r1(q.x), y: r1(q.y) }, head: true, merged: false, shared: false, loose: true });
    out.push(n);
    if (!quick && (q.y < p.y + 10 || crosses(p, q, nodes, src, t))) jobs.push(n);
    return n;
  };
  const done = new Set();
  for (const a of arrows) {
    if (a.kind === 'far') { out.push(a); continue; }
    if (group(a) && broken.has(a.to)) {
      for (const i of from(a)) {
        const id = `a:${i}>${a.to}`, own1 = arrows.find((q) => q.id === id) || a;
        if (done.has(id)) continue;
        done.add(id);
        if (by.get(i) && end(a)) put(Object.assign({}, own1, { id }), by.get(i), end(a));
      }
      continue;
    }
    const m = same(a);
    if (m) { out.push(m[0] || m[1] ? Object.assign({}, a, { d: movePath(a.d, m[0], m[1]), a: { x: r1(a.a.x + m[0]), y: r1(a.a.y + m[1]) }, b: { x: r1(a.b.x + m[0]), y: r1(a.b.y + m[1]) } }) : a); continue; }
    put(a, by.get(from(a)[0]), end(a));
  }
  const gs = gaps.map((g) => {
    if (g.kind === 'option') return Object.assign({}, g);
    const n = by.get(g.from[0]), t = g.to ? by.get(g.to) : null, d = n ? S(n) : [0, 0];
    if (!g.to) return Object.assign({}, g, { x: r1(g.x + d[0]), y: r1(g.y + d[1]) }); // под вариантом
    const a = out.find((q) => q.to === g.to && q.loose && g.from.includes(q.from));
    if (!a || !t) { const m = t ? T(t) : d; return Object.assign({}, g, { x: r1(g.x + m[0]), y: r1(g.y + m[1]) }); }
    return Object.assign({}, g, g.from.length > 1 ? { x: t.cx, y: r1(t.y - 24), near: g.to } : { x: r1((a.a.x + a.b.x) / 2), y: r1((a.a.y + a.b.y) / 2), arrow: a.id });
  });
  return { arrows: out, gaps: gs, jobs };
}
function crosses(p, q, nodes, src, t) {
  for (let i = 1; i < 14; i++) {
    const k = i / 14, u = 1 - k, x = (u * u * u + 3 * u * u * k) * p.x + (3 * u * k * k + k * k * k) * q.x, m = (p.y + q.y) / 2, y = u * u * u * p.y + 3 * u * u * k * m + 3 * u * k * k * m + k * k * k * q.y;
    if (nodes.some((n) => n !== src && n !== t && x > n.x - 3 && x < n.x + n.w + 3 && y > n.y - 3 && y < n.y + n.h + 3)) return true;
  }
  return false;
}

// ---------- поставить, растянуть, вернуть ----------
const rel = (L, n) => ({ x: n.x - L.axis, y: n.y - (L.oy || 0), w: n.w, h: n.h });
const cards = (L) => L.nodes; // сложенные варианты тоже занимают место
// кто едет вместе с карточкой: «Конец серии», «Назад к …» под ней
export function withTail(L, hand, ids) {
  const out = new Set(ids);
  for (const n of L.nodes) { const p = n.owner || (n.kind === 'split' ? 's:' + n.scene : ''); if (p && out.has(p) && !isOut(cardOf(hand, n.id))) out.add(n.id); }
  return out;
}
// Записать перестановку. put – Map(id → { x, y, w } – новое место от главной линии и верха дерева, или { w } – только ширина);
// drop – эти вернуть на место. Опоры (ref) у всех отдельных – заново, по тому, что видно сейчас
export function commit(L, hand, put, drop = [], avail = 0) {
  const next = { v: 1, avail: Math.round((hand && hand.avail) || avail), cards: Object.assign({}, hand ? hand.cards : {}) }, F = new Map(), tail = withTail(L, hand, put.keys()), gone = new Set(drop);
  for (const id of drop) delete next.cards[id];
  for (const n of cards(L)) if (!gone.has(n.id)) F.set(n.id, rel(L, n));
  for (const [id, p] of put) {
    const n = L.byId.get(id), was = cardOf(hand, id);
    if (!n) continue;
    const w = p.w === undefined ? n.w : n.kind === 'ref' || n.kind === 'split' ? n.w : clampW(p.w);
    if (p.x === undefined && !isOut(was)) { if (n.kind !== 'ref' && n.kind !== 'split') next.cards[id] = { w }; continue; }
    const c = { x: Math.round(p.x === undefined ? was.x : p.x), y: Math.round(p.y === undefined ? n.y - (L.oy || 0) : p.y), w, s: isOut(was) ? was.s : Math.round(n.h) };
    if (isOut(was) ? was.sw : was) c.sw = isOut(was) ? was.sw : was.w;
    next.cards[id] = c;
    F.set(id, { x: c.x, y: c.y, w, h: p.h || n.h });
    // хвост – за карточкой
    for (const t of tail) { const q = L.byId.get(t); if (t !== id && !put.has(t) && rootOf(L, q, id)) F.set(t, { x: c.x + w / 2 - q.w / 2, y: c.y + (q.y - n.y), w: q.w, h: q.h }); }
  }
  for (const [id, c] of Object.entries(next.cards)) if (isOut(c) && F.has(id)) next.cards[id] = anchor(L, F, id, c, next);
  return anyHand(next) ? next : null;
}
function rootOf(L, n, id) { for (let p = n; p; ) { const o = p.owner || (p.kind === 'split' ? 's:' + p.scene : ''); if (!o) return false; if (o === id) return true; p = L.byId.get(o); } return false; }
function anchor(L, F, id, c, hand) {
  const b = F.get(id);
  let ref = '', best = -Infinity, below = Infinity;
  for (const [i, q] of F) {
    if (i === id || (!isOut(cardOf(hand, i)) && rootOf(L, L.byId.get(i), id))) continue;
    const bottom = q.y + q.h, over = q.x < b.x + b.w && b.x < q.x + q.w;
    if (/^[socv]:/.test(i) && bottom <= b.y + 0.5) { const k = bottom + (q.x < b.x + b.w + 40 && b.x < q.x + q.w + 40 ? 1e7 : 0); if (k > best) { best = k; ref = i; } }
    if (over && q.y >= b.y + b.h - 0.5) below = Math.min(below, q.y - b.y - b.h);
  }
  const r = ref ? F.get(ref) : null, out = { x: c.x, y: Math.round(b.y), w: c.w, ref, d: r ? r1(b.y - r.y - r.h) : 0, g: Math.round(Math.max(GAP, Math.min(STEP, below))), s: c.s };
  if (c.sw) out.sw = c.sw;
  return out;
}

// Ближайшее свободное место: boxes – [{ x, y, w, h }] (карточка и её хвост, от главной линии), skip – они сами
// → { dx, dy } – на сколько сдвинуть (0, 0 – место свободно)
export function freePlace(L, boxes, skip) {
  const m = boxes[0], all = cards(L).filter((n) => !skip.has(n.id)).map((n) => rel(L, n)).concat((L.adds || []).filter((b) => !skip.has(b.id)).map((b) => rel(L, b)), (L.labels || []).map((l) => ({ x: (l.mid ? l.x - l.w / 2 : l.x) - L.axis, y: l.y - (L.oy || 0) - 15, w: l.w, h: 19 })));
  const ok = (dx, dy) => boxes.every((b) => { const q = { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }; return all.every((o) => !(crossX(q, o, GAP - 0.5) && crossY(q, o, GAP - 0.5))); });
  if (ok(0, 0)) return { dx: 0, dy: 0 };
  const near = all.filter((o) => Math.abs(o.x + o.w / 2 - m.x - m.w / 2) < 1800 && o.y < m.y + m.h + 1800 && o.y + o.h > m.y - 1800), xs = new Set([0]), ys = new Set([0]);
  for (const o of near) for (const b of boxes) { xs.add(Math.round(o.x - b.w - GAP - b.x)); xs.add(Math.round(o.x + o.w + GAP - b.x)); ys.add(Math.round(o.y - b.h - GAP - b.y)); ys.add(Math.round(o.y + o.h + GAP - b.y)); }
  const list = [];
  for (const x of xs) for (const y of ys) list.push([x * x + y * y, x, y]);
  list.sort((a, b) => a[0] - b[0]);
  for (const [, dx, dy] of list) if (ok(dx, dy)) return { dx, dy };
  const low = Math.max(...all.map((o) => o.y + o.h));
  return { dx: 0, dy: Math.round(low + GAP - m.y) };
}

// Лёгкое прилипание к краям и серединам соседних карточек: → { dx, dy, lines: [{ x | y, a, b }] }; k – сколько это в размерах дерева
export function snap(L, box, skip, k) {
  const X = (b) => [b.x, b.x + b.w / 2, b.x + b.w], Y = (b) => [b.y, b.y + b.h / 2, b.y + b.h], bx = X(box), byy = Y(box);
  let sx = null, sy = null;
  for (const n of cards(L)) {
    if (skip.has(n.id) || n.y > box.y + box.h + 1200 || n.y + n.h < box.y - 1200) continue;
    const q = rel(L, n), nx = X(q), ny = Y(q);
    // край к краю, середина к середине
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if ((i === 1) !== (j === 1)) continue;
      const dx = nx[j] - bx[i], dy = ny[j] - byy[i];
      if (Math.abs(dx) <= k && (!sx || Math.abs(dx) < Math.abs(sx.d))) sx = { d: dx, x: nx[j], q };
      if (Math.abs(dy) <= k && (!sy || Math.abs(dy) < Math.abs(sy.d))) sy = { d: dy, y: ny[j], q };
    }
  }
  const dx = sx ? sx.d : 0, dy = sy ? sy.d : 0, lines = [];
  if (sx) lines.push({ x: sx.x, a: Math.min(sx.q.y, box.y + dy), b: Math.max(sx.q.y + sx.q.h, box.y + dy + box.h) });
  if (sy) lines.push({ y: sy.y, a: Math.min(sy.q.x, box.x + dx), b: Math.max(sy.q.x + sy.q.w, box.x + dx + box.w) });
  return { dx, dy, lines };
}

// Новые карточки, чей «родитель» стоит отдельно, – под ним, а не у его прежнего места в дереве
export function adopt(was, L, hand) {
  if (!anyHand(hand) || !was) return hand;
  let next = hand;
  for (const n of L.nodes) {
    if (was.byId.has(n.id) || !n.id.startsWith('s:') || cardOf(next, n.id)) continue;
    const a = L.arrows.find((q) => (q.tid || q.to) === n.id && q.kind !== 'far'), p = a ? L.byId.get(Array.isArray(a.from) ? a.from[0] : a.from) : null;
    if (!p || !isOut(cardOf(next, p.id))) continue;
    const q = rel(L, p), box = { x: Math.round(q.x + q.w / 2 - n.w / 2), y: Math.round(q.y + q.h + STEP), w: n.w, h: n.h }, f = freePlace(L, [box], withTail(L, next, [n.id]));
    next = commit(L, next, new Map([[n.id, { x: box.x + f.dx, y: box.y + f.dy }]]));
  }
  return next;
}

// ---------- те же карточки после правки текста ----------
// Сцену переименовали, вариант вставили, убрали или перенесли – карточки остаются на своих местах: старый id → новый
export function idMap(from, to) {
  const keys = new Map(), kf = Object.keys(from.scenes), kt = Object.keys(to.scenes), lost = kf.filter((k) => !own(to.scenes, k)), fresh = kt.filter((k) => !own(from.scenes, k));
  for (const k of kf) if (own(to.scenes, k)) keys.set(k, k);
  const sig = (s) => s.scenes, words = (st, k) => sig(st)[k].items.map((n) => JSON.stringify(n, (q, v) => (q === 'line' || q === 'target' ? undefined : v))), at = (st, k) => (st.sceneOrder || Object.keys(st.scenes)).indexOf(k);
  const pairs = [];
  for (const k of lost) for (const f of fresh) {
    const a = words(from, k), b = new Set(words(to, f)), hit = a.filter((x) => b.has(x)).length;
    pairs.push([(a.length ? hit / Math.max(a.length, b.size) : b.size ? 0 : 0.6) + (at(from, k) === at(to, f) ? 0.5 : 0), k, f]);
  }
  pairs.sort((a, b) => b[0] - a[0]);
  const used = new Set();
  for (const [p, k, f] of pairs) if (p >= 0.5 && !keys.has(k) && !used.has(f)) { keys.set(k, f); used.add(f); }
  // варианты: сначала те же слова в той же сцене, потом те же номера, потом – переехавшие в другую сцену
  const ops = (st) => { const m = new Map(); for (const k of Object.keys(st.scenes)) { const c = st.scenes[k].items.find((n) => n.t === 'choice'); if (c) m.set(k, c.options.map((o) => `${o.label}\u0001${o.say === undefined ? '' : JSON.stringify(o.say)}`)); } return m; };
  const A = ops(from), B = ops(to), opt = new Map(), taken = new Set();
  const give = (k, i, q, j) => { opt.set(`${k}:${i + 1}`, `${q}:${j + 1}`); taken.add(`${q}:${j}`); };
  for (const [k, l] of A) { const q = keys.get(k), m = q && B.get(q); if (m) l.forEach((x, i) => { const j = m[i] === x && !taken.has(`${q}:${i}`) ? i : m.findIndex((y, z) => y === x && !taken.has(`${q}:${z}`)); if (j >= 0) give(k, i, q, j); }); }
  for (const [k, l] of A) { const q = keys.get(k), m = q && B.get(q); l.forEach((x, i) => { if (!opt.has(`${k}:${i + 1}`) && m && m.length === l.length && !taken.has(`${q}:${i}`)) give(k, i, q, i); }); }
  for (const [k, l] of A) l.forEach((x, i) => { if (opt.has(`${k}:${i + 1}`)) return; for (const [q, m] of B) { const j = m.findIndex((y, z) => y === x && !taken.has(`${q}:${z}`)); if (j >= 0) { give(k, i, q, j); return; } } });
  return (id) => {
    const m = /^((?:end|broken|ref):)?(s|o|c|v|split):(.*)$/.exec(id);
    if (!m) return null;
    const [, pre = '', t, rest] = m, plus = /\+$/.test(rest) && pre ? '+' : '', body = plus ? rest.slice(0, -1) : rest;
    if (t === 's' || t === 'split') { const k = keys.get(body); return k ? `${pre}${t}:${k}${plus}` : null; }
    const n = /^(.*):(\d+)$/.exec(body);
    if (t === 'v') { const k = keys.get(n && keys.has(n[1]) ? n[1] : body); return k ? `${pre}v:${k}${n && keys.has(n[1]) ? ':' + n[2] : ''}${plus}` : null; }
    if (t === 'c') { const k = n && keys.get(n[1]); return k ? `${pre}c:${k}:${n[2]}${plus}` : null; }
    const o = opt.get(body);
    return o ? `${pre}o:${o}${plus}` : null;
  };
}
// Запись для нового текста; карточки, которых не стало, – долой
export function carry(hand, from, to) {
  if (!anyHand(hand) || !from || !to || from === to) return hand;
  const id = idMap(from, to), out = {};
  for (const [i, c] of Object.entries(hand.cards)) {
    const n = id(i);
    if (!n) continue;
    out[n] = c.ref ? Object.assign({}, c, { ref: id(c.ref) || '' }) : c;
  }
  const next = { v: 1, avail: hand.avail, cards: out };
  return anyHand(next) ? next : null;
}
// Карточку передвинули (before → after), а запись hand – для соседнего шага, где текст другой: то же движение и в ней
export function sameMove(hand, before, after) {
  const a = before ? before.cards : {}, b = after ? after.cards : {}, cards = Object.assign({}, hand ? hand.cards : {});
  for (const id of new Set(Object.keys(a).concat(Object.keys(b)))) {
    if (own(a, id) && own(b, id) && JSON.stringify(a[id]) === JSON.stringify(b[id])) continue;
    if (own(b, id)) cards[id] = b[id]; else delete cards[id];
  }
  const from = hand || after || before;
  return Object.keys(cards).length ? { v: 1, avail: from.avail, cards } : null;
}
