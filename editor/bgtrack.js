// Полоса фонов слева от дерева (техзадание 17, раздел А): как дорожка в монтажной программе, только сверху вниз. Один фон –
// один кусок своего цвета: от строки, где он начинается, до следующего. Полоса не едет вбок, вверх-вниз и по размеру – вместе
// с деревом; картинка куска держится в видимой части. Куски считает shared/bgflow.js (bgBlocks) – правило то же, что у читалки.
// Тянуть верхний край – перенести начало (та же правка, что «Передвинуть»), щелчок – «Заменить», «Убрать», пусто – «+ Фон».
import { h, clear } from './dom.js';
import { CT } from './card-texts.js';
import { bar, pickMedia, tip } from './pop.js';
import { bgFlow, bgBlocks } from './shared/bgflow.js';
import { innerNode } from './shared/kinds.js';
import { ifWords } from './shared/chatview.js';
import { named } from './shared/words.js';
import { rowOps, placeOk, wrapLike } from './shared/rowacts.js';
import { isFace } from './shared/mediause.js';

const WIDE = 120, SLIM = 84, NARROW_HOST = 700, THIN = 62; // уже THIN – кусок узкий: имя вдоль, картинка – в окошке рядом
const MAX_BLOCKS = 4000; // столько кусков у живой истории не бывает: дальше не рисуем, иначе страница встанет
const short = (f) => named(f) || String(f || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');

// tree – дерево (tree.js), m: { url(файл), edit – io правок или null, moveRow(откуда, куда) }
export function bgTrack(tree, m) {
  const { host, view, board } = tree;
  let blocks = [], els = [], drag = null, over = null;
  const inner = h('div', { className: 'bgc-in' }), plus = h('button', { className: 'bgc-plus', type: 'button', 'data-act': 'bg-add', text: CT.bgAdd });
  const col = h('div', { className: 'bgcol', role: 'group', 'aria-label': CT.bgCol }, inner, plus);
  // окошко рядом с полосой: картинка и имя целиком – у куска, где они не поместились (мышь или Tab на куске)
  const peek = h('div', { className: 'bgc-peek', 'aria-hidden': 'true' });
  peek.hidden = true;
  plus.hidden = true;
  host.append(col, peek);
  const PY = () => Math.round(tree.win().h / 2);
  const width = () => { const w = tree.win().host; return w && w < NARROW_HOST ? SLIM : WIDE; };
  const setW = () => host.style.setProperty('--bgcol', width() + 'px');
  setW();
  const can = () => !!(m.edit && tree.io().can && !tree.io().locked);

  function built() {
    setW();
    const { L, story } = tree.get();
    blocks = bgBlocks(L, bgFlow(story), story).blocks.slice(0, MAX_BLOCKS);
    const old = new Map(els.map((x) => [x.sig, x.el])), next = [];
    for (const b of blocks) {
      const cond = b.starts.length && b.starts.every((s) => s.cond) ? condOf(b.starts[0]) : '', sig = [b.file, b.ci, cond, b.id].join('|');
      let el = old.get(sig);
      if (el) old.delete(sig); else el = blockEl(b, cond);
      el.querySelectorAll('.bgc-edge').forEach((x) => x.remove());
      // тянут верхний край; тот же фон, поставленный ниже ещё раз, – не край
      if (can()) for (const s of b.starts.filter((q) => q.y < b.y1 + 4).slice(0, 1)) { const g = h('div', { className: 'bgc-edge', title: CT.bgStart, 'data-key': s.key, 'data-item': String(s.item) }); g.start = s; el.append(g); }
      el.b = b;
      next.push({ sig, el });
    }
    for (const el of old.values()) el.remove();
    els = next;
    for (const x of els) if (x.el.parentNode !== inner) inner.append(x.el);
    moved();
  }
  function condOf(s) { try { return ifWords(tree.get().story, tree.get().story.scenes[s.key].items[s.item].cond); } catch { return 'если …'; } }
  function blockEl(b, cond) {
    const pic = h('span', { className: 'bgc-pic' }), el = h('button', { className: 'bgc-b b' + (b.ci % 6), type: 'button', 'data-bg': b.file, 'data-act': 'bg-block', 'aria-label': `${CT.bg}: ${short(b.file)}${cond ? ', ' + cond : ''}` },
      h('span', { className: 'bgc-hold' }, pic, cond ? h('span', { className: 'bgc-q', text: 'если' }) : null, h('span', { className: 'bgc-n', text: short(b.file) }), cond ? h('span', { className: 'bgc-if', text: cond }) : null));
    el.cond = cond;
    Promise.resolve(m.url(b.file)).then((url) => {
      if (!url) { pic.classList.add('miss'); pic.textContent = CT.noFile; return; }
      const i = document.createElement('img');
      i.alt = ''; i.draggable = false;
      i.addEventListener('load', () => { el.ratio = i.naturalWidth / i.naturalHeight; if (el.isConnected) moved(); });
      i.src = url;
      pic.append(i);
    }, () => pic.classList.add('miss'));
    return el;
  }
  // места кусков и картинок: картинка – в видимой части своего куска
  function moved() {
    const { z } = tree.get(), W = width() - 10, H = tree.win().h, off = Math.round(H / 2) - view.scrollTop;
    inner.style.transform = `translateY(${off}px)`;
    const holds = []; // сначала всё пишем, потом меряем: иначе браузер пересчитывает место на каждом куске
    for (const { el } of els) {
      const b = el.b, w = W / b.tracks, y1 = b.y1 * z, hh = Math.max(6, (b.y2 - b.y1) * z - 3), y0 = Math.max(0, -off - y1 + 6), vis = Math.min(hh, H - off - y1) - y0;
      Object.assign(el.style, { top: y1 + 'px', height: hh + 'px', left: 5 + b.track * w + 'px', width: w - (b.tracks > 1 ? 3 : 0) + 'px' });
      const hold = el.firstChild, pic = hold.firstChild, pw = w - (b.tracks > 1 ? 3 : 0) - 8, room = Math.min(hh - 8, Math.max(vis, 60) - 8), ph = Math.min(pw / (el.ratio || 9 / 16), H * 0.45, room - 34);
      pic.style.height = Math.max(0, ph) + 'px';
      const thin = w < THIN, name = hold.querySelector('.bgc-n');
      el.classList.toggle('thin', thin);
      name.style.maxHeight = thin ? Math.max(14, Math.min(hh, Math.max(vis, 60)) - (el.cond ? 30 : 12)) + 'px' : '';
      pic.hidden = thin || ph < 40;
      hold.hidden = hh < 18;
      holds.push([hold, y0, hh]);
      for (const g of el.querySelectorAll('.bgc-edge')) g.style.top = Math.max(-3, (g.start.y - b.y1) * z - 3) + 'px';
    }
    const tall = holds.map(([hold]) => hold.offsetHeight);
    holds.forEach(([hold, y0, hh], i) => { hold.style.top = Math.max(3, Math.min(y0, hh - tall[i] - 5)) + 'px'; });
    if (!drag) idle();
    shut();
  }
  // окошко куска: рядом с полосой, у видимой части куска
  const shut = () => { peek.hidden = true; };
  function open(el) {
    const cut = (s) => { const x = el.querySelector(s); return !!x && x.scrollHeight > x.clientHeight + 1; };
    if (drag || !el.isConnected || !(el.classList.contains('thin') || cut('.bgc-n') || cut('.bgc-if') || el.querySelector('.bgc-pic').hidden)) { shut(); return; }
    const img = el.querySelector('.bgc-pic img'), pic = img ? img.cloneNode() : h('span', { className: 'bgc-pk0', text: el.querySelector('.bgc-pic.miss') ? CT.noFile : '' });
    clear(peek).append(pic, h('b', { text: short(el.b.file) }), el.cond ? h('i', { text: el.cond }) : '');
    peek.hidden = false;
    const a = el.getBoundingClientRect(), r = host.getBoundingClientRect(), H = tree.win().h;
    peek.style.left = width() + 8 + 'px';
    peek.style.top = Math.max(8, Math.min(Math.max(a.top, r.top) - r.top + 8, H - (img && el.ratio ? 150 / el.ratio + 70 : peek.offsetHeight) - 8)) + 'px';
  }
  inner.addEventListener('pointerover', (e) => { const el = e.target.closest('.bgc-b'); if (el && !e.buttons) open(el); });
  inner.addEventListener('focusin', (e) => { const el = e.target.closest('.bgc-b'); if (el && el.matches(':focus-visible')) open(el); });
  inner.addEventListener('focusout', shut);
  inner.addEventListener('pointerdown', shut);
  col.addEventListener('pointerleave', shut);
  // фонов нет совсем – «+ Фон» видно сразу, у первой сцены
  function idle() { plus.hidden = blocks.length > 0 || !can(); if (!plus.hidden) plus.style.top = '14px'; }
  // карточка под мышью или выбранная → её кусок; кусок под мышью → его карточки
  function light(id) { for (const { el } of els) el.classList.toggle('on', !!id && el.b.nodes.includes(id)); }
  function cards(b) {
    const { groups } = tree.get();
    for (const [i, g] of groups) g.classList.toggle('bg-lit', !!b && b.nodes.includes(i));
  }

  // место под высотой cy: карточка сцены на этой высоте (ближе к столбику near) и строка в ней
  function spot(cx, cy, near) {
    const direct = cx > view.getBoundingClientRect().left ? tree.rowTarget(cx, cy, null) : null;
    if (direct) return direct;
    const { L, z } = tree.get(), r = board.getBoundingClientRect(), y = (cy - r.top) / z, n0 = near && L.byId.get(near);
    let best = null, bd = Infinity;
    for (const n of L.nodes) {
      if (!n.id.startsWith('s:') || n.kind === 'vote') continue;
      const d = (y < n.y ? n.y - y : y > n.y + n.h ? y - n.y - n.h : 0) * 1000 + Math.abs(n.cx - (n0 ? n0.cx : L.axis));
      if (d < bd) { bd = d; best = n; }
    }
    if (!best) return null;
    return tree.rowTarget(r.left + best.cx * z, r.top + Math.max(best.y + 1, Math.min(best.y + best.h - 1, y)) * z, null);
  }
  col.addEventListener('pointermove', (e) => {
    if (drag) return;
    const el = e.target.closest('.bgc-b'), b = el ? el.b : null;
    if (b !== over) { over = b; cards(b); }
    if (e.target === plus) return;
    plus.hidden = !!b || !can();
    if (!plus.hidden) plus.style.top = e.clientY - col.getBoundingClientRect().top - 15 + 'px';
  });
  col.addEventListener('pointerleave', () => { if (drag) return; over = null; cards(null); idle(); });
  // колесо над полосой двигает дерево
  col.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey) view.dispatchEvent(new WheelEvent('wheel', e)); else { view.scrollTop += e.deltaMode ? e.deltaY * 30 : e.deltaY; view.scrollLeft += e.deltaX; } }, { passive: false });

  plus.addEventListener('click', (e) => { const t = spot(e.clientX, e.clientY, null); if (t) addAt(t, plus); });
  function addAt(t, at) {
    const io = tree.io(), L = io.items(t.key);
    let after = t.after;
    while (L && after >= -1 && !placeOk(L, after)) after--;
    if (!L || after < -1) { tip(at, CT.noPlace); return; }
    const go = (file) => { const r = io.op(rowOps.insert(L, tree.get().story.scenes[t.key].name, after, { t: 'bg', file }), after + 1); if (!r.ok) tip(col, r.msg || CT.refused); };
    pickMedia(at, { title: CT.bgPick, kinds: 'pictures', skip: (n) => isFace(tree.get().story, n), side: 'right', assets: io.assets, media: m.url, run: go, own: io.ownPic ? () => io.ownPic(go) : null, none: { label: CT.bgNone, run: () => go('') } });
  }
  inner.addEventListener('click', (e) => {
    const el = e.target.closest('.bgc-b');
    if (!el || (drag && drag.on)) return;
    const b = el.b, io = tree.io(), { z, story } = tree.get();
    if (!io || !can()) { if (io) tip(el, io.locked ? CT.locked : io.why || CT.readOnly); return; }
    if (!tree.finish()) return;
    const y = e.clientY ? (e.clientY - board.getBoundingClientRect().top) / z : b.y1;
    // чем поставлен: ближайшее начало выше места щелчка; в этом куске начала нет – последнее такое же выше
    const all = blocks.filter((q) => q.file === b.file).flatMap((q) => q.starts).sort((p, q) => p.y - q.y), s = all.filter((q) => q.y <= y + 1).pop() || b.starts[0] || all[0];
    const at = { x: el.getBoundingClientRect().right + 6, y: Math.max(e.clientY || 0, el.getBoundingClientRect().top + 8) };
    const L = s && io.items(s.key), node = s && story.scenes[s.key].items[s.item], name = s && story.scenes[s.key].name, t = spot(col.getBoundingClientRect().left, at.y, s && s.node);
    bar(at, [
      s && { act: 'bg-replace', label: CT.replace, run: () => pickMedia(at, { title: CT.bgPick, kinds: 'pictures', skip: (n) => isFace(story, n), cur: innerNode(node).file, assets: io.assets, media: m.url, side: 'right', run: (file) => { if (file === b.file) return; const r = io.op(rowOps.set(L, name, s.item, wrapLike(node, { t: 'bg', file })), s.item); if (!r.ok) tip(at, r.msg); } }) },
      s && { act: 'bg-remove', label: CT.remove, danger: true, run: () => { const r = io.op(rowOps.remove(L, name, s.item), s.item); if (!r.ok) tip(at, r.msg); } },
      t && { act: 'bg-here', label: CT.bgAdd + ' с этого места', run: () => addAt(t, at) },
    ], `${CT.bg}: ${short(b.file)}`);
  });

  // ---------- край куска: тянуть начало фона ----------
  inner.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.bgc-edge');
    if (!g || e.button || !can()) return;
    e.preventDefault(); e.stopPropagation();
    if (!tree.finish()) return;
    drag = { s: g.start, el: g.closest('.bgc-b'), y: e.clientY, x: e.clientX, on: false, to: null, raf: 0 };
    for (const [n, f] of LISTEN) document.addEventListener(n, f, true);
  });
  const LISTEN = [['pointermove', move], ['pointerup', up], ['pointercancel', () => end()], ['keydown', (e) => { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); end(); } }]];
  function end() {
    const d = drag;
    drag = null;
    for (const [n, f] of LISTEN) document.removeEventListener(n, f, true);
    if (d) { cancelAnimationFrame(d.raf); tree.dropHint(null); view.classList.remove('t-rowdrag'); col.classList.remove('drag'); d.el.classList.remove('pull'); }
    return d;
  }
  function track() { drag.to = spot(drag.x, drag.y, drag.s.node); tree.dropHint(drag.to); }
  function move(e) {
    if (!drag) return;
    if (!drag.on) { if (Math.abs(e.clientY - drag.y) + Math.abs(e.clientX - drag.x) < 4) return; drag.on = true; col.classList.add('drag'); view.classList.add('t-rowdrag'); drag.el.classList.add('pull'); cards(drag.el.b); }
    e.preventDefault();
    drag.x = e.clientX; drag.y = e.clientY;
    track();
    if (!drag.raf) drag.raf = requestAnimationFrame(edge);
  }
  function edge() {
    if (!drag || !drag.on) return;
    drag.raf = 0;
    const r = view.getBoundingClientRect(), d = drag.y < r.top + 48 ? -14 : drag.y > r.bottom - 48 ? 14 : 0, t = view.scrollTop;
    if (!d) return;
    view.scrollTop = t + d;
    if (view.scrollTop !== t) track();
    drag.raf = requestAnimationFrame(edge);
  }
  function up() {
    const d = end();
    cards(null);
    if (!d || !d.on) return;
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', stop, true);
    setTimeout(() => window.removeEventListener('click', stop, true), 0);
    if (d.to) m.moveRow({ key: d.s.key, item: d.s.item }, d.to);
  }
  return { built, moved, light, busy: () => !!drag, get blocks() { return blocks; }, close() { end(); clear(col).remove(); peek.remove(); } };
}
