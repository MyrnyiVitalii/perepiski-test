// Карточки дерева двигают и растягивают руками (техзадание 17, раздел З): нажали на карточку и потянули – едет за мышью
// вместе со стрелками и «+», отпустили – стоит там же; за левый или правый край – шире и уже. Shift + щелчок – несколько
// карточек, Alt + стрелки – с клавиатуры, Esc – как было, Alt при перетаскивании – не прилипать.
// Только картинка дерева: текст серии здесь не меняется. Где кому стоять – shared/handplace.js; запись отдаём дереву (setHand).
import { h, clear } from './dom.js';
import { s } from './svg.js';
import { TT } from './tree-texts.js';
import { fitCard } from './cards.js';
import { cardOf, isOut, clampW, withTail, commit, freePlace, snap, relink } from './shared/handplace.js';

const MOVE = 5, SNAP = 6, STEP = 10;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// tree – дерево (tree.js): { host, view, board, layer, get(), hand(), setHand(запись, ключ), tryHand(запись, id), plusAt(места), finish(), picked() }
export function cardMove(tree) {
  const { host, view, board, layer } = tree;
  let d = null;             // тянем: { kind: 'move' | 'width', id, on, … }
  const many = new Set();   // выбранные вместе (Shift + щелчок)
  const say = h('div', { className: 'te-tip mv-say', role: 'status' });
  say.hidden = true;
  host.append(say);
  const node = (id) => tree.get().L.byId.get(id), el = (id) => tree.get().groups.get(id);
  const rel = (L, n) => ({ x: n.x - L.axis, y: n.y - L.oy, w: n.w, h: n.h });

  // ---------- несколько карточек ----------
  function paint() {
    for (const [id, g] of tree.get().groups) g.classList.toggle('msel', many.has(id));
    say.hidden = many.size < 2;
    say.textContent = many.size > 1 ? TT.picked(many.size) : '';
  }
  function toggle(n) {
    if (n.folded) return;
    const p = tree.picked();
    if (!many.size && p && p !== n.id && node(p)) many.add(p);
    if (many.has(n.id)) many.delete(n.id); else many.add(n.id);
    paint();
  }
  function clearMany() { if (many.size) { many.clear(); paint(); } }

  // ---------- края: ручки ширины у карточки под мышью ----------
  const grips = ['l', 'r'].map((side) => h('div', { className: 'c-wgrip ' + side, 'data-side': side, title: TT.widthTip }));
  let at = null;
  const canWiden = (n) => n && !n.folded && n.kind !== 'ref' && n.kind !== 'split';
  board.addEventListener('pointerover', (e) => {
    if (d || e.buttons || board.classList.contains('far')) return;
    const g = e.target.closest('.t-cards > [data-id]');
    if (!g || g === at || !canWiden(node(g.dataset.id))) return;
    at = g;
    g.append(...grips);
  });
  board.addEventListener('pointerleave', () => { if (!d) { at = null; for (const g of grips) g.remove(); } });

  // ---------- нажали ----------
  function down(e) {
    if (e.button || d || !e.target.closest) return false;
    const g = e.target.closest('.t-cards > [data-id]'), n = g && node(g.dataset.id);
    if (!n || n.folded) return false;
    const w = e.target.closest('.c-wgrip');
    if (w) e.preventDefault();
    d = { kind: w ? 'width' : 'move', side: w ? w.dataset.side : '', id: n.id, pid: e.pointerId, x: e.clientX, y: e.clientY, l: view.scrollLeft, t: view.scrollTop, on: false, raf: 0, alt: false, dx: 0, dy: 0 };
    for (const [k, fn] of LISTEN) document.addEventListener(k, fn, true);
    return true;
  }
  const LISTEN = [['pointermove', move], ['pointerup', up], ['pointercancel', () => stop()], ['keydown', esc]];
  function esc(e) { if (e.key === 'Escape' && d) { e.preventDefault(); e.stopPropagation(); const x = d; if (d.on) tree.onDragged(); stop(); if (x.on) { view.scrollLeft = x.l; view.scrollTop = x.t; } } }
  function move(e) {
    if (!d || e.pointerId !== d.pid) return;
    d.cx = e.clientX; d.cy = e.clientY; d.alt = e.altKey;
    if (!d.on) {
      if (Math.hypot(d.cx - d.x, d.cy - d.y) < (d.kind === 'width' ? 2 : MOVE)) return;
      if (!begin()) { stop(); return; }
    }
    e.preventDefault();
    if (!d.raf) d.raf = requestAnimationFrame(tick);
  }
  function begin() {
    if (!tree.finish()) return false; // открытое поле – «Готово»; карточки могли перерисоваться
    const { L } = tree.get(), n = L.byId.get(d.id);
    if (!n) return false;
    d.on = true;
    if (!many.has(d.id)) clearMany();
    d.hand = tree.hand();
    d.n = n;
    d.L = L;
    board.classList.add('cardmove');
    view.classList.add(d.kind === 'width' ? 'mv-width' : 'mv-move');
    try { view.setPointerCapture(d.pid); } catch { /* мышь уже отпустили */ }
    if (d.kind === 'width') { el(d.id).classList.add('c-move'); return true; }
    d.ids = many.size ? [...many].filter((i) => L.byId.has(i)) : [d.id];
    d.all = withTail(L, d.hand, d.ids);
    for (const i of d.all) el(i).classList.add('c-move');
    lift();
    return true;
  }
  // стрелки и «+» тех, кто едет, – на свой слой: каждый кадр меняются только они
  function lift() {
    const { L, svg, top } = tree.get(), group = (a) => a.merged || a.shared, ends = (a) => (Array.isArray(a.from) ? a.from : [a.from]).concat(a.tid || a.to);
    const mine = L.arrows.filter((a) => a.kind !== 'far' && ends(a).some((i) => d.all.has(i))), tos = new Set(mine.filter(group).map((a) => a.to));
    d.arrows = L.arrows.filter((a) => a.kind !== 'far' && (mine.includes(a) || (group(a) && tos.has(a.to))));
    d.gaps = L.gaps.filter((g) => g.kind !== 'option' ? g.from.some((i) => d.all.has(i)) || (g.to && d.all.has(g.to)) : d.all.has(g.from[0]));
    d.by = new Map(L.nodes.map((n) => [n.id, d.all.has(n.id) ? Object.assign({}, n, { o: { x: n.x, y: n.y, w: n.w, h: n.h, cx: n.cx } }) : n]));
    const off = new Set(d.arrows.map((a) => a.id));
    d.gone = [...svg.querySelectorAll('.lk')].filter((p) => off.has(p.dataset.id));
    for (const p of d.gone) p.classList.add('gone');
    d.dim = L.arrows.filter((a) => a.kind === 'far' && ends(a).some((i) => d.all.has(i))).map((a) => svg.querySelector(`.lk[data-id="${CSS.escape(a.id)}"]`)).filter(Boolean);
    for (const p of d.dim) p.classList.add('dim');
    d.g = s('g', { class: 'live-l' });
    svg.append(d.g);
    d.lines = s('g', { class: 'mv-lines' });
    top.append(d.lines);
  }
  function tick() {
    if (!d || !d.on) return;
    d.raf = 0;
    const go = edge();
    if (d.kind === 'width') width(); else drag();
    if (go) d.raf = requestAnimationFrame(tick);
  }
  // у края окна дерево едет само; взяли карточку уже у края – только когда мышь оттуда уходила
  function edge() {
    const r = view.getBoundingClientRect(), E = 44, sp = (v) => Math.max(-22, Math.min(22, Math.round(v / 3))), off = (p, a, b) => (p < a + E ? sp(p - a - E) : p > b - E ? sp(p - b + E) : 0);
    const dx = off(d.cx, r.left, r.right), dy = d.kind === 'width' ? 0 : off(d.cy, r.top, r.bottom), l = view.scrollLeft, t = view.scrollTop;
    if (!d.free) { const m = (p, a, b) => p > a + E && p < b - E; d.free = (m(d.cx, r.left, r.right) && m(d.cy, r.top, r.bottom)) || d.cx < r.left || d.cx > r.right || d.cy < r.top || d.cy > r.bottom; if (!d.free) return false; }
    if (dx) view.scrollLeft = l + dx;
    if (dy) view.scrollTop = t + dy;
    return view.scrollLeft !== l || view.scrollTop !== t;
  }
  const way = () => { const { z } = tree.get(); return { x: (d.cx - d.x + view.scrollLeft - d.l) / z, y: (d.cy - d.y + view.scrollTop - d.t) / z }; };
  function drag() {
    const { L, z } = tree.get(), p = way(), box = Object.assign(rel(L, d.n));
    box.x += p.x; box.y += p.y;
    const q = d.alt ? { dx: 0, dy: 0, lines: [] } : snap(L, box, d.all, SNAP / z);
    d.dx = Math.round(p.x + q.dx); d.dy = Math.round(p.y + q.dy);
    for (const i of d.all) {
      el(i).style.transform = `translate(${d.dx}px,${d.dy}px)`;
      const n = d.by.get(i);
      n.x = n.o.x + d.dx; n.cx = n.o.cx + d.dx; n.y = n.o.y + d.dy; n.in = { x: n.cx, y: n.y }; n.out = { x: n.cx, y: n.y + n.h };
    }
    clear(d.lines);
    for (const l of q.lines) d.lines.append(s('path', { class: 'mv-line', d: l.x !== undefined ? `M${l.x + L.axis},${l.a + L.oy - 14} V${l.b + L.oy + 14}` : `M${l.a + L.axis - 14},${l.y + L.oy} H${l.b + L.axis + 14}` }));
    const r = relink(d.arrows, d.gaps, d.by, L.nodes, true), kids = d.g.children;
    r.arrows.forEach((a, i) => {
      const k = kids[i] || d.g.appendChild(s('path', {}));
      k.setAttribute('class', `lk t-${a.kind}`);
      k.setAttribute('d', a.d);
      if (a.head) k.setAttribute('marker-end', `url(#tr-${a.kind})`); else k.removeAttribute('marker-end');
    });
    while (kids.length > r.arrows.length) kids[kids.length - 1].remove();
    tree.plusAt(r.gaps.map((g, i) => (g.kind === 'option' ? { id: g.id, x: d.gaps[i].x + d.dx, y: d.gaps[i].y + d.dy } : g)));
  }
  // ширина: своё место в дереве – карточка растёт в обе стороны от середины; стоит отдельно – только этим краем
  function width() {
    const p = way().x * (d.side === 'r' ? 1 : -1), c = cardOf(d.hand, d.id), out = isOut(c), w = clampW(d.n.w + (out ? p : 2 * p));
    if (w === d.w) return;
    d.w = w;
    const put = { w };
    if (out) put.x = d.side === 'l' ? c.x + c.w - w : c.x;
    fitCard(el(d.id), w);
    d.next = commit(d.L, d.hand, new Map([[d.id, put]]), [], tree.avail());
    tree.tryHand(d.next, d.id, true);
  }
  // убрать всё временное; back – карточки там же, где были
  function stop() {
    const x = d;
    d = null;
    for (const [k, fn] of LISTEN) document.removeEventListener(k, fn, true);
    if (!x) return null;
    cancelAnimationFrame(x.raf);
    board.classList.remove('cardmove');
    view.classList.remove('mv-width', 'mv-move');
    if (!x.on) return x;
    if (view.hasPointerCapture(x.pid)) view.releasePointerCapture(x.pid);
    for (const g of layer.querySelectorAll('.c-move')) { g.classList.remove('c-move'); g.style.transform = ''; }
    if (x.g) { x.g.remove(); x.lines.remove(); for (const p of x.gone) p.classList.remove('gone'); for (const p of x.dim) p.classList.remove('dim'); tree.plusAt(x.gaps); }
    // Esc – та же карточка прежней ширины
    if (x.kind === 'width' && !x.done) { const g = el(x.id); if (g) { fitCard(g, x.n.w); tree.tryHand(x.hand, x.id); } }
    return x;
  }
  function up(e) {
    if (!d || e.pointerId !== d.pid) return;
    if (!d.on) { const w = d.kind === 'width', id = d.id; stop(); if (w) { tree.onDragged(); twice(id); } return; }
    if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; if (d.kind === 'width') width(); else drag(); }
    d.done = true;
    tree.onDragged();
    const x = stop();
    if (x.kind === 'width') { if (x.next) tree.setHand(x.w === x.n.auto && !isOut(cardOf(x.hand, x.id)) ? commit(x.L, x.hand, new Map(), [x.id], tree.avail()) : x.next, '', x.hand); return; }
    if (x.dx || x.dy) place(x.ids, x.dx, x.dy, '');
  }
  // щёлкнули край дважды – обычная ширина
  let tap = { id: '', t: 0 };
  function twice(id) {
    const now = Date.now(), yes = tap.id === id && now - tap.t < 450;
    tap = { id, t: yes ? 0 : now };
    if (yes) usual(id);
  }
  function usual(id) {
    const { L } = tree.get(), n = L.byId.get(id), hand = tree.hand(), c = cardOf(hand, id);
    if (!c || c.w === n.auto) return;
    tree.setHand(isOut(c) ? commit(L, hand, new Map([[id, { w: n.auto, x: Math.round(c.x + (c.w - n.auto) / 2) }]])) : commit(L, hand, new Map(), [id]), '');
  }

  // Поставить карточки ids на (dx, dy) от того, где они сейчас: занято – на ближайшее свободное место
  function place(ids, dx, dy, key) {
    const { L } = tree.get(), hand = tree.hand(), all = withTail(L, hand, ids), lead = ids[0], list = [lead, ...[...all].filter((i) => i !== lead)].map((i) => { const b = rel(L, L.byId.get(i)); b.x += dx; b.y += dy; return b; });
    const f = freePlace(L, list, all), put = new Map(ids.map((i) => { const b = rel(L, L.byId.get(i)); return [i, { x: b.x + dx + f.dx, y: b.y + dy + f.dy }]; }));
    tree.setHand(commit(L, hand, put, [], tree.avail()), key);
    // заняли не то место, куда отпустили, – карточка туда доезжает, а не прыгает
    if ((f.dx || f.dy) && !calm()) for (const i of all) { const g = el(i); if (g && g.animate) g.animate([{ transform: `translate(${-f.dx}px,${-f.dy}px)` }, { transform: 'none' }], { duration: 170, easing: 'cubic-bezier(.2,.7,.2,1)' }); }
  }

  // ---------- клавиатура: Alt + стрелки двигают, Alt + Shift + влево и вправо – уже и шире ----------
  layer.addEventListener('keydown', (e) => {
    const g = e.target, id = g.parentNode === layer ? g.dataset.id : '', n = id && node(id);
    if (!n || n.folded || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape' && many.size) { e.preventDefault(); e.stopPropagation(); clearMany(); return; }
    const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!v || !e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    if (!tree.finish()) return;
    const { L } = tree.get(), hand = tree.hand();
    if (e.shiftKey) {
      if (!v[0] || !canWiden(n)) return;
      const c = cardOf(hand, id), w = clampW(n.w + v[0] * 20);
      if (w !== n.w) tree.setHand(commit(L, hand, new Map([[id, isOut(c) ? { w, x: Math.round(c.x - (w - n.w) / 2) } : { w }]]), [], tree.avail()), 'w:' + id);
    } else {
      const ids = many.has(id) ? [...many].filter((i) => L.byId.has(i)) : [id], all = withTail(L, hand, ids), list = [...all].map((i) => rel(L, L.byId.get(i)));
      // рядом занято – перешагнуть в ту же сторону
      let k = 1;
      while (k < 400 && !free(L, list, all, v[0] * STEP * k, v[1] * STEP * k)) k++;
      if (k < 400) place(ids, v[0] * STEP * k, v[1] * STEP * k, 'k:' + ids.join('|'));
    }
    const now = el(id);
    if (now) { now.focus({ preventScroll: true }); inView(now); }
  });
  function free(L, list, skip, dx, dy) { return list.every((b) => L.nodes.every((o) => skip.has(o.id) || !hits({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }, rel(L, o))) && (L.adds || []).every((o) => skip.has(o.id) || !hits({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }, rel(L, o)))); }
  const hits = (a, b) => a.x < b.x + b.w + 11.5 && b.x < a.x + a.w + 11.5 && a.y < b.y + b.h + 11.5 && b.y < a.y + a.h + 11.5;
  function inView(g) {
    const a = g.getBoundingClientRect(), b = view.getBoundingClientRect(), m = 20;
    if (a.width < b.width) { if (a.left < b.left + m) view.scrollLeft -= b.left + m - a.left; else if (a.right > b.right - m) view.scrollLeft += a.right - b.right + m; }
    if (a.top < b.top + m) view.scrollTop -= b.top + m - a.top; else if (a.bottom > b.bottom - m && a.height < b.height) view.scrollTop += a.bottom - b.bottom + m;
  }

  return {
    down, toggle, clear: clearMany,
    built() { for (const i of many) if (!node(i)) many.delete(i); if (at && !at.isConnected) at = null; paint(); },
    // «⋯» → «Вернуть на место»
    acts: (id) => (cardOf(tree.hand(), id) ? [{ act: 'put-back', label: TT.putBack, run: () => { const { L } = tree.get(); tree.setHand(commit(L, tree.hand(), new Map(), [id]), ''); } }] : []),
    busy: () => !!(d && d.on),
    close() { stop(); say.remove(); },
  };
}
