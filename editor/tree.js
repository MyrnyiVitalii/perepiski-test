// Схема серии деревом сверху вниз (K2; макеты 01A, 12A, 12B, Правила_экранов.md, разделы 1, 2 и 4).
// Раскладка – editor/shared/layout-tree.js (та же в тестах). Здесь: рисование SVG, движение как в Miro (тянуть пустое место, колесо,
// Ctrl и колесо, обзор в углу), выбор, значки проверки и ход теста. Места карточек не хранятся: дерево раскладывается само.
// Имена и места для следующего шага (тянуть стрелки, «+») – data-id у всего и невидимый слой .hits; описание – ПРОЧТИ.md.
import { layoutTree, pathsTo } from './shared/layout-tree.js';
import { drawEpisode, legend } from './map.js';
import { s, tspans } from './svg.js';
import { h, clear } from './dom.js';
import { outlineAt } from './outline.js';
import { TT } from './tree-texts.js';
import { treeEdit } from './tree-edit.js';

const MIN_Z = 0.25, MAX_Z = 2, FIT_Z = 0.08, FAR = 0.45;
const HEADS = ['branch', 'next', 'split', 'vote', 'broken', 'far'];
let old = false;             // показываем прежнюю схему (до перезагрузки окна)
const places = new Map();    // серия → { z, x, y, open } – где был и что раскрыто; только в памяти окна
let live = null;             // дерево на экране – для клавиш
let miniOff = false;         // обзор в углу спрятан (до перезагрузки окна)

document.addEventListener('keydown', (e) => {
  if (!live || !live.host.isConnected || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable], .t-inline')) return;
  const act = { Equal: 'in', NumpadAdd: 'in', Minus: 'out', NumpadSubtract: 'out', Digit0: 'one', Numpad0: 'one', KeyF: 'fit' }[e.code];
  if (!act) return;
  e.preventDefault();
  live.zoom(act);
});

// Схема серии: дерево или прежняя. opts: id серии, onScene(ключ, строка), onEmpty(), selected, counts
export function drawMap(host, model, story, opts) {
  if (!old) return drawTree(host, model, story, opts);
  live = null;
  const api = drawEpisode(host, model, story, opts);
  return Object.assign({}, api, { show: (key) => { api.mark(key); outlineAt(key); }, select: (key) => { api.select(key); outlineAt(key); } });
}
// Вид схемы серии (масштаб, место, что раскрыто): «Шаг назад» после правки мышью возвращает и его
export function viewOf(id) { const p = places.get(id); return p ? { z: p.z, x: p.x, y: p.y, open: new Map(p.open), folded: new Set(p.folded || []) } : null; }
export function setView(id, v) { if (v) places.set(id, { z: v.z, x: v.x, y: v.y, open: new Map(v.open), folded: new Set(v.folded || []) }); }
// Строка под схемой: подсказка (или значки прежней схемы) и переключатель; onKind – нарисовать заново; editable – серию можно править мышью
export function mapLegend(onKind, editable = false) {
  const p = old ? legend() : h('p', { className: 'legend' }, h('span', { text: editable ? TT.editHint : TT.hint }));
  p.append(h('button', { className: 'link-btn', type: 'button', 'data-act': 'map-kind', onClick: () => { old = !old; onKind(); }, text: old ? TT.newMap : TT.oldMap }));
  return p;
}

// ---------- карточки ----------
function drawItem(q) {
  if (q.k === 't') {
    const at = { class: q.c, x: q.x, y: q.y, 'data-row': Number.isInteger(q.row) && q.row >= 0 ? String(q.row) : null, 'data-fold': q.fold ? '1' : null };
    return q.parts.length === 1 && !q.parts[0].c ? s('text', Object.assign(at, { text: q.parts[0].t })) : tspans(at, q.parts.map((p) => ({ text: p.t, cls: p.c })));
  }
  // R13: место картинки (сама картинка – слоем поверх, только у видного места) и ▶ у звука
  if (q.k === 'thumb') return s('g', { class: 't-thumb k-' + q.kind, 'data-thumb': q.file, 'data-row': String(q.row), transform: `translate(${q.x},${q.y})` },
    s('rect', { width: q.w, height: q.h, rx: 6 }), s('text', { class: 't-thumb-l', x: q.w / 2, y: q.h / 2 + 4, text: TT.thumbLoading }));
  if (q.k === 'play') return s('g', { class: 't-play', 'data-sound': q.name, 'data-row': String(q.row), transform: `translate(${q.x},${q.y})`, role: 'button', 'aria-label': TT.listen },
    s('circle', { r: 8 }), s('path', { d: 'M-2.6,-4 L4.2,0 L-2.6,4 Z' }));
  if (q.k === 'num') return s('g', { class: 'num-o', transform: `translate(${q.x},${q.y})` }, s('circle', { r: 10.5 }), s('text', { y: 4.6, text: q.n }));
  if (q.k === 'rule') return s('path', { class: 't-rule', d: `M${q.x},${q.y} H${q.x2}` });
  if (q.k === 'cross') return s('path', { class: 'i-cross', d: `M${q.x + 5},${q.y - 6} v12 M${q.x + 1},${q.y - 2.5} h8` });
  if (q.k === 'flag') return s('path', { class: 'i-flag', d: `M${q.x - 5},${q.y + 7} v-14 h11 l-2.5,4 l2.5,4 h-11` });
  if (q.k === 'fork') return s('path', { class: 'i-fork', d: `M${q.x},${q.y - 7} v5 C${q.x},${q.y + 2} ${q.x - 7},${q.y + 1} ${q.x - 7},${q.y + 7} M${q.x},${q.y - 2} C${q.x},${q.y + 2} ${q.x + 7},${q.y + 1} ${q.x + 7},${q.y + 7}` });
  return null;
}
const isCard = (n) => n.id.startsWith('s:');
const RX = { option: 10, cond: 10, voteopt: 10, split: 16, ref: 15 };

function drawNode(n, story, act) {
  const sc = n.key && story.scenes[n.key], name = n.kind === 'vote' ? TT.voteShort : String((sc && sc.name) || n.key || '').replace(/_/g, ' ');
  const label = isCard(n) ? (n.kind === 'vote' ? TT.vote : TT.scene(name)) : n.n ? TT.option(n.n, String(n.tip || '').split('\n')[0]) : null;
  const g = s('g', {
    class: (isCard(n) ? 'card' : 'ocard') + ' k-' + n.kind + (n.folded ? ' folded' : ''), 'data-id': n.id, 'data-key': isCard(n) ? n.key : null,
    'data-scene': isCard(n) ? null : n.scene, 'data-line': n.line || null, transform: `translate(${n.x},${n.y})`, tabindex: '0', role: 'button', 'aria-label': label,
    onClick: (e) => act(n, e),
  });
  g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(n); } });
  const tip = [n.tip, n.folded ? TT.folded : n.kind === 'ref' ? TT.goTo : ''].filter(Boolean).join('\n');
  g.append(s('rect', { class: 'card-bg', width: n.w, height: n.h, rx: RX[n.kind] || 12, title: tip || null }), ...n.draw.map(drawItem));
  if (isCard(n)) { // издалека видно только имя, крупно
    const f = s('text', { class: 'c-far', x: n.w / 2, y: n.h / 2, text: name });
    f.style.setProperty('--cap', Math.min(n.h * 0.6, n.w / Math.max(4, name.length * 0.6)).toFixed(1) + 'px');
    g.append(f);
  }
  return g;
}

