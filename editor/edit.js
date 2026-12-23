// Правка текста сцены (E2, 12.1): поле с текстом, быстрая проверка в окне (те же runOps, что у помощника), проверка
// черновика серии в фоне, «Сохранить». Записывает только помощник – он всё проверяет заново.
// Невидимые знаки в поле – метками «⟨RLO⟩»: их видно и можно стереть; записать такой знак нельзя.
import { runOps } from './shared/verify.js';
import { hiddenShow, hiddenBack } from './shared/bidi.js';
import { h, clear } from './dom.js';
import { T } from './texts.js';

const FAST_MS = 200;       // своя проверка – после паузы в наборе
const CHECK_MS = 1500;     // проверка всех путей – после паузы побольше: каждая новая отменяет прошлую
const MAX_CHECK = 1024 * 1024;

// text – текст файла, body – строки сцены без заголовка, key – сцена, api – движок для runOps;
// check(text) → Promise({ E, W, fresh: [тексты новых проблем] }); save(op, flags) → Promise; preview(op) → Promise;
// onStory(story | null) – показать «как в чате» с правкой; onCancel – закрыть поле; onReopen – открыть текст с диска заново
// refuse(story) – вышедшая серия: отказ словами, если правка меняет решения зрителей, или null
export function openEditor({ text, body, key, name, api, check, preview, save, refuse, onStory, onCancel, onReopen }) {
  const start = body.join('\n'), shown = hiddenShow(start);
  let timer = 0, slow = 0, seq = 0, busy = false, last = null, dead = false;
  let old = false;           // файл на диске уже другой: сохранить нельзя, текст в поле остаётся

  const field = h('textarea', { className: 'edit-field', 'aria-label': T.editField(name), 'data-act': 'field' });
  field.spellcheck = false;
  field.value = shown;
  const note = h('p', { className: 'edit-note', role: 'status' });
  const draft = h('p', { className: 'edit-check', role: 'status' });
  const ask = h('div', { className: 'edit-ask' });
  const bSave = h('button', { className: 'tb main', type: 'button', 'data-act': 'save', onClick: () => submit(), text: T.save });
  const bCancel = h('button', { className: 'tb', type: 'button', 'data-act': 'cancel', onClick: () => onCancel(), text: T.cancel });
  const btns = h('div', { className: 'edit-btns' }, bSave, bCancel);
  // подсказки, вопрос и кнопки – всегда на виду, под полем
  const el = h('div', { className: 'edit' }, field, h('div', { className: 'edit-foot' }, note, draft, ask, btns));
  const unask = () => { clear(ask); btns.hidden = false; };

  const value = () => hiddenBack(field.value);
  const dirty = () => value() !== start;
  const op = () => ({ op: 'sceneText', at: { scene: key }, expect: start, lines: value().split('\n') });
  const say = (t, cls) => { clear(note).append(h('span', { text: t || '' })); note.className = 'edit-note' + (cls ? ' ' + cls : ''); };
  // высота – по тексту; пока поле «сжато» для замера, панель прокручивается сама – возвращаем её на место
  const grow = () => {
    const box = el.closest('.panel'), y = box ? box.scrollTop : 0;
    field.style.height = 'auto';
    field.style.height = field.scrollHeight + 4 + 'px';
    if (box) box.scrollTop = y;
  };

  // Быстрая проверка: отказ – сразу словами, кнопка выключена
  function look() {
    if (old) return;
    unask();
    last = null;
    if (!dirty()) { say(''); draft.textContent = ''; bSave.disabled = true; onStory(null); return; }
    try { last = runOps(api, text, [op()]); } catch { last = { ok: false, code: 'crash', msg: T.editCrash }; }
    bSave.disabled = busy || !last.ok || last.text === text;
    if (!last.ok) { say(['g1', 'g2', 'model', 'scenes'].includes(last.code) ? T.editRefused : last.msg, 'warn'); draft.textContent = ''; return; }
    // вышедшая серия: кнопки, их порядок и куда они ведут не меняются – говорим сразу, «Сохранить» выключена
    const no = refuse ? refuse(last.parsed.story) : null;
    if (no) { say(no, 'warn'); draft.textContent = ''; bSave.disabled = true; last = Object.assign({}, last, { ok: false }); return; }
    const bad = last.errors.added, count = T.editCount(last.changedNew.length, last.map.filter((j) => j === null).length);
    say(count + ' ' + (bad.length ? T.editNewErrors(bad.slice(0, 3).map((x) => (x.line ? T.lineN(x.line) + ': ' : '') + x.msg).join('; ')) : T.editOk), bad.length ? 'warn' : '');
    onStory(last.parsed.story);
  }

  // Проверка черновика помощником (все пути серии): только последний набранный текст
  function later() {
    clearTimeout(slow);
    const me = ++seq;
    if (old || !last || !last.ok || last.text === text) return;
    if (last.text.length > MAX_CHECK) { draft.textContent = T.draftBig; return; }
    const t = last.text;
    slow = setTimeout(() => {
      draft.textContent = T.draftChecking;
      check(t).then((r) => {
        if (me !== seq || dead) return;
        clear(draft).append(h('span', { text: T.draftChecked(r.E, r.W) }), ...r.fresh.slice(0, 3).map((x) => h('span', { className: 'fresh', text: T.draftNew(x) })));
      }, (e) => { if (me === seq && !dead) draft.textContent = e.status === 409 ? '' : T.draftFail(e.message); });
    }, CHECK_MS);
  }

  function changed() {
    // вставили невидимый знак – сразу метка на его месте, курсор за ней
    const v = field.value, m = hiddenShow(v);
    if (m !== v) { const at = hiddenShow(v.slice(0, field.selectionStart)).length; field.value = m; field.setSelectionRange(at, at); }
    grow();
    if (old) return; // править можно, сохранить – уже нет
    unask(); // вопрос был про прежний текст
    clearTimeout(timer); clearTimeout(slow); seq++;
    bSave.disabled = true; // пока не проверили то, что набрано
    timer = setTimeout(() => { if (!dead) { look(); later(); } }, FAST_MS);
  }
  field.addEventListener('input', changed);

  const setBusy = (on) => { busy = on; field.readOnly = on; bSave.disabled = on || old || !last || !last.ok; bCancel.disabled = on; };

  // «Сохранить»: помощник говорит, что изменится; новые ошибки – только с подтверждения (кнопки вышедшей серии – отказ)
  async function submit() {
    if (busy || old || dead) return;
    look();
    if (!last || !last.ok) return;
    const o = op();
    setBusy(true);
    say(T.saving);
    try {
      const p = await preview(o);
      if (dead) return;
      if (old) { setBusy(false); return; } // пока спрашивали, файл изменился
      if (p.newErrors.length || p.emptied || (p.comments && p.comments.length)) { setBusy(false); say(''); confirm(o, p); return; }
      await save(o, {});
    } catch (e) { fail(e); }
  }

  function confirm(o, p) {
    btns.hidden = true;
    clear(ask).append(...[
      p.emptied ? h('p', { className: 'ask-t', text: T.askEmpty }) : null,
      // стёрли строки «// …» – заметки для Claude (проверка безопасности K1-UI, U2)
      p.comments && p.comments.length ? h('div', null, h('p', { className: 'ask-t', text: T.askComments }), h('ul', null, p.comments.slice(0, 6).map((x) => h('li', { text: x.trim().replace(/^\/\/\s*/, '') }))), p.lostComments > 6 ? h('p', { className: 'ask-t', text: T.askMore(p.lostComments - 6) }) : null) : null,
      p.newErrors.length ? h('div', null, h('p', { className: 'ask-t', text: T.askErrors }), h('ul', null, p.newErrors.slice(0, 6).map((x) => h('li', { text: (x.line ? T.lineN(x.line) + ': ' : '') + x.msg })))) : null,
      h('div', { className: 'edit-btns' },
        h('button', { className: 'tb', type: 'button', 'data-act': 'ask-no', text: T.askNo, onClick: () => { unask(); field.focus({ preventScroll: true }); } }),
        h('button', { className: 'tb danger', type: 'button', 'data-act': 'ask-yes', text: T.askYes, onClick: async () => {
          unask(); setBusy(true); say(T.saving);
          try { await save(o, { acceptNewErrors: p.newErrors.length > 0, acceptEmpty: !!p.emptied, acceptComments: !!(p.comments && p.comments.length) }); } catch (e) { fail(e); }
        } }))].filter(Boolean));
    ask.querySelector('[data-act="ask-no"]').focus({ preventScroll: true }); // вопрос и так на виду, поле не прыгает
  }

  // отказ помощника: текст остаётся в поле
  function fail(e) {
    if (dead) return;
    setBusy(false);
    if (e.status === 409 && e.body && e.body.code === 'changed') stale(e.message); else say(e.message, 'warn');
  }

  // Файл изменили в другом месте: «Сохранить» выключена, проверки остановлены, набранное – в поле, пока его не закроют
  function stale(msg) {
    if (dead || old) return;
    old = true;
    clearTimeout(timer); clearTimeout(slow); seq++;
    draft.textContent = '';
    bSave.disabled = true;
    say(`${msg}. ${T.staleKeep}`, 'warn');
    staleBox(false);
  }
  function staleBox(asking) {
    btns.hidden = false;
    const b = (act, text, fn, cls) => h('button', { className: 'tb' + (cls || ''), type: 'button', 'data-act': act, text, onClick: fn });
    clear(ask).append(...[
      asking ? h('p', { className: 'ask-t', text: T.reopenAsk }) : null,
      h('div', { className: 'edit-btns' },
        b('copy', T.copyMine, copy),
        asking ? b('reopen-no', T.reopenNo, () => { staleBox(false); field.focus({ preventScroll: true }); }) : null,
        asking ? b('reopen-yes', T.reopenYes, () => onReopen(), ' danger') : b('reopen', T.reopen, () => { if (dirty()) staleBox(true); else onReopen(); }))].filter(Boolean));
    if (asking) ask.querySelector('[data-act="reopen-no"]').focus({ preventScroll: true });
  }
  async function copy() {
    let ok = true;
    try { await navigator.clipboard.writeText(field.value); } catch { ok = false; }
    if (dead) return;
    if (!ok) { field.focus({ preventScroll: true }); field.select(); }
    draft.textContent = ok ? T.copied : T.copyFail;
  }

  bSave.disabled = true;
  return {
    el, dirty,
    ready() { grow(); field.focus({ preventScroll: true }); field.setSelectionRange(0, 0); el.scrollIntoView({ block: 'start' }); },
    stale: () => stale(T.changedDraft),
    close() { dead = true; seq++; clearTimeout(timer); clearTimeout(slow); },
  };
}
