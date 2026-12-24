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

// ---------- кто за кем едет ----------
// Карточку унесли – всё, что идёт только после неё, едет за ней: дети держатся за карточку, а не за её старое место.
// Сцена, где пути сходятся, едет, когда унесли все пути к ней. Поставленные руками стоят, где поставили.
// loose – id отдельно стоящих → { of: Map(id → за кем едет: id отдельной карточки или ''; у неё самой – она сама),
// up: Map(id отдельной → за кем поехала бы она сама) }
export function followers(nodes, arrows, loose) {
  const by = new Map(nodes.map((n) => [n.id, n])), pre = new Map(nodes.map((n) => [n.id, []])), next = new Map(nodes.map((n) => [n.id, []]));
  const link = (f, t) => { if (f !== t && by.has(f) && by.has(t)) { pre.get(t).push(f); next.get(f).push(t); } };
  for (const n of nodes) { const p = n.owner || (n.kind === 'split' ? 's:' + n.scene : ''); if (p) link(p, n.id); }
  for (const a of arrows) {
    if (a.kind === 'far') continue;
    const t = a.tid || a.to, n = by.get(t);
    if (n && !n.owner) for (const f of Array.isArray(a.from) ? a.from : [a.from]) link(f, t);
  }
  const of = new Map(), up = new Map(), wait = new Map(nodes.map((n) => [n.id, pre.get(n.id).length]));
  // общий для двух групп: ближайшая карточка, за которой едут обе
  const both = (a, b) => { const l = new Set(); for (let x = a; x; x = up.get(x)) l.add(x); for (let x = b; x; x = up.get(x)) if (l.has(x)) return x; return ''; };
  const settle = (id) => {
    const l = pre.get(id);
    let g = l.length ? of.get(l[0]) || '' : '';
    for (let i = 1; g && i < l.length; i++) g = both(g, of.get(l[i]) || '');
    if (loose.has(id)) { up.set(id, g); g = id; }
    of.set(id, g);
  };
  const list = nodes.filter((n) => !wait.get(n.id)).map((n) => n.id);
  for (let i = 0; i < list.length; i++) { settle(list[i]); for (const t of next.get(list[i])) { const k = wait.get(t) - 1; wait.set(t, k); if (!k) list.push(t); } }
  for (const n of nodes) if (!of.has(n.id)) settle(n.id);
  return { of, up };
}
const outs = (nodes, hand) => new Set(nodes.filter((n) => isOut(cardOf(hand, n.id)) && !n.folded).map((n) => n.id));

