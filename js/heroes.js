// Формат 2 (сюжетный движок, C8b): плашка «Вики · страх ↑» и экран «Герои». Макеты 11 и 12, вариант Б (выбор Виталика 20.12).
// Только вид: кого и что показать, решают chat.js и narrative/state.js (mergeChanges, bannerRows, heroCards).
// Текст героев и истории – только через h() (как текст, не как разметка); html – только свои постоянные стрелки
import { h, iconBtn, avatar, pushOverlay, popOverlay } from './ui.js';
import { t } from './i18n.js';
import { mergeChanges, bannerRows } from './narrative/state.js';

const BANNER_MS = 3000; // плашка всегда 3 секунды, сколько бы строк ни было (Виталик 20.12)
const LEAVE_MS = 300; // уход плашки и страницы
const ARROWS = {
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V6M6 11.5l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 5v13M6 12.5l6 6 6-6"/></svg>',
};
const calm = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
// Стрелка в кружке: вверх – зелёная, вниз – красная, для всех чисел, страх тоже (Виталик 20.12)
const chip = (dir, cls = '') => h('span', { class: `hb-chip ${dir > 0 ? 'up' : 'down'} ${cls}`, html: dir > 0 ? ARROWS.up : ARROWS.down });

// ---------- Плашка ----------
// host – экран чата (.chat); ava(name) – аватарка героя. show(changes) – изменения одного шага [{ hero, name, dir }].
// Пока плашка видна, новые изменения идут в неё (тот же герой и число – последнее направление) и 3 секунды идут заново.
// Нажатий не ловит. clear() – убрать сразу (перерисовка, откат, уход из чата)
export function heroBanner(host, ava) {
  let el = null;
  let list = [];
  let timer = 0;
  let leaveTimer = 0;
  const clear = () => {
    clearTimeout(timer); clearTimeout(leaveTimer);
    timer = 0; leaveTimer = 0;
    if (el) el.remove();
    el = null;
    list = [];
  };
  const leave = () => {
    if (!el) return;
    if (calm()) { clear(); return; }
    el.classList.add('out');
    leaveTimer = setTimeout(clear, LEAVE_MS);
  };
  const row = (c, i, fresh) => {
    const r = h('div', { class: 'hb-r' + (fresh ? ' new' : '') },
      ava(c.hero),
      h('span', { class: 'hb-tx' }, h('b', { class: 'hb-wh' }, c.hero), h('span', { class: 'hb-dot' }, '·'), h('span', { class: 'hb-wd' }, c.name)),
      chip(c.dir));
    r.style.setProperty('--i', String(i));
    return r;
  };
  function show(changes) {
    if (!changes || !changes.length) return;
    if (el && el.classList.contains('out')) clear(); // старая уже уходит – новая плашка с нуля
    const was = new Set(list.map((c) => `${c.hero}|${c.name}|${c.dir}`));
    list = mergeChanges(list, changes);
    const { rows, more } = bannerRows(list, 3);
    const box = h('div', { class: 'hb-cap' },
      ...rows.map((c, i) => row(c, i, !was.has(`${c.hero}|${c.name}|${c.dir}`))),
      more ? h('div', { class: 'hb-more' + (was.size ? '' : ' new') }, t('bannerMore', { n: more })) : null);
    if (!el) {
      el = h('div', { class: 'hero-banner' + (calm() ? ' calm' : ''), role: 'status', 'aria-live': 'polite' }, box);
      host.append(el);
    } else {
      el.replaceChildren(box);
      el.classList.add('again'); // уже открыта: капсула не раскрывается заново, проявляются только новые строки
    }
    clearTimeout(timer);
    timer = setTimeout(leave, BANNER_MS);
  }
  return { show, clear, get el() { return el; } };
}

