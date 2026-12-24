// Несохранённые правки одной серии (K1): «Шаг назад», «Вернуть», что отправить при «Сохранить», черновик.
// Шаги – editor/shared/history.js; назад за сохранение – правки текста сцен (sceneDiff), проверенные тем же runOps.
// Без страницы: окно только зовёт и рисует.
import { makeHistory, MAX_STEPS } from './shared/history.js';
import { runOps } from './shared/verify.js';
import { sceneDiff, sceneDiffWhy } from './shared/patch.js';
import { backOps } from './shared/backops.js';
import { flatOps } from './shared/tidy.js';

// engine – { parseStory2, decisionIds, detectFormat, sceneKey } движка; own – правка своей истории (editor/device.js): там
// каждая правка записана сразу, шагам нет предела
export function makeSession({ id, text, engine, own = null }) {
  const run = (t, ops) => (own || runOps.bind(null, engine))(t, flatOps(ops)); // перенос с уборкой (op.more) – один шаг, а правок в нём несколько
  let hist = makeHistory({ text, run, free: !!own });
  let parsedFor = '', parsed = null;

  // Что записать, чтобы на диске стал текст окна: правки вперёд или правки текста сцен; null – не собрать
  function pending() {
    if (!hist.dirty) return [];
    const ops = hist.ops();
    if (ops) return flatOps(ops);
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
    do(op) {
      // вместе с уборкой правок больше, чем шагов: одно сохранение принимает их не больше MAX_STEPS
      const l = hist.ops(), n = l ? flatOps(l).length : 0, add = flatOps([op]).length;
      if (!own && l && (n > l.length || add > 1) && n + add > MAX_STEPS) return { ok: false, code: 'full', msg: 'Несохранённых правок уже очень много – сначала нажмите «Сохранить»' };
      return hist.do(op);
    },
    seal: () => hist.seal(),
    undo: () => hist.undo(),
    redo: () => hist.redo(),
    place: (hand, key) => hist.place(hand, key),
    tag: (hand) => hist.tag(hand),
    drop: () => hist.drop(),
    // правки, которые убрало последнее «Отменить», – для помощника; null – нечего или не собрать
    cut() {
      const c = hist.cut();
      if (!c) return null;
      const ops = c.ops ? flatOps(c.ops) : backOps(engine, hist.base, c.before, run), r = ops && ops.length ? run(hist.base, ops) : null;
      return r && r.ok && r.text === c.before ? ops : null;
    },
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
