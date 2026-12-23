// Общее для экранов своих историй: рамка экрана (с клавиатурой телефона), переходы, шторки, сообщение внизу.
import { h, pushOverlay, popOverlay } from '../js/ui.js';
import { ic } from './icons.js';
import { T } from './texts.js';

export { h, ic };

// ---------- Рамка: столбик ровно в видимую часть экрана ----------
// Айфон при открытой клавиатуре не сужает страницу, а сдвигает её: высоту и сдвиг берём у visualViewport.
// Полосы внизу – обычные строки столбика, без position: fixed
let frame = null;
const sized = new Set();
export const viewH = () => Math.round((window.visualViewport || {}).height || window.innerHeight);
function fit() {
  if (!frame || !frame.isConnected) return;
  const v = window.visualViewport;
  frame.style.height = viewH() + 'px';
  frame.style.top = (v ? Math.max(0, Math.round(v.pageTop || 0)) : 0) + 'px';
  for (const fn of [...sized]) fn();
}
let bound = null;
function watch() {
  const v = window.visualViewport || window;
  if (bound === v) return;
  bound = v;
  v.addEventListener('resize', fit);
  v.addEventListener('scroll', fit);
  window.addEventListener('resize', fit);
}
// клавиатура закрылась – страница встаёт на место (в iOS 26 она остаётся сдвинутой)
document.addEventListener('focusout', () => setTimeout(() => {
  const a = document.activeElement;
  if (frame && frame.isConnected && !(a && /^(INPUT|TEXTAREA)$/.test(a.tagName))) { if (window.scrollY) window.scrollTo(0, 0); fit(); }
}, 80));

let leaves = [];
// Прежний экран закончил работу: дописать, снять слушателей
export function leaveScreen() { const l = leaves; leaves = []; sized.clear(); for (const fn of l) { try { fn(); } catch (e) { console.warn(e); } } }
export const onLeave = (fn) => { leaves.push(fn); };
export const onSize = (fn) => { sized.add(fn); };
export function screen(root, ...parts) {
  frame = h('div', { class: 'own' }, ...parts);
  // кнопки не отнимают курсор у поля – иначе клавиатура закроется
  frame.addEventListener('mousedown', (e) => { if (e.target.closest('button') && !e.target.closest('input, textarea')) e.preventDefault(); });
  root.replaceChildren(frame);
  watch();
  fit();
  return frame;
}
export const alive = (el) => !!el && el.isConnected && el === frame;

// ---------- Переходы ----------
let trail = [], popping = null;
// Экран показан: from – откуда пришли, если это первый экран своих историй
export function arrived(hash, from) {
  if (from !== undefined || !trail.length) trail = from ? [from, hash] : [hash];
  else if (trail[trail.length - 1] !== hash) { if (trail[trail.length - 2] === hash) trail.pop(); else trail.push(hash); }
}
// Окошко закрылось: браузер ещё делает шаг назад – go и back подождут его, иначе он отменит новый адрес
export const waitPop = () => { popping = new Promise((r) => { const ok = () => { clearTimeout(tm); window.removeEventListener('popstate', ok); popping = null; setTimeout(r, 0); }, tm = setTimeout(ok, 500); window.addEventListener('popstate', ok); }); };
export async function go(to, replace = false) {
  await popping;
  if (location.hash === to) return;
  if (replace) { trail[trail.length - 1] = to; location.replace(to); } else location.hash = to;
}
// Откуда пришли на этот экран; не знаем – other
export const cameFrom = (other) => (trail.length > 1 && trail[trail.length - 2].startsWith('#own') ? trail[trail.length - 2] : other);
// Назад: пришли оттуда – шаг браузера назад, иначе заменить адрес
export async function back(to) {
  await popping;
  if (trail.length > 1 && trail[trail.length - 2] === to) history.back(); else go(to, true);
}

// ---------- Шторка ----------
export const btn = (label, cls, onclick, icon) => h('button', { type: 'button', class: 'o-btn ' + cls, onclick }, icon ? ic(icon, 21) : null, label);
export const iconBtn = (name, label, onclick, cls = '', w) => h('button', { type: 'button', class: 'o-ib ' + cls, 'aria-label': label, onclick }, ic(name, w));
export const li = (icon, title, sub, onclick, cls = '') => h('button', { type: 'button', class: 'o-li ' + cls, onclick }, ic(icon), h('span', { class: 'm' }, h('b', {}, title), sub ? h('small', {}, sub) : null));
export const note = (text) => h('p', { class: 'o-note' }, text);
export function field(label, attrs, tag = 'input') {
  const input = h(tag, Object.assign({ autocomplete: 'off', maxlength: '200' }, attrs));
  if (attrs && attrs.value != null) input.value = attrs.value;
  return { input, el: h('label', { class: 'o-f' }, label, input) };
}

