// Меню «…» и правой кнопки (K4, первая часть; правила экранов 3–4, макет 07A): группы с линиями между ними,
// справа – клавиша или «›» (подменю). Стрелки, Enter, Esc; после меню фокус возвращается на строку.
// Подменю и вопрос «Время» открываются в том же окошке, «‹ Назад» – обратно. Всё – через textContent.
import { w as our } from './shared/words.js';
import { h, clear } from './dom.js';

let current = null;
export function closeMenu() { if (current) current.close(); }

// groups – из rowActions(); run(a, extra) делает действие; at – { x, y } (правая кнопка) или null – под anchor
export function openMenu(anchor, groups, run, at) {
  closeMenu();
  const box = h('div', { className: 'mn', role: 'menu', 'data-act': 'menu' });
  document.body.append(box);
  let done = false;
  const close = (back = true) => {
    if (done) return;
    done = true;
    box.remove();
    document.removeEventListener('mousedown', outside, true);
    window.removeEventListener('resize', onResize);
    if (current && current.box === box) current = null;
    if (back && anchor && anchor.isConnected) anchor.focus({ preventScroll: true });
  };
  const outside = (e) => { if (!box.contains(e.target)) close(false); };
  const onResize = () => close(false);
  document.addEventListener('mousedown', outside, true);
  window.addEventListener('resize', onResize);
  current = { box, close };

  const items = () => [...box.querySelectorAll('[role="menuitem"]')];
  const focusAt = (i) => { const l = items(); if (l.length) l[(i + l.length) % l.length].focus(); };
  const row = (a, onPick, sub) => {
    const b = h('button', { className: 'mn-i' + (a.danger ? ' danger' : ''), type: 'button', role: 'menuitem', 'data-act': 'mn-' + a.act },
      h('span', { className: 'mn-l', text: a.label }),
      h('span', { className: 'mn-k', text: sub ? '›' : a.key || '' }));
    b.addEventListener('click', (e) => { e.stopPropagation(); onPick(); });
    return b;
  };

  function main() {
    clear(box);
    groups.forEach((g, gi) => {
      if (gi) box.append(h('div', { className: 'mn-sep', role: 'separator' }));
      for (const a of g) {
        if (a.list) box.append(row(a, () => list(a), true));
        else if (a.ask) box.append(row(a, () => ask(a), true));
        else box.append(row(a, () => { close(); run(a); }));
      }
    });
    place();
    focusAt(0);
  }
  function list(a) {
    clear(box);
    box.append(row({ act: 'back', label: '‹ ' + a.label }, main));
    box.append(h('div', { className: 'mn-sep', role: 'separator' }));
    for (const b of a.list) box.append(row(b, () => { close(); run(b); }));
    place();
    focusAt(1);
  }
  function ask(a) {
    clear(box);
    box.append(row({ act: 'back', label: '‹ ' + a.label }, main));
    const field = h('input', { className: 'mn-field', type: 'text', 'aria-label': a.ask.label });
    field.value = a.ask.value || '';
    field.placeholder = '00:13';
    const err = h('span', { className: 'mn-err', role: 'status' });
    const ok = () => {
      const op = a.ask.make(field.value);
      if (op && op.error) { err.textContent = our(op.error); field.focus(); return; }
      const r = run({ act: a.act, op });
      if (r && r.ok === false) { err.textContent = r.msg || ''; field.focus(); return; }
      close();
    };
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ok(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); main(); }
    });
    field.addEventListener('input', () => { err.textContent = ''; });
    box.append(h('label', { className: 'mn-ask' }, h('span', { className: 'mn-l', text: a.ask.label }), field), err,
      h('div', { className: 'mn-foot' }, h('button', { className: 'tb main', type: 'button', 'data-act': 'mn-ok', text: 'Готово', onClick: (e) => { e.stopPropagation(); ok(); } })));
    place();
    field.focus();
    field.select();
  }
  // у правой кнопки – у мыши, у «…» – под кнопкой; не выходит за окно
  function place() {
    const r = anchor.getBoundingClientRect();
    let x = at ? at.x : r.right - 4, y = at ? at.y : r.bottom + 4;
    box.style.left = '0px'; box.style.top = '0px';
    const w = box.offsetWidth, hh = box.offsetHeight;
    if (!at) x -= w;
    x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    if (y + hh > window.innerHeight - 8) y = Math.max(8, (at ? at.y : r.top - 4) - hh);
    box.style.left = x + 'px'; box.style.top = y + 'px';
  }
  box.addEventListener('keydown', (e) => {
    const l = items(), i = l.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); focusAt(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusAt(i < 0 ? -1 : i - 1); }
    else if (e.key === 'ArrowRight' && i >= 0 && l[i].querySelector('.mn-k').textContent === '›') { e.preventDefault(); l[i].click(); }
    else if (e.key === 'ArrowLeft' && box.querySelector('[data-act="mn-back"]')) { e.preventDefault(); main(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') { e.preventDefault(); focusAt(i + (e.shiftKey ? -1 : 1)); }
  });
  main();
  return current;
}