// ---------- Экран «Герои» ----------
// Подписи полосок: страх и доверие – как в макете; другие числа «у героев» – просто название, без подписей по краям
const BARS = {
  'страх': { cls: 'fear', title: 'barFear', lo: 'barFearLo', hi: 'barFearHi' },
  'доверие': { cls: 'trust', title: 'barTrust', lo: 'barTrustLo', hi: 'barTrustHi' },
};
// Слова по полу героя (пол: ж|м в «Персонажи:»; не указан – «жив(а)»)
const WORDS = {
  alive: (g) => (g === 'ж' ? t('heroAliveF') : g === 'м' ? t('heroAliveM') : t('heroAlive')),
  deadAt: (g, time) => (g === 'ж' ? t('heroDeadAtF', { time }) : g === 'м' ? t('heroDeadAtM', { time }) : t('heroDeadAt', { time })),
  dead: (g) => (g === 'ж' ? t('heroDeadF') : g === 'м' ? t('heroDeadM') : t('heroDead')),
  last: (g) => (g === 'ж' ? t('heroLastF') : g === 'м' ? t('heroLastM') : t('heroLast')),
};
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// cards – heroCards() + url, color (аватарка), lastText (готовый текст последнего сообщения); title – название чата;
// start – с кого открыть. Страница въезжает справа поверх чата; стрелка «назад» или «назад» телефона – обратно в чат
export function openHeroes(cards, { title = '', start = '', fmt = (s) => s } = {}) {
  document.querySelectorAll('.heroes-page').forEach((p) => p.remove());
  let idx = Math.max(0, cards.findIndex((c) => c.name === start));
  let closed = false;
  const close = (fromBack) => {
    if (closed) return;
    closed = true;
    if (fromBack !== true) popOverlay(close);
    if (calm()) { page.remove(); return; }
    page.classList.add('out');
    setTimeout(() => page.remove(), LEAVE_MS);
  };
  const strip = h('div', { class: 'hp-strip' });
  const body = h('div', { class: 'hp-body' });
  const page = h('div', { class: 'heroes-page' + (calm() ? ' calm' : ''), role: 'dialog', 'aria-label': t('heroesTitle') },
    h('header', { class: 'top' },
      iconBtn('back', () => close()),
      h('div', { class: 'top-titles' }, h('div', { class: 'top-title' }, t('heroesTitle')), h('div', { class: 'top-sub' }, fmt(title)))),
    cards.length ? strip : null,
    body);

  const buttons = cards.map((c, i) => {
    const a = avatar(c.url, c.name, c.color);
    if (!c.alive) a.classList.add('dead');
    return h('button', { type: 'button', class: 'hp-s', 'data-who': c.name, 'aria-label': c.name, onclick: () => pick(i) }, a, h('span', {}, c.name));
  });
  strip.append(...buttons);

  function bar(b, i) {
    const k = BARS[b.name] || null;
    const fill = h('div', { class: 'hp-fill' });
    fill.style.width = b.pct + '%';
    const el = h('div', { class: 'hp-bar' + (k ? ' ' + k.cls : ''), 'data-var': b.name },
      h('div', { class: 'hp-bt' }, h('span', {}, k ? t(k.title) : cap(b.name)), b.dir ? chip(b.dir, 'hp-chip') : null),
      h('div', { class: 'hp-track' }, fill),
      k ? h('div', { class: 'hp-ends' }, h('span', {}, t(k.lo)), h('span', {}, t(k.hi))) : null);
    el.style.setProperty('--i', String(i));
    return el;
  }

  function draw() {
    const c = cards[idx];
    if (!c) { body.replaceChildren(h('div', { class: 'hp-empty' }, t('heroesEmpty'))); return; }
    const port = h('div', { class: 'hp-port' + (c.alive ? '' : ' dead') });
    if (c.url) port.append(h('img', { src: c.url, alt: '', draggable: 'false' }));
    else { port.classList.add('letter'); port.style.background = c.color || '#455a64'; port.textContent = (c.name.trim()[0] || '?').toUpperCase(); }
    const status = c.alive ? WORDS.alive(c.gender) : c.at ? WORDS.deadAt(c.gender, c.at) : WORDS.dead(c.gender);
    // replaceChildren, в отличие от h(), пишет null словом «null» – пустые части убираем
    body.replaceChildren(...[
      port,
      h('div', { class: 'hp-info' },
        h('div', { class: 'hp-nm' }, h('span', { class: 'hp-name' }, c.name), h('span', { class: 'hp-st' }, status)),
        c.about ? h('div', { class: 'hp-about' }, '«' + fmt(c.about) + '»') : null),
      c.alive && c.bars.length ? h('div', { class: 'hp-bars' }, ...c.bars.map(bar)) : null,
      !c.alive && c.lastText ? h('div', { class: 'hp-last' },
        h('div', { class: 'hp-ll' }, WORDS.last(c.gender)),
        h('div', { class: 'hp-bub' }, h('span', {}, c.lastText), c.lastTime ? h('span', { class: 'hp-time' }, c.lastTime) : null)) : null,
      cards.length > 1 && cards.length <= 6 ? h('div', { class: 'hp-dots' }, ...cards.map((x, i) => h('i', { class: i === idx ? 'on' : '' }))) : null,
    ].filter(Boolean));
    buttons.forEach((b, i) => { b.classList.toggle('on', i === idx); b.setAttribute('aria-pressed', i === idx ? 'true' : 'false'); });
    // выбранный – в середине ряда, если ряд длиннее экрана
    const b = buttons[idx];
    if (b) strip.scrollLeft = Math.max(0, b.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2);
    body.scrollTop = 0;
  }
  function pick(i) {
    if (i < 0 || i >= cards.length || i === idx) return;
    idx = i;
    page.classList.add('switched'); // при смене героя полоски заполняются без большой задержки въезда
    draw();
  }

  // Листать вбок: палец или мышь по герою; вертикально страница прокручивается как обычно (touch-action: pan-y)
  let x0 = null, y0 = 0;
  body.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; });
  body.addEventListener('pointerup', (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) pick(idx + (dx < 0 ? 1 : -1));
  });
  body.addEventListener('pointercancel', () => { x0 = null; });
  page.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') pick(idx + 1);
    else if (e.key === 'ArrowLeft') pick(idx - 1);
  });

  document.body.append(page);
  pushOverlay(close);
  draw();
  return { close, page };
}
