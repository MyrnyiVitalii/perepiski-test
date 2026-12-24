// Страница сцены «как в чате» (K1, макет 02A, правила экранов 1–5): сообщения, звуки и эффекты простыми словами,
// без скобок и команд. Щелчок по сообщению, надписи кнопки или словам Иры – правка на месте («Как было», «Готово»,
// «Было: …»; Enter – готово, Shift + Enter – новая строка, Esc – как было). Саму правку делает окно (onOp).
// K4, вторая часть: «+» между строками и в конце сцены (макет 02B), «Заменить на другое», перетаскивание строки
// мышкой внутри сцены (линия места, Esc – отмена), ▶ у звуков и голосовых, видео играет, название сцены справа.
// Всё – через textContent; картинки, видео и звуки – адреса blob: от окна (media, sound).
import { h, clear } from './dom.js';
import { T } from './texts.js';
import { colorOf, nameColor, lockEl } from './scene.js';
import { openMenu, closeMenu, openGrid } from './menu.js';
import { formCard } from './form.js';
import { soundFrom } from './pop.js';
import { rowActions, findAct, addOp, rowOps, placeOk, wrapLike, lastWriter } from './shared/rowacts.js';
import { addKinds, addById, formOf, nodeFrom, valuesOf } from './shared/addkinds.js';
import { condFields, condValues, condOf } from './optcard.js';
import { fallThrough } from './shared/condwords.js';
import { titleOf, chapterFull, refNamed, freeTitle } from './shared/chapterwords.js';
import { OT } from './opt-texts.js';
import { MT } from './media-texts.js';

const ICON = { sound: '▶', fx: '∿', dots: '…', pic: '▣', call: '☏', chat: '•', measure: '↕', memo: '✎' };
// многострочные слова – только у сообщений и слов автора (остальное движок примет одной строкой)
const MULTI = new Set(['msg', 'author']);
// скопированная строка (узел) – живёт, пока открыто окно; вставляется и в другую сцену
let clip = null;
// что сейчас играет (▶): { audio, btn }
let player = null;
function stopPlayer() {
  if (!player) return;
  player.audio.pause();
  player.btn.classList.remove('on');
  player.btn.textContent = '▶';
  player = null;
}