// Поставить расставленные руками карточки: nodes уже разложены деревом (координаты от главной линии). За каждой – её дети,
// так же, как стояли бы под ней в дереве. Наезжает – нижняя уходит вниз вместе со всем, что ниже неё в её дереве
// (или в её ветке): порядок на глаз тот же, карточка, которую поставили, – на своём месте.
// → null (отдельно стоящих нет) или { arrows, gaps, jobs – стрелки в обход карточек }
export function applyHand(L, hand, real) {
  const { nodes, labels, adds } = L, by = new Map(nodes.map((n) => [n.id, n])), C = (n) => cardOf(hand, n.id);
  const ids = outs(nodes, hand);
  if (!ids.size) return null;
  const { of } = followers(nodes, L.arrows, ids), G = (n) => of.get(n.id), leads = [...ids].map((i) => by.get(i));
  for (const n of nodes) {
    n.o = { x: n.x, y: n.y, w: n.w, h: n.h, cx: n.cx };
    if (ids.has(n.id)) { const z = real(n), c = C(n); n.h = z.h; n.w = c.w; n.x = c.x; n.cx = r1(c.x + c.w / 2); }
  }
  for (const n of nodes) { const p = by.get(G(n)); if (p && p !== n) { n.cx = r1(p.cx + n.o.cx - p.o.cx); n.x = n.owner ? Math.round(n.cx - n.w / 2) : r1(n.o.x + p.cx - p.o.cx); } }
  // опора, которая сама держится за эту карточку (текст поменяли), – не опора
  const ref = new Map(), seat = (n) => { const r = by.get(C(n).ref); return r && r !== n ? r : null; };
  for (const n of leads) {
    const seen = new Set([n.id]);
    let r = seat(n), p = r;
    while (p) { const g = G(p); if (!g) break; if (seen.has(g)) { if (g === n.id) r = null; break; } seen.add(g); p = seat(by.get(g)); }
    ref.set(n.id, r);
  }
  const push = new Map(), extra = new Map(); // push: группа ('' – дерево) → [{ t – от какой высоты в дереве, d – на сколько ниже }]
  const down = (g, y) => { const l = push.get(g); return l ? l.reduce((s, p) => (y >= p.t ? s + p.d : s), 0) : 0; };
  function heights() {
    const at = new Map(), low = (n) => { const g = G(n), p = g && by.get(g); return p === n ? lead(n) + n.h : (p ? lead(p) + p.h - p.o.y - p.o.h : 0) + n.o.y + down(g, n.o.y) + n.h; };
    function lead(n) {
      if (at.has(n.id)) return at.get(n.id);
      const c = C(n), r = ref.get(n.id);
      at.set(n.id, c.y); // круг из опор: место от верха дерева
      const v = (r ? low(r) + c.d : c.y) + (extra.get(n.id) || 0);
      at.set(n.id, v);
      return v;
    }
    for (const n of nodes) n.y = r1(low(n) - n.h);
  }
  // сверху вниз: первая карточка, на которую кто-то наехал
  function hit() {
    const l = nodes.slice().sort((a, b) => a.y - b.y || (ids.has(b.id) ? 1 : 0) - (ids.has(a.id) ? 1 : 0) || (G(b) ? 1 : 0) - (G(a) ? 1 : 0));
    let open = [];
    for (const q of l) {
      let d = 0;
      open = open.filter((u) => u.y + u.h + 400 > q.y);
      for (const u of open) {
        if (G(u) === G(q) || !crossX(u, q, GAP - 1)) continue;
        const g = ids.has(u.id) && u.x < q.x + q.w && q.x < u.x + u.w ? Math.max(GAP, C(u).g) : GAP;
        d = Math.max(d, u.y + u.h + g - q.y);
      }
      if (d > 0.5) return { q, d };
      open.push(q);
    }
    return null;
  }
  for (let k = 0; k < 400; k++) {
    heights();
    const x = hit();
    if (!x) break;
    const g = G(x.q);
    if (g === x.q.id) extra.set(g, (extra.get(g) || 0) + x.d); else { if (!push.has(g)) push.set(g, []); push.get(g).push({ t: x.q.o.y, d: x.d }); }
  }
  for (const n of nodes) { n.in = { x: n.cx, y: n.y }; n.out = { x: n.cx, y: r1(n.y + n.h) }; }
  for (const l of labels) { const n = by.get(l.of); if (n) { l.x = r1(l.x + n.cx - n.o.cx); l.y = r1(l.y + n.y + n.h - n.o.y - n.o.h); } else l.y = r1(l.y + down('', l.y)); }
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
    const p = { x: port(a, src), y: src.out ? src.out.y : src.y + src.h }, q = { x: t.cx, y: t.y }, n = Object.assign({}, a, { from: src.id, d: bezD(p, q), a: { x: r1(p.x), y: r1(p.y) }, b: { x: r1(q.x), y: r1(q.y) }, head: true, merged: false, shared: false, loose: true });
    out.push(n);
    if (!quick && (q.y < p.y + 10 || crosses(p, q, nodes, src, t))) jobs.push(n);
    return n;
  };
  // у каждого варианта своя точка внизу карточки – она едет вместе с карточкой
  const port = (a, src) => (a.kind === 'branch' || a.kind === 'split' ? Math.min(src.x + src.w - 14, Math.max(src.x + 14, a.a.x + S(src)[0])) : src.cx);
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
// кто едет вместе с карточками ids: всё, что идёт только после них, – и поставленное руками тоже
export function withTail(L, hand, ids) {
  const out = new Set(ids), loose = outs(L.nodes, hand);
  for (const i of out) loose.add(i);
  const { of, up } = followers(L.nodes, L.arrows, loose);
  for (const n of L.nodes) for (let g = of.get(n.id); g; g = up.get(g)) if (out.has(g)) { out.add(n.id); break; }
  return out;
}
// Поставить карточки ids на (dx, dy) от того, где они сейчас; за ними – все их дети. Занято – ближайшее свободное место:
// его ищем для самих карточек и их хвостов («Конец серии»), дети, если тесно, раздвинут соседей.
// lay(запись) – раскладка с ней. Дерево без унесённой карточки оседает и может занять то самое место – тогда ищем ещё раз.
// → { hand, dx, dy – на сколько первая карточка сдвинулась на самом деле, all – кто ехал }
export function putCards(lay, L, hand, ids, dx, dy, avail = 0) {
  const at = (T) => { const b = rel(T, T.byId.get(ids[0])); return [b.x, b.y]; }, [x0, y0] = at(L), all = withTail(L, hand, ids);
  let best = null, T = L, h = hand, gx = dx, gy = dy;
  for (let k = 0; k < 4; k++) {
    const m = moveCards(T, h, ids, gx, gy, avail);
    h = m.hand; T = lay(h);
    const a = aim(T, h, m.want);
    if (a.off) { const t = lay(a.hand); if (aim(t, a.hand, m.want).off < a.off) { h = a.hand; T = t; } }
    const [x, y] = at(T), far = Math.hypot(x0 + dx - x, y0 + dy - y);
    if (!best || far < best.far - 1) best = { hand: h, dx: x - x0, dy: y - y0, all, far };
    if (far <= 1.5 || (!k && m.near.dx * m.near.dx + m.near.dy * m.near.dy >= (far - 1) * (far - 1))) break;
    gx = x0 + dx - x; gy = y0 + dy - y;
  }
  return best;
}
function moveCards(L, hand, ids, dx, dy, avail = 0) {
  const all = withTail(L, hand, ids), list = firm(L, ids, all).map((b) => ({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h })), f = freePlace(L, list, all), put = new Map();
  for (const i of all) if (ids.includes(i) || isOut(cardOf(hand, i))) { const n = L.byId.get(i), b = n ? rel(L, n) : null; if (b) put.set(i, { x: b.x + dx + f.dx, y: b.y + dy + f.dy }); }
  return { hand: commit(L, hand, put, [], avail), dx: dx + f.dx, dy: dy + f.dy, near: f, want: put };
}
// Опора карточки уехала вместе со своей веткой – карточка стоит не там, где отпустили: поправить её высоту.
// L – раскладка с записью hand, want – где хотели поставить → { hand, off – на сколько промахнулись }
function aim(L, hand, want) {
  const cards = Object.assign({}, hand.cards);
  let off = 0;
  for (const [id, p] of want) {
    const n = L.byId.get(id), c = cardOf(hand, id), d = n && isOut(c) ? Math.round(rel(L, n).y - p.y) : 0;
    if (Math.abs(d) > 1) { off = Math.max(off, Math.abs(d)); cards[id] = Object.assign({}, c, { y: c.y - d, d: r1(c.d - d) }); }
  }
  return { hand: off ? { v: 1, avail: hand.avail, cards } : hand, off };
}
// сами карточки и их хвосты; первая – та, за которую взялись
export function firm(L, ids, all) {
  const own1 = (n) => { for (let p = n; p; p = L.byId.get(p.owner || (p.kind === 'split' ? 's:' + p.scene : ''))) if (ids.includes(p.id)) return true; return false; };
  return [ids[0], ...L.nodes.filter((n) => n.id !== ids[0] && all.has(n.id) && own1(n)).map((n) => n.id)].map((i) => rel(L, L.byId.get(i)));
}
// Записать перестановку. put – Map(id → { x, y, w } – новое место от главной линии и верха дерева, или { w } – только ширина);
// drop – эти вернуть на место. Опоры (ref) у всех отдельных – заново, по тому, что видно сейчас
export function commit(L, hand, put, drop = [], avail = 0) {
  const next = { v: 1, avail: Math.round((hand && hand.avail) || avail), cards: Object.assign({}, hand ? hand.cards : {}) }, F = new Map(), gone = drop.length ? withTail(L, hand, drop) : new Set();
  for (const id of drop) delete next.cards[id];
  for (const n of cards(L)) if (!gone.has(n.id) || (isOut(cardOf(hand, n.id)) && !drop.includes(n.id))) F.set(n.id, rel(L, n));
  for (const [id, p] of put) {
    const n = L.byId.get(id), was = cardOf(hand, id);
    if (!n) continue;
    const w = p.w === undefined ? n.w : n.kind === 'ref' || n.kind === 'split' ? n.w : clampW(p.w);
    if (p.x === undefined && !isOut(was)) { if (n.kind !== 'ref' && n.kind !== 'split') next.cards[id] = { w }; continue; }
    const c = { x: Math.round(p.x === undefined ? was.x : p.x), y: Math.round(p.y === undefined ? n.y - (L.oy || 0) : p.y), w, s: isOut(was) ? was.s : Math.round(n.h) };
    if (isOut(was) ? was.sw : was) c.sw = isOut(was) ? was.sw : was.w;
    next.cards[id] = c;
    F.set(id, { x: c.x, y: c.y, w, h: p.h || n.h });
  }
  // дети – за карточкой
  const { of } = followers(L.nodes, L.arrows, outs(L.nodes, next));
  for (const n of L.nodes) { const g = of.get(n.id), p = put.get(g), a = p && g !== n.id && L.byId.get(g), b = a && F.get(g); if (b) { const q = rel(L, n), z = rel(L, a); F.set(n.id, { x: q.x + b.x + b.w / 2 - z.x - z.w / 2, y: q.y + b.y + b.h - z.y - z.h, w: q.w, h: q.h }); } }
  for (const [id, c] of Object.entries(next.cards)) if (isOut(c) && F.has(id)) next.cards[id] = anchor(L, F, id, c, of);
  return anyHand(next) ? next : null;
}
function anchor(L, F, id, c, of) {
  const b = F.get(id);
  let ref = '', best = -Infinity, below = Infinity;
  for (const [i, q] of F) {
    if (of.get(i) === id) continue; // своя же ветка – не опора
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
  const m = boxes[0], all = cards(L).filter((n) => !skip.has(n.id)).map((n) => rel(L, n)).concat((L.adds || []).filter((b) => !skip.has(b.id.slice(2, -1))).map((b) => rel(L, b)), (L.labels || []).filter((l) => !skip.has(l.of)).map((l) => ({ x: (l.mid ? l.x - l.w / 2 : l.x) - L.axis, y: l.y - (L.oy || 0) - 15, w: l.w, h: 19 })), L.chat && !skip.has(L.chat.to) ? [rel(L, L.chat)] : []);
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
