// J2б: переключатель «Переписка | Редактор | Рядом» вверху открытой серии. Выбор помнится на этом устройстве (одно слово
// в localStorage); «Рядом» – только в широком окне: сузили – показываем «Редактор», снова широко – опять «Рядом».
// Что показать на самом деле (тест, экран «Звуки и картинки») решает окно – main.js, здесь только кнопки.
import { h } from './dom.js';
import { s } from './svg.js';
import { T } from './texts.js';

const KEY = 'editor-way';
export const WAYS = ['chat', 'edit', 'both'];
const WIDE = '(min-width: 1200px)';
const ICONS = {
  chat: 'M3,3.2 H13 Q14,3.2 14,4.2 V10.2 Q14,11.2 13,11.2 H7.4 L4.4,13.6 V11.2 H3 Q2,11.2 2,10.2 V4.2 Q2,3.2 3,3.2 Z',
  edit: 'M3,13 L3.6,10.2 L10.9,2.9 Q11.6,2.2 12.3,2.9 L13.1,3.7 Q13.8,4.4 13.1,5.1 L5.8,12.4 Z M9.6,4.2 L11.8,6.4',
  both: 'M3,3 H13 Q14,3 14,4 V12 Q14,13 13,13 H3 Q2,13 2,12 V4 Q2,3 3,3 Z M9.4,3 V13',
};

const read = () => { try { const v = localStorage.getItem(KEY); return WAYS.includes(v) ? v : 'both'; } catch { return 'both'; } };

// onPick(way) – нажали кнопку; onWidth() – окно стало широким или узким
export function makeWays({ onPick, onWidth }) {
  let want = read();
  const mq = window.matchMedia(WIDE);
  const btn = (w) => {
    const b = h('button', { className: 'way', type: 'button', role: 'radio', 'data-way': w, title: T.wayTip[w], 'aria-checked': 'false', onClick: () => onPick(w) },
      h('span', { className: 'way-l', text: T.way[w] }));
    b.prepend(s('svg', { width: 16, height: 16, viewBox: '0 0 16 16', class: 'way-i' }, s('path', { d: ICONS[w] })));
    return b;
  };
  const el = h('div', { className: 'ways', role: 'radiogroup', 'aria-label': T.ways }, WAYS.map(btn));
  el.hidden = true;
  const shownBtns = () => [...el.children].filter((b) => !b.hidden);
  // стрелки, Home, End – соседняя кнопка сразу выбрана (как у радиокнопок)
  el.addEventListener('keydown', (e) => {
    const list = shownBtns(), i = list.indexOf(document.activeElement);
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (to === undefined || i < 0) return;
    e.preventDefault();
    const b = list[(to + list.length) % list.length];
    onPick(b.dataset.way);
    b.focus(); // после перехода: стрелки – снова по кнопкам
  });
  mq.addEventListener('change', () => onWidth());
  return {
    el,
    get wide() { return mq.matches; },
    // что выбрано, с поправкой на ширину окна
    get way() { return want === 'both' && !mq.matches ? 'edit' : want; },
    set(w) { want = w; try { localStorage.setItem(KEY, w); } catch { /* запомним до закрытия окна */ } },
    // on – серия открыта; now – что на экране
    paint(on, now) {
      el.hidden = !on;
      for (const b of el.children) {
        const sel = b.dataset.way === now;
        b.hidden = b.dataset.way === 'both' && !mq.matches;
        b.setAttribute('aria-checked', String(sel));
        b.tabIndex = sel ? 0 : -1;
      }
    },
  };
}