// p: { story, key, rows, info, edit: { on, locked: '' | 'yes' | 'unknown', open: '' | 'yes' | 'unknown', onUnlock } | null,
//      media(name) → Promise<url | null>, mark – пункт, который подсветить, onOp(op, mark) → { ok, msg }, onBack, onRead, onText,
//      L – sceneItems() сцены (для меню «…»), onNote(text, warn),
//      itemsOf(имя сцены) → sceneItems() другой сцены, assets() → Promise<{ pictures, videos, audio, sounds }>,
//      sound(имя) → Promise<url | null>, rename: { why } – почему название не меняется ('' – можно),
//      onChoice(item, opt) – открыть карточку варианта (K5), lineOf(n) – строка файла n (для условия у перехода),
//      onSelect(item, opt) – выбрали строку (щелчок, клавиши); onTyping(op | null) – набирают слова: правка, какой она будет, если
//      нажать «Готово»; null – поле закрыли без правки,
//      inline – R13: те же строки поверх карточки дерева (без шапки страницы и названия справа), onOpen – открыть страницей,
//      away – R13 г: строку тянут за пределы строк – на другую карточку схемы: { at(x, y) → место | null, hint(место | null),
//      drop(i, место) } }
// → { editing() – открыто поле, finish() – закрыть поле «Готово» (false – правка не прошла), close(), openRow(i) – строка i: поле или выделить,
//     mark(i, opt) – выделить строку i (и кнопку в ней) и показать её; false – такой нет }
export function drawPage(host, p) {
  const { story, key, rows, info } = p;
  let open = null; // { el, row, done(), cancel() }
  let dead = false;
  clear(host);

  const can = !!(p.edit && p.edit.on && !p.edit.locked);
  const head = p.inline ? h('div', { className: 'pg-head pg-in-head' },
    h('span', { className: 'pg-in-name', text: chapterFull(story, key) }),
    h('span', { className: 'pg-gap' }),
    p.onOpen ? h('button', { className: 'pg-in-btn', type: 'button', 'data-act': 'pg-open', onClick: () => p.onOpen(), text: T.pgInOpen }) : null,
    h('button', { className: 'pg-in-btn pg-in-x', type: 'button', 'data-act': 'pg-close', title: T.pgInClose, 'aria-label': T.pgInClose, onClick: () => p.onBack(), text: '×' })) : h('div', { className: 'pg-head' },
    h('button', { className: 'pg-back', type: 'button', 'data-act': 'pg-back', onClick: () => p.onBack(), text: T.pgBack }),
    h('h2', { className: 'pg-name', 'data-key': key, text: chapterFull(story, key) }),
    h('span', { className: 'pg-count', text: T.pgCount(info.total) }),
    h('span', { className: 'pg-gap' }),
    p.onText ? h('button', { className: 'pg-text', type: 'button', 'data-act': 'pg-text', onClick: () => p.onText(), text: T.pgAsText }) : null,
    p.onRead ? h('button', { className: 'pg-read', type: 'button', 'data-act': 'pg-read', onClick: () => p.onRead(), text: T.pgRead }) : null);
  host.append(head);
  let lockBox = null;
  if (p.edit && p.edit.locked) host.append(lockBox = h('div', { className: 'pg-lock' }, lockEl({ state: p.edit.locked, onUnlock: p.edit.onUnlock })));
  else if (p.edit && p.edit.open) host.append(h('p', { className: 'pg-note', text: T.unlocked[p.edit.open] }));
  else if (!p.edit || !p.edit.on) host.append(h('p', { className: 'pg-note', text: p.edit && p.edit.why ? p.edit.why : T.pgViewOnly }));

  const chat = h('div', { className: 'pg-chat', role: 'list', 'aria-label': T.pgChat(chapterFull(story, key)) });
  // название сцены справа: меняется одной правкой вместе со всеми переходами на неё
  const ren = { name: titleOf(story, key), can: can && !!p.rename && !p.rename.why && !!p.L, why: p.rename ? p.rename.why : '',
    submit: (name) => {
      if (open && !finish()) return { ok: true };
      return p.onOp({ op: 'renameScene', at: { scene: story.scenes[key].name }, expect: p.L.head.expect, name: name.trim() || freeTitle(story, key) }, null);
    } };
  if (p.inline) host.append(chat);
  else host.append(h('div', { className: 'pg-body' }, chat, infoEl(info, p.media, ren)));

  // Нажали на то, что нельзя менять, пока серия закрыта замком: показать замок
  const blocked = () => { if (lockBox) { lockBox.classList.add('pg-flash'); const b = lockBox.querySelector('button'); if (b) b.focus(); } };

  // ---- поле правки на месте ----
  // target: { row, op: { at }, words, title, multi, who } ; el – что заменить полем
  function edit(el, target) {
    if (dead) return;
    if (!can) { blocked(); return; }
    if (open && !finish()) return;
    const was = target.words, fresh = !!target.make;
    const field = h('textarea', { className: 'pg-field', 'aria-label': target.title, 'data-act': 'pg-field' });
    field.value = was;
    field.rows = 1;
    const err = h('span', { className: 'pg-err', role: 'status' });
    // «Удалить» и «…» в карточке правки (макет 07A): то же, что в меню строки
    const i0 = target.row.item, del = !fresh && Number.isInteger(i0) ? findAct(groupsOf(i0), 'delete') : null;
    const rowOf = () => chat.querySelector(`.pg-row[data-item="${i0}"]`);
    const card = h('div', { className: 'pg-card', 'data-item': String(target.row.item) },
      h('div', { className: 'pg-card-top' },
        target.who ? h('span', { className: 'pg-who-chip' }, avatar(story, target.who), h('span', { text: target.who })) : h('span', { className: 'pg-card-t', text: target.title }),
        h('span', { className: 'pg-card-fill' }),
        del ? h('button', { className: 'pg-card-btn', type: 'button', 'data-act': 'pg-card-del', title: T.pgDeleteTip, 'aria-label': T.pgDeleteTip, text: T.pgDelete,
          onClick: () => { close(); const w = rowOf(); if (w) act(w, i0, del); } }) : null,
        !fresh && Number.isInteger(i0) && groupsOf(i0).length ? h('button', { className: 'pg-dots pg-card-dots', type: 'button', 'data-act': 'pg-card-menu', title: T.pgMenuTip, 'aria-label': T.pgMenuTip, text: '•••',
          onClick: () => { close(); const w = rowOf(); if (w) menuAt(w, i0, w.querySelector('.pg-dots') || w, null); } }) : null),
      field,
      h('div', { className: 'pg-card-foot' },
        h('span', { className: 'pg-was', text: fresh ? T.pgNewMsg : T.pgWas(was) }), err,
        h('button', { className: 'tb', type: 'button', 'data-act': 'pg-cancel', text: T.pgUndoField, onClick: () => cancel() }),
        h('button', { className: 'tb main', type: 'button', 'data-act': 'pg-done', text: T.pgDone, onClick: () => { if (finish()) focusRow(target.row.item); } })));
    const grow = () => { field.style.height = 'auto'; field.style.height = field.scrollHeight + 2 + 'px'; };
    field.addEventListener('input', () => {
      err.textContent = ''; grow();
      if (!p.onTyping) return;
      const text = field.value.replace(/\r\n?/g, '\n');
      p.onTyping(text === was ? null : opOf(text), target.row.item);
    });
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (finish()) focusRow(target.row.item); }
      else if (e.key === 'Enter' && e.shiftKey && !target.multi) e.preventDefault();
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
    });
    const opOf = (text) => (fresh ? target.make(text) : Object.assign({ op: 'setText', expect: was, text }, target.op));
    el.replaceWith(card);
    open = {
      card, target, el,
      // «Готово»: правка в окне; не прошла – поле остаётся с причиной
      done() {
        const text = field.value.replace(/\r\n?/g, '\n');
        if (text === was) { close(); return true; }
        const r = fresh ? p.onOp(opOf(text), target.row.item) : p.onOp(opOf(text));
        if (r && r.ok) { open = null; return true; } // окно уже перерисовало сцену
        err.textContent = (r && r.msg) || T.pgRefused;
        field.focus();
        return false;
      },
    };
    const close = () => { if (!open) return; card.replaceWith(el); if (fresh) el.remove(); open = null; if (p.onTyping) p.onTyping(null); };
    open.close = close;
    function cancel() { close(); focusRow(fresh ? target.row.item - 1 : target.row.item); }
    grow();
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }
  function finish() { return open ? open.done() : true; }
  function focusRow(i) { const r = chat.querySelector(`.pg-row[data-item="${i}"]`); if (r) r.focus({ preventScroll: true }); }

  // ---- меню «…» и правая кнопка (K4, первая часть; макет 07A) ----
  const groupsOf = (i) => {
    const g = can && p.L ? rowActions(story, key, p.L, i, clip, p.itemsOf) : [];
    const c = condActs(i);
    return c.length ? g.concat([c]) : g;
  };
  // K5: условие «если» у сообщения или перехода – словами из списков. Вышедшая серия – не меняется
  function condActs(i) {
    if (!can || !p.L || (p.edit && p.edit.open)) return [];
    const node = story.scenes[key].items[i], it = p.L.items[i];
    if (!node || !it) return [];
    const inner = node.t === 'cond' ? node.node : node;
    const jump = node.t === 'jump';
    if (!jump && (!it.can.set || !inner || ['choice', 'jump', 'end'].includes(inner.t))) return [];
    if (jump && !p.lineOf) return [];
    const cond = node.t === 'cond' ? node.cond : jump ? node.cond || null : null;
    const out = [{ act: 'cond', label: OT.cond, cond: { i, cond, jump } }];
    if (cond) out.push({ act: 'cond-off', label: OT.condOff, op: condOp(i, null, jump) });
    return out;
  }
  function condOp(i, cond, jump) {
    const node = story.scenes[key].items[i];
    return { op: 'option', act: 'cond', at: { scene: story.scenes[key].name, item: i }, expect: jump ? p.lineOf(node.line) : p.L.items[i].expect, cond };
  }
  function act(wrap, i, a) {
    if (a.edit) { const el = wrap.querySelector('.pg-ed'); if (el) el.click(); return null; }
    if (a.clip) { clip = a.clip; if (p.onNote) p.onNote(T.pgCopied); return null; }
    if (a.add) { addMsg(a.add.after, a.add.who); return null; }
    if (a.replace) { openForm(a.replace, { i }); return null; }
    if (a.cond) { openCond(a.cond); return null; }
    if (!a.op) return null;
    const away = a.op.op === 'moveItem' && a.op.to.scene !== a.op.at.scene; // в другую сцену – здесь подсвечивать нечего
    const mark = away ? null : a.op.op === 'insertItem' ? a.op.at.after + 1 : a.op.op === 'moveItem' ? (a.op.to.after < i ? a.op.to.after + 1 : a.op.to.after) : i;
    const r = p.onOp(a.op, mark);
    if (r && !r.ok && p.onNote && !a.ask) p.onNote(r.msg || T.pgRefused, true);
    if (r && r.ok && away && p.onNote) p.onNote(T.pgMovedTo(refNamed(story, a.op.to.scene)));
    return r;
  }

  // ---- «+» между строками и в конце сцены (K4, макет 02B) ----
  const slots = can && !!p.L;
  function slotEl(after) {
    const sl = h('div', { className: 'pg-slot', 'data-after': String(after) });
    if (!placeOk(p.L, after)) { sl.classList.add('off'); return sl; }
    const b = h('button', { className: 'pg-plus', type: 'button', 'data-act': 'pg-plus', title: T.pgPlusTip, 'aria-label': T.pgPlusTip, text: '+' });
    b.addEventListener('click', (e) => { e.stopPropagation(); addMenu(b, after); });
    sl.append(b);
    return sl;
  }
  const short = (t) => { const x = String(t || '').replace(/\s+/g, ' ').trim(); return x.length > 32 ? x.slice(0, 31) + '…' : x; };
  const rowWords = (r) => short(r.view === 'msg' ? (r.text || r.mediaWords) : r.view === 'choice' ? '' : r.text || r.label || '');
  function addMenu(btn, after) {
    if (dead) return;
    if (!can) { blocked(); return; }
    if (open && !finish()) return;
    // список файлов серии ещё едет – меню откроется, когда придёт (без записей голоса «Голосовое» выключено)
    if (!assets && assetsWait) { assetsWait.then(() => { if (!dead && btn.isConnected) addMenu(btn, after); }); return; }
    const sl = btn.parentNode, prev = after >= 0 && rows[after] ? rowWords(rows[after]) : '';
    sl.classList.add('on');
    const noVoice = !!assets && !(assets.audio || []).length;
    const kinds = addKinds(story).map((e) => (e.id === 'audio' && noVoice ? Object.assign({}, e, { off: true, sub: T.pgNoVoice }) : e));
    // K8: «Свой файл» – в конце первой группы: экран «Звуки и картинки» с этим местом
    if (p.onOwn) kinds.splice(kinds.filter((e) => !e.group).length, 0, { id: 'own', group: '', label: MT.plusOwn, sub: MT.plusOwnSub });
    openGrid(btn, after < 0 ? T.pgAddFirst : prev ? T.pgAddAfter(prev) : T.pgAddHere, kinds, (e) => (e.id === 'own' ? p.onOwn({ after }) : openForm(e.id, { after })), () => sl.classList.remove('on'));
  }

  // форма, в которой уже набрали слова, – «Не сохранено», как и у сообщения
  function typedForm(o) {
    const f = formCard(o);
    f.el.addEventListener('input', (e) => { if (p.words && e.target.matches('textarea, input[type="text"]')) p.words(true); });
    return f;
  }
  // Карточка новой строки (at.after) или «Заменить на другое» (at.i): поля вида, «Готово» – одна правка ядра
  function openForm(id, at) {
    if (dead) return;
    if (!can) { blocked(); return; }
    if (open && !finish()) return;
    const kind = addById(id);
    if (!kind) return;
    // список файлов и звуков ещё едет с помощника – откроем карточку, когда придёт
    if (!assets && assetsWait) { assetsWait.then(() => openForm(id, at)); return; }
    const scene = story.scenes[key].name, set = Number.isInteger(at.i), old = set ? story.scenes[key].items[at.i] : null;
    const was = set ? valuesOf(old) : {};
    if (!was.who) was.who = lastWriter(story, key, set ? at.i - 1 : at.after);
    let row, kids = null, sl = null;
    if (set) {
      row = chat.querySelector(`.pg-row[data-item="${at.i}"]`);
      if (!row) return;
      kids = [...row.childNodes];
    } else {
      row = h('div', { className: 'pg-row pg-adding', role: 'listitem', 'data-item': 'new' });
      sl = chat.querySelector(`.pg-slot[data-after="${at.after}"]`);
      if (sl) { sl.after(row); sl.classList.add('on'); } else chat.append(row);
    }
    const close = () => {
      if (!open || open.row !== row) return;
      open = null;
      if (sl) sl.classList.remove('on');
      if (set) { clear(row).append(...kids); row.classList.remove('pg-forming'); } else row.remove();
    };
    const f = typedForm({
      title: set ? T.pgReplaceTo(kind.label) : kind.label, values: was,
      fields: (v) => formOf(id, story, assets || {}, v),
      done: (v) => {
        const n = nodeFrom(id, v, story, old);
        if (n.error) return { ok: false, msg: n.error };
        const op = set ? rowOps.set(p.L, scene, at.i, wrapLike(old, n.node)) : rowOps.insert(p.L, scene, at.after, n.node);
        const r = p.onOp(op, set ? at.i : at.after + 1);
        if (r && r.ok) open = null; // окно уже перерисовало сцену
        return r;
      },
      cancel: () => { close(); focusRow(set ? at.i : at.after); },
      play: (what, value, btn) => playUrl(what === 'sound' ? p.sound(value) : p.media(value), btn),
      // K8: звук, картинка, видео, голосовое – и свой файл с компьютера (то же место)
      extra: p.onOwn && ['media', 'audio', 'sound'].includes(id) ? { label: MT.formOwn, act: 'pg-own', run: () => { close(); p.onOwn(set ? { i: at.i } : { after: at.after }, { media: 'picture', audio: 'voice', sound: 'sound' }[id]); } } : null,
    });
    if (set) { clear(row).append(f.el); row.classList.add('pg-forming'); } else row.append(f.el);
    open = { row, card: f.el, done: () => f.done(), close };
    f.focus();
  }
  // K5: карточка условия «если» на месте строки: части из списков, «Готово» – одна правка
  function openCond(c) {
    if (dead) return;
    if (!can) { blocked(); return; }
    if (open && !finish()) return;
    const row = chat.querySelector(`.pg-row[data-item="${c.i}"]`);
    if (!row) return;
    const kids = [...row.childNodes], start = condValues(c.cond);
    let warned = null;
    const close = () => {
      if (!open || open.row !== row) return;
      open = null;
      clear(row).append(...kids); row.classList.remove('pg-forming');
    };
    const f = typedForm({
      title: OT.condTitle, values: start.values,
      fields: (v) => condFields(story, v),
      done: (v) => {
        const x = condOf(story, v, c.cond);
        if (x.error) return { ok: false, msg: x.error };
        // единственный выход сцены: не выполнится – история провалится дальше по файлу; сказать до правки, «Готово» ещё раз – ставим
        const ft = c.jump && !c.cond ? fallThrough(story, key, c.i) : null, sig = JSON.stringify(x.cond);
        if (ft && warned !== sig) { warned = sig; f.el.classList.add('pg-warned'); return { ok: false, msg: OT.condFall(refNamed(story, ft.name)) }; }
        const r = p.onOp(condOp(c.i, x.cond, c.jump), c.i);
        if (r && r.ok) open = null;
        return r;
      },
      cancel: () => { close(); focusRow(c.i); },
      play: () => {},
    });
    if (start.hard) f.el.insertBefore(h('p', { className: 'pg-note', text: OT.condHard }), f.el.children[1] || null);
    f.el.setAttribute('data-act', 'pg-cond');
    clear(row).append(f.el); row.classList.add('pg-forming');
    open = { row, card: f.el, done: () => f.done(), close };
    f.focus();
  }
  // файлы и звуки серии для карточки: загружаются один раз на страницу
  let assets = null, assetsWait = null;
  if (slots && p.assets) assetsWait = Promise.resolve(p.assets()).then((a) => { assets = a; }, () => { assets = {}; }).then(() => { assetsWait = null; });

  // ▶: звук или голосовое; ещё раз – стоп. Нет файла – звук собирает телефон, слушать в приложении
  function playUrl(promise, btn) {
    if (player && player.btn === btn) { stopPlayer(); return; }
    stopPlayer();
    btn.disabled = true;
    Promise.resolve(promise).then((url) => {
      btn.disabled = false;
      if (dead || !btn.isConnected) return;
      if (!url) { if (p.onNote) p.onNote(T.pgNoSound); return; }
      const audio = soundFrom(url);
      player = { audio, btn };
      btn.classList.add('on');
      btn.textContent = '■';
      audio.addEventListener('ended', () => { if (player && player.audio === audio) stopPlayer(); });
      audio.play().catch(() => { if (player && player.audio === audio) stopPlayer(); });
    }, () => { btn.disabled = false; });
  }
  const playBtn = (get) => {
    const b = h('button', { className: 'pg-play', type: 'button', 'data-act': 'pg-play', title: T.pgListen, 'aria-label': T.pgListen, text: '▶' });
    b.addEventListener('click', (e) => { e.stopPropagation(); playUrl(get(), b); });
    b.addEventListener('keydown', (e) => e.stopPropagation());
    return b;
  };

  // ---- перетаскивание строки мышкой внутри сцены: линия места, Esc – отмена ----
  let drag = null;
  const dragKey = (e) => { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); endDrag(); } };
  function endDrag() {
    const d = drag;
    drag = null;
    if (d && d.auto) cancelAnimationFrame(d.auto);
    document.removeEventListener('pointermove', dragMove, true);
    document.removeEventListener('pointerup', dragUp, true);
    document.removeEventListener('keydown', dragKey, true);
    if (d) {
      d.wrap.classList.remove('pg-dragging');
      chat.classList.remove('pg-drag');
      if (d.slot) d.slot.classList.remove('drop');
      if (d.away && p.away) p.away.hint(null);
    }
    return d;
  }
  function dragMove(e) {
    if (!drag) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.on = true;
      drag.wrap.classList.add('pg-dragging');
      chat.classList.add('pg-drag');
      closeMenu();
      const sel = window.getSelection(); if (sel) sel.removeAllRanges();
    }
    e.preventDefault();
    drag.y = e.clientY;
    drag.cx = e.clientX;
    track();
    if (!drag.auto) drag.auto = requestAnimationFrame(autoScroll);
  }
  // курсор над строками – место в этой сцене; за ними (R13 г) – место на другой карточке схемы
  function track() {
    const r = host.getBoundingClientRect(), out = !!p.away && (drag.cx < r.left || drag.cx > r.right || drag.y < r.top || drag.y > r.bottom);
    const t = out ? p.away.at(drag.cx, drag.y) : null;
    if (out || drag.away) { drag.away = t; p.away.hint(t); }
    if (out) { if (drag.slot) { drag.slot.classList.remove('drop'); drag.slot = null; } return; }
    pickSlot();
  }
  // ближайшее место к курсору – линия места
  function pickSlot() {
    let best = null, bd = Infinity;
    for (const sl of chat.querySelectorAll('.pg-slot')) {
      const a = Number(sl.dataset.after);
      if (sl.classList.contains('off') || a === drag.i || a === drag.i - 1) continue;
      const r = sl.getBoundingClientRect(), d = Math.abs(r.top + r.height / 2 - drag.y);
      if (d < bd) { bd = d; best = sl; }
    }
    if (drag.slot !== best) {
      if (drag.slot) drag.slot.classList.remove('drop');
      drag.slot = best;
      if (best) best.classList.add('drop');
    }
  }
  // курсор у верхнего или нижнего края – страница едет сама (QA K4), быстрее у самого края
  function autoScroll() {
    if (!drag || !drag.on) return;
    drag.auto = 0;
    const m = host.closest('.treeview, .main') || document.scrollingElement, r = m === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : m.getBoundingClientRect();
    const head = p.inline ? null : host.querySelector('.pg-head'), top = Math.max(r.top, head ? head.getBoundingClientRect().bottom : r.top), EDGE = 56;
    let d = 0;
    if (drag.y < top + EDGE) d = -Math.ceil((top + EDGE - drag.y) / 4);
    else if (drag.y > r.bottom - EDGE) d = Math.ceil((drag.y - (r.bottom - EDGE)) / 4);
    if (!d) return;
    const was = m.scrollTop;
    m.scrollTop = was + Math.max(-24, Math.min(24, d));
    if (m.scrollTop !== was) track();
    drag.auto = requestAnimationFrame(autoScroll);
  }
  function dragUp() {
    const d = endDrag();
    if (!d || !d.on) return;
    // щелчок после перетаскивания не открывает правку
    const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', stop, true);
    setTimeout(() => window.removeEventListener('click', stop, true), 0);
    if (d.away) { p.away.drop(d.i, d.away); return; }
    if (!d.slot) return;
    act(d.wrap, d.i, { act: 'move', op: rowOps.move(p.L, story.scenes[key].name, d.i, Number(d.slot.dataset.after)) });
  }
  if (slots) {
    chat.addEventListener('pointerdown', (e) => {
      if (dead || drag || open || e.button !== 0) return;
      const t = e.target;
      if (!t || !t.closest || t.closest('button, textarea, input, select, video, .pg-card')) return;
      const wrap = t.closest('.pg-row');
      if (!wrap || wrap.dataset.item === 'new') return;
      const i = Number(wrap.dataset.item), it = p.L.items[i];
      if (!it || !it.can.move || it.kind === 'end') return;
      drag = { i, wrap, x: e.clientX, y: e.clientY, cx: e.clientX, on: false, slot: null, away: null };
      document.addEventListener('pointermove', dragMove, true);
      document.addEventListener('pointerup', dragUp, true);
      document.addEventListener('keydown', dragKey, true);
    });
  }
  function menuAt(wrap, i, anchor, at) {
    if (dead) return;
    if (!can) { blocked(); return; }
    if (open && !finish()) return;
    const groups = groupsOf(i);
    if (!groups.length) return;
    openMenu(anchor, groups, (a) => act(wrap, i, a), at);
  }
  // Новое простое сообщение: поле на месте, «Готово» – вставить, «Как было» – ничего не добавлять
  function addMsg(after, who) {
    const holder = h('span', { className: 'pg-new' });
    const next = chat.querySelector(`.pg-row[data-item="${after + 1}"]`);
    const row = h('div', { className: 'pg-row pg-adding', role: 'listitem', 'data-item': 'new' }, holder);
    if (next) next.before(row); else chat.append(row);
    edit(holder, { row: { item: after + 1 }, words: '', title: T.pgNewMsg, multi: true, who, make: (text) => addOp(p.L, story.scenes[key].name, after, who, text) });
    // поле закрыли без записи – убрать пустую строку
    const gone = new MutationObserver(() => { if (!row.querySelector('.pg-card')) { gone.disconnect(); row.remove(); } });
    gone.observe(row, { childList: true, subtree: true });
  }
  // клавиши у выбранной строки (не во время набора): Delete, Ctrl + C, D, V, Alt + ↑ ↓, Shift + F10
  chat.addEventListener('keydown', (e) => {
    const t = e.target;
    if (open || !t || t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') return;
    const wrap = t.closest && t.closest('.pg-row');
    if (!wrap || wrap.dataset.item === 'new') return;
    const i = Number(wrap.dataset.item), ctrl = e.ctrlKey || e.metaKey;
    let name = '';
    if (e.key === 'Delete' && !ctrl && !e.altKey) name = 'delete';
    else if (ctrl && !e.altKey && e.code === 'KeyC') name = 'copy';
    else if (ctrl && !e.altKey && e.code === 'KeyD') name = 'dup';
    else if (ctrl && !e.altKey && e.code === 'KeyV') name = 'paste';
    else if (e.altKey && e.key === 'ArrowUp') name = 'up';
    else if (e.altKey && e.key === 'ArrowDown') name = 'down';
    else if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { e.preventDefault(); menuAt(wrap, i, wrap.querySelector('.pg-dots') || wrap, null); return; }
    if (!name) return;
    e.preventDefault();
    if (!can) { blocked(); return; }
    const a = findAct(groupsOf(i), name);
    if (a) act(wrap, i, a);
  });

  // выбрана строка: щелчок по ней, поле правки, клавиши – живая переписка идёт туда же
  if (p.onSelect) chat.addEventListener('focusin', (e) => {
    const wrap = e.target.closest('.pg-row'), i = wrap ? Number(wrap.dataset.item) : NaN;
    if (dead || !Number.isInteger(i)) return;
    const o = e.target.closest('.pg-opt');
    p.onSelect(i, o ? Number(o.dataset.opt) : null);
  });

  // Строка, которую можно править щелчком (и Enter)
  const editable = (el, target) => {
    el.classList.add('pg-ed');
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('title', T.pgEditTip);
    el.addEventListener('click', (e) => { e.stopPropagation(); edit(el, target); });
    el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === 'F2') && e.target === el) { e.preventDefault(); edit(el, target); } });
    return el;
  };

  if (slots) chat.classList.add('has-slots');
  for (const row of rows) { if (slots) chat.append(slotEl(row.item - 1)); chat.append(rowEl(row)); }
  if (slots) chat.append(slotEl(rows.length - 1));
  if (p.mark !== null && p.mark !== undefined) {
    const m = chat.querySelector(`.pg-row[data-item="${p.mark}"]`);
    // markOpt – кнопка внутри выбора (щелчок по варианту на схеме)
    const o = m && Number.isInteger(p.markOpt) ? m.querySelector(`.pg-opt[data-opt="${p.markOpt}"]`) : null;
    if (o) o.classList.add('pg-mark-opt');
    if (m) { m.classList.add('pg-mark'); (o || m).scrollIntoView({ block: p.inline ? 'nearest' : 'center' }); }
  }

  function rowEl(row) {
    const wrap = h('div', { className: 'pg-row v-' + row.view + (row.me ? ' me' : ''), role: 'listitem', 'data-item': String(row.item), 'data-kind': row.kind });
    wrap.tabIndex = -1;
    if (row.cond) wrap.append(h('span', { className: 'pg-if', text: row.cond }));
    const words = (cls, text) => h('span', { className: cls, text });
    const at = { scene: story.scenes[key].name, item: row.item };
    const mayText = row.can && row.can.text && typeof row.words === 'string';
    switch (row.view) {
      case 'time': wrap.append(words('pg-time', row.text)); break;
      case 'line': wrap.append(h('span', { className: 'pg-line' },
        row.sound && p.sound ? playBtn(() => p.sound(row.sound)) : h('span', { className: 'pg-ic', 'aria-hidden': 'true', text: ICON[row.icon] || '•' }), words('', row.text))); break;
      case 'dead': wrap.append(words('pg-dead', row.text)); break;
      case 'group': wrap.append(words('pg-group' + (row.out ? '' : ' in'), row.text)); break;
      case 'jump': wrap.append(words('pg-jump', '→ ' + row.text)); break;
      case 'end': wrap.append(words('pg-end', row.text)); break;
      case 'vote': wrap.append(words('pg-vote-line', row.text)); break;
      case 'center': {
        const el = words('pg-center' + (row.trans ? ' trans' : ''), row.text);
        wrap.append(mayText ? editable(el, { row, op: { at }, words: row.words, title: T.pgEditWords, multi: false }) : el);
        break;
      }
      case 'author': {
        const el = words('pg-author', row.text);
        wrap.append(mayText ? editable(el, { row, op: { at }, words: row.words, title: T.pgEditWords, multi: true }) : el);
        break;
      }
      case 'voice': {
        const el = h('div', { className: 'pg-voice' }, h('span', { className: 'pg-voice-l' }, row.file && p.media ? playBtn(() => p.media(row.file)) : null, h('span', { text: T.pgVoice(row.label) })), words('pg-voice-t', row.text));
        wrap.append(mayText ? editable(el, { row, op: { at }, words: row.words, title: T.pgEditWords, multi: false }) : el);
        break;
      }
      case 'msg': wrap.append(msgEl(row, at, mayText)); break;
      case 'choice': wrap.append(choiceEl(row, at)); break;
      default: wrap.append(words('pg-line', row.text || ''));
    }
    if (can && p.L && groupsOf(row.item).length) {
      const dots = h('button', { className: 'pg-dots', type: 'button', 'data-act': 'pg-menu', title: T.pgMenuTip, 'aria-label': T.pgMenuTip, text: '•••' });
      dots.addEventListener('click', (e) => { e.stopPropagation(); menuAt(wrap, row.item, dots, null); });
      // «…» – сразу справа от строки (у сообщений Иры – слева), в одной линии с ней
      const body = wrap.lastChild, hold = h('div', { className: 'pg-hold' });
      body.replaceWith(hold);
      hold.append(body, dots);
    }
    wrap.addEventListener('contextmenu', (e) => {
      if (!p.edit || !p.edit.on) return;
      e.preventDefault();
      wrap.focus({ preventScroll: true });
      menuAt(wrap, row.item, wrap, { x: e.clientX, y: e.clientY });
    });
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) wrap.focus({ preventScroll: true }); });
    return wrap;
  }

  function msgEl(row, at, mayText) {
    const who = h('span', { className: 'pg-who', text: row.who });
    if (!row.me) who.style.color = nameColor(story, row.who);
    const media = row.media ? mediaEl(row) : null;
    const bubble = h('div', { className: 'pg-msg' + (row.me ? ' me' : '') + (row.deleted ? ' del' : '') },
      who,
      row.forwarded ? h('span', { className: 'pg-sub', text: T.pgForwarded(row.forwarded) }) : null,
      row.replyTo ? h('span', { className: 'pg-sub', text: T.pgReply(row.replyTo) }) : null,
      media,
      row.media === 'audio' && row.file && p.media ? h('span', { className: 'pg-audio' }, playBtn(() => p.media(row.file)), h('span', { text: row.mediaWords })) : null,
      row.deleted ? h('span', { className: 'pg-txt del', text: T.pgDeleted }) : row.text ? h('span', { className: 'pg-txt', text: row.text }) : null,
      row.media && row.media !== 'audio' && !row.text ? h('span', { className: 'pg-cap', text: row.mediaWords + (row.hidden ? ' · ' + T.pgHidden : '') }) : null,
      row.media === 'audio' && (!row.file || !p.media) && !row.text ? h('span', { className: 'pg-cap', text: row.mediaWords }) : null,
      row.edited ? h('span', { className: 'pg-sub', text: T.pgEdited }) : null,
      row.vanish !== null && row.vanish !== undefined ? h('span', { className: 'pg-sub', text: T.pgVanish(row.vanish) }) : null);
    if (!mayText) return bubble;
    return editable(bubble, { row, op: { at }, words: row.words, title: row.media ? T.pgEditCaption : T.pgEditWords, multi: MULTI.has(row.view) && row.kind !== 'edit', who: row.who });
  }

  // Картинка или видео: есть файл – показываем, нет – подпись
  function mediaEl(row) {
    if (row.media === 'audio' || !row.file || !p.media) return null;
    const box = h('div', { className: 'pg-media' + (row.hidden ? ' hid' : '') + (row.media === 'video' ? ' vid' : '') });
    p.media(row.file).then((url) => {
      if (dead || !url) { box.remove(); return; }
      if (row.media === 'video') {
        const v = document.createElement('video');
        // видео играет прямо в сцене: свои кнопки, щелчок по нему не открывает правку
        v.controls = true; v.preload = 'auto'; v.playsInline = true; v.className = 'pg-img pg-video';
        v.addEventListener('click', (e) => e.stopPropagation());
        v.addEventListener('loadedmetadata', () => { try { v.currentTime = Math.min(0.5, v.duration / 2 || 0); } catch { /* кадр не важен */ } });
        v.addEventListener('error', () => box.remove()); // не играет в этом браузере – остаётся подпись
        v.src = url;
        box.append(v);
      } else {
        const img = document.createElement('img');
        img.className = 'pg-img'; img.alt = row.mediaWords; img.src = url;
        box.append(img);
      }
    }, () => box.remove());
    return box;
  }

  function choiceEl(row, at) {
    const card = h('div', { className: 'pg-choice' + (row.vote || row.replay ? ' vote' : '') });
    card.append(h('div', { className: 'pg-choice-t', text: row.vote ? T.pgVoteTitle(row.question) : row.replay ? T.pgReplayTitle : T.pgChooses(story.me || 'Ира') }));
    const locked = row.vote || row.replay || !(row.can && row.can.text);
    for (const o of row.options) {
      const opt = h('div', { className: 'pg-opt', 'data-opt': String(o.n - 1) });
      // K5: щелчок по кнопке (не по словам) – карточка варианта
      if (p.onChoice) {
        opt.classList.add('oc-open');
        opt.tabIndex = 0;
        opt.setAttribute('title', OT.openTip);
        opt.setAttribute('data-act', 'pg-opt-open');
        const go = () => { if (open && !finish()) return; p.onChoice(row.item, o.n - 1); };
        opt.addEventListener('click', (e) => { if (!e.target.closest('.pg-ed, .pg-card, button, textarea')) { e.stopPropagation(); go(); } });
        opt.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === opt) { e.preventDefault(); go(); } });
      }
      const label = h('span', { className: 'pg-opt-l', text: o.label });
      opt.append(h('span', { className: 'pg-opt-n', text: String(o.n) }), h('div', { className: 'pg-opt-body' },
        locked ? label : editable(label, { row, op: { at: Object.assign({ opt: o.n - 1, part: 'label' }, at) }, words: o.label, title: T.pgEditLabel(o.n), multi: false }),
        sentEl(row, o, at, locked),
        o.lock ? h('span', { className: 'pg-opt-lock', text: T.pgLock(o.lock.text, o.lock.words) }) : null,
        h('span', { className: 'pg-opt-to', text: T.pgLeads(o.targetName) }),
        o.changes.length ? h('span', { className: 'pg-opt-ch', text: T.pgChanges(o.changes.join(', ')) }) : null,
        o.remember.length ? h('span', { className: 'pg-opt-ch', text: T.pgRemember(o.remember.join(', ')) }) : null));
      card.append(opt);
    }
    if (row.vote) card.append(h('p', { className: 'pg-why', text: T.pgVoteWhy }));
    else if (row.replay) card.append(h('p', { className: 'pg-why', text: T.pgReplayWhy }));
    return card;
  }

  function sentEl(row, o, at, locked) {
    if (!o.sent) return h('span', { className: 'pg-sent same', text: T.pgSentSame(story.me || 'Ира') });
    if (!o.sent.length) return h('span', { className: 'pg-sent same', text: T.pgSentNone(story.me || 'Ира') });
    return h('div', { className: 'pg-sents' }, o.sent.map((m) => {
      const el = h('span', { className: 'pg-sent' }, h('span', { className: 'pg-sent-l', text: T.pgSends(story.me || 'Ира') }), h('span', { text: m.text || m.media }));
      if (locked || m.media) return el;
      return editable(el, { row, op: { at: Object.assign({ opt: o.n - 1, msg: m.msg }, at) }, words: m.text, title: T.pgEditSent(story.me || 'Ира', o.n), multi: false });
    }));
  }

  return {
    editing: () => !!open,
    finish,
    cancel: () => { if (open) open.close(); },
    close() { dead = true; if (open && p.words) p.words(false); closeMenu(); endDrag(); stopPlayer(); },
    // R13: «Заменить» (тот же вид – выбрать другое из списка) и «Убрать» с дерева – те же действия строки, что в меню «…»
    runAct(i, name) {
      const w = chat.querySelector(`.pg-row[data-item="${i}"]`);
      if (!w) return;
      if (!can) { blocked(); w.classList.add('pg-mark'); return; }
      let a = findAct(groupsOf(i), name);
      if (a && name === 'replace' && a.list) a = a.list.find((x) => / \(сейчас\)$/.test(x.label)) || null;
      if (a) act(w, i, a); else { w.classList.add('pg-mark'); w.focus({ preventScroll: true }); }
    },
    mark(i, opt) {
      const w = chat.querySelector(`.pg-row[data-item="${i}"]`);
      for (const x of chat.querySelectorAll('.pg-mark, .pg-mark-opt')) x.classList.remove('pg-mark', 'pg-mark-opt');
      if (!w) return false;
      const o = Number.isInteger(opt) ? w.querySelector(`.pg-opt[data-opt="${opt}"]`) : null;
      if (o) o.classList.add('pg-mark-opt');
      w.classList.add('pg-mark');
      // видно целиком – страница стоит на месте
      const m = host.closest('.treeview, .main'), a = (o || w).getBoundingClientRect(), b = m ? m.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const head = p.inline ? null : host.querySelector('.pg-head'), top = Math.max(b.top, head ? head.getBoundingClientRect().bottom : b.top);
      if (a.top < top + 8 || a.bottom > b.bottom - 8) (o || w).scrollIntoView({ block: 'center' });
      w.focus({ preventScroll: true });
      return true;
    },
    // R13: щёлкнули по словам на карточке – та же правка, что щелчок по ним здесь; нечего менять – строка выделена
    openRow(i) {
      const w = chat.querySelector(`.pg-row[data-item="${i}"]`);
      if (!w) return;
      const el = w.querySelector('.pg-ed');
      if (el) { el.click(); return; }
      w.classList.add('pg-mark');
      w.focus({ preventScroll: true });
    },
  };
}

