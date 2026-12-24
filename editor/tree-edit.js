// K6, первая часть (R11; макеты 01C_1–01C_6, 08; Правила_экранов.md, разделы 1–4): правка дерева мышью и клавишами.
// Точки на концах стрелок и внизу карточек, «+» на стрелках и под вариантами, «+ вариант», тянуть конец стрелки
// (подсветка, куда можно и нельзя), пузырёк после пустого места, перенос ветки, меню с клавиатуры, Esc отменяет.
// Ничего не правит само: всё уходит в treeActs (намерения → ядро, editor/tree-acts.js). Что где и почему – editor/shared/tree-intents.js.
// Удаление ветки и сцены сначала спрашивает (что пропадёт); сцены, куда стрелку вести нельзя, в списке серые с причиной.
// Точки, «+» и подсказки – одного размера на экране при любом масштабе (группа с обратным масштабом).
import { editPoints, pickAt, sceneAt, targetsFor, dropKind, branchOwners, branchScenes, slotsFor, sourceOfNode,
  srcPart, intent, MAX_OPTIONS } from './shared/tree-intents.js';
import { exitsOf, isReplay } from './shared/mapmodel.js';
import { chapterFull, chapterRef } from './shared/chapterwords.js';
import { s } from './svg.js';
import { h, clear } from './dom.js';
import { TT } from './tree-texts.js';

const MOVE = 5; // столько пикселей – уже перетаскивание, а не щелчок

