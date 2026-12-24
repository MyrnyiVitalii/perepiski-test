// Маленькие окошки у места правки на карточке (техзадание 17): список героев, звуков (с ▶), эффектов, картинки серии,
// полоса «добавить», короткая причина «почему нельзя». Одно за раз; Esc, щелчок мимо и прокрутка колесом – закрыть.
// Всё – через textContent; картинки – адреса blob: от окна.
import { h, clear } from './dom.js';
import { icon, btn, avatar, faceOf } from './cards.js';
import { CT } from './card-texts.js';
import { EFFECTS } from './shared/addkinds.js';
import { w as our } from './shared/words.js';

let now = null; // { el, close }
export const popOpen = () => !!now;
export function closePop(back) { if (now) now.close(back); }

// at – элемент или { x, y } окна; o: { cls, label, onClose, side: 'under' | 'right', keep – не забирать фокус,
// busy() – в окошке набирают слова: прокрутка его не закрывает; leave() – щёлкнули мимо, false – не закрывать }
export function openPop(at, body, o = {}) {
  closePop(false);
  const el = h('div', { className: 'cp ' + (o.cls || ''), role: 'dialog', 'aria-label': o.label || null, tabindex: '-1' }, body);
  document.body.append(el);
  const from = document.activeElement;
  let done = false;
  const place = () => {
    const r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
    const w = el.offsetWidth, hh = el.offsetHeight, W = window.innerWidth - 8, H = window.innerHeight - 8;
    let x = o.side === 'right' ? r.right + 8 : r.left, y = o.side === 'right' ? r.top + (o.dy === undefined ? -6 : o.dy) : r.bottom + 6;
    if (o.side === 'right' && x + w > W) x = r.left - w - 8;
    if (o.side !== 'right' && y + hh > H && r.top - hh - 6 >= 8) y = r.top - hh - 6;
    el.style.left = Math.round(Math.max(8, Math.min(x, W - w))) + 'px';
    el.style.top = Math.round(Math.max(8, Math.min(y, H - hh))) + 'px';
  };
  const busy = () => !!o.busy && o.busy();
  const out = (e) => { if (!el.contains(e.target) && !(o.leave && !o.leave())) close(false); };
  const wheel = (e) => { if (!el.contains(e.target) && !busy()) close(false); };
  const size = () => { if (!busy()) close(false); };
  function close(back = true) {
    if (done) return;
    done = true;
    stopPlay(el);
    el.remove();
    document.removeEventListener('pointerdown', out, true);
    document.removeEventListener('wheel', wheel, true);
    window.removeEventListener('resize', size);
    if (now && now.el === el) now = null;
    if (o.onClose) o.onClose();
    if (back && from && from.isConnected) from.focus({ preventScroll: true });
  }
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); close(); } });
  document.addEventListener('pointerdown', out, true);
  document.addEventListener('wheel', wheel, { capture: true, passive: true });
  window.addEventListener('resize', size);
  now = { el, close, place };
  place();
  if (!o.keep) { const f = el.querySelector('input, [aria-selected="true"], button'); (f || el).focus({ preventScroll: true }); }
  return now;
}

// Почему нельзя – словами у места; act: { label, run } – кнопка рядом
let tipEl = null, tipTimer = 0;
export function tip(at, text, act) {
  if (tipEl) tipEl.remove();
  const t = tipEl = h('div', { className: 'cp-tip', role: 'status' }, h('span', { text: our(text) }));
  if (act) t.append(h('button', { type: 'button', text: act.label, onClick: () => { t.remove(); act.run(); } }));
  document.body.append(t);
  const r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, top: at.y, bottom: at.y + 12 };
  t.style.left = Math.round(Math.max(8, Math.min(r.left, window.innerWidth - t.offsetWidth - 8))) + 'px';
  const y = r.bottom + 6;
  t.style.top = Math.round(y + t.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - t.offsetHeight - 6) : y) + 'px';
  clearTimeout(tipTimer);
  const gone = () => { t.remove(); document.removeEventListener('pointerdown', away, true); };
  const away = (e) => { if (!t.contains(e.target)) gone(); };
  document.addEventListener('pointerdown', away, true);
  tipTimer = setTimeout(gone, 6000);
}