// Значки проверки: красный – ошибки, жёлтый – предупреждения; у сцены – сразу после имени, у сложенного варианта – в углу
function drawBadges(g, n, cnt) {
  for (const x of g.querySelectorAll('.c-err, .c-err-n, .c-warn')) x.remove();
  let x = n.folded ? n.w - 16 : n.nameEnd + 17;
  const y = n.folded ? 16 : n.nameY;
  for (const [k, cls, tip] of [['E', 'c-err', TT.errors], ['W', 'c-warn', TT.warns]]) {
    if (!cnt[k]) continue;
    g.append(s('circle', { class: cls, cx: x, cy: y, r: 9, title: tip(cnt[k]) }), s('text', { class: 'c-err-n', x, y: y + 4, text: cnt[k] }));
    x += n.folded ? -22 : 22;
  }
}

// Невидимый слой для следующего шага: стрелки и оба их конца, места для «+», точка внизу каждой карточки.
// Пока не ловит нажатия (tree.css: pointer-events none)
function hits(L) {
  const g = s('g', { class: 'hits' }), dot = (id, kind, p) => s('circle', { class: 'hit-end', 'data-id': id, 'data-hit': kind, cx: p.x, cy: p.y, r: 14 });
  for (const a of L.arrows) if (!a.shared) g.append(s('path', { class: 'hit', 'data-id': a.id, 'data-hit': 'arrow', d: a.d }), dot(a.id, 'start', a.a), dot(a.id, 'end', a.b));
  for (const p of L.gaps) g.append(s('rect', { class: 'hit-gap', 'data-id': p.id, 'data-hit': 'gap', x: p.x - 14, y: p.y - 14, width: 28, height: 28 }));
  for (const n of L.nodes) if (['spine', 'chain', 'loose', 'option', 'cond', 'vote', 'voteopt'].includes(n.kind)) g.append(dot(n.id, 'anchor', n.out));
  return g;
}