function avatar(story, who) {
  const a = h('span', { className: 'pg-ava', 'aria-hidden': 'true', text: String(who || '?').slice(0, 1) });
  a.style.background = colorOf(story, who);
  return a;
}

// Правая панель: название (меняется, если можно: ren.can), откуда сюда, что дальше, фон, страх и доверие
function infoEl(info, media, ren) {
  const sec = (title, ...body) => h('section', { className: 'pg-sec' }, h('h3', { text: title }), ...body);
  const bg = info.bg === null ? h('p', { text: T.pgBgSame }) : !info.bg ? h('p', { text: T.pgBgNone }) : (() => {
    const row = h('div', { className: 'pg-bg' }, h('span', { text: info.bg.replace(/\.[^.]+$/, '') }));
    if (media) media(info.bg).then((url) => { if (url) { const i = document.createElement('img'); i.className = 'pg-bg-img'; i.alt = ''; i.src = url; row.prepend(i); } }, () => {});
    return row;
  })();
  return h('aside', { className: 'pg-info', 'aria-label': T.pgInfo },
    sec(T.pgNameTitle, ...nameEl({ name: ren.name }, ren)),
    sec(T.pgFrom, ...(info.from.length ? info.from : [T.pgFromNone]).map((t) => h('p', { text: t }))),
    sec(T.pgNext, h('p', { text: info.next })),
    sec(T.pgBg, bg),
    sec(T.pgMeasures, ...(info.measures.length ? info.measures.map((t) => h('p', { text: t })) : [h('p', { text: T.pgMeasuresNone })])));
}