// ---------- ▶: один звук за раз; ещё раз – стоп ----------
let player = null;
// Свои истории: звук «synth:имя» делает само приложение – играть его умеет editor/device.js
let synth = null;
export const setSynth = (fn) => { synth = fn; };
export const soundFrom = (url) => (synth && /^synth:/.test(url) ? synth(url) : new Audio(url));
export function stopPlay(within) {
  if (!player || (within && !within.contains(player.b))) return;
  player.audio.pause();
  mark(player.b, false);
  player = null;
}
function mark(b, on) {
  b.classList.toggle('on', on);
  clear(b).append(icon(on ? 'stop' : 'play'));
  const s = b.closest('.c-sound, .cp-i');
  if (s) s.classList.toggle('playing', on);
}
// get() → Promise<адрес | null>; none() – файла нет: звук собирает телефон
export function playOn(b, get, none) {
  const was = player && player.b === b;
  stopPlay();
  if (was) return;
  Promise.resolve(get()).then((url) => {
    if (!b.isConnected) return;
    if (!url) { if (none) none(); return; }
    const audio = soundFrom(url), me = { b, audio };
    stopPlay();
    player = me;
    mark(b, true);
    const end = () => { if (player === me) stopPlay(); };
    audio.addEventListener('ended', end);
    audio.play().catch(end);
  }, () => { if (none) none(); });
}

// ---------- списки ----------
function arrows(box, sel) {
  box.addEventListener('keydown', (e) => {
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!d || (e.target.tagName === 'INPUT' && /Left|Right/.test(e.key))) return;
    const l = [...box.querySelectorAll(sel)].filter((x) => !x.hidden && !x.disabled), i = l.indexOf(document.activeElement);
    if (!l.length) return;
    e.preventDefault();
    l[(i + d + l.length) % l.length].focus();
  });
}
const item = (label, on, kids, run, act) => { const b = h('button', { className: 'cp-b' + (on ? ' on' : ''), type: 'button', 'data-act': act || 'cp-pick', 'data-v': label, 'aria-selected': String(!!on), role: 'option', onClick: () => { closePop(); run(); } }, kids); return b; };