// Переключатель: вся строка нажимается. fn(включили?) → false – не переключать
export function toggle(title, sub, on, fn) {
  const b = h('button', { type: 'button', class: 'o-sw', role: 'switch', 'aria-checked': String(!!on), onclick: () => { const v = !me.on; if (fn(v) === false) return; me.set(v); } },
    h('span', { class: 'm' }, h('b', {}, title), sub ? h('small', {}, sub) : null), h('i'));
  const me = { el: b, get on() { return b.getAttribute('aria-checked') === 'true'; }, set: (v) => b.setAttribute('aria-checked', String(!!v)) };
  return me;
}
// «−  7  +»: число от min до max
export function stepper(title, sub, value, min, max, fn, show = String) {
  const out = h('output', {}, show(value)), set = (v) => { value = Math.max(min, Math.min(max, v)); out.textContent = show(value); down.disabled = value <= min; up.disabled = value >= max; fn(value); };
  const b = (t, label, d) => h('button', { type: 'button', 'aria-label': `${title}: ${label}`, onclick: () => set(value + d) }, t), down = b('–', T.less, -1), up = b('+', T.moreOf, 1);
  down.disabled = value <= min; up.disabled = value >= max;
  return h('div', { class: 'o-step' }, h('span', { class: 'm' }, h('b', {}, title), sub ? h('small', {}, sub) : null), down, out, up);
}
// Выбор одного из нескольких: кнопки в ряд
export function choose(list, cur, fn, label = '') {
  const box = h('div', { class: 'o-chips', role: 'group', 'aria-label': label || null });
  const paint = () => box.replaceChildren(...list.map((x) => h('button', { type: 'button', class: x === cur ? 'on' : '', 'aria-pressed': String(x === cur), onclick: () => { cur = x; paint(); fn(x); } }, x)));
  paint();
  return box;
}

