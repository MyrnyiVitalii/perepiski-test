// «Шаг назад» и «Вернуть» (план 3Б, раздел 1): шаг = правка + весь текст после неё.
// Набор слов в одном сообщении – один шаг, пока не позвали seal() (ушли с поля, пауза). «Назад» возвращает прежний текст
// байт в байт: он хранится целиком, обратные правки не считаются. Сохранение шагов не стирает: назад можно уйти и за него,
// как в Miro, – тогда несохранённое – это «назад от записанного» (ops() → null, окно шлёт правки текста сцен: sceneDiff).
// Ещё два вида шагов (техзадание 17): place – карточку дерева переставили руками, текст тот же (в несохранённые не идёт);
// drop – «Отменить»: текст снова записанный, одно «Вернуть» или «Шаг назад» возвращает все правки сразу.
// Карточку подвинули после «Шаг назад» или «Отменить» – шаги «вперёд» остаются: место карточек не стирает правок текста.
// hand у шага – как карточки стояли до и после него: окно ставит их обратно вместе с текстом.
// free – своя история: каждая правка пишется сама, «Отменить» – это текст, с которым её открыли. Числу правок предела нет;
// старые шаги уходят, а этот текст (base) остаётся.
// ops() – правки от записанного текста вперёд: их шлют в /api/draft и /api/save.
// Чистый модуль: без страницы и без node:*. run(text, ops) – runOps из verify.js с движком.
import { normWords } from './patch.js';
import { sameMove } from './handplace.js';

export const MAX_STEPS = 200; // столько же правок принимает одно сохранение (MAX_OPS в verify.js)
export const MAX_KEEP = 400;  // шагов в памяти окна; старые уходят

// Правки одного и того же текста склеиваются; '' – правка сама по себе
const mergeKey = (op) => (op && (op.op === 'setText' || op.op === 'sceneText') ? op.op + JSON.stringify([op.at.scene, op.at.item, op.at.opt, op.at.msg, op.at.part]) : '');
const wordsOf = (op) => (op.op === 'setText' ? normWords(op.text).join('\n') : op.lines.join('\n'));