// Герои: кружок и имя; extra – строка внизу; subs – { имя: пояснение }, off – { имя: почему его выбрать нельзя };
// author – { on, run }: первой строкой «Слова автора» – отдельный признак, а не имя: героя могут звать так же;
// edit(имя) – «⋯» у имени: поменять самого героя (editor/heroedit.js); photo(файл) → адрес картинки
export function pickHero(at, story, { title, list, cur, run, extra, subs = {}, off = {}, edit, photo, author }) {
  const box = h('div', { className: 'cp-l', role: 'listbox', 'aria-label': title }, title ? h('div', { className: 'cp-t', text: title }) : null,
    author ? [item(CT.authorRow, author.on, [h('span', { className: 'cp-au', 'aria-hidden': 'true' }, icon('words')), h('span', { text: CT.authorRow })], author.run, 'cp-author'), h('div', { className: 'cp-line', role: 'separator' })] : null,
    list.map((n) => {
      const why = Object.prototype.hasOwnProperty.call(off, n) ? off[n] : '', sub = why || (Object.prototype.hasOwnProperty.call(subs, n) ? subs[n] : '');
      const b = item(n, n === cur, [faceOf(story, n, photo), h('span', { text: n }), sub ? h('span', { className: 'cp-sub', text: sub }) : null], () => run(n));
      if (why) b.disabled = true;
      if (!edit || !story.characters[n].declared) return b;
      const more = btn('hero-edit', CT.heroEdit(n), 'dots', 'c-ib cp-more');
      more.dataset.v = n;
      more.addEventListener('click', () => edit(n));
      return h('div', { className: 'cp-r' }, b, more);
    }));
  if (extra) box.append(extra);
  arrows(box, '.cp-b');
  return openPop(at, box, { label: title });
}
// Замок: чьё доверие или страх. groups – [{ title, var, heroes }], у общего числа героев нет ([''])
export function pickLock(at, story, { title, groups, cur, run }) {
  const box = h('div', { className: 'cp-l', role: 'listbox', 'aria-label': title });
  for (const g of groups) {
    box.append(h('div', { className: 'cp-t', text: g.title }));
    for (const n of g.heroes) { const b = item(n || g.name, !!cur && cur.var === g.var && cur.who === n, [n ? avatar(story, n) : null, h('span', { text: n || g.name })], () => run(g.var, n)); b.dataset.var = g.var; box.append(b); }
  }
  arrows(box, '.cp-b');
  return openPop(at, box, { label: title });
}
export function pickEffect(at, cur, run) {
  const box = h('div', { className: 'cp-l', role: 'listbox', 'aria-label': CT.fx }, EFFECTS.map(([v, t]) => item(t, v === cur, [icon('fx'), h('span', { text: t })], () => run(v))));
  arrows(box, '.cp-b');
  return openPop(at, box, { label: CT.fx });
}
function search(box, sel) {
  const f = h('input', { className: 'cp-f', type: 'text', 'aria-label': CT.search }), no = h('p', { className: 'cp-no', text: CT.nothing });
  f.placeholder = CT.search;
  no.hidden = true;
  f.addEventListener('input', () => {
    const q = f.value.trim().toLowerCase().replace(/ё/g, 'е');
    let n = 0;
    for (const x of box.querySelectorAll(sel)) { x.hidden = !!q && !x.dataset.find.includes(q); if (!x.hidden) n++; }
    no.hidden = n > 0;
  });
  return [f, no];
}
const findable = (t) => String(t).toLowerCase().replace(/ё/g, 'е');
const own = (o) => (o.own ? h('button', { className: 'cp-own', type: 'button', 'data-act': 'pg-own', text: CT.ownFile + '…', onClick: () => { closePop(false); o.own(); } }) : null);

