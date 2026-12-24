// Схема серии деревом сверху вниз (K2; макеты 01A, 12A, 12B, Правила_экранов.md, разделы 1, 2 и 4).
// Раскладка – editor/shared/layout-tree.js (та же в тестах). Здесь: стрелки (SVG) под карточками (обычные элементы, cards.js –
// один рисовальщик для просмотра и правки, техзадание 17), движение как в Miro (тянуть пустое место, колесо, Ctrl и колесо, обзор
// в углу), выбор, значки проверки и ход теста. Высоту карточек меряем после рисования и раскладываем ещё раз. Правка слов –
// cardedit.js, фон слева – bgtrack.js. Дерево раскладывается само; что переставили и растянули руками (cardmove.js) – hand,
// запись поверх раскладки (shared/handplace.js): её хранит окно (places.js), в тексте серии её нет.
// Имена и места для следующего шага (тянуть стрелки, «+») – data-id у всего и невидимый слой .hits; описание – ПРОЧТИ.md.
import { layoutTree, TL, pathsTo } from './shared/layout-tree.js';
import { drawEpisode, legend } from './map.js';
import { s } from './svg.js';
import { h, clear } from './dom.js';
import { outlineAt } from './outline.js';
import { TT } from './tree-texts.js';
import { CT } from './card-texts.js';
import { treeEdit } from './tree-edit.js';
import { cardEl, fitCard, isScene as isCard, hasPick, ratios, sizePic, faceOn } from './cards.js';
import { cardEdit } from './cardedit.js';
import { bgTrack } from './bgtrack.js';
import { chatCard } from './chatcard.js';
import { pathColor, PATH_DARK } from './shared/chapters.js';
import { cardPath, arrowPath } from './shared/chapterpaths.js';
import { chatFlow } from './shared/chatflow.js';
import { openMenu } from './menu.js';
import { cardMove } from './cardmove.js';
import { anyHand } from './shared/handplace.js';