export function makeHistory({ text, run, free = false }) {
  let origin = text; // текст до первого шага в памяти
  let base = text;   // записанный текст
  let steps = [];    // { op, before, text }
  let pos = 0;       // сколько шагов сейчас применено; дальше – шаги для «вперёд»
  let savedAt = 0;   // после скольких шагов текст = записанному; -1 – записанный остался на стёртой ветке шагов
  let fork = 0, extra = 0; // savedAt = -1: где ветка разошлась и сколько шагов от неё до записанного
  let sealed = true;
  let moving = false; // последнее, что сделали, – подвинули карточку
  const at = (i) => (i ? steps[i - 1].text : origin);
  const now = () => at(pos);
  const edits = (a, b) => steps.slice(Math.min(a, b), Math.max(a, b)).filter((s) => s.op.op !== 'place').length;
  const unsaved = () => (now() === base ? 0 : savedAt >= 0 ? edits(pos, savedAt) : extra + edits(pos, fork));
  // последнее, что было с текстом, – «Отменить» (карточки после него двигать можно): номер этого шага или -1
  const dropAt = () => { let i = steps.length - 1; while (i >= 0 && steps[i].op.op === 'place') i--; return i >= 0 && i < pos && steps[i].op.op === 'drop' ? i : -1; };
  const ahead = () => savedAt >= 0 && (pos >= savedAt || !edits(pos, savedAt)); // между ними только карточки – текст тот же
  const put = (step) => {
    if (ahead() && savedAt > pos) savedAt = pos;
    if (savedAt > pos) { extra = edits(pos, savedAt); fork = pos; savedAt = -1; }       // записанный – на стираемой ветке
    else if (savedAt < 0 && pos < fork) { extra += edits(pos, fork); fork = pos; }
    steps = steps.slice(0, pos).concat([step]); pos = steps.length;
    trim();
  };
  const trim = () => {
    // старые шаги уходят, если до них не нужно возвращаться ради записанного
    const k = steps.length - MAX_KEEP;
    if (free && k > 0 && pos > k) { // записанный текст дальше памяти: считаем, что он на стёртой ветке
      if (savedAt >= 0 && savedAt < k) { extra = edits(savedAt, k); fork = k; savedAt = -1; } else if (savedAt < 0 && fork < k) { extra += edits(fork, k); fork = k; }
    }
    const keep = savedAt >= 0 ? savedAt : fork;
    if (k > 0 && (Math.min(keep, pos) > k || (free && pos > k && keep === k))) { origin = steps[k - 1].text; steps = steps.slice(k); pos -= k; if (savedAt >= 0) savedAt -= k; else fork -= k; for (const s of steps) if (s.was) { const w = s.was, i = w.savedAt >= 0 ? w.savedAt : w.fork; s.was = i < k ? null : w.savedAt >= 0 ? Object.assign({}, w, { savedAt: i - k }) : Object.assign({}, w, { fork: i - k }); } }
  };
  // «Отменить» не было: записанный текст снова там, где был до него
  const unDrop = (s) => { if (s.was && s.was.base === base) ({ savedAt, fork, extra } = s.was); };
  // Убрать шаг «Отменить» (номер d, после него только карточки): все правки снова в тексте, карточки – где стоят сейчас.
  // Шага больше нет совсем: «Вернуть» после этого не должно снова всё отменять. hand в ответе – где карточки сейчас
  function lift(d) {
    const s = steps[d], text0 = s.before, tail = steps.slice(d + 1), put0 = pos - d - 1;
    let hand = s.hand ? s.hand.before : undefined, now0 = hand;
    tail.forEach((p, i) => {
      const next = s.hand ? sameMove(hand, p.hand.before, p.hand.after) : p.hand.after;
      p.hand = s.hand ? { before: hand, after: next } : p.hand;
      p.before = p.text = text0;
      if (s.hand) hand = next;
      if (i < put0) now0 = s.hand ? next : undefined;
    });
    steps = steps.slice(0, d).concat(tail); pos--;
    if (s.was && s.was.base === base) unDrop(s);
    else { savedAt = -1; fork = d; extra = 1; for (let i = d; i >= 0; i--) if (at(i) === base) { savedAt = i; break; } }
    return { text: now(), op: s.op, hand: now0 };
  }

  return {
    get text() { return now(); },
    get base() { return base; },
    get dirty() { return now() !== base; },
    get canUndo() { return pos > 0; },
    get canRedo() { return pos < steps.length || dropAt() >= 0; },
    // сколько правок не записано (шаги назад за сохранение – тоже правки)
    get size() { return unsaved(); },
    // назад за сохранение: правками ops() не описать
    get behind() { return now() !== base && !ahead(); },
    ops() { const l = ahead() ? steps.slice(savedAt, pos).map((s) => s.op).filter((op) => op.op !== 'place') : null; return l && l.some((op) => op.op === 'drop') ? null : l; },
    // следующий набор слов – новый шаг
    seal() { sealed = true; moving = false; },

    // Сделать правку: ответ run (ok, msg, parsed…) + changed – текст стал другим. Отказ – всё как было
    do(op) {
      const last = pos ? steps[pos - 1] : null, key = mergeKey(op);
      moving = false;
      if (last && !sealed && key && pos === steps.length && savedAt !== pos && mergeKey(last.op) === key && wordsOf(last.op) === op.expect) {
        const one = Object.assign({}, op, { expect: last.op.expect }), r = run(last.before, [one]);
        if (r.ok) {
          const changed = r.text !== last.text;
          if (r.text === last.before) { steps.pop(); pos--; sealed = true; } // стёрли набранное – шага нет
          else steps[pos - 1] = { op: one, before: last.before, text: r.text };
          return Object.assign(r, { changed });
        }
      }
      const before = now(), r = run(before, [op]);
      if (!r.ok) return r;
      if (r.text === before) return Object.assign(r, { changed: false });
      if (!free && ahead() && edits(savedAt, pos) >= MAX_STEPS) return { ok: false, code: 'full', msg: 'Несохранённых правок уже очень много – сначала нажмите «Сохранить»' };
      put({ op, before, text: r.text });
      sealed = !key;
      return Object.assign(r, { changed: true });
    },
    // → { text, op } – текст после шага и сама правка (окно покажет её место); null – некуда
    undo() {
      if (!pos) return null;
      const s = steps[pos - 1];
      sealed = true; moving = false;
      if (s.op.op === 'drop' && dropAt() === pos - 1) return lift(pos - 1);
      pos--;
      if (s.op.op === 'drop') unDrop(s);
      return { text: now(), op: s.op, hand: s.hand ? s.hand.before : undefined };
    },
    redo() {
      sealed = true; moving = false;
      if (pos >= steps.length) { const d = dropAt(); return d >= 0 ? lift(d) : null; }
      pos++;
      const s = steps[pos - 1];
      if (s.op.op === 'drop' && s.text === base) savedAt = pos;
      return { text: now(), op: s.op, hand: s.hand ? s.hand.after : undefined };
    },
    // Карточку дерева переставили: hand – { before, after }; key – то же движение подряд (стрелки клавиатуры) – один шаг.
    // Впереди есть шаги («Вернуть») – этот встаёт перед ними, и в каждом карточка уже на новом месте
    place(hand, key) {
      const last = moving && pos ? steps[pos - 1] : null, one = last && key && last.op.op === 'place' && last.op.key === key;
      for (const s of steps.slice(pos)) if (s.hand) s.hand = { before: sameMove(s.hand.before, hand.before, hand.after), after: sameMove(s.hand.after, hand.before, hand.after) };
      if (one) { last.hand = { before: last.hand.before, after: hand.after }; return; }
      const p = pos, next = (i) => (i > p ? i + 1 : i);
      steps = steps.slice(0, p).concat([{ op: { op: 'place', key: key || '' }, before: now(), text: now(), hand }], steps.slice(p)); pos++;
      if (savedAt >= 0) savedAt = next(savedAt); else fork = next(fork);
      for (const s of steps) if (s.was) s.was = Object.assign({}, s.was, s.was.savedAt >= 0 ? { savedAt: next(s.was.savedAt) } : { fork: next(s.was.fork) });
      trim();
      sealed = true; moving = true;
    },
    // как стояли карточки до и после последнего шага
    tag(hand) { if (pos) { const s = steps[pos - 1]; s.hand = { before: s.hand ? s.hand.before : hand.before, after: hand.after }; } },
    // «Отменить»: снова записанный текст; false – нечего
    drop() {
      if (now() === base) return false;
      const step = { op: { op: 'drop' }, before: now(), text: base };
      put(step);
      step.was = { base, savedAt, fork, extra };
      savedAt = pos; sealed = true; moving = false;
      return true;
    },

    // Что убрало последнее «Отменить» (окно держит это и после перезапуска) → { ops, before } или null; ops: null – правками
    // вперёд не описать, before – текст до него. Подвинутые карточки – не правки
    cut() {
      let i = pos - 1;
      while (i >= 0 && steps[i].op.op !== 'drop') i--;
      const w = i >= 0 ? steps[i].was : null;
      if (!w || w.base !== base) return null;
      const l = w.savedAt >= 0 && w.savedAt <= i ? steps.slice(w.savedAt, i).map((s) => s.op).filter((op) => op.op !== 'place') : null;
      return { ops: l && l.length && !l.some((op) => op.op === 'drop') ? l : null, before: steps[i].before };
    },

    // Сохранилось: savedText – записанный текст. Шаги остаются (назад можно и за сохранение); false – такого текста среди шагов нет
    saved(savedText) {
      let n = now() === savedText ? pos : -1;
      for (let i = 0; n < 0 && i <= steps.length; i++) if (at(i) === savedText) n = i;
      if (n < 0) return false;
      base = savedText; savedAt = n; fork = 0; extra = 0; sealed = true;
      return true;
    },
    // Черновик после сбоя: повторить правки по одной → { ok, done } или { ok: false, done, code, msg } (сделанное остаётся)
    restore(ops) {
      let done = 0;
      for (const op of Array.isArray(ops) ? ops : []) {
        sealed = true;
        const r = this.do(op);
        if (!r.ok) return { ok: false, done, code: r.code, msg: r.msg };
        done++;
      }
      sealed = true;
      return { ok: true, done };
    },
  };
}