// Звуки серии: ▶ слева – послушать, имя – выбрать. o: { cur, assets(), sound(имя), run(имя), own() }
export function pickSound(at, o) {
  const list = h('div', { className: 'cp-s', role: 'listbox', 'aria-label': CT.sound }), [f, no] = search(list, '.cp-i'), box = h('div', { className: 'cp-w' }, f, list, no, own(o));
  list.append(h('p', { className: 'cp-no', text: CT.loading }));
  arrows(box, '.cp-b, .cp-f');
  const p = openPop(at, box, { label: CT.sound });
  Promise.resolve(o.assets()).then((a) => {
    if (!list.isConnected) return;
    clear(list);
    const said = (n) => ((a && a.titles) || {})[n] || n.replace(/[-_]/g, ' ');
    const names = [...new Set(((a && a.sounds) || []).map((x) => x.name).concat(o.extra || []))].sort((x, y) => (a && a.titles ? said(x).localeCompare(said(y), 'ru') : x.localeCompare(y, 'ru')));
    if (!names.length) list.append(h('p', { className: 'cp-no', text: CT.noSounds }));
    for (const n of names) {
      const b = btn('cp-play', CT.play, 'play', 'c-play');
      b.addEventListener('click', (e) => { e.stopPropagation(); playOn(b, () => o.sound(n), o.none); });
      const words = said(n);
      list.append(h('div', { className: 'cp-i', 'data-find': findable(words) }, b, item(n, n === o.cur, [h('span', { text: words })], () => o.run(n))));
    }
    p.place();
    const on = list.querySelector('.cp-b.on');
    if (on) on.scrollIntoView({ block: 'center' });
  });
  return p;
}
// Картинки и видео серии сеткой. o: { cur, assets(), media(файл), run(файл), own(), kinds: 'all' | 'pictures', skip(файл) – не показывать, none: { label, run } }
export function pickMedia(at, o) {
  const grid = h('div', { className: 'cp-g', role: 'listbox', 'aria-label': CT.photo }), [f, no] = search(grid, '.cp-c');
  const box = h('div', { className: 'cp-w pics' }, o.title ? h('div', { className: 'cp-t', text: o.title }) : null, f, grid, no,
    h('div', { className: 'cp-row' }, o.none ? h('button', { className: 'cp-own', type: 'button', 'data-act': 'bg-none', text: o.none.label, onClick: () => { closePop(); o.none.run(); } }) : null, own(o)));
  grid.append(h('p', { className: 'cp-no', text: CT.loading }));
  arrows(box, '.cp-c, .cp-f');
  const p = openPop(at, box, { label: o.title || CT.photo, side: o.side, onClose: o.onClose });
  const io = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) { io.unobserve(x.target); load(x.target); } }, { root: grid, rootMargin: '120px' });
  const load = (c) => Promise.resolve(o.media(c.dataset.v)).then((url) => {
    if (!url || !c.isConnected) return;
    const v = /\.mp4$/i.test(c.dataset.v), m = document.createElement(v ? 'video' : 'img');
    if (v) { m.muted = true; m.preload = 'metadata'; } else m.alt = '';
    m.src = url;
    c.querySelector('.cp-p').append(m);
  }, () => {});
  Promise.resolve(o.assets()).then((a) => {
    if (!grid.isConnected) return;
    clear(grid);
    const files = [...new Set(((a && a.pictures) || []).concat(o.kinds === 'pictures' ? (a && a.backs) || [] : (a && a.videos) || []))].filter((n) => n === o.cur || !o.skip || !o.skip(n));
    if (!files.length) grid.append(h('p', { className: 'cp-no', text: CT.noPics }));
    for (const n of files) {
      const name = ((a && a.titles) || {})[n] || n.replace(/\.[^.]+$/, '').replace(/_/g, ' '), v = /\.mp4$/i.test(n);
      const c = h('button', { className: 'cp-c' + (n === o.cur ? ' on' : ''), type: 'button', role: 'option', 'aria-selected': String(n === o.cur), 'data-act': 'cp-pick', 'data-v': n, 'data-find': findable(name), title: name, onClick: () => { closePop(); o.run(n); } },
        h('span', { className: 'cp-p' }, v ? h('span', { className: 'cp-v' }, icon('play')) : null), h('span', { className: 'cp-n', text: name }));
      grid.append(c);
      io.observe(c);
    }
    p.place();
  });
  return p;
}
// Картинка или видео крупно
export function bigMedia(at, o) {
  const box = h('div', { className: 'cp-big' }, h('p', { className: 'cp-no', text: CT.loading }));
  const p = openPop(at, box, { label: CT.big, cls: 'big', side: 'right' });
  Promise.resolve(o.media(o.file)).then((url) => {
    if (!box.isConnected) return;
    clear(box);
    if (!url) { box.append(h('p', { className: 'cp-no', text: CT.noFile })); p.place(); return; }
    const v = o.kind === 'video', m = document.createElement(v ? 'video' : 'img');
    if (v) { m.controls = true; m.playsInline = true; } else m.alt = o.file;
    m.addEventListener(v ? 'loadedmetadata' : 'load', () => p.place());
    m.src = url;
    box.append(m, btn('cp-close', CT.close, 'no', 'c-ib cp-x'));
    box.querySelector('.cp-x').addEventListener('click', () => closePop());
  });
  return p;
}
// Ряд кнопок у места: [{ act, label, run, danger }]
export function bar(at, list, label, o = {}) {
  const box = h('div', { className: 'cp-bar', role: 'toolbar', 'aria-label': label || null }, list.filter(Boolean).map((a) => h('button', { className: 'cp-bb' + (a.danger ? ' danger' : ''), type: 'button', 'data-act': a.act, text: a.label, onClick: () => { closePop(false); a.run(); } })));
  arrows(box, '.cp-bb');
  return openPop(at, box, Object.assign({ label, cls: 'slim' }, o));
}
