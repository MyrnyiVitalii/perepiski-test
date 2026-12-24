// Полоса фонов слева от дерева (техзадание 17, раздел А): как дорожка в монтажной программе, только сверху вниз. Один фон –
// один кусок своего цвета: от строки, где он начинается, до следующего. Полоса не едет вбок, вверх-вниз и по размеру – вместе
// с деревом; картинка куска держится в видимой части. Куски считает shared/bgflow.js (bgBlocks) – правило то же, что у читалки.
// Границы ставятся только здесь (техзадание 23, пункт 1): щелчок по пустому месту – фон отсюда; щелчок по куску – он выбран:
// ручки сверху и снизу и панель «Чуть выше», «Чуть ниже», «Заменить», «Убрать». Тянуть край или стрелки ↑ ↓ – граница встаёт
// между сообщениями, где именно – показывает линия через карточку. Нижний край – это начало следующего фона или «без фона».
import { h, clear } from './dom.js';
import { CT } from './card-texts.js';
import { pickMedia, tip } from './pop.js';
import { bgFlow, bgBlocks, bgNext, bgStep, sceneEnd } from './shared/bgflow.js';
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
  let blocks = [], els = [], drag = null, over = null, starts = [];
  let sel = null, want = null; // выбран кусок: { b, s – строка его начала, edge – 'top' | 'low', y – где щёлкнули }; want – что выбрать после правки
  const inner = h('div', { className: 'bgc-in' }), plus = h('button', { className: 'bgc-plus', type: 'button', 'data-act': 'bg-add', text: CT.bgAdd });
  const col = h('div', { className: 'bgcol', role: 'group', 'aria-label': CT.bgCol }, inner, plus);
  // окошко рядом с полосой: картинка и имя целиком – у куска, где они не поместились (мышь или Tab на куске)
  const peek = h('div', { className: 'bgc-peek', 'aria-hidden': 'true' });
  // панель выбранного куска: стоит рядом с полосой и не уезжает, пока его двигают
  const say = h('b', { className: 'bgc-say' }), pb = (act, text, cls) => h('button', { className: 'bgc-bb' + (cls || ''), type: 'button', 'data-act': act, text });
  const up1 = pb('bg-up', CT.bgUp), down1 = pb('bg-down', CT.bgDown), here = pb('bg-here', CT.bgHere), change = pb('bg-replace', CT.replace), off = pb('bg-remove', CT.remove, ' danger');
  const panel = h('div', { className: 'bgc-panel', role: 'group', 'aria-label': CT.bg }, say, up1, down1, change, off, here);
  peek.hidden = true;
  plus.hidden = true;
  panel.hidden = true;
  host.append(col, peek, panel);
  const PY = () => Math.round(tree.win().h / 2);
  const width = () => { const w = tree.win().host; return w && w < NARROW_HOST ? SLIM : WIDE; };
  const setW = () => host.style.setProperty('--bgcol', width() + 'px');
  setW();
  const can = () => !!(m.edit && tree.io().can && !tree.io().locked);

  function built() {
    setW();
    const { L, story } = tree.get();
    const all = bgBlocks(L, bgFlow(story), story);
    blocks = all.blocks.slice(0, MAX_BLOCKS);
    starts = all.starts;
    const old = new Map(els.map((x) => [x.sig, x.el])), next = [];
    for (const b of blocks) {
      const cond = b.starts.length && b.starts.every((s) => s.cond) ? condOf(b.starts[0]) : '', sig = [b.file, b.ci, cond, b.id].join('|');
      let el = old.get(sig);
      if (el) old.delete(sig); else el = blockEl(b, cond);
      el.querySelectorAll('.bgc-edge').forEach((x) => x.remove());
      // тянут верхний край; тот же фон, поставленный ниже ещё раз, – не край
      if (can()) for (const s of b.starts.filter((q) => q.y < b.y1 + 4).slice(0, 1)) el.append(edgeEl('top', s));
      el.b = b;
      next.push({ sig, el });
    }
    for (const el of old.values()) el.remove();
    els = next;
    for (const x of els) if (x.el.parentNode !== inner) inner.append(x.el);
    again();
    moved();
  }
  function edgeEl(edge, s) {
    const g = h('div', { className: 'bgc-edge ' + (edge === 'low' ? 'low' : 'first'), title: edge === 'top' ? CT.bgStart : CT.bgLowTip, 'data-key': s ? s.key : null, 'data-item': s ? String(s.item) : null });
    g.start = s; g.edge = edge;
    return g;
  }

  // ---------- выбранный кусок ----------
  const elOf = (b) => { const x = els.find((q) => q.el.b === b); return x ? x.el : null; };
  // чем поставлен кусок у высоты y: ближайшее начало выше; в самом куске начала нет – последнее такое же выше
  function startOf(b, y) {
    const all = starts.filter((q) => q.file === b.file).sort((p, q) => p.y - q.y);
    return all.filter((q) => q.y <= y + 1).pop() || b.starts[0] || all[0] || null;
  }
  function choose(b, s, edge = 'top', y = b.y1) {
    unmark();
    sel = { b, s, edge, y, file: b.file };
    mark();
    panelAt();
  }
  function unmark() {
    for (const { el } of els) { el.classList.remove('sel'); el.removeAttribute('aria-pressed'); for (const g of el.querySelectorAll('.bgc-edge.low')) g.remove(); for (const g of el.querySelectorAll('.bgc-edge')) g.classList.remove('now'); }
    line(null);
  }
  function mark() {
    const el = sel && elOf(sel.b); // правку не приняли, а куска уже нет
    if (!el || !can()) return;
    el.classList.add('sel');
    el.setAttribute('aria-pressed', 'true');
    sel.next = bgNext(sel.b, starts);
    el.append(edgeEl('low', sel.next));
    for (const g of el.querySelectorAll('.bgc-edge')) g.classList.toggle('now', g.edge === sel.edge && (g.edge === 'low' || g.start === sel.s || !sel.s));
    say.textContent = sel.edge === 'low' ? CT.bgLow : CT.bgTop;
    up1.disabled = !stepTo(-1);
    down1.disabled = !stepTo(1);
    change.disabled = off.disabled = !sel.s;
    line(border());
  }
  // где сейчас граница, которую двигают: { node, y } – линия через карточку
  function border() {
    if (sel.edge === 'top') return sel.s ? { node: sel.s.node, y: sel.s.y } : null;
    const low = sel.b.spans.reduce((p, q) => (!p || q.y2 >= p.y2 ? q : p), null);
    return sel.next ? { node: sel.next.node, y: sel.next.y } : low ? { node: low.node, y: Math.min(low.y2, sel.b.y2) } : null;
  }
  // откуда шагает граница: строка «фон» или, если снизу ничего не стоит, конец последней сцены куска
  function place() {
    if (sel.edge === 'top') return sel.s ? { key: sel.s.key, item: sel.s.item } : null;
    if (sel.next) return { key: sel.next.key, item: sel.next.item };
    const { L, story } = tree.get(), low = sel.b.spans.reduce((p, q) => { const n = L.byId.get(q.node); return n && n.id.startsWith('s:') && n.key && (!p || q.y2 >= p.y2) ? { y2: q.y2, key: n.key } : p; }, null);
    return low && story.scenes[low.key] ? { key: low.key, item: sceneEnd(story.scenes[low.key]) } : null;
  }
  const stepTo = (dir) => { const at = place(); return at && (dir < 0 || sel.edge === 'top' || sel.next) ? bgStep(tree.get().story, at, dir) : null; };
  function step(dir) {
    if (!sel || !can()) return;
    const to = stepTo(dir);
    if (!to) { tip(elOf(sel.b) || col, CT.bgEdgeNo); return; }
    if (tree.finish()) shift(to);
  }
  // передвинуть выбранную границу на место to { key, after }; после правки выбран тот же кусок, переписка – у этого места
  function shift(to) {
    const s = sel.edge === 'top' ? sel.s : sel.next, file = sel.file, land = s && s.key === to.key && to.after > s.item ? to.after : to.after + 1;
    want = { file, edge: sel.edge, y: sel.b.y1, at: { file: s ? s.file : '', key: to.key, item: land }, s: sel.edge === 'top' ? null : sel.s };
    const r = s ? m.moveRow({ key: s.key, item: s.item }, to) : put(to, '');
    if (!r || !r.ok) { want = null; mark(); }
  }
  function put(t, file, at) {
    const io = tree.io(), L = io.items(t.key);
    let after = t.after;
    while (L && after >= -1 && !placeOk(L, after)) after--;
    if (!L || after < -1) { tip(at || col, CT.noPlace); return null; }
    const r = io.op(rowOps.insert(L, tree.get().story.scenes[t.key].name, after, { t: 'bg', file }), after + 1);
    if (!r.ok) tip(at || col, r.msg || CT.refused);
    return r;
  }
  // живая переписка – к первому сообщению у границы
  function follow({ key, item }) {
    const io = tree.io(), items = (tree.get().story.scenes[key] || { items: [] }).items, isMsg = (n) => { const x = n && innerNode(n); return !!x && !['bg', 'room'].includes(x.t); };
    let i = item;
    while (items[i] && !isMsg(items[i])) i++;
    if (!items[i]) for (i = item; i >= 0 && !isMsg(items[i]); i--);
    if (i >= 0 && io && io.select) io.select(key, i);
  }
  // дерево перерисовали: выбран тот же кусок (или тот, что только что поставили)
  function again() {
    const w = want, was = sel, held = col.contains(document.activeElement) || panel.contains(document.activeElement) || (document.activeElement === document.body && !!was);
    unmark();
    if (!w && !was) return;
    want = null;
    const near = (l, y) => l.slice().sort((p, q) => Math.abs(p.y1 - y) - Math.abs(q.y1 - y))[0];
    let b = null, s = null;
    if (w && w.at) {
      const x = starts.find((q) => q.key === w.at.key && q.item === w.at.item && q.file === w.at.file) || starts.filter((q) => q.file === w.at.file && q.key === w.at.key).sort((p, q) => Math.abs(p.item - w.at.item) - Math.abs(q.item - w.at.item))[0];
      if (x && w.edge === 'top') { s = x; b = blocks.find((q) => q.starts.includes(x)); } else if (x) b = blocks.find((q) => q.file === w.file && Math.abs(q.y2 - x.y) < 1.5);
    }
    const file = w ? w.file : was.file, y = w ? w.y : was.b.y1;
    if (!b) b = near(blocks.filter((q) => q.file === file), y);
    if (!b) { sel = null; panel.hidden = true; return; }
    const edge = w ? w.edge : was.edge;
    sel = { b, s: s || startOf(b, b.y1 + 2), edge, y: b.y1, file: b.file };
    mark();
    if (w) { seeLine(); if (w.at) setTimeout(() => { if (col.isConnected) follow(w.at); }, 0); } // дерево уже с новым текстом – переписка туда же
    if (held) { const el = elOf(b); if (el && !panel.contains(document.activeElement)) el.focus({ preventScroll: true }); }
  }
  // граница ушла за край окна – подвинуть дерево
  function seeLine() {
    const q = border(), { z } = tree.get();
    if (!q) return;
    const y = (board.getBoundingClientRect().top - view.getBoundingClientRect().top) + q.y * z, H = view.clientHeight;
    if (y < 60) view.scrollTop += y - 60; else if (y > H - 60) view.scrollTop += y - H + 60;
  }
  function drop() { if (!sel) return; unmark(); sel = null; panel.hidden = true; }
  function panelAt() {
    panel.hidden = !sel || !can();
    if (panel.hidden) return;
    const r = host.getBoundingClientRect(), y = board.getBoundingClientRect().top + (sel.edge === 'top' ? Math.max(sel.b.y1, 0) : sel.b.y2) * tree.get().z - r.top, H = tree.win().h;
    panel.classList.remove('row');
    const left = width() + 10, top0 = Math.round(Math.max(8, Math.min(y - 20, H - panel.offsetHeight - 8))), p = { x: left + panel.offsetWidth + 6, y1: top0, y2: top0 + panel.offsetHeight };
    // рядом с полосой карточка – панель легла бы на её слова: тогда она строкой внизу
    let over = false;
    for (const g of tree.get().groups.values()) { const q = g.getBoundingClientRect(); if (q.left - r.left < p.x && q.right - r.left > left && q.top - r.top < p.y2 && q.bottom - r.top > p.y1) { over = true; break; } }
    panel.classList.toggle('row', over);
    panel.style.left = left + 'px';
    panel.style.top = (over ? Math.round(H - panel.offsetHeight - 10) : top0) + 'px';
  }
  // линия границы: от полосы через карточку – видно, между какими сообщениями она прошла
  function line(t) { tree.bgLine(t); }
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
      for (const g of el.querySelectorAll('.bgc-edge')) g.style.top = (g.edge === 'low' ? hh - 6 : Math.max(-3, (g.start.y - b.y1) * z - 3)) + 'px';
    }
    const tall = holds.map(([hold]) => hold.offsetHeight);
    holds.forEach(([hold, y0, hh], i) => { hold.style.top = Math.max(3, Math.min(y0, hh - tall[i] - 5)) + 'px'; });
    if (!drag) idle(); else if (drag.on) track();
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
    plus.hidden = !!b || !!e.target.closest('.bgc-edge') || !can();
    if (!plus.hidden) plus.style.top = e.clientY - col.getBoundingClientRect().top - 15 + 'px';
  });
  col.addEventListener('pointerleave', () => { if (drag) return; over = null; cards(null); idle(); });
  // колесо над полосой двигает дерево
  col.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey) view.dispatchEvent(new WheelEvent('wheel', e)); else { view.scrollTop += e.deltaMode ? e.deltaY * 30 : e.deltaY; view.scrollLeft += e.deltaX; } }, { passive: false });

  // пустое место полосы – фон начнётся здесь (кнопка «+ Фон» под мышью – то же самое)
  col.addEventListener('click', (e) => {
    if (e.target.closest('.bgc-b') || !can() || (drag && drag.on)) return;
    if (!tree.finish()) return;
    drop();
    const t = spot(e.clientX, e.clientY || plus.getBoundingClientRect().top + 15, null);
    if (t) { line(t); addAt(t, plus.hidden ? { x: e.clientX, y: e.clientY } : plus); }
  });
  function addAt(t, at) {
    const io = tree.io();
    const go = (file) => { if (file) want = { file, edge: 'top', y: t.y, at: { file, key: t.key, item: t.after + 1 } }; const r = put(t, file); if (!r || !r.ok) { want = null; return; } if (sel) panelAt(); };
    pickMedia(at, { title: CT.bgPick, kinds: 'pictures', skip: (n) => isFace(tree.get().story, n), side: 'right', assets: io.assets, media: m.url, run: go, onClose: () => { if (!sel) line(null); }, own: io.ownPic ? () => io.ownPic(go) : null, none: { label: CT.bgNone, run: () => go('') } });
  }
  inner.addEventListener('click', (e) => {
    const el = e.target.closest('.bgc-b');
    if (!el || (drag && drag.on)) return;
    const b = el.b, io = tree.io(), { z } = tree.get(), g = e.target.closest('.bgc-edge');
    if (!io || !can()) { if (io) tip(el, io.locked ? CT.locked : io.why || CT.readOnly); return; }
    if (!tree.finish()) return;
    const y = e.clientY ? (e.clientY - board.getBoundingClientRect().top) / z : b.y1;
    choose(b, startOf(b, y), g ? g.edge : 'top', y);
  });
  // ---------- панель: «Чуть выше», «Чуть ниже», «Заменить», «Убрать», «Новый фон отсюда» ----------
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  panel.addEventListener('click', (e) => {
    const x = e.target.closest('button'), io = tree.io();
    if (!x || !sel || !io || !tree.finish()) return;
    const act = x.dataset.act, { s, b } = sel;
    if (act === 'bg-up') step(-1);
    else if (act === 'bg-down') step(1);
    else if (act === 'bg-here') { const t = spot(col.getBoundingClientRect().left, board.getBoundingClientRect().top + sel.y * tree.get().z, s && s.node); if (t) addAt(t, panel); } else if (s) {
      const { story } = tree.get(), L = io.items(s.key), node = story.scenes[s.key].items[s.item], name = story.scenes[s.key].name;
      if (act === 'bg-remove') { const was = sel; drop(); const r = io.op(rowOps.remove(L, name, s.item), s.item); if (!r.ok) { sel = was; mark(); panelAt(); tip(panel, r.msg); } } else pickMedia(panel, { title: CT.bgPick, kinds: 'pictures', skip: (n) => isFace(story, n), cur: innerNode(node).file, assets: io.assets, media: m.url, side: 'right', run: (file) => { if (file === b.file) return; want = { file, edge: 'top', y: b.y1, at: { file, key: s.key, item: s.item } }; const r = io.op(rowOps.set(L, name, s.item, wrapLike(node, { t: 'bg', file })), s.item); if (!r.ok) { want = null; tip(panel, r.msg); } } });
    }
  });
  // стрелки ↑ ↓ двигают границу, ← → – другая граница, Delete – убрать, Esc – готово
  function onKey(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const el = document.activeElement && document.activeElement.closest('.bgc-b');
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && (sel || el)) {
      e.preventDefault(); e.stopPropagation();
      if (!can()) return;
      if (!sel || (el && el.b !== sel.b)) choose(el.b, startOf(el.b, el.b.y1 + 2));
      step(e.key === 'ArrowUp' ? -1 : 1);
    } else if (sel && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); e.stopPropagation(); choose(sel.b, sel.s, sel.edge === 'top' ? 'low' : 'top', sel.y); } else if (sel && e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); off.click(); } else if (sel && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const x = elOf(sel.b); drop(); if (x) x.focus({ preventScroll: true }); }
  }
  col.addEventListener('keydown', onKey);
  panel.addEventListener('keydown', onKey);
  // щёлкнули мимо полосы – кусок больше не выбран
  const away = (e) => { if (sel && !drag && !col.contains(e.target) && !panel.contains(e.target) && !(e.target.closest && e.target.closest('.cp'))) drop(); };
  document.addEventListener('pointerdown', away, true);

  // ---------- край куска: тянуть начало фона ----------
  inner.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.bgc-edge');
    if (!g || e.button || !can()) return;
    e.preventDefault(); e.stopPropagation();
    if (!tree.finish()) return;
    const el = g.closest('.bgc-b');
    drag = { s: g.start, edge: g.edge, el, b: el.b, y: e.clientY, x: e.clientX, on: false, to: null, raf: 0 };
    for (const [n, f] of LISTEN) document.addEventListener(n, f, true);
  });
  const LISTEN = [['pointermove', move], ['pointerup', up], ['pointercancel', () => end()], ['keydown', (e) => { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); end(); } }]];
  function end() {
    const d = drag;
    drag = null;
    for (const [n, f] of LISTEN) document.removeEventListener(n, f, true);
    if (d) { cancelAnimationFrame(d.raf); line(null); view.classList.remove('t-rowdrag'); col.classList.remove('drag'); d.el.classList.remove('pull'); if (d.on) moved(); if (sel) mark2(); }
    return d;
  }
  const mark2 = () => { unmark(); mark(); };
  // кусок тянется вслед за мышью, но край – всегда ровно между сообщениями
  function track() {
    const low = drag.edge === 'low', b = drag.b, { z } = tree.get();
    drag.to = spot(drag.x, drag.y, drag.s ? drag.s.node : (b.nodes[b.nodes.length - 1] || null));
    line(drag.to);
    if (!drag.to) return;
    const y1 = low ? b.y1 : Math.min(drag.to.y, b.y2), y2 = low ? Math.max(drag.to.y, b.y1) : b.y2;
    drag.el.style.top = y1 * z + 'px'; drag.el.style.height = Math.max(6, (y2 - y1) * z - 3) + 'px';
    for (const g of drag.el.querySelectorAll('.bgc-edge')) g.style.top = (g.edge === 'low' ? Math.max(6, (y2 - y1) * z - 3) - 6 : -3) + 'px';
  }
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
    if (!d || !d.on) return; // просто щёлкнули по ручке – кусок выберет click
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', stop, true);
    setTimeout(() => window.removeEventListener('click', stop, true), 0);
    if (!d.to || !blocks.includes(d.b)) return;
    sel = { b: d.b, s: d.edge === 'top' ? d.s : startOf(d.b, d.b.y1 + 2), edge: d.edge, y: d.b.y1, file: d.b.file, next: d.edge === 'low' ? d.s : null };
    shift(d.to);
    if (sel) panelAt();
  }
  return { built, moved, light, busy: () => !!drag, get blocks() { return blocks; }, close() { end(); document.removeEventListener('pointerdown', away, true); clear(col).remove(); peek.remove(); panel.remove(); } };
}
