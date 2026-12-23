// Карточка новой строки или «Заменить на другое» (K4, макеты 02B и 07A): поля вида из editor/shared/addkinds.js –
// выбор героя, файла серии, звука (с ▶), эффекта; слова; «Спрятать под нажатие». «Как было» и «Готово»,
// Enter – готово (в словах Shift + Enter – новая строка), Esc – как было. Всё – через textContent.
import { h, clear } from './dom.js';
import { T } from './texts.js';

const PIC = /\.(jpe?g|png|webp)$/i;

// o: { title, fields(values) → поля formOf, values, done(values) → { ok, msg }, cancel(), play(kind, value, btn),
//      extra: { label, act, run() } | null – кнопка слева внизу (K8: свой файл) }
// → { el, done() → true/false, focus() }
export function formCard(o) {
  const card = h('div', { className: 'pg-card pg-form', 'data-act': 'pg-form' });
  const err = h('span', { className: 'pg-err', role: 'status' });
  let values = Object.assign({}, o.values || {}), inputs = new Map();

  function draw() {
    clear(card);
    inputs = new Map();
    const fields = o.fields(values);
    card.append(h('div', { className: 'pg-card-top' }, h('span', { className: 'pg-card-t pg-form-t', text: o.title })));
    for (const f of fields) {
      if (f.hidden) { values[f.name] = f.value; continue; }
      if (f.only === 'picture' && !PIC.test(String(values.file || ''))) { values[f.name] = false; continue; }
      card.append(fieldEl(f));
    }
    // K8: «Свой файл с компьютера» – слева внизу
    const extra = o.extra ? h('button', { className: 'pg-own', type: 'button', 'data-act': o.extra.act, text: '↑ ' + o.extra.label, onClick: () => o.extra.run() }) : null;
    card.append(h('div', { className: 'pg-card-foot' }, extra || h('span', { className: 'pg-was', text: '' }), err,
      h('button', { className: 'tb', type: 'button', 'data-act': 'pg-cancel', text: T.pgUndoField, onClick: () => o.cancel() }),
      h('button', { className: 'tb main', type: 'button', 'data-act': 'pg-done', text: T.pgDone, onClick: () => done() })));
  }

  function fieldEl(f) {
    values[f.name] = f.value;
    // одно поле с тем же названием, что у карточки, – без подписи
    const label = f.label === o.title ? null : h('span', { className: 'pg-f-l', text: f.label });
    let input;
    if (f.type === 'pick') {
      input = h('select', { className: 'pg-f-in', 'data-field': f.name, 'aria-label': f.label });
      const opt = (v, t) => { const el = h('option', { text: t }); el.value = v; return el; };
      if (!f.options.length) input.append(opt('', f.empty || T.pgFormEmpty));
      else if (!f.options.some((x) => x[0] === f.value)) input.append(opt('', T.pgFormPick));
      for (const [v, t] of f.options) input.append(opt(v, t));
      input.value = f.options.some((x) => x[0] === f.value) ? f.value : '';
      values[f.name] = input.value;
      input.addEventListener('change', () => {
        values[f.name] = input.value; err.textContent = '';
        if (f.reform || f.name === 'file') { const at = f.name; draw(); const el = inputs.get(at); if (el) el.focus(); }
      });
    } else if (f.type === 'toggle') {
      input = h('input', { className: 'pg-f-tg', type: 'checkbox', 'data-field': f.name, 'aria-label': f.label });
      input.checked = !!f.value;
      input.addEventListener('change', () => { values[f.name] = input.checked; });
      inputs.set(f.name, input);
      return h('label', { className: 'pg-f pg-f-row' }, input, label);
    } else if (f.type === 'text') {
      input = h('textarea', { className: 'pg-field', 'data-field': f.name, 'aria-label': f.label });
      input.placeholder = f.label;
      input.rows = 1;
      input.value = f.value || '';
      const grow = () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 2 + 'px'; };
      input.addEventListener('input', () => { values[f.name] = input.value; err.textContent = ''; grow(); });
      requestAnimationFrame(grow);
      inputs.set(f.name, input);
      return input;
    } else {
      input = h('input', { className: 'pg-f-in', type: 'text', 'data-field': f.name, 'aria-label': f.label });
      input.placeholder = f.hint || '';
      input.value = f.value === undefined || f.value === null ? '' : String(f.value);
      if (f.type === 'number' && typeof f.value === 'number' && f.value > 0) input.value = '+' + f.value;
      input.addEventListener('input', () => { values[f.name] = input.value; err.textContent = ''; });
    }
    inputs.set(f.name, input);
    const row = h('label', { className: 'pg-f' }, label, input);
    if (f.play) {
      const b = h('button', { className: 'pg-play', type: 'button', 'data-act': 'pg-form-play', title: T.pgListen, 'aria-label': T.pgListen, text: '▶' });
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (values[f.name]) o.play(f.play, values[f.name], b); });
      return h('div', { className: 'pg-f pg-f-play' }, row, b);
    }
    return row;
  }

  function done() {
    for (const [k, el] of inputs) values[k] = el.type === 'checkbox' ? el.checked : el.value;
    const r = o.done(Object.assign({}, values));
    if (r && r.ok) return true;
    err.textContent = (r && r.msg) || T.pgRefused;
    return false;
  }

  card.addEventListener('keydown', (e) => {
    const t = e.target;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); o.cancel(); }
    else if (e.key === 'Enter' && !e.isComposing && t && (t.tagName === 'INPUT' || (t.tagName === 'TEXTAREA' && !e.shiftKey))) { e.preventDefault(); done(); }
  });
  // щелчки внутри карточки не открывают правку строки и не тянут её
  card.addEventListener('click', (e) => e.stopPropagation());
  card.addEventListener('pointerdown', (e) => e.stopPropagation());
  draw();
  return {
    el: card,
    done,
    focus() { const el = [...inputs.values()].find((x) => x.tagName === 'TEXTAREA') || [...inputs.values()][0]; if (el) el.focus(); },
  };
}
