// «Рядом»: граница между редактором и перепиской – ручка (техзадание 17, раздел Ж). Потянули – обе стороны едут сразу;
// двойной щелчок или Enter – обычная ширина; стрелки – по 20 точек. Переписка – от 320 точек до 60 % места, редактору
// остаётся не меньше 480. Ширину помнит помощник (keep.js); окно сузили – ширина поджимается, расширили – прежняя.
import { h } from './dom.js';
import { T } from './texts.js';

const SIDE = 250, MIN = 320, EDITOR = 480, USUAL = 412, STEP = 20;
// места редактору мало – экраны в одну колонку (ways.css)
const SLIM = 1138, SLIMMER = 838;

// app – сетка окна, live – место переписки; first – ширина прошлого раза; onSet(ширина | undefined) – запомнить; onDone() – отпустили
export function makeSplit({ app, live, first, onSet, onDone }) {
  let want = first >= MIN ? first : 0, w = USUAL, d = null, tap = 0;
  const grip = h('div', { className: 'live-grip', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': T.split, title: T.splitTip, tabindex: '0' }, h('span', { className: 'live-grip-i' }));
  live.append(grip);

  function apply() {
    const room = app.clientWidth - SIDE, max = Math.max(MIN, Math.min(Math.round(room * 0.6), room - EDITOR));
    w = Math.round(Math.min(max, Math.max(MIN, want || USUAL)));
    app.style.setProperty('--liveW', w + 'px');
    app.classList.toggle('slim', room - w < SLIM);
    app.classList.toggle('slimmer', room - w < SLIMMER);
    for (const [k, v] of [['min', MIN], ['max', max], ['now', w]]) grip.setAttribute('aria-value' + k, String(v));
    grip.setAttribute('aria-valuetext', T.splitNow(w));
  }
  const keep = () => { onSet(want || undefined); onDone(); };

  // фокус и открытое поле в редакторе остаются: нажатие на ручку их не трогает
  grip.addEventListener('mousedown', (e) => e.preventDefault());
  grip.addEventListener('pointerdown', (e) => {
    if (e.button || d) return;
    e.preventDefault(); e.stopPropagation();
    d = { pid: e.pointerId, x: e.clientX, w, was: want, on: false, raf: 0, to: w };
    grip.setPointerCapture(e.pointerId); // рамка переписки мышь не перехватит
    app.classList.add('splitting');
  });
  grip.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.pid) return;
    if (!d.on && Math.abs(e.clientX - d.x) < 2) return;
    d.on = true;
    d.to = Math.max(MIN, d.w + d.x - e.clientX);
    if (!d.raf) d.raf = requestAnimationFrame(() => { if (!d) return; d.raf = 0; want = d.to; apply(); });
  });
  function stop(back) {
    const x = d;
    if (!x) return null;
    d = null;
    cancelAnimationFrame(x.raf);
    app.classList.remove('splitting');
    if (grip.hasPointerCapture(x.pid)) grip.releasePointerCapture(x.pid);
    if (x.on) { want = back ? x.was : x.to; apply(); if (!back) { want = w; keep(); } }
    return x;
  }
  grip.addEventListener('pointerup', (e) => {
    if (!d || e.pointerId !== d.pid) return;
    if (stop().on) return;
    const now = performance.now(), twice = now - tap < 450;
    tap = twice ? 0 : now;
    if (twice) usual();
  });
  grip.addEventListener('pointercancel', () => stop(true));
  document.addEventListener('keydown', (e) => { if (d && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(true); } }, true);
  const usual = () => { want = 0; apply(); keep(); };
  grip.addEventListener('keydown', (e) => {
    const to = { ArrowLeft: w + STEP, ArrowRight: w - STEP, Home: MIN, End: 1e5 }[e.key];
    if (to === undefined && e.key !== 'Enter') return;
    e.preventDefault(); e.stopPropagation();
    if (to === undefined) { usual(); return; }
    want = Math.max(MIN, to); apply(); want = w; keep();
  });
  window.addEventListener('resize', apply);
  apply();
  return { apply, get width() { return w; } };
}