// Название сцены: поле и «Переименовать» – правка всех переходов на сцену одной правкой; нельзя – причина словами
function nameEl(info, ren) {
  if (!ren || !ren.can) return [h('div', { className: 'pg-name-box', text: info.name || T.pgNoName }), ren && ren.why ? h('p', { className: 'pg-name-note', text: ren.why }) : null];
  const field = h('input', { className: 'pg-name-in', type: 'text', 'data-act': 'pg-rename-field', 'aria-label': T.pgNameTitle });
  field.value = info.name; field.placeholder = T.pgNoName;
  const err = h('span', { className: 'pg-err', role: 'status' });
  const go = () => {
    if (field.value.trim() === info.name) return;
    const r = ren.submit(field.value);
    if (r && !r.ok) { err.textContent = r.msg || T.pgRefused; field.focus(); }
  };
  const btn = h('button', { className: 'tb', type: 'button', 'data-act': 'pg-rename', text: T.pgRename, onClick: go });
  btn.disabled = true;
  field.addEventListener('input', () => { err.textContent = ''; btn.disabled = field.value.trim() === info.name; });
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); go(); }
    else if (e.key === 'Escape') { e.preventDefault(); field.value = info.name; err.textContent = ''; btn.disabled = true; }
  });
  return [h('div', { className: 'pg-name-row' }, field, btn), err, h('p', { className: 'pg-name-note', text: T.pgRenameNote })];
}