const MIN_LOOK = 0.7;        // мельче при открытии сами не делаем: слов не прочитать
const MIN_Z = 0.25, MAX_Z = 2, FIT_Z = 0.03, PIC_Z = 0.08, FAR = 0.45; // «вся серия» – до FIT_Z; мельче PIC_Z картинок не видно, не грузим
const HEADS = ['branch', 'next', 'split', 'vote', 'broken', 'far'];
// цвет пути: у карточки, стрелки, точки и «+» – переменная --path; путей нет – обычные цвета
export const tone = (el, path) => { if (el.toned === path) return el; el.toned = path; if (path) el.style.setProperty('--path', pathColor(path)); else el.style.removeProperty('--path'); el.classList.toggle('on-path', !!path); return el; };
// остриё рисует наконечник, линия кончается под ним, на TIP выше: конец стрелки всегда входит в карточку сверху
const TIP = 11;
export const under = (d) => d.replace(/(-?[\d.]+)$/, (y) => String(Math.round((+y - TIP) * 10) / 10));
const headOf = (kind, path) => (path ? 'p' + ((path - 1) % PATH_DARK.length + 1) : kind);
let old = false;             // показываем прежнюю схему (до перезагрузки окна)
const places = new Map();    // серия → { z, x, y, open } – где был и что раскрыто; только в памяти окна
let live = null;             // дерево на экране – для клавиш
const MISS = 2.4;            // нет файла картинки: стороны рамки
const LOW = 900;             // дерево уже – размер в своей строке под ним, обзора нет: иначе они закрывают слова карточек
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
// Строка под схемой: подсказка (или значки прежней схемы) и переключатель; onKind – нарисовать заново; editable – серию можно править мышью;
// ready() – закрыть открытое поле, как «Готово» (false – остаёмся)
export function mapLegend(onKind, editable = false, ready = null) {
  const p = old ? legend() : h('p', { className: 'legend' }, h('span', { text: editable ? TT.editHint : TT.hint }));
  p.append(h('button', { className: 'link-btn', type: 'button', 'data-act': 'map-kind', onClick: () => { if (ready && !ready()) return; old = !old; onKind(); }, text: old ? TT.newMap : TT.oldMap }));
  return p;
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
function drawTree(host, model, story, opts = {}) {
  const { id, onScene, onEmpty, selected, acts, media, at, testing } = opts;
  clear(host).classList.add('treehost');
  const place = places.get(id) || { z: opts.zoom || 1, x: 0, y: null, open: new Map(), folded: new Set() };
  if (!place.folded) place.folded = new Set(); // свёрнутые длинные сцены (R13)
  places.set(id, place);
  let paths = pathsTo(model);
  let L = null, laidAt = 0, tall = 0, z = place.z, sel = selected || null, pick = null, marked = [], runNow = null, byScene = opts.counts || null;
  let groups = new Map(); // id карточки → её элемент
  const sizes = new Map(); // id карточки → { h, rows } – померено
  const cache = new Map(); // id карточки → { sig, el }: не поменялась – остаётся той же (фокус, видео, место каретки)
  let ed = null;          // правка мышью (K6, только при включённой пробе – acts)
  let ce = null;          // правка прямо на карточке
  let col = null;         // полоса фонов слева
  let cc = null;          // карточка «Чат» над первой сценой
  let mv = null;          // карточки двигают и растягивают
  let hand = anyHand(opts.hand) ? opts.hand : null;
  let rowAt = at || null; // J2б: выбранная строка { key, item, optLine } – та же, что в живой переписке; optLine – строка кнопки, если выбрали её

  const view = h('div', { className: 'treeview', tabindex: '0', role: 'group', 'aria-label': TT.tree });
  const space = h('div', { className: 'treespace' });
  view.append(space);
  // доска: стрелки, поверх – карточки, поверх – точки и «+» (нажатия сквозь них)
  const board = h('div', { className: 'map tree', role: 'group', 'aria-label': TT.tree }), layer = h('div', { className: 't-cards' }), chatLayer = h('div', { className: 't-chat' });
  let svg = s('svg', { class: 't-lines' });
  const top = s('svg', { class: 't-top' });
  board.append(svg, chatLayer, layer, top);
  space.append(board);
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
  const even = h('button', { className: 'z-even', type: 'button', 'data-act': 'even', title: TT.evenTip, text: TT.even, onClick: () => { if (!ce || ce.finish()) setHand(null); } });
  nav.append(mini, even, h('div', { className: 'z-row' }, zb('out', TT.zoomOut, 'M3,8 H13'), pct, zb('in', TT.zoomIn, 'M3,8 H13 M8,3 V13'), zb('fit', TT.fit, 'M2,6 V2 H6 M10,2 H14 V6 M14,10 V14 H10 M6,14 H2 V10'), eye));
  host.append(view, nav);
  // где обзор и масштаб внутри окна схемы
  const low = () => host.classList.toggle('low', host.clientWidth > 0 && host.clientWidth < LOW);
  low();
  const navBox = () => { if (host.classList.contains('low')) return { x: view.clientWidth + 8, y: view.clientHeight + 8, w: 0, h: 0 }; const a = nav.getBoundingClientRect(), b = view.getBoundingClientRect(); return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height }; };

  // --- место на экране: вокруг дерева – пустые поля в пол-окна, чтобы двигать его свободно в любую сторону.
  // place: x – насколько середина окна правее главной линии, y – что у верхнего края окна (в размерах дерева, от его верха)
  // win – размеры окна на время одной перекладки: иначе каждый вопрос заставляет браузер считать всё заново (60 сцен – 50 мс)
  let win = null;
  const wide = () => (win ? win.w : view.clientWidth), high = () => (win ? win.h : view.clientHeight);
  const PX = () => Math.round(wide() / 2), PY = () => Math.round(high() / 2);
  const save = () => { place.z = z; place.x = (view.scrollLeft + wide() / 2 - PX()) / z - L.axis; place.y = (view.scrollTop - PY()) / z - L.oy; };
  const go = (x, y) => { view.scrollLeft = (L.axis + x) * z + PX() - wide() / 2; view.scrollTop = (y + L.oy) * z + PY(); };
  const ry = (l, n) => n.y - l.oy; // высота от верха дерева: карточку подняли выше первой – остальные считаются там же
  const small = () => nav.classList.toggle('small', L.width * z <= 1.2 * wide() && L.height * z <= 1.5 * high());
  function size(later) {
    small();
    space.style.width = Math.round(L.width * z) + 2 * PX() + 'px';
    space.style.height = Math.round(L.height * z) + 2 * PY() + 'px';
    board.style.left = PX() + 'px';
    board.style.top = PY() + 'px';
    board.style.width = L.width * z + 'px';
    board.style.height = L.height * z + 'px';
    layer.style.transform = chatLayer.style.transform = `scale(${z})`;
    for (const g of [svg, top]) { g.setAttribute('width', L.width * z); g.setAttribute('height', L.height * z); }
    board.classList.toggle('far', z < FAR);
    board.style.setProperty('--far', (13 / z).toFixed(1) + 'px');
    pct.textContent = Math.round(z * 100) + ' %';
    if (ed) ed.zoomed();
    if (col && !later) col.moved(); // later – полосу фонов сейчас всё равно соберут заново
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
    if (opts.onZoom) opts.onZoom(z);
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
    // карточка под обзором и масштабом – выше или левее него
    const nb = navBox(), cx = x1 - view.scrollLeft, cy = y1 - view.scrollTop, cw = n.w * z, ch = n.h * z;
    if (cx < nb.x + nb.w + 8 && cx + cw > nb.x - 8 && cy + ch > nb.y - 8 && cy < nb.y + nb.h + 8) {
      if (ch + 2 * gap < nb.y) view.scrollTop += cy + ch - (nb.y - gap);
      else if (cw + gap <= nb.x) view.scrollLeft += cx + cw - (nb.x - gap);
      // левее обзора не влезает: верх карточки – у верхнего края, обзор закрывает только низ
      else view.scrollTop += cy - gap;
    }
    save();
    frame();
  }
  // ---- картинки (R13): <img> только у видного места (с запасом в пол-экрана), один раз на карточку ----
  const pics = new IntersectionObserver((list) => { for (const x of list) if (x.isIntersecting && z >= PIC_Z) { pics.unobserve(x.target); loadPic(x.target); } }, { root: view, rootMargin: '50% 50%' });
  function watchPics(el) { if (media && media.url) for (const b of el.querySelectorAll('.c-pic')) pics.observe(b); }
  function loadPic(box) {
    const file = box.dataset.thumb, video = box.dataset.kind === 'video', miss = () => {
      box.classList.add('miss');
      const w = box.querySelector('.c-pic-w');
      if (w) w.replaceChildren(CT.noFile, h('span', { className: 'c-pic-f', text: file }));
      if (box.dataset.kind !== 'sticker' && box.isConnected) turn(MISS); // картинки нет – рамка пониже: места зря не занимает
    };
    // узнали стороны картинки – карточка подросла или осела
    const turn = (now) => {
      const g = box.closest('[data-id]'), n = g && L.byId.get(g.dataset.id), was = box.style.height; // ту же картинку могла измерить другая строка – сверяем саму рамку
      ratios.set(file, now);
      if (!n) return;
      sizePic(box, n.w);
      if (box.style.height !== was) grew(n.id);
    };
    Promise.resolve(media.url(file)).then((url) => {
      if (!box.isConnected) return; // схему уже убрали (другая серия – адреса blob: освобождены)
      if (!url) { miss(); return; }
      const m = document.createElement(video ? 'video' : 'img');
      if (video) { m.muted = true; m.preload = 'auto'; m.playsInline = true; } else { m.alt = file; m.draggable = false; }
      const ready = () => {
        const w = m.videoWidth || m.naturalWidth, hh = m.videoHeight || m.naturalHeight;
        box.classList.add('ready');
        if (video && Number.isFinite(m.duration)) { const k = box.querySelector('.c-pic-k'), d = Math.round(m.duration); k.textContent = `${CT.video} ${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}`; try { m.currentTime = Math.min(0.5, m.duration / 2); } catch { /* кадр не важен */ } }
        if (!w || !hh || box.dataset.kind === 'sticker') return;
        turn(w / hh);
      };
      m.addEventListener('error', () => { m.remove(); miss(); });
      m.addEventListener(video ? 'loadedmetadata' : 'load', ready);
      m.src = url;
      box.prepend(m);
    }, miss);
  }

  // ---- перенос строки на другую карточку (R13 г): куда упадёт, линия места ----
  // (cx, cy) – точка окна; skip – карточка, которую пропустить (открытые поверх неё строки ловят место сами)
  // → { key, node, after, end, y } | null; after – пункт, после которого встанет строка (-1 – в начало); end – ниже всех строк
  // свёрнутой карточки (встанет в конец сцены)
  function rowTarget(cx, cy, skip) {
    if (!L) return null;
    const r = board.getBoundingClientRect(), x = (cx - r.left) / z, y = (cy - r.top) / z;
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
    for (const x of top.querySelectorAll('.row-drop')) x.remove();
    const n = t && L ? L.byId.get(t.node) : null;
    if (n) top.append(s('path', { class: 'row-drop', d: `M${n.x + 8},${t.y} H${n.x + n.w - 8}` }));
  }
  // граница фона: линия от полосы слева через карточку – видно, между какими сообщениями она прошла
  function bgLine(t) {
    for (const x of top.querySelectorAll('.bg-line')) x.remove();
    const n = t && L ? L.byId.get(t.node) : null;
    if (n) top.append(s('path', { class: 'bg-line', d: `M${Math.round((view.scrollLeft - PX()) / z)},${t.y} H${n.x + n.w}` }));
  }
  const seen = (n) => ry(L, n) * z >= place.y * z + 8 && (ry(L, n) + n.h) * z <= place.y * z + (tall || view.clientHeight) - 8;

  // --- разложить и нарисовать заново; anchor – карточка, которая останется на своём месте экрана
  // с расставленными карточками дерево разложено под ту же ширину, что была тогда: от ширины окна оно не прыгает
  const layWith = (hd, only) => layoutTree(model, story, hd ? hd.avail : laidAt, place.open, { addopt: !!ed, folded: place.folded, sizes, hand: hd, places: only, chat: cc ? chatH : 0 }), lay = () => layWith(hand);
  const noLine = (k, v) => (k === 'line' || k === 'can' ? undefined : v);
  // Схему открыли впервые: карточки – левее обзора и масштаба в углу, а не под ними. Не помещаются – чуть мельче (не мельче
  // MIN_LOOK); и так широки – смотрим только на те, что видны сразу
  function firstLook() {
    small();
    const nb = navBox(), W = view.clientWidth, free = nb.x - 22;
    if (!nb.w || free < 300) return;
    const all = L.nodes.concat(L.adds), ends = (l) => ({ lo: Math.min(...l.map((n) => n.x)), hi: Math.max(...l.map((n) => n.x + n.w)) });
    let b = ends(all);
    if ((b.hi - b.lo) * z > free) z = Math.min(z, Math.max(MIN_LOOK, Math.floor((free / (b.hi - b.lo)) * 20) / 20));
    if ((b.hi - b.lo) * z > free) { const low = place.y + (tall || view.clientHeight) / z; b = ends(all.filter((n) => ry(L, n) < low)); }
    const need = (W / 2 - nb.x + 12) / z + b.hi - L.axis, left = (W / 2 - 10) / z + b.lo - L.axis; // правый край левее обзора; левый – не за край
    place.x = Math.max(0, Math.min(need, left));
  }
  function build(anchor, still) {
    const keep = L && anchor ? L.byId.get(anchor) : null, x = place.x, y0 = place.y;
    const focused = document.activeElement && layer.contains(document.activeElement) ? focusOf(document.activeElement) : null;
    laidAt = view.clientWidth;
    tall = view.clientHeight;
    const was = L;
    L = lay();
    if (cards() | chatSize()) L = lay();
    if (place.y === null) { place.y = L.chat ? TL.PAD - TL.NEXT - L.chat.h - 22 : 0; firstLook(); return build(anchor, still); } // в первый раз – с карточки «Чат» на её обычном месте
    const now = anchor ? L.byId.get(anchor) : null;
    win = { w: view.clientWidth, h: view.clientHeight, host: host.clientWidth };
    try {
      putAll();
      badges();
      paint();
      go(x, now && keep ? y0 + ry(L, now) - ry(was, keep) : y0);
      if (now && !still) reveal(now); else { save(); frame(); }
    } finally { win = null; }
    if (focused) focusBack(focused);
  }
  // картинки героев у сообщений: один раз на героя; приехала – ставим всем его кружкам
  const faces = new Map(), faceFile = new Map();
  function loadFaces() {
    if (!media || !media.url) return;
    for (const who of story.charOrder || []) {
      const file = (story.characters[who] || {}).avatar || '';
      if (faceFile.get(who) === file) continue;
      faceFile.set(who, file); faces.delete(who);
      if (file) Promise.resolve(media.url(file)).then((url) => { if (!url || faceFile.get(who) !== file) return; faces.set(who, url); for (const a of layer.querySelectorAll('.v-msg[data-l]')) if (a.dataset.face === who) faceOn(a, url); }, () => {});
    }
  }
  // карточки, которых не было или которые изменились, – нарисовать и померить → true, если высоты другие
  function cards() {
    const c = { story, edit: !!ed, free: !!io && io.can && io.released === 'no', anyRoom: chatFlow(story).any, faces }, heroes = JSON.stringify(story.characters), fresh = [];
    loadFaces();
    groups = new Map();
    for (const n of L.nodes) {
      const sig = JSON.stringify([n.kind, n.n, n.scene, n.view, c.edit, c.free, c.anyRoom, n.key && story.scenes[n.key].name, n.view.t === 'scene' && hasPick(story, n.key), heroes], noLine), was = cache.get(n.id);
      let el = was && was.sig === sig ? was.el : null;
      if (!el) {
        el = cardEl(n, c);
        el.style.width = n.w + 'px';
        tone(el, cardPath(story, n, L.byId)); // до замера: поменять цвет потом – значит пересчитать стили всей карточки ещё раз
        if (was) was.el.replaceWith(el); else layer.append(el);
        cache.set(n.id, { sig, el, w: n.w });
        fresh.push(n);
      } else if (was.w !== n.w) { fitCard(el, n.w); was.w = n.w; fresh.push(n); }
      if (n.line) el.dataset.line = n.line; else delete el.dataset.line;
      groups.set(n.id, el);
    }
    for (const [i, v] of cache) if (!groups.has(i)) { v.el.remove(); cache.delete(i); sizes.delete(i); }
    // порядок в разметке – порядок дерева (Tab, чтение вслух)
    let prev = null;
    for (const n of L.nodes) { const el = groups.get(n.id); if ((prev ? prev.nextSibling : layer.firstChild) !== el) { if (prev) prev.after(el); else layer.prepend(el); } prev = el; }
    let diff = false;
    for (const n of fresh) { sizes.set(n.id, measure(n)); const q = sizes.get(n.id); if (q.h !== n.h || q.rows) diff = true; }
    for (const n of fresh) watchPics(groups.get(n.id));
    return diff;
  }
  // карточка «Чат»: ширина – как у первой сцены; → true, если высота другая
  let chatH = 60;
  function chatSize() {
    if (!cc || !L.chat) return false;
    cc.draw();
    cc.el.style.width = L.chat.w + 'px';
    const was = chatH;
    chatH = cc.el.offsetHeight;
    return chatH !== was;
  }
  function chatGrew() { if (chatSize()) relay(anchorId()); }
  function measure(n) {
    const el = groups.get(n.id), rows = isCard(n) ? [...el.querySelectorAll('[data-row]:not([data-in]):not([data-row="new"])')].map((r) => ({ item: Number(r.dataset.row), y: r.offsetTop, h: r.offsetHeight })) : null;
    return { h: el.offsetHeight, rows };
  }
  // карточка стала выше или ниже (набирают слова, приехала картинка): остальное дерево двигается, сами карточки те же
  const grown = new Set();
  let growRaf = 0;
  function grew(nid) { grown.add(nid); growSoon(); }
  // тянут стрелку, карточку, строку или край фона – под мышью ничего не двигаем: дерево осядет, когда отпустят
  const holding = () => (ed && ed.busy()) || mv.busy() || (ce && ce.dragging()) || (col && col.busy());
  function growSoon() {
    if (growRaf) return;
    growRaf = requestAnimationFrame(() => {
      growRaf = 0;
      if (!host.isConnected) return;
      if (!holding()) { settle(); return; }
      growRaf = 1;
      setTimeout(() => { growRaf = 0; growSoon(); }, 120);
    });
  }
  function settle() {
    let diff = false;
    const at = ce && ce.card() ? ce.card() : anchorId();
    for (const i of grown) { const n = L.byId.get(i); if (!n || !groups.has(i)) continue; const m = measure(n); if (m.h !== n.h) diff = true; sizes.set(i, m); if (m.rows) n.rows = m.rows; }
    grown.clear();
    if (!diff) { if (col) col.built(); return; }
    relay(at);
  }
  // разложить заново теми же карточками; at – карточка, которая стоит на экране
  function relay(at, quick) {
    const was = L, keep = at && L.byId.get(at), y0 = place.y, x = place.x;
    L = lay();
    win = { w: view.clientWidth, h: view.clientHeight, host: host.clientWidth };
    try {
      putAll(quick);
      paintRow();
      const now = at && L.byId.get(at);
      go(x, now && keep ? y0 + ry(L, now) - ry(was, keep) : y0);
      save();
      frame();
    } finally { win = null; }
  }
  // Карточки переставили: next – новая запись (null – всё ровно); key – движения подряд одним шагом
  // was – что было до перетаскивания края (в дереве уже новая ширина)
  function setHand(next, key, was) {
    const before = was === undefined ? hand : was;
    hand = anyHand(next) ? next : null;
    build(null);
    if (opts.onHand) opts.onHand(before, hand, key || '');
  }
  // места карточек, стрелки, точки, обзор
  function putAll(quick) {
    for (const n of L.nodes) { const el = groups.get(n.id); el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; if (n.kind === 'ref' || n.kind === 'split') el.style.height = n.h + 'px'; tone(el, cardPath(story, n, L.byId)); }
    const next = s('svg', { class: 't-lines', viewBox: `0 0 ${L.width} ${L.height}` });
    next.append(s('defs', null, HEADS.map((k) => s('marker', { id: 'tr-' + k, viewBox: '-8 -12 16 14', refX: 0, refY: -TIP + 3, markerWidth: 16, markerHeight: 14, markerUnits: 'userSpaceOnUse', orient: 0 }, s('path', { d: 'M-6,-10 Q0,-7 6,-10 L0,0 Z', class: 't-tip hd-' + k }))), PATH_DARK.map((c, i) => tone(s('marker', { id: 'tr-p' + (i + 1), viewBox: '-8 -12 16 14', refX: 0, refY: -TIP + 3, markerWidth: 16, markerHeight: 14, markerUnits: 'userSpaceOnUse', orient: 0 }, s('path', { d: 'M-6,-10 Q0,-7 6,-10 L0,0 Z', class: 't-tip hd-path' })), i + 1))));
    if (L.chat) { Object.assign(cc.el.style, { left: L.chat.x + 'px', top: L.chat.y + 'px' }); if (L.chat.to) next.append(s('path', { class: 'lk t-next t-chatline', d: under(L.chat.d), 'marker-end': 'url(#tr-next)' })); }
    // свечение стрелок и кружки «откуда вышла» – по одной линии на цвет, а не на каждую стрелку: у большой серии их сотни
    const glow = s('g', { class: 'glows' }), ports = s('g', { class: 'ports' }), at = new Set(), shine = new Map(), dots = new Map(), add = (m, p, d) => m.set(p || 0, (m.get(p || 0) || '') + d);
    next.append(glow);
    for (const a of L.arrows) {
      const p = arrowPath(story, a, L.byId), d = a.head ? under(a.d) : a.d;
      if (a.kind !== 'far') add(shine, p, d);
      next.append(tone(s('path', { class: `lk t-${a.kind}`, 'data-id': a.id, 'data-to': a.to, 'data-path': p || null, d, 'marker-end': a.head ? `url(#tr-${headOf(a.kind, p)})` : null }), p));
      // откуда стрелка вышла – кружок на краю карточки
      const k = a.a.x + ',' + a.a.y;
      if (!a.shared && !at.has(k)) { at.add(k); add(dots, p, `M${a.a.x - 5},${a.a.y} a5,5 0 1,0 10,0 a5,5 0 1,0 -10,0`); }
    }
    for (const [p, d] of shine) glow.append(tone(s('path', { class: 'lk-glow', d }), p));
    for (const [p, d] of dots) ports.append(tone(s('path', { class: 'lk-from', d }), p));
    // дальние стрелки ловят мышь полосой пошире (под карточками): наведение подсвечивает всю линию
    for (const a of L.arrows) if (a.kind === 'far') next.append(s('path', { class: 'far-hit', 'data-id': a.id, d: a.d }));
    for (const l of L.labels) next.append(s('text', { class: 't-label' + (l.mid ? ' mid' : ''), x: l.x, y: l.y, text: l.text }));
    next.append(hits(L));
    svg.replaceWith(next);
    svg = next;
    const was = top.querySelector('.ports');
    if (was) was.replaceWith(ports); else top.prepend(ports);
    top.setAttribute('viewBox', `0 0 ${L.width} ${L.height}`);
    lit = null;
    size(!quick);
    if (ed) ed.built();
    if (quick) return; // тянут край: обзор и полоса фонов – когда отпустят
    if (col) col.built();
    if (mv) mv.built();
    even.hidden = !hand;
    drawMini();
  }
  // фокус на том же месте после перерисовки: карточка и строка в ней
  const focusOf = (el) => { const c = el.closest('[data-id]'), r = el.closest('[data-row]'); return c ? { id: c.dataset.id, row: r ? r.dataset.row : null, act: el.dataset.act || null, el } : null; };
  function focusBack(f) {
    if (f.el.isConnected && f.el === document.activeElement) return;
    const g = groups.get(f.id), r = g && f.row !== null ? g.querySelector(`[data-row="${f.row}"]`) : null;
    const el = (r && f.act && r.querySelector(`[data-act="${f.act}"]`)) || r || g;
    if (el) el.focus({ preventScroll: true });
  }
  // Места под схему стало больше или меньше (панель, размер окна). Раскладка та же – карточки остаются те же самые
  function sync() {
    if (!host.isConnected || !view.clientWidth || (view.clientWidth === laidAt && view.clientHeight === tall)) return;
    const row = holdRow(), at = row ? row.closest('.t-cards > [data-id]').dataset.id : anchorId(), was = at && seen(L.byId.get(at)), y1 = row ? row.getBoundingClientRect().top : 0, n = layoutTree(model, story, hand ? hand.avail : view.clientWidth, place.open, { addopt: !!ed, folded: place.folded, sizes, hand, chat: cc ? chatH : 0 });
    const same = n.width === L.width && n.nodes.length === L.nodes.length && n.nodes.every((q, i) => ['id', 'x', 'y', 'w', 'h'].every((k) => q[k] === L.nodes[i][k]));
    if (!same) { build(at, !!row); if (row && row.isConnected) { view.scrollTop += row.getBoundingClientRect().top - y1; save(); frame(); } return; }
    const { x, y } = place;
    laidAt = view.clientWidth;
    tall = view.clientHeight;
    size();
    go(x, y);
    if (was) reveal(L.byId.get(at)); else frame();
  }
  // строка, которую правят или выбрали, если её видно: при новой ширине на месте стоит она, а не верх её карточки
  function holdRow() {
    const a = document.activeElement, r = a && layer.contains(a) ? a.closest('[data-row]') : null, b = r && r.getBoundingClientRect(), v = view.getBoundingClientRect();
    return b && b.height && b.bottom > v.top && b.top < v.bottom ? r : null;
  }
  // что держать на месте: выбранное, если его видно, или верхняя сцена на экране
  function anchorId() {
    const a = [pick, ...marked.slice(-1), sel && 's:' + sel, runNow && 's:' + runNow.current].find((i) => i && L.byId.has(i) && seen(L.byId.get(i)));
    if (a) return a;
    const top = place.y + L.oy, n = L.nodes.filter((q) => isCard(q) && q.y + q.h > top + 10).sort((p, q) => p.y - q.y)[0];
    return n ? n.id : null;
  }
  // Карточка, с которой работают: где она на экране до правки. После правки она стоит там же, а новое – под ней
  let held = null, typeAt = null;
  function hold(nid) {
    const n = nid && L ? L.byId.get(nid) : null;
    typeAt = null;
    held = n ? { id: nid, x: n.x * z + PX() - view.scrollLeft, y: n.y * z + PY() - view.scrollTop } : null;
  }
  function backHeld() {
    const n = held && L.byId.get(held.id);
    if (!n) return false;
    view.scrollLeft = n.x * z + PX() - held.x;
    view.scrollTop = n.y * z + PY() - held.y;
    return true;
  }
  // довести до видного самым малым сдвигом: a – прямоугольник на экране; под обзором в углу – тоже не видно
  function nudge(a, gap = 24) {
    const v = view.getBoundingClientRect(), W = view.clientWidth, H = view.clientHeight, nb = navBox(), x = a.left - v.left, y = a.top - v.top;
    const by = (p, len, all) => (len > all - 2 * gap ? (p >= gap && p < all / 2 ? 0 : p - gap) : p < gap ? p - gap : p + len > all - gap ? p + len - all + gap : 0);
    let dy = by(y, a.height, H);
    const dx = by(x, a.width, W);
    if (x - dx < nb.x + nb.w && x - dx + a.width > nb.x && y - dy + a.height > nb.y - 8 && y - dy < nb.y + nb.h) dy += Math.min(y - dy - gap, y - dy + a.height - nb.y + 12);
    if (dx) view.scrollLeft += dx;
    if (dy) view.scrollTop += dy;
    if (dx || dy) { save(); frame(); }
  }
  // открыть новое поле: слова-заготовка выделены, печатаешь – они заменяются
  function typeNew() {
    const t = typeAt, el = t && [...layer.querySelectorAll(`[data-a="${CSS.escape(t.a)}"]`)].find((x) => { const r = x.closest('[data-row]'), c = x.closest('.t-cards > [data-id]'); return ((r && r.dataset.in) || c.dataset.key || c.dataset.scene) === t.key; });
    typeAt = null;
    if (!el || !ce) return;
    const row = el.closest('.c-row, .c-ob') || el;
    nudge(row.getBoundingClientRect());
    ce.openNew(el);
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
    typeAt = f.field || null;
    if (typeAt) place.folded.delete(typeAt.key); // новое сообщение в свёрнутой сцене – не под «ещё 12 строк»
    build(null);
    const at = (id) => L.byId.get(id) || (id.startsWith('s:') && L.hidden.has(id.slice(2)) ? L.byId.get(L.hidden.get(id.slice(2))) : null);
    const main = [...fresh.map((k) => 's:' + k), ...ids, ...keys.map((k) => 's:' + k)].map(at).filter(Boolean);
    if (!main.length) return;
    // работали с карточкой – она на месте; новое не поместилось на экран – самый малый сдвиг
    if (backHeld()) {
      save();
      // поле доведёт до видного само (typeNew); иначе видно новую карточку, а у переведённой стрелки – куда она теперь ведёт
      const rest = main.filter((n) => n.id !== held.id), now = fresh.length ? rest[0] : rest[rest.length - 1] || L.byId.get('end:' + held.id);
      if (!fresh.length && !typeAt) whole(); // ничего не добавили – дерево не уезжает за край
      if (now && !typeAt) nudge(groups.get(now.id).getBoundingClientRect());
      frame();
      flash(main.filter((n) => n.id !== held.id || main.length === 1));
      return;
    }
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
      // по ширине: помещается – посередине; нет – с первой изменённой карточки
      if (sw <= W - 2 * gap) view.scrollLeft = sx + sw / 2 - W / 2; else { const n = main[0]; view.scrollLeft = (n.x + n.w / 2) * z + PX() - W / 2; }
      // по высоте – самый малый сдвиг: помещается – видно целиком, нет – в окне только изменённое с соседями и первая изменённая карточка
      const y = main[0].y * z + PY(), mid = (v, a, b) => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b)), part = (v, a, len) => mid(v, a - gap, a + len + gap - H);
      view.scrollTop = part(part(view.scrollTop, sy, sh), y, Math.min(main[0].h * z, H - 2 * gap));
    }
    whole();
    save();
    frame();
    flash(main);
  }
  // дерево помещается по ширине – видно по ширине целиком (сдвиг – наименьший), не уезжает за край
  function whole(gap = 24) {
    const W = view.clientWidth, tw = L.width * z, tx = PX();
    if (tw > W - 2 * gap) return;
    if (tx < view.scrollLeft + gap) view.scrollLeft = tx - gap;
    else if (tx + tw > view.scrollLeft + W - gap) view.scrollLeft = tx + tw - W + gap;
  }
  // подсветка нового – полторы секунды
  function flash(list) {
    const lit = list.map((n) => groups.get(n.id)).filter(Boolean);
    for (const g of lit) g.classList.add('flash');
    setTimeout(() => { for (const g of lit) g.classList.remove('flash'); }, 1600);
  }
  // сцена внутри сложенных вариантов – раскрыть путь к ней
  function unfold(key) {
    if (!key || !L.hidden.has(key)) return;
    for (const [from, n] of paths.get(key) || []) place.open.set(from, n);
    build(anchorId());
  }

  // --- нажатия: на карточке – выбрать её или править прямо здесь (cardedit.js); страница сцены – только «⋯» → «Открыть подробно»
  function act(n, e) {
    const t = e.target, f = t.closest('[data-fold]');
    if (f && isCard(n)) { fold(n.key); return; }
    if (n.folded) { pick = n.id; place.open.set(n.vote ? 'v:' + n.vote : n.scene, n.n); build(n.id); paint(); return; }
    if (n.kind === 'ref') { show(n.to); return; }
    if (e.shiftKey) { mv.toggle(n); return; } // Shift + щелчок – несколько карточек: поедут вместе
    mv.clear();
    const far = z < FAR;
    if (marked.length) { marked = []; paint(); } // обвели из списка – после первого щелчка рамка своё дело сделала
    if (!far && ce && ce.click(e, n)) return;
    choose(n);
    // идёт тест: щелчок мимо слов – сцена панелью поверх него
    if (testing && testing() && onScene) onScene(isCard(n) ? n.key : n.scene, isCard(n) ? null : n.line || null, n);
  }
  function fold(key, open) { if (open || place.folded.has(key)) place.folded.delete(key); else place.folded.add(key); build('s:' + key); }
  // выбрать карточку: рамка, список сцен слева, переписка идёт туда же
  function choose(n, quiet) {
    const own = isCard(n) ? n : n.owner ? L.byId.get(n.owner) : n, key = isCard(own) ? own.key : own.scene;
    pick = n.id;
    if (!quiet) rowAt = null;
    marked = [];
    paint();
    if (key) outlineAt(key);
    if (!quiet && opts.onSelect && key) opts.onSelect(key, own);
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
    for (const x of board.querySelectorAll('.lit')) x.classList.remove('lit');
    if (!from) return;
    const far = L.arrows.find((q) => q.kind === 'far' && q.from === from), ref = L.byId.get('ref:' + from);
    const ids = [from, far && far.id, far && far.to, ref && ref.id, ...(ref ? L.arrows.filter((q) => q.to === ref.id).map((q) => q.id) : []), ref && ref.to && 's:' + ref.to];
    for (const i of ids) if (i) for (const x of board.querySelectorAll(`[data-id="${CSS.escape(i)}"]:not(.far-hit):not(.hit):not(.hit-end)`)) x.classList.add('lit');
  }
  // классы: выбрано, обведено «Показать», пройдено в тесте
  function paint() {
    paintRow();
    const past = new Set(runNow ? runNow.visited : []);
    for (const [i, g] of groups) {
      const n = L.byId.get(i), k = isCard(n) ? n.key : null;
      g.classList.toggle('sel', pick ? i === pick : !!k && k === sel);
      if (col && i === pick) col.light(i);
      g.classList.toggle('hl', marked.includes(i));
      g.classList.toggle('vis', !!k && past.has(k));
      g.classList.toggle('cur', !!k && !!runNow && runNow.current === k);
    }
  }
  // строка живой переписки: полоса под её словами на карточке; у кнопки – обведена её карточка
  const optOf = (a) => (a && a.optLine ? L.nodes.find((n) => !isCard(n) && n.line === a.optLine && n.scene === a.key) : null);
  const rowIn = (a) => { const n = a ? L.byId.get('s:' + a.key) : null, q = n && n.rows ? n.rows.find((r) => r.item === a.item) : null; return q ? { n, q } : null; };
  function paintRow() {
    for (const x of layer.querySelectorAll('.row-at, .at')) x.classList.remove('row-at', 'at');
    if (!rowAt) return;
    const o = optOf(rowAt), r = o ? null : rowIn(rowAt), n = o || (r && r.n) || L.byId.get('s:' + rowAt.key), g = n && groups.get(n.id);
    if (!g) return;
    const row = r ? g.querySelector(`[data-row="${rowAt.item}"]`) : null;
    if (row) row.classList.add('row-at'); else g.classList.add('at');
  }
  // значки проверки: красный – ошибки, жёлтый – предупреждения
  function badges() {
    const of = (k) => (byScene ? byScene.get(k) || { E: 0, W: 0 } : { E: (model.cards.get(k) || { errors: 0 }).errors, W: 0 });
    for (const n of L.nodes) {
      const g = groups.get(n.id), c = n.hides ? n.hides.map(of).reduce((a, q) => ({ E: a.E + q.E, W: a.W + q.W }), { E: 0, W: 0 }) : isCard(n) ? of(n.key) : null;
      if (!c) continue;
      const had = g.querySelectorAll('.c-err, .c-warn').length;
      for (const x of g.querySelectorAll('.c-err, .c-warn')) x.remove();
      const box = g.querySelector('.c-badges') || g.querySelector('.c-box');
      for (const [k, cls, tip] of [['E', 'c-err', TT.errors], ['W', 'c-warn', TT.warns]]) if (c[k]) box.append(h('span', { className: cls, title: tip(c[k]), text: String(c[k]) }));
      if (!!had !== !!(c.E + c.W)) grew(n.id); // значок занял место у названия – оно могло уйти на вторую строку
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
    k = Math.min(112 / L.width, 168 / L.height); // обзор маленький: под ним не прячутся карточки и «+ вариант»
    const w = Math.ceil(L.width * k) + 4, hh = Math.ceil(L.height * k) + 4, num = (v) => v.toFixed(1);
    box = s('rect', { class: 'm-box', rx: 2 });
    map = s('svg', { width: w, height: hh, viewBox: `-2 -2 ${w} ${hh}`, class: 'm-svg' },
      L.nodes.filter((n) => n.kind !== 'ref').map((n) => tone(s('rect', { class: 'm-' + n.kind, x: num(n.x * k), y: num(n.y * k), width: num(n.w * k), height: num(Math.max(2, n.h * k)), rx: 1 }), cardPath(story, n, L.byId))), L.chat ? s('rect', { class: 'm-chat', x: num(L.chat.x * k), y: num(L.chat.y * k), width: num(L.chat.w * k), height: num(Math.max(2, L.chat.h * k)), rx: 1 }) : null, box);
    clear(mini).append(map);
  }
  function frame() {
    if (!box) return;
    const part = (from, len, all) => { const a = Math.min(all, Math.max(0, from)); return [a * k, Math.max(3, (Math.min(all, from + len) - a) * k)]; };
    const [x, w] = part((view.scrollLeft - PX()) / z, wide() / z, L.width), [y, hh] = part((view.scrollTop - PY()) / z, high() / z, L.height);
    for (const [a, v] of Object.entries({ x, y, width: w, height: hh })) box.setAttribute(a, v.toFixed(1));
  }
  const jump = (e) => {
    const r = map.getBoundingClientRect();
    view.scrollLeft = ((e.clientX - r.left - 2) / k) * z + PX() - view.clientWidth / 2;
    view.scrollTop = ((e.clientY - r.top - 2) / k) * z + PY() - view.clientHeight / 2;
  };
  mini.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); mini.setPointerCapture(e.pointerId); jump(e); });
  mini.addEventListener('pointermove', (e) => { if (mini.hasPointerCapture(e.pointerId)) jump(e); });

  // --- движение схемы: тянуть пустое место (или средней кнопкой где угодно); щелчок по пустому месту – снять выбор
  // с карточки тянется сама карточка (cardmove.js)
  let drag = null, dragged = 0;
  view.addEventListener('pointerdown', (e) => {
    const r = view.getBoundingClientRect();
    if (e.clientX - r.left >= view.clientWidth || e.clientY - r.top >= view.clientHeight) return; // полоса прокрутки
    if (e.target.closest('.chatcard') && e.button === 0) return; // карточка «Чат» – свои нажатия
    if (cc && !cc.finish()) return;
    if (ce && ce.down(e)) return; // набирают слова, тянут строку, играет видео – свои нажатия
    if (ed && ed.down(e)) return; // точка, «+», стрелка, номер варианта – правка, а не движение схемы
    if (mv.down(e)) return;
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
    if (ce && !ce.finish()) return;
    marked = [];
    mv.clear();
    pick = null;
    rowAt = null;
    paint();
    if (!sel) outlineAt(null);
    if (onEmpty) onEmpty();
  };
  view.addEventListener('click', (e) => {
    if (Date.now() - dragged < 80) return; // щелчок сразу после перетаскивания – это не щелчок
    const g = e.target.closest && e.target.closest('.t-cards > [data-id]'), n = g && L.byId.get(g.dataset.id);
    if (!n || (ed && ed.busy())) return;
    act(n, e);
  });
  board.addEventListener('pointerover', (e) => { lightAt(e.target); if (col) { const g = e.target.closest('.t-cards > [data-id]'); col.light(g ? g.dataset.id : null); } });
  board.addEventListener('pointerleave', () => { light(null); if (col) col.light(null); });
  // клавиши у карточки: Enter – первая строка, у «Дальше – …» и сложенного варианта – то же, что щелчок
  layer.addEventListener('keydown', (e) => {
    const g = e.target, n = g.classList.contains('card') || g.classList.contains('ocard') ? L.byId.get(g.dataset.id) : null;
    if (!n || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (n.folded || n.kind === 'ref') { act(n, e); return; }
    choose(n);
    if (ce) ce.enter(n);
  });
  view.addEventListener('pointerup', drop);
  view.addEventListener('pointercancel', drop);
  view.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const r = view.getBoundingClientRect(), d = Math.max(-120, Math.min(120, e.deltaMode ? e.deltaY * 30 : e.deltaY));
    setZoom(z * Math.exp(-d * 0.0016), e.clientX - r.left, e.clientY - r.top, Math.min(MIN_Z, z));
  }, { passive: false });
  view.addEventListener('scroll', () => { if (view.clientWidth === laidAt && view.clientHeight === tall) save(); frame(); if (col) col.moved(); }, { passive: true });

  const tree = { host, view, board, layer, place, win: () => win || { w: view.clientWidth, h: view.clientHeight, host: host.clientWidth }, io: () => io, finish: done, chatGrew, get: () => ({ L, svg, top, board, z, groups, story, model }), tone, headOf, under, pathOf: (a) => arrowPath(story, a, L.byId), onDragged: () => { dragged = Date.now(); }, rowTarget, dropHint, bgLine, grew, choose, fold, build,
    faces, hand: () => hand, setHand, tryLay: (hd) => layWith(hd, true), picked: () => pick,
    avail: () => laidAt,
    // тянут край карточки: новая ширина сразу на экране, запись – когда отпустят
    tryHand(next, nid, quick) { hand = next; if (nid && groups.has(nid)) { const m = measure(L.byId.get(nid)); sizes.set(nid, m); } relay(null, quick); },
    plusAt: (list) => { if (ed) ed.plusAt(list); },
    addChoice: (nid) => !!ed && ed.addChoice(nid),
    menu: (nid, anchor, at2) => {
      if (ed) { ed.menu(nid, at2 || null, anchor); return; }
      const l = ce ? ce.cardActs(L.byId.get(nid)) : []; // только просмотр: стрелки не правят, но «Открыть подробно» есть
      if (l.length) openMenu(anchor, [l], (a) => a.run(), at2);
    } };
  let io = opts.edit || null;
  // открытые поля – «Готово»: название чата и слова на карточках
  function done() { return (!cc || cc.finish()) && (ce ? ce.finish() : true); }
  if (io) ce = cardEdit(tree, io);
  if (acts) ed = treeEdit(Object.assign({}, tree, { acts, hold, typeNew, extra: (nid) => (ce ? ce.cardActs(L.byId.get(nid)) : []).concat(mv.acts(nid)) }));
  mv = cardMove(tree);
  if (media && media.url) col = bgTrack(tree, Object.assign({ edit: opts.edit || null }, media));
  if (story.sceneOrder.length) { cc = chatCard(tree, media && media.url, (at) => !!ce && ce.ready(at)); chatLayer.append(cc.el); }
  build(null);
  live = { host, zoom };
  // панель открылась или закрылась, окно растянули – место другое; наблюдатель срабатывает до показа кадра
  const watch = new ResizeObserver(() => { if (host.isConnected) { low(); sync(); frame(); } else { watch.disconnect(); pics.disconnect(); } });
  watch.observe(view);

  return {
    get layout() { return L; },
    // текст серии изменился (правка, «Шаг назад», файл на диске): те же места, перерисованы только изменившиеся карточки
    update(o) {
      const same = o.model === model && o.hand !== undefined && (o.hand || null) !== hand; // «Шаг назад» по карточкам: текст тот же
      model = o.model; story = o.story;
      paths = pathsTo(model);
      if (o.counts !== undefined) byScene = o.counts;
      const v = places.get(id);
      if (v !== place) { Object.assign(place, { x: v.x, y: v.y, open: v.open, folded: v.folded || new Set() }); if (v.z !== z) z = v.z; places.set(id, place); }
      rowAt = o.at || null;
      if (sel && !story.scenes[sel]) sel = null;
      if (ed) ed.use(story, o.acts || acts);
      io = o.edit || io;
      if (ce) ce.use(io);
      if (o.hand !== undefined) hand = anyHand(o.hand) ? o.hand : null;
      build(same ? null : (ce && ce.card()) || anchorId(), true);
      if (ce) ce.rebuilt();
    },
    get edit() { return ce; },
    editing: () => (!!ce && ce.editing()) || (!!cc && cc.editing()),
    finish: done,
    cancel: () => { if (cc) cc.cancel(); if (ce) ce.cancel(); },
    // нажали на шапку переписки: карточка «Чат» – в видное место
    showChat() { sync(); if (!L.chat) return; host.scrollIntoView({ block: 'nearest' }); pick = null; marked = []; paint(); reveal(L.chat); cc.flash(); cc.el.focus({ preventScroll: true }); },
    close() { mv.close(); if (ce) ce.close(); if (col) col.close(); watch.disconnect(); pics.disconnect(); },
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
      const g = groups.get(c.id), rr = r && g ? g.querySelector(`[data-row="${a.item}"]`) : null;
      if (g) (rr || g).focus({ preventScroll: true });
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
  };
}
