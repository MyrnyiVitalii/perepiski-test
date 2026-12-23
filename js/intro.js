// Заставка серии после «Start»: чёрный экран, название сериала, «Серия N» и мрачно проступающее название серии.
// ~4,5 секунды; нажатие (или кнопка «Назад» телефона) пропускает. Шрифты лежат в fonts/ – работает без интернета.
import { h, pushOverlay, popOverlay } from './ui.js';
import { play, vibrate, unlockAudio } from './sounds.js';

// «Светлый. Серия 1: Фура» → { series: 'Светлый', ep: 1, name: 'Фура' }
export function introParts(story) {
  const title = story.title || '';
  const m = title.match(/серия\s*\d+\s*[:.—–-]\s*(.+)$/i);
  if (story.series && story.episode) return { series: story.series, ep: story.episode, name: m ? m[1].trim() : '' };
  return { series: '', ep: 0, name: title };
}

// Переход между сценами: экран уходит в чёрное, по центру место и время, потом чат с новым фоном.
// text: «Посёлок Светлый · 16:41» (часть после «·» – мелко). Нажатие пропускает. onDark – вызвать, пока экран чёрный.
export function showTransition(text, onDark) {
  return new Promise((resolve) => {
    const [place, ...rest] = String(text || '').split('·');
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // только надпись без места и времени («ЗА ШЕСТЬ ЧАСОВ ДО») – крупно, как титр в кино
    const big = !rest.length;
    const box = h('div', { class: 'scene-cut' + (big ? ' big' : '') + (reduce ? ' reduce' : '') },
      h('div', { class: 'intro-grain' }),
      h('div', { class: 'sc-inner' },
        h('div', { class: 'sc-place' }, place.trim().toUpperCase()),
        rest.length ? h('div', { class: 'sc-time' }, rest.join('·').trim()) : null));
    let finished = false;
    const timers = [];
    const finish = () => {
      if (finished) return;
      finished = true;
      timers.forEach(clearTimeout);
      box.classList.add('out');
      setTimeout(() => { box.remove(); resolve(); }, 380);
    };
    // Тап по чёрному экрану пропускает его, но не сразу: на телефоне тот же тап, который запустил переход,
    // через мгновение «прилетает» сюда как click и закрывал затемнение раньше, чем его видно (баг 24.11.2026)
    const shownAt = performance.now();
    box.addEventListener('click', () => {
      if (performance.now() - shownAt < 900) return;
      if (onDark) { onDark(); onDark = null; }
      finish();
    });
    document.body.append(box);
    timers.push(setTimeout(() => { if (onDark) { onDark(); onDark = null; } }, 400));
    // длинный текст («За шесть часов до этого · Школьный автобус · 15:47») держим дольше, чтобы успели прочитать
    timers.push(setTimeout(finish, reduce ? 900 : big || String(text || '').length > 24 ? 2700 : 2200));
  });
}

// Буквы по одной; смайлик из нескольких знаков (семья, флаг) – одна «буква»
const lettersOf = (s) => (typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(s)].map((x) => x.segment) : [...s]);

// Название чужой истории может быть любым: не длиннее 200 знаков и 80 видимых букв; сотни значков на одной букве – нет
export const shortTitle = (s) => {
  const t = String(s || ''), one = (x) => (x.length > 24 ? [...x][0] : x);
  const l = lettersOf(t.slice(0, 200).replace(/[\uD800-\uDBFF]$/, '').replace(/(\p{M}{3})\p{M}+/gu, '$1'));
  return t.length > 200 || l.length > 80 ? l.slice(0, 80).map(one).join('').trim() + '…' : l.map(one).join('');
};

// mark – мелкая строка под названием: своя история или история друга (author/read.js)
export function showIntro(story, done, mark = '') {
  const parts = introParts(story), series = shortTitle(parts.series), name = shortTitle(parts.name), ep = String(parts.ep || '').slice(0, 4);
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Буквы названия появляются вразнобой, как лампа, которая не сразу загорается.
  // Буквы собраны в слова: перенос строки – только между словами, слово целиком (правило Виталика 02.12.2026)
  const chars = lettersOf((name || series || '').toUpperCase());
  const total = Math.max(1, chars.length - 1);
  const letters = [];
  let word = null;
  chars.forEach((ch, i) => {
    if (ch === ' ') { word = null; letters.push(' '); return; }
    if (!word) { word = h('span', { class: 'iw' }); letters.push(word); }
    const span = h('span', { class: 'il' }, ch);
    const base = 1.45 + (i / total) * 0.55;
    span.style.animationDelay = (reduce ? 0.6 : base + Math.random() * 0.35).toFixed(2) + 's';
    word.append(span);
  });

  const box = h('div', { class: 'intro' + (reduce ? ' reduce' : ''), role: 'dialog', 'aria-label': [series, ep ? 'Серия ' + ep : '', name, mark].filter(Boolean).join('. ') },
    h('div', { class: 'intro-grain' }),
    h('div', { class: 'intro-vignette' }),
    h('div', { class: 'intro-inner' },
      series && name ? h('div', { class: 'intro-series' }, series.toUpperCase()) : null,
      ep ? h('div', { class: 'intro-ep' }, h('i'), 'СЕРИЯ ' + ep, h('i')) : null,
      h('h1', { class: 'intro-title' + ((name || series).length > 9 ? ' long' : '') }, letters),
      h('div', { class: 'intro-scratch' }),
      mark ? h('div', { class: 'intro-mark' }, mark) : null),
    h('div', { class: 'intro-skip' }, 'нажмите, чтобы пропустить'),
  );

  let finished = false;
  const timers = [];
  const finish = (fromBack, fast) => {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    if (fromBack !== true) popOverlay(onBack);
    box.classList.add(fast ? 'out-fast' : 'out');
    setTimeout(() => { box.remove(); done && done(); }, fast ? 260 : 900);
  };
  const onBack = (fromBack) => finish(fromBack, true);

  box.addEventListener('click', () => finish(false, true));
  document.body.append(box);
  // Самое длинное слово не помещается в ширину – уменьшаем шрифт, пока не влезет (слова не режем)
  const titleEl = box.querySelector('.intro-title');
  const inner = box.querySelector('.intro-inner');
  const fitTitle = () => {
    if (!titleEl || !inner) return;
    const maxW = Math.min(inner.clientWidth - 8, box.clientWidth - 32); // длинное слово растягивает и саму рамку
    let size = parseFloat(getComputedStyle(titleEl).fontSize);
    const widest = () => Math.max(0, ...[...titleEl.querySelectorAll('.iw')].map((w) => w.scrollWidth));
    for (let k = 0; k < 40 && size > 18 && widest() > maxW; k++) {
      size -= 2;
      titleEl.style.fontSize = size + 'px';
    }
    if (widest() > maxW) titleEl.classList.add('cut'); // слово без пробелов на всю строку: такого у серий нет – режем
  };
  fitTitle();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTitle);
  pushOverlay(onBack);

  unlockAudio();
  play('гул');
  timers.push(setTimeout(() => vibrate([40, 60, 90]), reduce ? 600 : 1700));
  timers.push(setTimeout(() => finish(false, false), reduce ? 2600 : 4600));
}
