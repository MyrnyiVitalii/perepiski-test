// Несохранённые правки одной серии (K1): «Шаг назад», «Вернуть», что отправить при «Сохранить», черновик.
// Шаги – editor/shared/history.js; назад за сохранение – правки текста сцен (sceneDiff), проверенные тем же runOps.
// Без страницы: окно только зовёт и рисует.
import { makeHistory } from './shared/history.js';
import { runOps } from './shared/verify.js';
import { sceneDiff, sceneDiffWhy } from './shared/patch.js';
import { backOps } from './shared/backops.js';

// engine – { parseStory2, decisionIds, detectFormat, sceneKey } движка
export function makeSession({ id, text, engine }) {
  const run = (t, ops) => runOps(engine, t, ops);
  let hist = makeHistory({ text, run });
  let parsedFor = '', parsed = null;

  // Что записать, чтобы на диске стал текст окна: правки вперёд или правки текста сцен; null – не собрать
  function pending() {
    if (!hist.dirty) return [];
    const ops = hist.ops();
    if (ops) return ops;
    const d = backOps(engine, hist.base, hist.text, run);
    if (!d || !d.length) return null;
    const r = run(hist.base, d);
    return r.ok && r.text === hist.text ? d : null;
  }

  // Почему pending() не собрал правки – настоящая причина словами (замечание проверки K1-UI, Q2)
  function pendingWhy() {
    const d = sceneDiff(engine, hist.base, hist.text);
    if (!d) return { code: sceneDiffWhy(engine, hist.base, hist.text) };
    const r = run(hist.base, d);
    if (!r.ok) return { code: 'refused', msg: r.msg };
    return { code: r.text === hist.text ? '' : 'eol' };
  }

  return {
    id,
    pendingWhy,
    get text() { return hist.text; },
    get base() { return hist.base; },
    get dirty() { return hist.dirty; },
    get count() { return hist.size; },
    get canUndo() { return hist.canUndo; },
    get canRedo() { return hist.canRedo; },
    // разбор текста окна (кэш по тексту)
    parsed() {
      if (parsedFor !== hist.text) { parsed = engine.parseStory2(hist.text); parsedFor = hist.text; }
      return parsed;
    },
    pending,
    do: (op) => hist.do(op),
    seal: () => hist.seal(),
    undo: () => hist.undo(),
    redo: () => hist.redo(),
    // записано: text – то, что теперь на диске (шаги остаются); false – это не наш текст
    saved: (t) => hist.saved(t),
    // Файл на диске стал другим (VS Code, Claude): правки окна – поверх нового текста; не подошли – { ok: false, lost }
    rebase(next) {
      const list = pending();
      const fresh = makeHistory({ text: next, run });
      if (!list) { hist = fresh; return { ok: false, lost: true }; }
      const r = list.length ? fresh.restore(list) : { ok: true, done: 0 };
      if (!r.ok) { hist = makeHistory({ text: next, run }); return { ok: false, lost: true, msg: r.msg }; }
      hist = fresh;
      return { ok: true, done: r.done };
    },
    // Черновик после сбоя → { ok, done } или { ok: false, done, msg }
    restore(ops) {
      const r = hist.restore(ops);
      if (!r.ok) hist = makeHistory({ text: hist.base, run });
      return r;
    },
  };
}