// ctx: { host, view, board, acts, get() → { L, top, z, groups, story }, onDragged(), extra(id) → пункты меню карточки,
// hold(id) – карточка, с которой работают: на экране она не сдвинется; typeNew() – открыть новое поле }
// board – доска дерева (карточки – обычные элементы), top – SVG поверх карточек для точек, «+» и тянущейся стрелки
export function treeEdit(ctx) {
  const { host, view, board } = ctx;
  let { acts } = ctx, story = ctx.get().story;
  let L = null, top = null, z = 1, groups = null;
  let layer = null, pts = [], arrows = [], plus = [], owners = null;
  let pend = null;  // нажали, ещё не сдвинули: { kind: point|option, hit, x, y, id }
  let drag = null;  // тянем: { src, from, tg } или { branch, slots }
  let sel = null;   // выбранная стрелка: { arrow, src }
  let menu = null;  // открытое меню или пузырёк
  const tip = h('div', { className: 'te-tip', role: 'status' }), bar = h('div', { className: 'te-bar', role: 'toolbar', 'aria-label': TT.aWhere });
  tip.hidden = true; bar.hidden = true;
  host.append(tip, bar);
  const name = (k) => (k ? chapterFull(story, k) : ''), ref = (k) => chapterRef(story, k);
  const toTree = (cx, cy) => { const r = board.getBoundingClientRect(); return { x: (cx - r.left) / z, y: (cy - r.top) / z }; };
  const toHost = (x, y) => { const r = board.getBoundingClientRect(), b = host.getBoundingClientRect(); return { x: r.left - b.left + x * z, y: r.top - b.top + y * z }; };
  const toClient = (x, y) => { const r = board.getBoundingClientRect(); return { x: r.left + x * z, y: r.top + y * z }; };
  // издалека «+» спрятаны и не ловят мышь
  const pick = (p) => { const x = pickAt(pts, p.x, p.y, z); return x && x.type === 'plus' && board.classList.contains('far') ? null : x; };
  const sized = (x, y, ...kids) => s('g', { class: 'te-px', transform: `translate(${x},${y}) scale(${(1 / z).toFixed(4)})` }, ...kids);
  // «+ вариант»: место под него дала раскладка (92 × 30 в размерах дерева) – мельче 100 % он уменьшается вместе с деревом
  const addScale = () => (1 / Math.max(1, z)).toFixed(4);
  const sizedAdd = (x, y, ...kids) => s('g', { class: 'te-px te-add', transform: `translate(${x},${y}) scale(${addScale()})` }, ...kids);

  // ---------- после каждой раскладки ----------
  // цвет точки и «+» – как у их стрелки
  const pathAt = (id) => { const a = L.arrows.find((q) => q.id === id); return a ? ctx.pathOf(a) : 0; };
  const plusPath = (p) => ctx.pathOf({ from: p.from.length === 1 ? p.from[0] : p.from, to: p.to });
  function built() {
    ({ L, top, z, groups } = ctx.get());
    cancel(true);
    sel = null; bar.hidden = true;
    owners = branchOwners(story);
    const e = editPoints(L, story), dots = e.dots;
    ({ arrows, plus, pts } = e);
    board.classList.add('editing');
    layer = s('g', { class: 'edit' });
    for (const p of plus) {
      if (p.kind === 'option') {
        const full = optCount(p.from[0].slice(2)) >= MAX_OPTIONS;
        layer.append(sizedAdd(p.x, p.y, s('g', { class: 'addopt' + (full ? ' full' : ''), 'data-id': p.id }, s('rect', { x: -46, y: -15, width: 92, height: 30, rx: 8 }), s('text', { x: 0, y: 5, text: TT.addOpt }))));
      } else layer.append(ctx.tone(sized(p.x, p.y, s('g', { class: 'plus', 'data-id': p.id }, s('circle', { r: 12 }), s('path', { d: 'M-5,0 H5 M0,-5 V5' }))), plusPath(p)));
    }
    for (const d of dots) layer.append(ctx.tone(sized(d.x, d.y, s('circle', { class: 'dot', 'data-id': d.arrow, 'data-hit': d.type, r: 7 })), pathAt(d.arrow)));
    for (const x of top.querySelectorAll('.edit')) x.remove();
    top.append(layer);
  }
  // меню у карточек: правая кнопка, клавиша меню, Shift+F10 (у строки – своё меню, cardedit.js)
  const cardOf = (t) => { const g = t.closest && t.closest('.t-cards > [data-id]'); return g ? g.dataset.id : null; };
  view.addEventListener('contextmenu', (e) => { const id = e.defaultPrevented ? null : cardOf(e.target); if (id) { e.preventDefault(); nodeMenu(id, { x: e.clientX, y: e.clientY }); } });
  view.addEventListener('keydown', (e) => {
    const id = e.defaultPrevented ? null : cardOf(e.target);
    if (id && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) { e.preventDefault(); e.stopPropagation(); nodeMenu(id, null); }
  });
  function zoomed() {
    ({ z } = ctx.get());
    if (!layer) return;
    for (const g of top.querySelectorAll('.te-px')) g.setAttribute('transform', g.getAttribute('transform').replace(/scale\([^)]*\)/, `scale(${g.classList.contains('te-add') ? addScale() : (1 / z).toFixed(4)})`));
    place();
  }
  const optCount = (key) => { const e = exitsOf(story, key); return e.choice ? e.choice.options.length : 0; };

  // ---------- мышь ----------
  function down(e) {
    if (e.button !== 0 || !L) return false;
    if (menu) { if (!menu.box.contains(e.target)) { closeMenu(); return true; } return false; }
    // кнопки и слова карточки важнее точки под ней
    if (e.target.closest && e.target.closest('[contenteditable], .t-cards button, .t-cards [data-a], .c-grip, video')) { if (sel) unselect(); return false; }
    const p = toTree(e.clientX, e.clientY), hit = pick(p);
    if (hit) { pend = { kind: 'point', hit, x: e.clientX, y: e.clientY, id: e.pointerId }; e.preventDefault(); return true; }
    // порядок кнопок меняют за цифру; за остальное тянется сама карточка (cardmove.js)
    const g = e.target.closest && e.target.closest('.num-o') && e.target.closest('.ocard.k-option');
    if (g && !g.classList.contains('folded')) { pend = { kind: 'option', id: e.pointerId, x: e.clientX, y: e.clientY, node: g.dataset.id }; return true; }
    const a = e.target.closest && e.target.closest('.hits .hit');
    if (a) { const d = arrows.find((q) => q.id === a.dataset.id); if (d) { pend = { kind: 'arrow', d, x: e.clientX, y: e.clientY, id: e.pointerId }; return true; } }
    if (sel) unselect();
    return false;
  }
  function move(e) {
    if (drag && e.pointerId === drag.id) { e.preventDefault(); edgeScroll(e); (drag.branch ? branchMove : rubberMove)(e); return; }
    if (!pend || e.pointerId !== pend.id || Math.hypot(e.clientX - pend.x, e.clientY - pend.y) < MOVE) { if (!pend && !drag && !menu && !e.buttons) hover(e); return; }
    const p = pend;
    pend = null;
    if (p.kind === 'point' && p.hit.type !== 'plus') startRubber(e, p.hit.src, p.hit.arrow);
    else if (p.kind === 'arrow') startRubber(e, p.d.src, p.d.id);
    else if (p.kind === 'option') startBranch(e, p.node);
  }
  function up(e) {
    if (drag && e.pointerId === drag.id) { ctx.onDragged(); (drag.branch ? branchDrop : rubberDrop)(e); return; }
    if (!pend || e.pointerId !== pend.id) return;
    const p = pend;
    pend = null;
    if (p.kind === 'option') return; // обычный щелчок по варианту – правка слов на месте
    ctx.onDragged(); // щелчок по точке или «+» – не щелчок по карточке под ней
    if (p.kind === 'arrow') { select(p.d); return; }
    if (p.hit.type === 'plus') plusMenu(p.hit);
    else select(arrows.find((a) => a.id === p.hit.arrow));
  }
  // наведение: «+» и точка под мышью крупнее, подсказка
  let hot = null;
  function hover(e) {
    if (!L || !board.contains(e.target) && e.target !== view) { setHot(null); return; }
    const p = toTree(e.clientX, e.clientY);
    setHot(e.target.closest('.t-cards button, .t-cards [data-a], [contenteditable]') ? null : pick(p));
    // точки видны рядом с мышью (до 70 px), остальные спрятаны – чтобы не рябило
    for (const c of layer.querySelectorAll('.dot')) {
      const t = c.parentNode.transform.baseVal.getItem(0).matrix;
      c.classList.toggle('near', Math.hypot((t.e - p.x) * z, (t.f - p.y) * z) < 70);
    }
  }
  function setHot(hit) {
    if (hot === hit) return;
    hot = hit;
    for (const x of top.querySelectorAll('.edit .hot')) x.classList.remove('hot');
    view.classList.toggle('te-grab', !!hit);
    if (!hit) { tip.hidden = true; return; }
    const el = hit.type === 'plus' ? layer.querySelector(`[data-id="${CSS.escape(hit.id)}"]`) : layer.querySelector(`.dot[data-id="${CSS.escape(hit.arrow)}"][data-hit="${hit.type}"]`);
    if (el) el.classList.add('hot');
    if (hit.type === 'plus') {
      const full = hit.kind === 'option' && optCount(hit.from[0].slice(2)) >= MAX_OPTIONS;
      say(hit.kind === 'option' ? (full ? TT.full : TT.addOptTip) : plusTitle(hit), hit, full);
    } else say(TT.dragDot, hit);
  }
  function say(text, at, no) {
    tip.textContent = text;
    tip.classList.toggle('no', !!no);
    tip.hidden = false;
    const q = toHost(at.x, at.y);
    tip.style.left = Math.round(q.x + 18) + 'px';
    tip.style.top = Math.round(q.y - 34) + 'px';
  }
  function edgeScroll(e) {
    const r = view.getBoundingClientRect(), m = 36, k = 14;
    if (e.clientX < r.left + m) view.scrollLeft -= k; else if (e.clientX > r.right - m) view.scrollLeft += k;
    if (e.clientY < r.top + m) view.scrollTop -= k; else if (e.clientY > r.bottom - m) view.scrollTop += k;
  }

  // ---------- тянуть стрелку ----------
  function startRubber(e, src, arrowId) {
    unselect();
    const a = L.arrows.find((q) => q.id === arrowId);
    drag = { id: e.pointerId, src, from: a.a, arrow: arrowId, tg: targetsFor(story, src), over: null, at: null };
    view.setPointerCapture(e.pointerId);
    board.classList.add('dragging');
    const lk = board.querySelector(`.lk[data-id="${CSS.escape(arrowId)}"]`);
    if (lk) lk.classList.add('was');
    for (const [id, g] of groups) {
      const n = L.byId.get(id);
      if (!id.startsWith('s:') || !n.key) continue;
      const t = drag.tg.get(n.key);
      g.classList.add(t && t.ok ? 'can' : t && t.why === 'same' ? 'now' : 'cant');
    }
    drag.line = s('path', { class: 'rubber', 'marker-end': 'url(#tr-branch)' });
    layer.append(drag.line);
    rubberMove(e);
  }
  function rubberMove(e) {
    const p = toTree(e.clientX, e.clientY), n = sceneAt(L, p.x, p.y), a = drag.from;
    for (const g of board.querySelectorAll('.drop-ok, .drop-no')) g.classList.remove('drop-ok', 'drop-no');
    if (drag.ghost) { drag.ghost.remove(); drag.ghost = null; }
    drag.over = n; drag.at = p;
    let b = p;
    if (n) {
      const t = drag.tg.get(n.key), g = groups.get(n.id);
      if (t && t.ok) {
        b = n.in;
        g.classList.add('drop-ok');
        const kind = dropKind(story, drag.src, n.key, owners);
        say(kind === 'joinBranches' ? TT.dropJoin(name(n.key)) : n.y < a.y ? TT.dropBack(name(n.key)) : TT.dropTo(name(n.key)), { x: n.x + n.w, y: n.y + 10 });
      } else {
        g.classList.add('drop-no');
        say(t && t.why === 'same' ? TT.same : TT.loop(name(n.key)), { x: n.x + n.w, y: n.y + 10 }, true);
      }
    } else {
      tip.hidden = true;
      drag.ghost = sized(p.x, p.y, s('g', { class: 'ghost' }, s('rect', { x: 8, y: 4, width: 270, height: 70, rx: 10 }),
        s('text', { class: 'gh-t', x: 24, y: 32, text: TT.emptyT }), s('text', { class: 'gh-s', x: 24, y: 54, text: TT.emptyS })));
      layer.append(drag.ghost);
    }
    const my = (a.y + b.y) / 2;
    drag.line.setAttribute('d', `M${a.x},${a.y} C${a.x},${my} ${b.x},${my} ${b.x},${b.y - 2}`);
  }
  function rubberDrop() {
    const d = drag, n = d.over;
    if (n) {
      const t = d.tg.get(n.key);
      if (t && t.ok) send(dropKind(story, d.src, n.key, owners), { src: srcPart(d.src), to: n.key }, false, d.src.from);
      cancel();
      return;
    }
    // пустое место: стрелка остаётся, пузырёк спрашивает, что там будет (макет 08)
    view.releasePointerCapture && d.id != null && view.hasPointerCapture(d.id) && view.releasePointerCapture(d.id);
    d.id = null;
    tip.hidden = true;
    const c = toClient(d.at.x, d.at.y);
    const what = (w) => () => send('addBranch', { src: srcPart(d.src), what: w }, false, d.src.from);
    const items = [
      { act: 'scene', label: TT.bNew[0], sub: TT.bNew[1], run: what('scene') },
      { act: 'choice', label: TT.bChoice[0], sub: TT.bChoice[1], run: what('choice') },
      { act: 'message', label: TT.bMsg[0], sub: TT.bMsg[1], run: what('message') },
      { act: 'pick', label: TT.bPick[0], sub: TT.bPick[1], list: () => pickList(d.src) },
    ];
    if (d.src.kind !== 'end') items.push({ act: 'end', label: TT.bEnd[0], sub: TT.bEnd[1], run: () => send('retarget', { src: srcPart(d.src), to: null, end: true }, false, d.src.from) });
    openMenu({ x: c.x + 12, y: c.y - 20 }, { title: TT.whereTo(d.src.title), items, foot: TT.foot, cls: 'bubble' }, () => cancel(), null);
  }
  // список сцен, куда можно повести стрелку (то же, что потянуть)
  function pickList(src) {
    const tg = targetsFor(story, src), out = [], voted = votedScenes();
    for (const k of story.sceneOrder) {
      const t = tg.get(k), why = voted.has(k) ? TT.whyVote : t.ok ? '' : t.why === 'same' ? TT.whySame : TT.whyLoop;
      if (why) out.push({ act: 'to-no', label: name(k), sub: why, off: true });
      else out.push({ act: 'to', label: name(k), run: () => send(dropKind(story, src, k, owners), { src: srcPart(src), to: k }, false, src.from) });
    }
    if (src.kind !== 'end' && src.to) out.push({ act: 'end', label: TT.bEnd[0], sub: TT.bEnd[1], run: () => send('retarget', { src: srcPart(src), to: null, end: true }, false, src.from) });
    return out.some((a) => !a.off) ? out : out.concat([{ act: 'none', label: TT.noPlace, off: true }]);
  }
  // сцены, куда ведут кнопки голосования: на них серия кончается, туда стрелки не ведут
  function votedScenes() {
    const out = new Set();
    for (const k of story.sceneOrder) for (const n of story.scenes[k].items) if (n.t === 'choice' && n.vote) for (const o of n.options) out.add(o.target);
    return out;
  }

  // ---------- перенести ветку ----------
  function startBranch(e, id) {
    unselect();
    const n = L.byId.get(id), { slots, why } = slotsFor(L, story, id);
    drag = { id: e.pointerId, branch: id, slots, why, over: null, dx: e.clientX, dy: e.clientY };
    view.setPointerCapture(e.pointerId);
    board.classList.add('dragging');
    groups.get(id).classList.add('moving');
    drag.bars = slots.map((q) => { const r = s('rect', { class: 'slot', 'data-id': q.id, x: q.x - 3, y: q.y, width: 6, height: q.h, rx: 3 }); layer.append(r); return r; });
    drag.ghost = groups.get(id).cloneNode(true);
    drag.ghost.classList.add('te-ghost');
    drag.ghost.removeAttribute('tabindex');
    drag.ghost.removeAttribute('data-id');
    drag.n = n;
    groups.get(id).after(drag.ghost);
    branchMove(e);
  }
  function branchMove(e) {
    const p = toTree(e.clientX, e.clientY), n = drag.n;
    drag.ghost.style.left = p.x - n.w / 2 + 14 + 'px';
    drag.ghost.style.top = p.y - 18 + 'px';
    // ближайшая полоска не дальше 40 px экрана по сторонам и в пределах высоты карточек
    let best = null, bd = Infinity;
    for (const q of drag.slots) {
      const dx = Math.abs(q.x - p.x) * z, inY = p.y >= q.y - 20 / z && p.y <= q.y + q.h + 20 / z;
      if (inY && dx <= 40 && dx < bd) { best = q; bd = dx; }
    }
    drag.over = best;
    drag.bars.forEach((r, i) => r.classList.toggle('hot', drag.slots[i] === best));
    if (best) say(TT.slotN(best.at - (best.scene === n.scene && best.at > n.n - 1 ? 1 : 0)), { x: best.x + 8, y: best.y + best.h + 30 });
    else if (drag.why === 'few' && !drag.slots.some((q) => q.scene !== n.scene)) say(TT.fewOpts, { x: p.x + 8, y: p.y + 30 }, true);
    else tip.hidden = true;
  }
  function branchDrop() {
    const d = drag, n = d.n;
    if (d.over) send('moveBranch', { option: { scene: n.scene, n: n.n, line: n.line }, to: { scene: d.over.scene, at: d.over.at } });
    cancel();
  }

  // ---------- выбранная стрелка: толще, точка на конце, панель (Правила экранов, раздел 3) ----------
  function select(d) {
    if (!d) return;
    unselect();
    setHot(null);
    sel = d;
    const lk = board.querySelector(`.lk[data-id="${CSS.escape(d.id)}"]`);
    if (lk) lk.classList.add('on');
    for (const x of layer.querySelectorAll(`.dot[data-id="${CSS.escape(d.id)}"]`)) x.classList.add('on');
    clear(bar);
    const btn = (act, text, title, run, icon) => {
      const b = h('button', { type: 'button', 'data-act': 'te-' + act, title, 'aria-label': title || text, text: icon ? null : text, onClick: (e) => { e.stopPropagation(); run(b); } });
      if (icon) b.append(s('svg', { width: 16, height: 16, viewBox: '0 0 16 16', class: 'z-i' }, s('path', { d: icon })));
      return b;
    };
    bar.append(
      btn('where', TT.aWhere, null, (b) => openMenu(b, { title: TT.pickTitle, items: pickList(d.src) }, null, b)),
      btn('plus', null, TT.aPlus, (b) => plusMenu(one(plusOf(d.src)) || { type: 'plus', kind: 'branch', id: null, from: [d.src.from], to: d.src.to, after: d.src.kind === 'option' || d.src.kind === 'cond' ? d.src.from : null, x: d.b.x, y: d.b.y }, b), 'M3,8 H13 M8,3 V13'),
      btn('del', null, TT.aDel, () => { send('remove', { what: 'arrow', src: srcPart(d.src) }, false, d.src.from); }, 'M3,4.5 H13 M6,4.5 V3 H10 V4.5 M4.5,4.5 L5.3,13 H10.7 L11.5,4.5'),
      btn('more', null, TT.aMore, (b) => nodeMenu(d.src.from, null, b), 'M3.5,8 h.01 M8,8 h.01 M12.5,8 h.01'));
    bar.hidden = false;
    place();
  }
  function unselect() {
    if (!sel) return;
    for (const x of board.querySelectorAll('.lk.on, .dot.on')) x.classList.remove('on');
    sel = null;
    bar.hidden = true;
  }
  // панель – над серединой выбранной стрелки
  function place() {
    if (!sel || bar.hidden) return;
    const lk = board.querySelector(`.lk[data-id="${CSS.escape(sel.id)}"]`);
    let m = sel.b;
    if (lk && lk.getTotalLength) { const len = lk.getTotalLength(), q = lk.getPointAtLength(len / 2); m = { x: q.x, y: q.y }; }
    const q = toHost(m.x, m.y), vr = view.getBoundingClientRect(), hb = host.getBoundingClientRect();
    // середина стрелки ушла за край – панель остаётся у края видимой схемы
    const x0 = vr.left - hb.left + 8, x1 = vr.right - hb.left - bar.offsetWidth - 8, y0 = vr.top - hb.top + 8, y1 = vr.bottom - hb.top - bar.offsetHeight - 8;
    bar.style.left = Math.round(Math.max(x0, Math.min(x1, q.x + 14))) + 'px';
    bar.style.top = Math.round(Math.max(y0, Math.min(y1, q.y - 18))) + 'px';
    bar.classList.toggle('edge', q.x + 14 < x0 || q.x + 14 > x1 || q.y - 18 < y0 || q.y - 18 > y1);
  }
  const one = (p) => (p && p.from.length === 1 ? p : null);
  const plusOf = (src) => plus.find((p) => p.kind !== 'option' && p.from.includes(src.from) && (p.to === src.to || (!p.to && !src.to)));

  // ---------- «+» (макеты 01C_4, 01C_5) ----------
  function plusTitle(p) {
    if (p.after) { const n = L.byId.get(p.after); return TT.after(String((n && n.tip) || '').split('\n')[0]); }
    const f = L.byId.get(p.from[0]);
    if (!p.to) return TT.after(f && f.key ? name(f.key) : '');
    if (p.kind === 'merge' || p.from.length !== 1) return TT.before(name(p.to));
    return TT.between(f && f.key ? name(f.key) : String((f && f.tip) || '').split('\n')[0], name(p.to));
  }
  // карточка, под которой нажали «+»: путей к нему несколько – ближайшая
  const workOf = (p) => p.from.map((i) => L.byId.get(i)).filter(Boolean).sort((a, b) => Math.hypot(a.cx - p.x, a.y + a.h - p.y) - Math.hypot(b.cx - p.x, b.y + b.h - p.y)).map((n) => n.id)[0] || p.after || '';
  function plusMenu(p, anchor) {
    setHot(null);
    if (p.kind === 'option') {
      const key = p.from[0].slice(2);
      if (optCount(key) >= MAX_OPTIONS) { say(TT.full, p, true); return; }
      send('addOption', { scene: key }, false, p.from[0]);
      return;
    }
    const from = p.from.map((id) => sourceOfNode(L, story, id)).filter((x) => x && !x.refuse).map(srcPart);
    const put = (what) => () => send('insertOnArrow', { gap: p.id, from, to: p.to, what }, false, workOf(p));
    const f = L.byId.get(p.from[0]), branch = !!p.after;
    const items = [
      { act: 'message', label: TT.pMsg, sub: branch ? TT.pMsgBranch : p.kind === 'merge' || p.from.length !== 1 || !(f && f.key) ? TT.pMsgStart(ref(p.to)) : TT.pMsgEnd(ref(f.key)), run: put('message') },
      { act: 'choice', label: TT.pChoice, sub: branch ? TT.pChoiceBranch : p.to ? TT.pChoiceMerge : TT.pChoiceEnd, run: put('choice') },
      { act: 'scene', label: TT.pScene, sub: branch ? TT.pSceneBranch : p.to ? TT.pSceneMid : TT.pSceneEnd, run: put('scene') },
    ];
    const lead = branch ? sourceOfNode(L, story, p.after) : null;
    if (lead && !lead.refuse) items.push({ act: 'lead', label: TT.pLead[0], sub: TT.pLead[1], list: () => pickList(lead) });
    const c = toClient(p.x, p.y);
    openMenu(anchor || { x: c.x + 18, y: c.y - 14 }, { title: plusTitle(p), items }, null, anchor);
  }

  // ---------- меню карточки: всё, что можно мышью, – и с клавиатуры ----------
  function nodeMenu(id, at, anchor) {
    const n = L.byId.get(id);
    if (!n) return;
    const g = groups.get(id), items = [], src = sourceOfNode(L, story, id), own = ctx.extra ? ctx.extra(id) : [];
    if (src && src.refuse) { openMenu(at || anchor || g, { title: TT.voteNo, items: own }, null, g); return; }
    if (own.length) items.push(...own, { sep: true });
    if (src) {
      items.push({ act: 'where', label: TT.mWhere, list: () => pickList(src) });
      items.push({ act: 'after', label: TT.mAfter, list: () => subPlus(afterOf(id, src)) });
    }
    if (id.startsWith('s:')) {
      const before = plus.find((p) => p.kind !== 'option' && p.to === n.key && !p.after);
      if (before) items.push({ act: 'before', label: TT.mBefore, list: () => subPlus(before) });
    }
    const chKey = n.kind === 'option' ? n.scene : id.startsWith('s:') ? n.key : null, ch = chKey ? exitsOf(story, chKey).choice : null;
    if (ch && !ch.vote && !isReplay(ch) && (n.kind === 'option' || id.startsWith('s:'))) {
      const full = ch.options.length >= MAX_OPTIONS;
      items.push({ act: 'addopt', label: TT.mAddOpt, sub: full ? TT.full : '', off: full, run: () => send('addOption', { scene: chKey }, false, id) });
    }
    if (n.kind === 'option' && src) {
      const { slots, why } = slotsFor(L, story, id);
      if (slots.length) items.push({ act: 'move', label: TT.mMove, list: () => slots.map((q) => ({ act: 'slot', label: TT.slotTo(name(q.scene), q.at - (q.scene === n.scene && q.at > n.n - 1 ? 1 : 0)),
        run: () => send('moveBranch', { option: { scene: n.scene, n: n.n, line: n.line }, to: { scene: q.scene, at: q.at } }) })) });
      else if (why === 'few') items.push({ act: 'move', label: TT.mMove, sub: TT.fewOpts, off: true });
    }
    items.push({ sep: true });
    if (src && src.kind !== 'end') items.push({ act: 'del-arrow', label: TT.mDelArrow, danger: true, run: () => send('remove', { what: 'arrow', src: srcPart(src) }, false, id) });
    if (n.kind === 'option' && src) {
      items.push({ act: 'del-opt', label: TT.mDelOpt, danger: true, run: () => send('remove', { what: 'option', option: { scene: n.scene, n: n.n, line: n.line } }) });
      if (branchScenes(story, n.scene, n.n).size) items.push({ act: 'del-branch', label: TT.mDelBranch, danger: true, run: () => send('remove', { what: 'branch', option: { scene: n.scene, n: n.n, line: n.line } }) });
    }
    if (id.startsWith('s:') && n.key && story.scenes[n.key]) items.push({ act: 'del-scene', label: TT.mDelScene, danger: true, run: () => send('remove', { what: 'scene', scene: n.key }) });
    while (items.length && items[items.length - 1].sep) items.pop();
    const title = id.startsWith('s:') ? TT.menuOf(name(n.key)) : TT.menuOf(String(n.tip || '').split('\n')[0]);
    openMenu(at || anchor || g, { title, items }, null, anchor || g);
  }
  // «+» после карточки; дальше сходятся пути – добавить после этой карточки, а не на общую стрелку
  function afterOf(id, src) { const n = L.byId.get(id); return one(plusOf(src)) || { type: 'plus', kind: 'branch', id: null, from: [src.from], to: src.to, after: n.kind === 'option' || n.kind === 'cond' ? id : null, x: n.out.x, y: n.out.y }; }
  function subPlus(p) {
    const from = p.from.map((id) => sourceOfNode(L, story, id)).filter((x) => x && !x.refuse).map(srcPart);
    const put = (what) => () => send('insertOnArrow', { gap: p.id, from, to: p.to, what }, false, workOf(p));
    // после кнопки – то же, что «+» под ней: только эта ветка (подписи те же)
    const br = !!p.after;
    return [{ act: 'message', label: TT.pMsg, sub: br ? TT.pMsgBranch : '', run: put('message') }, { act: 'choice', label: TT.pChoice, sub: br ? TT.pChoiceBranch : '', run: put('choice') }, { act: 'scene', label: TT.pScene, sub: br ? TT.pSceneBranch : '', run: put('scene') }];
  }

  // «+ Выбор» под главой – то же, что «Выбор» у «+» на её стрелке; false – стрелки нет
  function addChoice(id) {
    const src = L.byId.get(id) && sourceOfNode(L, story, id);
    if (!src || src.refuse) return false;
    subPlus(afterOf(id, src)).find((x) => x.act === 'choice').run();
    return true;
  }

  // ---------- меню и пузырёк: заголовок, пункты в две строки, подсписок, внизу – подсказка ----------
  // at – { x, y } окна или элемент (меню под ним); onEsc – что сделать при Esc и щелчке рядом; back – куда вернуть фокус
  function openMenu(at, { title, items, foot, cls }, onEsc, back) {
    closeMenu();
    setHot(null);
    const box = h('div', { className: 'te-menu' + (cls ? ' ' + cls : ''), role: 'menu', 'data-act': 'menu', 'aria-label': title });
    document.body.append(box);
    const m = { box, onEsc, back: back || (document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement ? document.activeElement : null) };
    menu = m;
    const rows = () => [...box.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')];
    const row = (a, onPick) => {
      const b = h('button', { className: 'te-i' + (a.danger ? ' danger' : ''), type: 'button', role: 'menuitem', 'data-act': 'te-' + a.act },
        h('span', { className: 'te-l', text: a.label }), a.sub ? h('span', { className: 'te-s', text: a.sub }) : null);
      if (a.off) b.setAttribute('aria-disabled', 'true');
      b.addEventListener('click', (e) => { e.stopPropagation(); if (!a.off) onPick(); });
      return b;
    };
    function main(list, head, sub) {
      clear(box);
      if (head) box.append(h('div', { className: 'te-title', text: head }));
      if (sub) box.append(row({ act: 'back', label: TT.back }, () => main(items, title, false)));
      for (const a of list) {
        if (a.sep) { box.append(h('div', { className: 'te-sep', role: 'separator' })); continue; }
        box.append(row(a, () => { if (a.list) main(a.list(), a.label, true); else { closeMenu(true); a.run(); } }));
      }
      if (foot) box.append(h('div', { className: 'te-foot', text: foot }));
      put();
      const l = rows();
      if (l.length) l[sub ? Math.min(1, l.length - 1) : 0].focus({ preventScroll: true });
    }
    function put() {
      let x, y;
      if (at instanceof Element) { const r = at.getBoundingClientRect(); x = r.left; y = r.bottom + 6; } else { x = at.x; y = at.y; }
      box.style.left = '0px'; box.style.top = '0px';
      const w = box.offsetWidth, hh = box.offsetHeight;
      x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
      if (y + hh > window.innerHeight - 8) y = Math.max(8, window.innerHeight - hh - 8);
      box.style.left = Math.round(x) + 'px'; box.style.top = Math.round(y) + 'px';
    }
    box.addEventListener('keydown', (e) => {
      const l = rows(), i = l.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); if (l.length) l[(i + 1) % l.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (l.length) l[(i - 1 + l.length) % l.length].focus(); }
      else if (e.key === 'Tab') { e.preventDefault(); if (l.length) l[(i + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus(); }
      else if (e.key === 'ArrowLeft') { const b = box.querySelector('[data-act="te-back"]'); if (b) { e.preventDefault(); b.click(); } }
    });
    m.outside = (e) => { if (!box.contains(e.target) && !view.contains(e.target)) closeMenu(); };
    document.addEventListener('mousedown', m.outside, true);
    main(items, title, false);
    return m;
  }
  // ok – выбрали пункт (стрелка уже не вернётся); иначе – Esc или щелчок рядом
  function closeMenu(ok) {
    const m = menu;
    if (!m) return;
    menu = null;
    m.box.remove();
    document.removeEventListener('mousedown', m.outside, true);
    if (!ok && m.onEsc) m.onEsc();
    if (ok && drag) cancel();
    if (m.back && m.back.isConnected) m.back.focus({ preventScroll: true });
  }

  // ---------- отмена и отправка ----------
  function cancel(quiet) {
    if (drag) {
      if (drag.id != null && view.hasPointerCapture(drag.id)) view.releasePointerCapture(drag.id);
      if (drag.line) drag.line.remove();
      if (drag.ghost) drag.ghost.remove();
      if (drag.bars) for (const r of drag.bars) r.remove();
      drag = null;
    }
    pend = null;
    if (!quiet) {
      board.classList.remove('dragging');
      for (const g of board.querySelectorAll('.can, .cant, .now, .drop-ok, .drop-no, .moving, .was')) g.classList.remove('can', 'cant', 'now', 'drop-ok', 'drop-no', 'moving', 'was');
    }
    tip.hidden = true;
  }
  // at – карточка, с которой работали: она остаётся на своём месте экрана, а в новом поле сразу каретка
  function send(type, fields, sure, at) {
    const x = intent(type, fields);
    if (ctx.hold) ctx.hold(at || '');
    const r = acts.do(x, !!sure);
    cancel();
    if (r && r.ok && ctx.typeNew) ctx.typeNew();
    if (ctx.hold) ctx.hold('');
    if (r && r.ask) confirm(x, r.ask);
    else if (r && r.code === 'into' && type === 'remove' && fields.what === 'scene') openMenu(center(), { title: TT.intoTitle, items: intoList(fields.scene) }, null, null);
    return r;
  }
  const center = () => { const r = view.getBoundingClientRect(); return { x: r.left + r.width / 2 - 150, y: r.top + r.height / 3 }; };
  // куда повести стрелки удаляемой сцены: любая сцена, кроме неё самой и сцен после голосования
  function intoList(k) {
    const voted = votedScenes();
    return story.sceneOrder.filter((q) => q !== k).map((q) => (voted.has(q) ? { act: 'into-no', label: name(q), sub: TT.whyVote, off: true }
      : { act: 'into', label: name(q), run: () => send('remove', { what: 'scene', scene: k, into: q }, true) }));
  }
  // вопрос перед удалением: что пропадёт; у сцены – ещё «повести стрелки в другую сцену»
  function confirm(x, a) {
    const items = [{ act: 'yes', label: a.yes, sub: a.lines.join('. '), danger: true, run: () => { const { type, ...f } = x; send(type, f, true); } }];
    if (x.what === 'scene') items.push({ act: 'into-other', label: TT.intoOther, list: () => intoList(x.scene) });
    items.push({ act: 'keep', label: TT.keep, run: () => {} });
    openMenu(center(), { title: a.title, items, cls: 'ask' }, null, null);
  }

  // Esc: тянем – вернуть стрелку; меню – закрыть; выбрана стрелка – снять. Delete – удалить выбранную стрелку
  function key(e) {
    if (!host.isConnected) { window.removeEventListener('keydown', key, true); return; }
    if (e.key === 'Escape') {
      if (menu) { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
      if (drag || pend) { e.preventDefault(); e.stopPropagation(); cancel(); return; }
      if (sel) { e.preventDefault(); e.stopPropagation(); unselect(); }
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !menu && !(e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]'))) {
      e.preventDefault();
      send('remove', { what: 'arrow', src: srcPart(sel.src) });
    }
  }
  window.addEventListener('keydown', key, true);
  view.addEventListener('pointermove', move);
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', () => { if (drag && drag.id != null) cancel(); pend = null; });
  view.addEventListener('pointerleave', () => { if (drag) return; setHot(null); if (layer) for (const c of layer.querySelectorAll('.dot.near')) c.classList.remove('near'); });
  view.addEventListener('scroll', () => { place(); if (!drag) tip.hidden = true; }, { passive: true });

  // карточку тянут – «+» едут за ней: [{ id, x, y }]
  function plusAt(list) { for (const p of list) { const g = layer.querySelector(`[data-id="${CSS.escape(p.id)}"]:not(.dot)`), px = g && g.closest('.te-px'); if (px) px.setAttribute('transform', px.getAttribute('transform').replace(/translate\([^)]*\)/, `translate(${p.x},${p.y})`)); } }

  // текст серии стал другим: use() – до новой раскладки
  return { built, zoomed, down, plusAt, menu: nodeMenu, addChoice, use(st, a) { story = st; acts = a; }, busy: () => !!(drag || pend || menu) };
}