let sheetNow = null;
export const hasSheet = () => !!sheetNow && sheetNow.panel.isConnected; // экран сменился – шторки уже нет
// full – на весь экран, как отдельная страница
export function sheet(title, body, { onClose = null, full = false } = {}) {
  if (sheetNow) sheetNow.close();
  const shade = h('div', { class: 'o-shade' });
  const panel = h('section', { class: 'o-sheet' + (full ? ' full' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    ...(full ? [h('header', { class: 'o-hh bk' }, iconBtn('back', T.back, () => me.close()), h('h1', {}, title))]
      : [h('div', { class: 'o-grip' }), h('div', { class: 'o-sh' }, h('h2', {}, title), iconBtn('x', T.close, () => me.close()))]), ...[].concat(body));
  let open = true;
  const shut = (fromBack) => {
    if (!open) return;
    open = false;
    if (sheetNow === me) sheetNow = null;
    if (onClose) onClose(); // слова из полей – пока шторка ещё на месте
    shade.remove(); panel.remove();
    if (fromBack !== true) {
      waitPop();
      popOverlay(shut);
    }
  };
  const me = { close: () => shut(), panel, get open() { return open; } };
  shade.addEventListener('click', () => shut());
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } });
  if (!full) swipe(panel, () => shut());
  frame.append(shade, panel);
  pushOverlay(shut);
  sheetNow = me;
  return me;
}
// потянуть шторку вниз – закрыть
function swipe(panel, close) {
  let y0 = null, dy = 0;
  panel.addEventListener('touchstart', (e) => { y0 = panel.scrollTop <= 0 && e.touches.length === 1 && !e.target.closest('input, textarea') ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  panel.addEventListener('touchmove', (e) => { if (y0 === null) return; dy = e.touches[0].clientY - y0; panel.style.transform = dy > 0 && panel.scrollTop <= 0 ? `translateY(${dy}px)` : ''; }, { passive: true });
  const end = () => { if (y0 === null) return; y0 = null; if (dy > 110) close(); else panel.style.transform = ''; };
  panel.addEventListener('touchend', end);
  panel.addEventListener('touchcancel', () => { y0 = null; panel.style.transform = ''; });
}

// Клавиатура остаётся открытой при переходе на новый экран: айфон открывает её только в миг нажатия, а новый экран
// появляется чуть позже. Курсор ждёт в невидимом поле (holdFocus), потом переходит в настоящее (takeFocus)
let held = null;
const dropHeld = () => { if (held) { held.remove(); held = null; } };
export function holdFocus() {
  dropHeld();
  held = h('input', { class: 'o-hold', 'aria-hidden': 'true', tabindex: '-1', autocomplete: 'off' });
  document.body.append(held);
  held.focus({ preventScroll: true });
  const it = held;
  setTimeout(() => { if (held === it) dropHeld(); }, 4000);
}
export function takeFocus(el) { if (!held) return; el.focus({ preventScroll: true }); dropHeld(); }

// ---------- Сообщение внизу: «Удалено – Вернуть» ----------
// Уходит само: с кнопкой – через 6 секунд, без неё – через 4. Вернуть можно и потом: правку – стрелкой «Шаг назад» вверху,
// историю – строкой в «Моих историях». Кнопок не закрывает: встаёт над вкладками, а у ленты внизу появляется место под неё
let toastTimer = 0;
export function hideToast() { clearTimeout(toastTimer); if (frame) { frame.querySelectorAll('.o-toast').forEach((x) => x.remove()); feedRoom(); } }
// Место под плашкой убираем, только когда от этого ничего не сдвинется: иначе – когда ленту прокрутят или в её конец напишут
function feedRoom() {
  const f = frame.querySelector('.o-feed'), n = f ? parseFloat(f.style.paddingBottom) : 0;
  if (!n || frame.querySelector('.o-toast')) return;
  if (f.scrollHeight - f.scrollTop - f.clientHeight < n) f.addEventListener('scroll', feedRoom, { once: true, passive: true });
  else { f.style.paddingBottom = ''; f.dispatchEvent(new Event('scroll')); }
}
export function toast(text, { label = '', act = null } = {}) {
  hideToast();
  const foot = frame && frame.querySelector('.o-foot');
  if (!frame) return;
  const el = h('div', { class: 'o-toast', role: 'status' }, h('span', {}, text), label ? h('button', { type: 'button', onclick: () => { hideToast(); act(); } }, label) : null);
  if (foot) foot.append(el); else { el.classList.add('low'); frame.append(el); }
  const tabs = frame.querySelector('.own-tabs'), feed = foot && frame.querySelector('.o-feed');
  if (tabs) el.style.bottom = tabs.offsetHeight + 10 + 'px';
  if (feed) {
    const end = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 24;
    feed.style.paddingBottom = el.offsetHeight + 20 + 'px';
    if (end) feed.scrollTop = feed.scrollHeight; // были в конце – последние кнопки видны над плашкой
    feed.dispatchEvent(new Event('scroll'));
  }
  toastTimer = setTimeout(hideToast, label ? 6000 : 4000);
}
// сообщение, которое ждёт следующий экран
let nextToast = null;
export const toastNext = (...a) => { nextToast = a; };
export const showNext = () => { const a = nextToast; nextToast = null; if (a) toast(...a); };

// ---------- Верх страниц и вкладки ----------
export const pageHead = (title, onBack, ...right) => h('header', { class: 'o-hh' + (onBack ? ' bk' : '') }, onBack ? iconBtn('back', T.back, onBack) : null, h('h1', {}, title), ...right);
export const stripe = () => (navigator.onLine === false ? h('div', { class: 'o-stripe' }, ic('off'), h('span', {}, T.offline)) : null);
// Кружок с буквой; цвет – только из своего списка, что бы ни было написано в файле
const COLORS = { 'голубой': '#5cadea', 'зелёный': '#7dd071', 'зеленый': '#7dd071', 'оранжевый': '#e8ab5a', 'розовый': '#e8749a', 'фиолетовый': '#a48bea', 'красный': '#ee8079', 'синий': '#7da2f5' };
const ORDER = Object.values(COLORS).filter((c, i, a) => a.indexOf(c) === i);
export function colorOf(story, name) {
  const c = story.characters[name], i = Math.max(0, story.charOrder.indexOf(name));
  return COLORS[String((c && c.color) || '').trim().toLowerCase()] || ORDER[i % ORDER.length];
}
export const colorHex = (word) => COLORS[word] || '';
// url – своя картинка героя или чата; не открылась – снова буква
export function ava(name, color, cls = '', url = '') {
  const letter = [...String(name)][0] || '?', el = h('span', { class: 'o-ava ' + cls, style: `background:${color}`, 'aria-hidden': 'true' }, url ? h('img', { src: url, alt: '', decoding: 'async' }) : letter);
  if (url) el.firstChild.addEventListener('error', () => el.replaceChildren(letter), { once: true });
  return el;
}