// Меню «+» (K4, макет 02B): заголовок и пункты в две колонки по группам; подпись и пояснение у каждого.
// entries – [{ id, group, label, sub }]; pick(entry); onClose() – меню закрылось (с выбором или без).
// Стрелки, Enter, Esc; после меню без выбора фокус – на «+».
export function openGrid(anchor, title, entries, pick, onClose) {
  closeMenu();
  const box = h('div', { className: 'mn mn-grid', role: 'menu', 'data-act': 'add-menu', 'aria-label': title });
  document.body.append(box);
  let done = false;
  const close = (back = true) => {
    if (done) return;
    done = true;
    box.remove();
    document.removeEventListener('mousedown', outside, true);
    window.removeEventListener('resize', onResize);
    if (current && current.box === box) current = null;
    if (onClose) onClose();
    if (back && anchor && anchor.isConnected) anchor.focus({ preventScroll: true });
  };
  const outside = (e) => { if (!box.contains(e.target) && e.target !== anchor) close(false); };
  const onResize = () => close(false);
  document.addEventListener('mousedown', outside, true);
  window.addEventListener('resize', onResize);
  current = { box, close };
  box.append(h('div', { className: 'mn-title', text: title }));
  let group = null, list = null;
  for (const e of entries) {
    if (!list || e.group !== group) {
      group = e.group;
      if (group) box.append(h('div', { className: 'mn-group', text: group }));
      list = h('div', { className: 'mn-cols' });
      box.append(list);
    }
    const b = h('button', { className: 'mn-i mn-cell' + (e.off ? ' off' : ''), type: 'button', role: 'menuitem', 'data-act': 'add-' + e.id },
      h('span', { className: 'mn-l', text: e.label }), h('span', { className: 'mn-sub', text: e.sub }));
    // off – виден, но не выбирается; в sub – почему
    if (e.off) { b.setAttribute('aria-disabled', 'true'); b.addEventListener('click', (ev) => ev.stopPropagation()); }
    else b.addEventListener('click', (ev) => { ev.stopPropagation(); close(false); pick(e); });
    list.append(b);
  }
  const items = () => [...box.querySelectorAll('[role="menuitem"]')];
  const focusAt = (i) => { const l = items(); if (l.length) l[(i + l.length) % l.length].focus(); };
  box.addEventListener('keydown', (e) => {
    const l = items(), i = l.indexOf(document.activeElement);
    if (e.key === 'Enter' && l[i] && l[i].classList.contains('off')) { e.preventDefault(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); focusAt(i + 2); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusAt(i < 0 ? -1 : i - 2); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); focusAt(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); focusAt(i - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') { e.preventDefault(); focusAt(i + (e.shiftKey ? -1 : 1)); }
  });
  // справа от «+», не выходит за окно
  const r = anchor.getBoundingClientRect();
  box.style.left = '0px'; box.style.top = '0px';
  const w = box.offsetWidth, hh = box.offsetHeight;
  let x = Math.max(8, Math.min(r.right + 8, window.innerWidth - w - 8)), y = r.top - 12;
  if (y + hh > window.innerHeight - 8) y = Math.max(8, window.innerHeight - hh - 8);
  box.style.left = x + 'px'; box.style.top = y + 'px';
  focusAt(0);
  return current;
}