// ---------- дерево ----------
function drawTree(host, model, story, { id, onScene, onEmpty, selected, counts, acts, onRow, media, at } = {}) {
  clear(host).classList.add('treehost');
  const place = places.get(id) || { z: 1, x: 0, y: 0, open: new Map(), folded: new Set() };
  if (!place.folded) place.folded = new Set(); // свёрнутые длинные сцены (R13)
  places.set(id, place);
  const paths = pathsTo(model);
  let L = null, svg = null, laidAt = 0, tall = 0, z = place.z, sel = selected || null, pick = null, marked = [], runNow = null, byScene = counts || null;
  let groups = new Map(); // id карточки → её <g>
  let ed = null;          // правка мышью (K6, только при включённой пробе – acts)
  let rowAt = at || null; // J2б: выбранная строка { key, item, optLine } – та же, что в живой переписке; optLine – строка кнопки, если выбрали её
  let inl = null;         // R13: строки сцены страницей поверх карточки { id, el, onOutside, keep }
  let pop = null;         // R13: картинка крупнее – { el }

  const view = h('div', { className: 'treeview', tabindex: '0', role: 'group', 'aria-label': TT.tree });
  const space = h('div', { className: 'treespace' });
  view.append(space);
  const shots = h('div', { className: 't-shots' }); // картинки у строк – только у видного места
  space.append(shots);
  const mini = h('div', { className: 'mini', title: TT.overview });
  const zb = (act, title, d) => {
    const b = h('button', { type: 'button', 'data-act': 'zoom-' + act, title, 'aria-label': title, onClick: () => zoom(act) });
    if (d) b.append(s('svg', { width: 16, height: 16, viewBox: '0 0 16 16', class: 'z-i' }, s('path', { d })));
    return b;
  };
  const pct = zb('one', TT.zoomOne);
  // обзор закрывает карточки в углу – его можно спрятать
  const nav = h('div', { className: 'treenav' + (miniOff ? ' nomini' : '') }), eye = zb('mini', miniOff ? TT.miniOn : TT.miniOff, 'M2,4 L6,2.5 L10,4 L14,2.5 V12 L10,13.5 L6,12 L2,13.5 Z M6,2.5 V12 M10,4 V13.5');
  eye.setAttribute('aria-pressed', String(!miniOff));
  nav.append(mini, h('div', { className: 'z-row' }, zb('out', TT.zoomOut, 'M3,8 H13'), pct, zb('in', TT.zoomIn, 'M3,8 H13 M8,3 V13'), zb('fit', TT.fit, 'M2,6 V2 H6 M10,2 H14 V6 M14,10 V14 H10 M6,14 H2 V10'), eye));
  host.append(view, nav);
  // где обзор и масштаб внутри окна схемы
  const navBox = () => { const a = nav.getBoundingClientRect(), b = view.getBoundingClientRect(); return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height }; };

  // --- место на экране: вокруг дерева – пустые поля в пол-окна, чтобы двигать его свободно в любую сторону.
  // place: x – насколько середина окна правее главной линии, y – что у верхнего края окна (в размерах дерева)
  const PX = () => Math.round(view.clientWidth / 2), PY = () => Math.round(view.clientHeight / 2);
  const save = () => { place.z = z; place.x = (view.scrollLeft + view.clientWidth / 2 - PX()) / z - L.axis; place.y = (view.scrollTop - PY()) / z; };
  const go = (x, y) => { view.scrollLeft = (L.axis + x) * z + PX() - view.clientWidth / 2; view.scrollTop = y * z + PY(); };
  function size() {
    space.style.width = Math.round(L.width * z) + 2 * PX() + 'px';
    space.style.height = Math.round(L.height * z) + 2 * PY() + 'px';
    svg.style.left = PX() + 'px';
    svg.style.top = PY() + 'px';
    svg.setAttribute('width', Math.round(L.width * z));
    svg.setAttribute('height', Math.round(L.height * z));
    svg.classList.toggle('far', z < FAR);
    svg.style.setProperty('--far', (13 / z).toFixed(1) + 'px');
    pct.textContent = Math.round(z * 100) + ' %';
    if (ed) ed.zoomed();
    placeInline();
    shotsSoon();
  }
  // R13: место поверх карточки (в размерах окна схемы, едет вместе с ней); карточки нет – закрыть
  function placeInline() {
    if (!inl || !L) return;
    const n = L.byId.get(inl.id);
    if (!n) { const o = inl.onOutside; o(); return; }
    // открытая карточка в раскладке – настоящей высоты строк: остальное дерево ниже, ничего не закрыто
    const hh = Math.ceil(inl.el.offsetHeight / z) + 6;
    if (inl.el.offsetHeight && (!place.grow || place.grow.id !== inl.id || Math.abs(place.grow.h - hh) > 1)) {
      place.grow = { id: inl.id, h: hh };
      if (n.h !== hh && !inl.building) { inl.building = true; build(inl.id, true); inl.building = false; return; }
    }
    const w = Math.max(n.w * z, 440) + 6; // чуть шире карточки – её рамка не выглядывает
    inl.el.style.width = Math.round(w) + 'px';
    inl.el.style.left = Math.round(PX() + (n.x + n.w / 2) * z - w / 2) + 'px';
    inl.el.style.top = Math.round(PY() + n.y * z - 3) + 'px';
  }
  // точка (px, py) окна остаётся на месте
  function setZoom(next, px = view.clientWidth / 2, py = view.clientHeight / 2, min = MIN_Z) {
    const x = (view.scrollLeft + px - PX()) / z, y = (view.scrollTop + py - PY()) / z;
    z = Math.min(MAX_Z, Math.max(min, next));
    size();
    view.scrollLeft = x * z + PX() - px;
    view.scrollTop = y * z + PY() - py;
    save();
    frame();
  }
  function zoom(act) {
    if (act === 'in') setZoom(Math.floor(z * 10 + 1.001) / 10);
    else if (act === 'out') { if (z > MIN_Z) setZoom(Math.ceil(z * 10 - 1.001) / 10); }
    else if (act === 'one') setZoom(1);
    else if (act === 'mini') {
      miniOff = !miniOff;
      nav.classList.toggle('nomini', miniOff);
      eye.setAttribute('aria-pressed', String(!miniOff));
      eye.title = miniOff ? TT.miniOn : TT.miniOff;
      eye.setAttribute('aria-label', eye.title);
      frame();
    } else {
      // вся серия – и не под обзором: место под ним оставлено слева и справа или снизу и сверху (что крупнее)
      const nb = navBox(), W = view.clientWidth - 8, H = view.clientHeight - 8;
      const side = Math.min((W - 2 * (nb.w + 12)) / L.width, H / L.height), low = Math.min(W / L.width, (H - 2 * (nb.h + 12)) / L.height);
      setZoom(Math.min(1, Math.max(side, low)), 0, 0, FIT_Z);
      view.scrollLeft = PX() + (L.width * z - view.clientWidth) / 2;
      view.scrollTop = PY() + (L.height * z - view.clientHeight) / 2;
    }
  }
  // Карточку – в видное место: center – посередине, иначе сдвинуть, только если не видно
  function reveal(n, center) {
    const W = view.clientWidth, H = view.clientHeight, gap = 24, x1 = n.x * z + PX(), y1 = n.y * z + PY();
    const move = (a, len, now, all) => (len > all - 2 * gap || a < now + gap ? a - gap : a + len > now + all - gap ? a + len - all + gap : now);
    view.scrollTop = center && n.h * z < H ? y1 + (n.h * z - H) / 2 : move(y1, n.h * z, view.scrollTop, H);
    view.scrollLeft = move(x1, n.w * z, view.scrollLeft, W);
    // карточка под обзором и масштабом – выше или правее него
    const nb = navBox(), cx = x1 - view.scrollLeft, cy = y1 - view.scrollTop, cw = n.w * z, ch = n.h * z;
    if (cx < nb.x + nb.w + 8 && cx + cw > nb.x - 8 && cy + ch > nb.y - 8 && cy < nb.y + nb.h + 8) {
      if (ch + 2 * gap < nb.y) view.scrollTop += cy + ch - (nb.y - gap);
      else if (nb.x + nb.w + gap + cw <= W - 8) view.scrollLeft -= nb.x + nb.w + gap - cx;
      // правее обзора не влезает (ушла бы под панель теста): верх карточки – у верхнего края, обзор закрывает только низ
      else view.scrollTop += cy - gap;
    }
    save();
    frame();
  }
  // ---- картинки у строк (R13): <img> только у видного места (с запасом в пол-экрана); далеко – одни рамки ----
  let shotList = [], shotRaf = 0;
  const shotEls = new Map(); // ключ → { el, n, q }
  function collectShots() {
    shotList = [];
    for (const n of L.nodes) for (const q of n.draw) if (q.k === 'thumb') shotList.push({ key: n.id + '|' + q.row + '|' + q.file, n, q });
    for (const [k, v] of shotEls) { if (!shotList.some((x) => x.key === k)) { v.el.remove(); shotEls.delete(k); } }
  }
  function shotsSoon() { if (!shotRaf) shotRaf = requestAnimationFrame(() => { shotRaf = 0; drawShots(); }); }
  function drawShots() {
    if (!media || !media.url || !L) return;
    const far = z < FAR, top = view.scrollTop - view.clientHeight / 2, bot = view.scrollTop + view.clientHeight * 1.5;
    const left = view.scrollLeft - view.clientWidth / 2, right = view.scrollLeft + view.clientWidth * 1.5;
    for (const x of shotList) {
      const X = PX() + (x.n.x + x.q.x) * z, Y = PY() + (x.n.y + x.q.y) * z, W = x.q.w * z, H = x.q.h * z;
      const near = !far && Y + H > top && Y < bot && X + W > left && X < right && !(L.hidden && L.hidden.has(x.n.key));
      let v = shotEls.get(x.key);
      // ушло с экрана – прячем, а не убираем: загрузка не обрывается, вернулись – уже на месте
      if (!near) { if (v) v.el.hidden = true; continue; }
      if (!v) { v = shotOf(x); shotEls.set(x.key, v); shots.append(v.el); }
      v.el.hidden = false;
      Object.assign(v.el.style, { left: Math.round(X) + 'px', top: Math.round(Y) + 'px', width: Math.round(W) + 'px', height: Math.round(H) + 'px' });
    }
  }
  // одна картинка: «загружается» – рамка в схеме; нет файла – «файла нет» красным там же
  function shotOf(x) {
    const el = h('div', { className: 't-shot' + (x.q.hidden ? ' hid' : ''), 'data-thumb': x.q.file, 'data-row': String(x.q.row) });
    const label = (t, miss) => { const g = groups.get(x.n.id), r = g && g.querySelector(`.t-thumb[data-row="${x.q.row}"] .t-thumb-l`); if (r) { r.textContent = t; r.classList.toggle('t-miss', !!miss); } };
    Promise.resolve(media.url(x.q.file)).then((url) => {
      if (!el.isConnected) return; // схему уже убрали (другая серия – адреса blob: освобождены)
      if (!url) { el.remove(); label(TT.thumbMissing, true); return; }
      const m = document.createElement(x.q.kind === 'video' ? 'video' : 'img');
      if (x.q.kind === 'video') { m.muted = true; m.preload = 'auto'; m.playsInline = true; }
      else m.alt = x.q.file;
      m.addEventListener('error', () => { el.remove(); label(TT.thumbMissing, true); });
      m.src = url;
      el.append(m);
    }, () => label(TT.thumbMissing, true));
    el.addEventListener('click', (e) => { if (Date.now() - dragged < 80) return; e.stopPropagation(); openPop(x.n, x.q); });
    return { el };
  }
  // картинка крупнее: подпись, «Заменить», «Убрать» (правка – те же действия строки, что на странице сцены)
  function openPop(n, q) {
    closePop();
    const big = h('div', { className: 't-pop-pic' + (q.hidden ? ' hid' : '') });
    const el = h('div', { className: 't-pop', role: 'dialog', 'aria-label': q.file },
      big,
      h('div', { className: 't-pop-row' },
        h('span', { className: 't-pop-name', text: (q.kind === 'bg' ? TT.bgName : '') + q.file + (q.hidden ? ' · ' + TT.hiddenTap : '') }),
        h('span', { className: 't-pop-gap' }),
        media.pick ? h('button', { className: 'tb', type: 'button', 'data-act': 'pop-replace', text: TT.replace, onClick: () => { closePop(); media.pick(n, q.row, 'replace'); } }) : null,
        media.pick ? h('button', { className: 'tb', type: 'button', 'data-act': 'pop-remove', text: TT.remove, onClick: () => { closePop(); media.pick(n, q.row, 'delete'); } }) : null,
        h('button', { className: 'tb', type: 'button', 'data-act': 'pop-close', title: TT.close, 'aria-label': TT.close, text: '×', onClick: () => closePop() })));
    big.append(h('span', { className: 't-pop-l', text: TT.thumbLoading }));
    Promise.resolve(media.url(q.file)).then((url) => {
      if (!el.isConnected) return;
      clear(big);
      if (!url) { big.append(h('span', { className: 't-pop-l t-miss', text: TT.thumbMissing })); return; }
      const m = document.createElement(q.kind === 'video' ? 'video' : 'img');
      if (q.kind === 'video') { m.controls = true; m.playsInline = true; } else m.alt = q.file;
      m.src = url;
      big.append(m);
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closePop(); } });
    const X = PX() + (n.x + q.x) * z, Y = PY() + (n.y + q.y) * z;
    el.style.left = Math.round(X) + 'px'; el.style.top = Math.round(Y) + 'px';
    space.append(el);
    pop = { el };
    const b = el.querySelector('button'); if (b) b.focus({ preventScroll: true });
  }
  function closePop() { if (pop) { pop.el.remove(); pop = null; } }

  // ---- линии фона (R13): подсветка всего отрезка одного фона и его имя ----
  const bgTip = h('div', { className: 't-bgtip' });
  bgTip.hidden = true;
  space.append(bgTip);
  function bgLight(file, at, start) {
    for (const x of svg.querySelectorAll('.bg-ln.on, .bg-end.on, .bg-start.on')) x.classList.remove('on');
    if (!file) { bgTip.hidden = true; return; }
    for (const x of svg.querySelectorAll(`.bg-ln[data-bg="${CSS.escape(file)}"], .bg-end[data-bg="${CSS.escape(file)}"], .bg-start[data-bg="${CSS.escape(file)}"]`)) x.classList.add('on');
    bgTip.textContent = TT.bgName + file + (start ? ' – ' + TT.bgMove : '');
    bgTip.hidden = false;
    if (at) { const r = space.getBoundingClientRect(); bgTip.style.left = Math.round(at.x - r.left + 12) + 'px'; bgTip.style.top = Math.round(at.y - r.top + 12) + 'px'; }
  }
  function bgLayer() {
    const g = s('g', { class: 'bg-lines' });
    if (!L.bg) return g;
    for (const l of L.bg.lines) {
      const tr = l.dx ? `translate(${l.dx},0)` : null, cls = 'bg-ln c' + (l.ci % 6) + ' p-' + l.part;
      g.append(s('path', { class: cls, 'data-bg': l.file, d: l.d, transform: tr }), s('path', { class: 'bg-hit', 'data-bg': l.file, d: l.d, transform: tr }));
    }
    for (const e of L.bg.ends) g.append(s('path', { class: 'bg-end c' + (e.ci % 6), 'data-bg': e.file, d: `M${e.x - 5},${e.y} H${e.x + 5}` }));
    // начало фона (строка «фон») – кружок: тянуть к другому сообщению (R13 г)
    if (media && media.moveRow) for (const b of L.bg.starts || []) g.append(s('circle', { class: 'bg-start c' + (b.ci % 6), 'data-bg': b.file, 'data-key': b.key, 'data-item': String(b.item), cx: b.x, cy: b.y, r: 5 }));
    g.addEventListener('pointerdown', (e) => { const t = e.target.closest('.bg-start'); if (t && e.button === 0) startBgDrag(e, t); });
    g.addEventListener('pointerover', (e) => { const t = e.target.closest('[data-bg]'); if (t) bgLight(t.dataset.bg, { x: e.clientX, y: e.clientY }, t.classList.contains('bg-start')); });
    g.addEventListener('pointerout', (e) => { if (!pinBg && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.bg-lines'))) bgLight(null); });
    g.addEventListener('click', (e) => { const t = e.target.closest('[data-bg]'); if (!t) return; e.stopPropagation(); pinBg = t.dataset.bg; bgLight(pinBg, { x: e.clientX, y: e.clientY }); });
    return g;
  }
  let pinBg = null;

  // ---- перенос строки на другую карточку (R13 г): куда упадёт, линия места ----
  // (cx, cy) – точка окна; skip – карточка, которую пропустить (открытые поверх неё строки ловят место сами)
  // → { key, node, after, end, y } | null; after – пункт, после которого встанет строка (-1 – в начало); end – ниже всех строк
  // свёрнутой карточки (встанет в конец сцены)
  function rowTarget(cx, cy, skip) {
    if (!svg || !L) return null;
    const r = svg.getBoundingClientRect(), x = (cx - r.left) / z, y = (cy - r.top) / z;
    const n = L.nodes.find((q) => isCard(q) && q.kind !== 'vote' && q.key && q.rows && q.id !== skip && x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
    if (!n) return null;
    const rows = n.rows.slice().sort((a, b) => a.y - b.y);
    if (!rows.length) return { key: n.key, node: n.id, after: -1, end: true, y: n.y + n.h - 8 };
    let after = rows[0].item - 1, ly = rows[0].y - 1;
    for (const q of rows) if (y - n.y > q.y + q.h / 2) { after = q.item; ly = q.y + q.h + 1; }
    const below = after === rows[rows.length - 1].item;
    return { key: n.key, node: n.id, after, end: below && !!n.long && place.folded.has(n.key), y: n.y + ly };
  }
  function dropHint(t) {
    for (const x of svg ? svg.querySelectorAll('.row-drop') : []) x.remove();
    const n = t && L ? L.byId.get(t.node) : null;
    if (n) svg.append(s('path', { class: 'row-drop', d: `M${n.x + 8},${t.y} H${n.x + n.w - 8}` }));
  }
  // тянут начало фона: место под курсором подсвечено, у края окна схема едет сама; Esc – отмена
  let rowDrag = null;
  function startBgDrag(e, t) {
    e.stopPropagation(); e.preventDefault();
    if (pop) closePop();
    if (inl) { const o = inl.onOutside; o(); if (inl) return; }
    rowDrag = { from: { key: t.dataset.key, item: Number(t.dataset.item) }, file: t.dataset.bg, x: e.clientX, y: e.clientY, on: false, to: null, auto: 0 };
    document.addEventListener('pointermove', bgDragMove, true);
    document.addEventListener('pointerup', bgDragUp, true);
    document.addEventListener('keydown', bgDragKey, true);
  }
  function bgDragEnd() {
    const d = rowDrag;
    rowDrag = null;
    document.removeEventListener('pointermove', bgDragMove, true);
    document.removeEventListener('pointerup', bgDragUp, true);
    document.removeEventListener('keydown', bgDragKey, true);
    if (d) { if (d.auto) cancelAnimationFrame(d.auto); view.classList.remove('t-rowdrag'); dropHint(null); bgLight(pinBg); }
    return d;
  }
  const bgDragKey = (e) => { if (e.key === 'Escape' && rowDrag) { e.preventDefault(); e.stopPropagation(); bgDragEnd(); } };
  function bgDragTrack() { rowDrag.to = rowTarget(rowDrag.x, rowDrag.y, null); dropHint(rowDrag.to); }
  function bgDragMove(e) {
    if (!rowDrag) return;
    if (!rowDrag.on) {
      if (Math.hypot(e.clientX - rowDrag.x, e.clientY - rowDrag.y) < 5) return;
      rowDrag.on = true;
      view.classList.add('t-rowdrag');
      bgLight(rowDrag.file);
      bgTip.hidden = true; // подсказка не закрывает строки, куда тянут
    }
    e.preventDefault();
    rowDrag.x = e.clientX; rowDrag.y = e.clientY;
    bgDragTrack();
    if (!rowDrag.auto) rowDrag.auto = requestAnimationFrame(bgEdge);
  }
  function bgEdge() {
    if (!rowDrag || !rowDrag.on) return;
    rowDrag.auto = 0;
    const r = view.getBoundingClientRect(), E = 48, sp = (v) => Math.max(-24, Math.min(24, Math.ceil(v / 4)));
    const dy = rowDrag.y < r.top + E ? sp(rowDrag.y - r.top - E) : rowDrag.y > r.bottom - E ? sp(rowDrag.y - r.bottom + E) : 0;
    const dx = rowDrag.x < r.left + E ? sp(rowDrag.x - r.left - E) : rowDrag.x > r.right - E ? sp(rowDrag.x - r.right + E) : 0;
    if (!dx && !dy) return;
    const l = view.scrollLeft, t = view.scrollTop;
    view.scrollLeft = l + dx; view.scrollTop = t + dy;
    if (view.scrollLeft !== l || view.scrollTop !== t) bgDragTrack();
    rowDrag.auto = requestAnimationFrame(bgEdge);
  }
  function bgDragUp() {
    const d = bgDragEnd();
    if (!d || !d.on) return;
    dragged = Date.now();
    const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', stop, true);
    setTimeout(() => window.removeEventListener('click', stop, true), 0);
    if (d.to) media.moveRow(d.from, d.to);
  }

  const seen = (n) => n.y * z >= place.y * z + 8 && (n.y + n.h) * z <= place.y * z + (tall || view.clientHeight) - 8;

  // --- разложить и нарисовать заново; anchor – карточка, которая останется на своём месте экрана
  function build(anchor, still) {
    const keep = L && anchor ? L.byId.get(anchor) : null, x = place.x, top = place.y;
    const focused = svg && svg.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    laidAt = view.clientWidth;
    tall = view.clientHeight;
    L = layoutTree(model, story, laidAt, place.open, { addopt: !!ed, folded: place.folded, grow: place.grow || null });
    const next = s('svg', { class: 'map tree', width: L.width, height: L.height, viewBox: `0 0 ${L.width} ${L.height}`, role: 'group', 'aria-label': TT.tree });
    next.append(s('defs', null, HEADS.map((k) => s('marker', { id: 'tr-' + k, viewBox: '0 0 10 9', refX: 5, refY: 8, markerWidth: 5.6, markerHeight: 5, orient: 0 }, s('path', { d: 'M0,0 H10 L5,9 z', class: 'hd-' + k })))));
    for (const a of L.arrows) next.append(s('path', { class: `lk t-${a.kind}`, 'data-id': a.id, 'data-to': a.to, d: a.d, 'marker-end': a.head ? `url(#tr-${a.kind})` : null }));
    // дальние стрелки ловят мышь полосой пошире (под карточками): наведение подсвечивает всю линию
    for (const a of L.arrows) if (a.kind === 'far') next.append(s('path', { class: 'far-hit', 'data-id': a.id, d: a.d }));
    for (const l of L.labels) next.append(s('text', { class: 't-label' + (l.mid ? ' mid' : ''), x: l.x, y: l.y, text: l.text }));
    groups = new Map();
    for (const n of L.nodes) { const g = drawNode(n, story, act); groups.set(n.id, g); next.append(g); }
    next.append(bgLayer());
    next.append(hits(L));
    next.addEventListener('pointerover', (e) => lightAt(e.target));
    next.addEventListener('pointerleave', () => light(null));
    if (svg) svg.replaceWith(next); else space.append(next);
    svg = next;
    lit = null;
    size();
    if (ed) ed.built();
    drawMini();
    badges();
    paint();
    const now = anchor ? L.byId.get(anchor) : null;
    go(x, now && keep ? top + now.y - keep.y : top);
    if (now && !still) reveal(now); else frame();
    collectShots();
    drawShots();
    if (focused && groups.has(focused)) groups.get(focused).focus({ preventScroll: true });
  }
  // Места под схему стало больше или меньше (панель, размер окна). Раскладка та же – карточки остаются те же самые
  function sync() {
    if (!host.isConnected || !view.clientWidth || (view.clientWidth === laidAt && view.clientHeight === tall)) return;
    const at = anchorId(), was = at && seen(L.byId.get(at)), n = layoutTree(model, story, view.clientWidth, place.open, { addopt: !!ed, folded: place.folded, grow: place.grow || null });
    const same = n.width === L.width && n.nodes.length === L.nodes.length && n.nodes.every((q, i) => ['id', 'x', 'y', 'w', 'h'].every((k) => q[k] === L.nodes[i][k]));
    if (!same) { build(at); return; }
    const { x, y } = place;
    laidAt = view.clientWidth;
    tall = view.clientHeight;
    size();
    go(x, y);
    if (was) reveal(L.byId.get(at)); else frame();
  }
  // что держать на месте: выбранное, если его видно, или верхняя сцена на экране
  function anchorId() {
    const a = [pick, ...marked.slice(-1), sel && 's:' + sel, runNow && 's:' + runNow.current].find((i) => i && L.byId.has(i) && seen(L.byId.get(i)));
    if (a) return a;
    const top = place.y, n = L.nodes.filter((q) => isCard(q) && q.y + q.h > top + 10).sort((p, q) => p.y - q.y)[0];
    return n ? n.id : null;
  }
  // После правки мышью (QA K6): раскрыть ветки с новым, довести изменённое место с соседями до видного, коротко подсветить.
  // f – { keys: сцены, ids: карточки вариантов, fresh: новые сцены }; видно целиком – схема не двигается
  function focus(f) {
    if (!f || !L) return;
    const keys = (f.keys || []).filter((k) => story.scenes[k]), fresh = (f.fresh || []).filter((k) => keys.includes(k)), ids = f.ids || [];
    const open = (k) => { for (const [from, n] of paths.get(k) || []) place.open.set(from, n); };
    // сначала сцены правки, потом кнопки и новые сцены – они важнее, их ветка раскрывается последней
    for (const k of keys) if (!fresh.includes(k)) open(k);
    for (const id of ids) { const m = /^o:(.+):(\d+)$/.exec(id); if (m) { open(m[1]); place.open.set(m[1], +m[2]); } }
    for (const k of fresh) open(k);
    build(null);
    const at = (id) => L.byId.get(id) || (id.startsWith('s:') && L.hidden.has(id.slice(2)) ? L.byId.get(L.hidden.get(id.slice(2))) : null);
    const main = [...fresh.map((k) => 's:' + k), ...ids, ...keys.map((k) => 's:' + k)].map(at).filter(Boolean);
    if (!main.length) return;
    // соседи: карточки на другом конце стрелок изменённых
    const box = new Set(main);
    for (const a of L.arrows) {
      const from = Array.isArray(a.from) ? a.from : [a.from];
      if (a.kind === 'far') continue;
      if (main.some((n) => from.includes(n.id))) { const t = L.byId.get(a.to); if (t) box.add(t); }
      if (main.some((n) => n.id === a.to)) for (const q of from) { const t = L.byId.get(q); if (t) box.add(t); }
    }
    const list = [...box], x1 = Math.min(...list.map((n) => n.x)), y1 = Math.min(...list.map((n) => n.y));
    const x2 = Math.max(...list.map((n) => n.x + n.w)), y2 = Math.max(...list.map((n) => n.y + n.h));
    const W = view.clientWidth, H = view.clientHeight, gap = 24, sx = x1 * z + PX(), sy = y1 * z + PY(), sw = (x2 - x1) * z, sh = (y2 - y1) * z;
    const shown = sx >= view.scrollLeft + gap && sx + sw <= view.scrollLeft + W - gap && sy >= view.scrollTop + gap && sy + sh <= view.scrollTop + H - gap;
    if (!shown) {
      // помещается – посередине; нет – с первой изменённой карточки
      if (sw <= W - 2 * gap) view.scrollLeft = sx + sw / 2 - W / 2; else { const n = main[0]; view.scrollLeft = (n.x + n.w / 2) * z + PX() - W / 2; }
      if (sh <= H - 2 * gap) view.scrollTop = sy + sh / 2 - H / 2; else view.scrollTop = main[0].y * z + PY() - gap;
    }
    // дерево помещается по ширине – видно по ширине целиком (сдвиг – наименьший), не уезжает за край
    const tw = L.width * z, tx = PX();
    if (tw <= W - 2 * gap) {
      if (tx < view.scrollLeft + gap) view.scrollLeft = tx - gap;
      else if (tx + tw > view.scrollLeft + W - gap) view.scrollLeft = tx + tw - W + gap;
    }
    save();
    frame();
    // подсветка нового – полторы секунды
    const lit = main.map((n) => groups.get(n.id)).filter(Boolean);
    for (const g of lit) g.classList.add('flash');
    setTimeout(() => { for (const g of lit) g.classList.remove('flash'); }, 1600);
  }
  // сцена внутри сложенных вариантов – раскрыть путь к ней
  function unfold(key) {
    if (!key || !L.hidden.has(key)) return;
    for (const [from, n] of paths.get(key) || []) place.open.set(from, n);
    build(anchorId());
  }

  // --- нажатия
  function act(n, e) {
    // «свернуть» / «ещё N строк – развернуть» у длинной сцены
    const f = e && e.target && e.target.closest ? e.target.closest('[data-fold]') : null;
    if (f && isCard(n) && n.key) { if (place.folded.has(n.key)) place.folded.delete(n.key); else place.folded.add(n.key); build(n.id); return; }
    if (Date.now() - dragged < 80) return; // щелчок сразу после перетаскивания – это не щелчок
    if (ed && ed.busy()) return;
    const pl = e && e.target && e.target.closest ? e.target.closest('[data-sound]') : null;
    if (pl && media && media.play) { media.play(pl.dataset.sound, pl); return; }
    const th = e && e.target && e.target.closest ? e.target.closest('.t-thumb') : null;
    if (th && media && media.url) { const q = n.draw.find((d) => d.k === 'thumb' && String(d.row) === th.dataset.row); if (q) { openPop(n, q); return; } }
    // R13: щелчок по словам на карточке сцены – правка прямо здесь (издалека слов не видно)
    const row = onRow && isCard(n) && z >= FAR && e && e.target && e.target.closest ? e.target.closest('[data-row]') : null;
    if (row && onRow(n, Number(row.dataset.row))) return;
    if (n.kind === 'ref') { show(n.to); return; }
    if (n.kind === 'end' || n.kind === 'broken') { const o = L.byId.get(n.owner); if (o) act(o); return; }
    const own = !isCard(n) && n.kind !== 'split' && n.kind !== 'voteask';
    pick = own ? n.id : null;
    // сложенный вариант – только раскрыть
    if (n.folded) { place.open.set(n.vote ? 'v:' + n.vote : n.scene, n.n); build(n.id); paint(); return; }
    const key = isCard(n) ? n.key : n.scene;
    if (onScene) onScene(key, own ? n.line || null : null, n);
    if (sel !== key) pick = null; // остались в правке другой сцены
    paint();
  }
  // QA K2: в запутанных сериях дальние стрелки идут пучком – наведение на стрелку или плашку «Назад к …»
  // подсвечивает всю линию (стрелку в плашку и обход) и обе карточки
  let lit = null;
  function lightAt(t) {
    const el = t && t.closest ? t.closest('[data-id]') : null, id = el ? el.dataset.id : '';
    if (id.startsWith('f:')) { const a = L.arrows.find((q) => q.id === id); light(a ? a.from : null); }
    else if (id.startsWith('ref:')) { const n = L.byId.get(id); light(n ? n.owner : null); }
    else light(null);
  }
  function light(from) {
    if (lit === from) return;
    lit = from;
    for (const x of svg.querySelectorAll('.lit')) x.classList.remove('lit');
    if (!from) return;
    const far = L.arrows.find((q) => q.kind === 'far' && q.from === from), ref = L.byId.get('ref:' + from);
    const ids = [from, far && far.id, far && far.to, ref && ref.id, ...(ref ? L.arrows.filter((q) => q.to === ref.id).map((q) => q.id) : []), ref && ref.to && 's:' + ref.to];
    for (const i of ids) if (i) for (const x of svg.querySelectorAll(`[data-id="${CSS.escape(i)}"]:not(.far-hit):not(.hit):not(.hit-end)`)) x.classList.add('lit');
  }
  // классы: выбрано, обведено «Показать», пройдено в тесте
  function paint() {
    paintRow();
    const past = new Set(runNow ? runNow.visited : []);
    for (const [i, g] of groups) {
      const n = L.byId.get(i), k = isCard(n) ? n.key : null;
      g.classList.toggle('sel', pick ? i === pick : !!k && k === sel);
      g.classList.toggle('hl', marked.includes(i));
      g.classList.toggle('vis', !!k && past.has(k));
      g.classList.toggle('cur', !!k && !!runNow && runNow.current === k);
    }
  }
  // строка живой переписки: полоса под её словами на карточке; у кнопки – обведена её карточка
  const optOf = (a) => (a && a.optLine ? L.nodes.find((n) => !isCard(n) && n.line === a.optLine && n.scene === a.key) : null);
  const rowIn = (a) => { const n = a ? L.byId.get('s:' + a.key) : null, q = n && n.rows ? n.rows.find((r) => r.item === a.item) : null; return q ? { n, q } : null; };
  function paintRow() {
    for (const x of svg.querySelectorAll('.row-at')) x.remove();
    for (const x of svg.querySelectorAll('.at')) x.classList.remove('at');
    if (!rowAt) return;
    const o = optOf(rowAt), r = o ? null : rowIn(rowAt), n = o || (r && r.n) || L.byId.get('s:' + rowAt.key);
    if (!n) return;
    const g = groups.get(n.id);
    if (r) g.querySelector('.card-bg').after(s('rect', { class: 'row-at', x: 8, y: r.q.y - 1, width: n.w - 16, height: r.q.h + 2, rx: 6 }));
    else g.classList.add('at');
  }
  function badges() {
    const of = (k) => (byScene ? byScene.get(k) || { E: 0, W: 0 } : { E: (model.cards.get(k) || { errors: 0 }).errors, W: 0 });
    for (const n of L.nodes) {
      if (n.hides) { const l = n.hides.map(of); drawBadges(groups.get(n.id), n, { E: l.reduce((a, c) => a + c.E, 0), W: l.reduce((a, c) => a + c.W, 0) }); }
      else if (isCard(n)) drawBadges(groups.get(n.id), n, of(n.key));
    }
  }
  function show(key) {
    sync();
    unfold(key);
    const n = L.byId.get('s:' + key);
    if (!n) return;
    host.scrollIntoView({ block: 'nearest' });
    marked = [n.id];
    paint();
    reveal(n, true);
    outlineAt(key);
  }

  // --- обзор в углу: всё дерево, рамка – что видно; щелчок и перетаскивание – перейти туда
  let map = null, box = null, k = 1;
  function drawMini() {
    k = Math.min(130 / L.width, 232 / L.height);
    const w = Math.ceil(L.width * k) + 4, hh = Math.ceil(L.height * k) + 4, num = (v) => v.toFixed(1);
    box = s('rect', { class: 'm-box', rx: 2 });
    map = s('svg', { width: w, height: hh, viewBox: `-2 -2 ${w} ${hh}`, class: 'm-svg' },
      L.nodes.filter((n) => n.kind !== 'ref').map((n) => s('rect', { class: 'm-' + n.kind, x: num(n.x * k), y: num(n.y * k), width: num(n.w * k), height: num(Math.max(2, n.h * k)), rx: 1 })), box);
    clear(mini).append(map);
  }
  function frame() {
    if (!box) return;
    const part = (from, len, all) => { const a = Math.min(all, Math.max(0, from)); return [a * k, Math.max(3, (Math.min(all, from + len) - a) * k)]; };
    const [x, w] = part((view.scrollLeft - PX()) / z, view.clientWidth / z, L.width), [y, hh] = part((view.scrollTop - PY()) / z, view.clientHeight / z, L.height);
    for (const [a, v] of Object.entries({ x, y, width: w, height: hh })) box.setAttribute(a, v.toFixed(1));
  }
  const jump = (e) => {
    const r = map.getBoundingClientRect();
    view.scrollLeft = ((e.clientX - r.left - 2) / k) * z + PX() - view.clientWidth / 2;
    view.scrollTop = ((e.clientY - r.top - 2) / k) * z + PY() - view.clientHeight / 2;
  };
  mini.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); mini.setPointerCapture(e.pointerId); jump(e); });
  mini.addEventListener('pointermove', (e) => { if (mini.hasPointerCapture(e.pointerId)) jump(e); });

  // --- движение: тянуть пустое место (или средней кнопкой где угодно); щелчок по пустому месту – снять выбор
  // тянуть можно и с карточки: сдвинули больше 4 px – это перетаскивание, щелчок по карточке не сработает
  let drag = null, dragged = 0;
  view.addEventListener('pointerdown', (e) => {
    const r = view.getBoundingClientRect();
    if (e.clientX - r.left >= view.clientWidth || e.clientY - r.top >= view.clientHeight) return; // полоса прокрутки
    if (pop && pop.el.contains(e.target)) return;
    if (pop) closePop();
    if (pinBg && !(e.target.closest && e.target.closest('.bg-lines'))) { pinBg = null; bgLight(null); }
    if (inl && inl.el.contains(e.target)) return; // строки поверх карточки – свои нажатия
    if (inl) { const o = inl.onOutside; o(); if (inl) return; }
    if (ed && ed.down(e)) return; // точка, «+», стрелка, вариант – правка, а не движение схемы
    const empty = !e.target.closest('.card, .ocard');
    if (!(e.button === 1 || e.button === 0)) return;
    if (e.button === 1) e.preventDefault();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, l: view.scrollLeft, t: view.scrollTop, moved: false, main: e.button === 0 && empty };
  });
  view.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      view.setPointerCapture(e.pointerId);
      view.classList.add('panning');
    }
    view.scrollLeft = drag.l - dx;
    view.scrollTop = drag.t - dy;
  });
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    view.classList.remove('panning');
    if (d.moved) dragged = Date.now();
    if (d.moved || !d.main || e.type !== 'pointerup') return;
    marked = [];
    rowAt = null;
    paint();
    if (!sel) outlineAt(null);
    if (onEmpty) onEmpty();
  };
  view.addEventListener('pointerup', drop);
  view.addEventListener('pointercancel', drop);
  view.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const r = view.getBoundingClientRect(), d = Math.max(-120, Math.min(120, e.deltaMode ? e.deltaY * 30 : e.deltaY));
    setZoom(z * Math.exp(-d * 0.0016), e.clientX - r.left, e.clientY - r.top, Math.min(MIN_Z, z));
  }, { passive: false });
  view.addEventListener('scroll', () => { if (view.clientWidth === laidAt && view.clientHeight === tall) save(); frame(); shotsSoon(); }, { passive: true });

  if (acts) ed = treeEdit({ host, view, story, acts, get: () => ({ L, svg, z, groups }), onDragged: () => { dragged = Date.now(); } });
  build(null);
  live = { host, zoom };
  // панель открылась или закрылась, окно растянули – место другое; наблюдатель срабатывает до показа кадра
  const watch = new ResizeObserver(() => { if (host.isConnected) { sync(); frame(); } else watch.disconnect(); });
  watch.observe(view);

  return {
    get layout() { return L; },
    sameAt: () => true, // дерево само следит за шириной
    counts(b) { byScene = b || null; badges(); },
    select(key) {
      if (!key || (pick && L.byId.has(pick) && L.byId.get(pick).scene !== key)) pick = null;
      if (key !== sel) marked = [];
      sel = key;
      unfold(key);
      paint();
      outlineAt(key);
    },
    // тест: пройденные сцены и та, где сейчас ход; ход перешёл в другую сцену (moved) – она сдвигается на видное место
    run(r) {
      runNow = r || null;
      if (r) { sync(); unfold(r.current); }
      paint();
      const n = r ? L.byId.get('s:' + r.current) : null;
      if (n) reveal(n, r.moved && !seen(n)); // сдвигает, только если не видно
    },
    // «Показать» из списка проблем: сцена и, если проблема в кнопке, её карточка – обведены
    // rowKey – у кнопки своя ветка, она начинается этой сценой: кнопка – та, чья стрелка ведёт в неё
    mark(key, { line, rowKey } = {}) {
      sync();
      unfold(key);
      const into = rowKey ? L.arrows.find((a) => a.to === 's:' + rowKey && /^[oc]:/.test(a.from) && L.byId.get(a.from).scene === key) : null;
      const card = L.byId.get('s:' + key), opt = line ? L.nodes.find((n) => n.line === line && n.scene === key) : into ? L.byId.get(into.from) : null;
      if (opt && opt.folded) { place.open.set(key, opt.n); build(opt.id); }
      marked = [card && card.id, opt && opt.id].filter(Boolean);
      paint();
      const at = L.byId.get(marked[marked.length - 1]);
      if (!at) return;
      host.scrollIntoView({ block: 'nearest' });
      reveal(at, true);
    },
    show,
    focus,
    // J2б: at – только подсветить строку; pickRow – выбрать строку сцены (или кнопку по её строке optLine): раскрыть, показать, подсветить; видно – схема стоит
    at(a) { rowAt = a || null; paint(); },
    pickRow(a) {
      sync();
      unfold(a.key);
      const n = L.byId.get('s:' + a.key);
      if (!n) return false;
      if (!(n.rows || []).some((r) => r.item === a.item) && place.folded.has(a.key)) { place.folded.delete(a.key); build(n.id); }
      const f = optOf(a);
      if (f && f.folded) { place.open.set(a.key, f.n); build(f.id); }
      rowAt = a;
      marked = [];
      paint();
      outlineAt(a.key);
      host.scrollIntoView({ block: 'nearest' });
      const o = optOf(a), r = o ? null : rowIn(a), c = o || L.byId.get('s:' + a.key), top = c.y + (r ? r.q.y : 0), hh = r ? r.q.h : Math.min(c.h, 120);
      const W = view.clientWidth, H = view.clientHeight, y = top * z + PY() - view.scrollTop, x = c.x * z + PX() - view.scrollLeft;
      if (y < 40 || y + hh * z > H - 60) view.scrollTop = (top + hh / 2) * z + PY() - H / 2;
      if (x < 0 || x + c.w * z > W) view.scrollLeft = (c.x + c.w / 2) * z + PX() - W / 2;
      save();
      frame();
      const g = groups.get(c.id);
      if (g) g.focus({ preventScroll: true });
      return true;
    },
    // что видно: выбранная строка, если она на экране, иначе – верхняя строка сцены на экране → { key, item } | null
    place() {
      const T0 = view.scrollTop - PY(), L0 = view.scrollLeft - PX(), H = view.clientHeight, W = view.clientWidth;
      const inView = (n, y, hh) => (n.y + y) * z >= T0 && (n.y + y + hh) * z <= T0 + H && (n.x + n.w) * z > L0 && n.x * z < L0 + W;
      const o = optOf(rowAt), r = o ? null : rowIn(rowAt);
      if (o ? inView(o, 0, Math.min(o.h, 30)) : r && inView(r.n, r.q.y, r.q.h)) return rowAt;
      let best = null, by = Infinity;
      for (const n of L.nodes) if (isCard(n) && n.kind !== 'vote' && n.key) for (const q of n.rows || []) if (n.y + q.y < by && inView(n, q.y, q.h)) { by = n.y + q.y; best = { key: n.key, item: q.item }; }
      return best;
    },
    // R13 г: место строки под точкой окна и его линия (строки, открытые поверх карточки, тянут на другую карточку)
    rowTarget,
    dropHint,
    // R13: место поверх карточки сцены (id) для её строк; onOutside – нажали мимо. → элемент или null
    // keep – пункт, по словам которого щёлкнули: после settle() его строка там же на экране, где были слова
    overlay(nid, onOutside, keep) {
      if (inl) { inl.ro.disconnect(); inl.el.remove(); inl = null; }
      const n = L && L.byId.get(nid);
      if (!n) return null;
      const el = h('div', { className: 't-inline', 'data-for': nid });
      space.append(el);
      const row = Number.isInteger(keep) && n.rows ? n.rows.find((q) => q.item === keep) : null;
      inl = { id: nid, el, onOutside, keepY: row ? PY() + (n.y + row.y) * z - view.scrollTop : null, keep };
      // поле правки открылось или закрылось – высота другая: дерево ниже двигается, карточка на месте
      inl.ro = new ResizeObserver(() => { if (inl && inl.el === el && el.isConnected) placeInline(); });
      inl.ro.observe(el);
      return el;
    },
    settle() {
      if (!inl) return;
      placeInline();
      const r = inl.keepY !== null ? inl.el.querySelector(`.pg-row[data-item="${inl.keep}"]`) : null;
      if (r) { const vr = view.getBoundingClientRect(), y = r.getBoundingClientRect().top - vr.top; view.scrollTop += y - inl.keepY; save(); frame(); }
      inl.keepY = null;
    },
    // keep – строки откроются снова (схема рисуется заново после правки): место под ними остаётся
    closeOverlay(keep) {
      if (!inl) return;
      inl.ro.disconnect(); inl.el.remove(); inl = null;
      if (place.grow && !keep) { place.grow = null; if (host.isConnected) build(null, true); }
    },
  };
}
