// «Шаг назад» и «Вернуть» (план 3Б, раздел 1): шаг = правка + весь текст после неё.
// Набор слов в одном сообщении – один шаг, пока не позвали seal() (ушли с поля, пауза). «Назад» возвращает прежний текст
// байт в байт: он хранится целиком, обратные правки не считаются. Сохранение шагов не стирает: назад можно уйти и за него,
// как в Miro, – тогда несохранённое – это «назад от записанного» (ops() → null, окно шлёт правки текста сцен: sceneDiff).
// ops() – правки от записанного текста вперёд: их шлют в /api/draft и /api/save.
// Чистый модуль: без страницы и без node:*. run(text, ops) – runOps из verify.js с движком.
import { normWords } from './patch.js';

export const MAX_STEPS = 200; // столько же правок принимает одно сохранение (MAX_OPS в verify.js)
export const MAX_KEEP = 400;  // шагов в памяти окна; старые уходят

// Правки одного и того же текста склеиваются; '' – правка сама по себе
const mergeKey = (op) => (op && (op.op === 'setText' || op.op === 'sceneText') ? op.op + JSON.stringify([op.at.scene, op.at.item, op.at.opt, op.at.msg, op.at.part]) : '');
const wordsOf = (op) => (op.op === 'setText' ? normWords(op.text).join('\n') : op.lines.join('\n'));

export function makeHistory({ text, run }) {
  let origin = text; // текст до первого шага в памяти
  let base = text;   // записанный текст
  let steps = [];    // { op, before, text }
  let pos = 0;       // сколько шагов сейчас применено; дальше – шаги для «вперёд»
  let savedAt = 0;   // после скольких шагов текст = записанному; -1 – записанный остался на стёртой ветке шагов
  let fork = 0, extra = 0; // savedAt = -1: где ветка разошлась и сколько шагов от неё до записанного
  let sealed = true;
  const at = (i) => (i ? steps[i - 1].text : origin);
  const now = () => at(pos);
  const unsaved = () => (now() === base ? 0 : savedAt >= 0 ? Math.abs(pos - savedAt) : extra + Math.abs(pos - fork));
  const ahead = () => savedAt >= 0 && pos >= savedAt;
  const put = (step) => {
    if (savedAt > pos) { extra = savedAt - pos; fork = pos; savedAt = -1; }       // записанный – на стираемой ветке
    else if (savedAt < 0 && pos < fork) { extra += fork - pos; fork = pos; }
    steps = steps.slice(0, pos).concat([step]); pos = steps.length;
    // старые шаги уходят, если до них не нужно возвращаться ради записанного
    const k = steps.length - MAX_KEEP, keep = savedAt >= 0 ? savedAt : fork;
    if (k > 0 && keep > k) { origin = steps[k - 1].text; steps = steps.slice(k); pos -= k; if (savedAt >= 0) savedAt -= k; else fork -= k; }
  };

  return {
    get text() { return now(); },
    get base() { return base; },
    get dirty() { return now() !== base; },
    get canUndo() { return pos > 0; },
    get canRedo() { return pos < steps.length; },
    // сколько правок не записано (шаги назад за сохранение – тоже правки)
    get size() { return unsaved(); },
    // назад за сохранение: правками ops() не описать
    get behind() { return now() !== base && !ahead(); },
    ops: () => (ahead() ? steps.slice(savedAt, pos).map((s) => s.op) : null),
    // следующий набор слов – новый шаг
    seal() { sealed = true; },

    // Сделать правку: ответ run (ok, msg, parsed…) + changed – текст стал другим. Отказ – всё как было
    do(op) {
      const last = pos ? steps[pos - 1] : null, key = mergeKey(op);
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
      if (ahead() && pos - savedAt >= MAX_STEPS) return { ok: false, code: 'full', msg: 'Несохранённых правок уже очень много – сначала нажмите «Сохранить»' };
      put({ op, before, text: r.text });
      sealed = !key;
      return Object.assign(r, { changed: true });
    },
    // → { text, op } – текст после шага и сама правка (окно покажет её место); null – некуда
    undo() { if (!pos) return null; sealed = true; pos--; return { text: now(), op: steps[pos].op }; },
    redo() { if (pos >= steps.length) return null; sealed = true; pos++; return { text: now(), op: steps[pos - 1].op }; },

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
