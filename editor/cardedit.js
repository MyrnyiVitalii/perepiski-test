// Правка прямо на карточке дерева (техзадание 17, раздел Б): щелчок по словам – каретка там же, где щёлкнули, те же буквы
// и то же место; Enter – готово, Shift + Enter – новая строка, Esc – как было, Tab – следующая строка. Имя, звук, эффект,
// страх и доверие, фото – щелчок по ним самим. Своих способов менять текст здесь нет: каждая правка – та же, что у страницы
// сцены и карточки варианта (setText, setItem, insertItem, option, renameScene…), через io.op (main.js, pageOp).
// tree – дерево (tree.js): { view, board, get(), rowTarget, dropHint, grew(id), choose(n), fold(ключ, открыть), menu(id, рядом) };
// io – серия (main.js, treeIo): что можно и чем править.
import { h } from './dom.js';
import { T } from './texts.js';
import { CT } from './card-texts.js';
import { OT } from './opt-texts.js';
import { MT } from './media-texts.js';
import { btn, addBar, avatar, msgFace, isScene } from './cards.js';
import { openPop, closePop, popOpen, tip, playOn, stopPlay, pickHero, pickLock, pickEffect, pickSound, pickMedia, bigMedia, bar } from './pop.js';
import { editHero } from './heroedit.js';
import { openMenu, closeMenu, openGrid } from './menu.js';
import { formCard } from './form.js';
import { lockEl } from './scene.js';
import { condFields, condValues, condOf } from './optcard.js';
import { bidiShow } from './shared/bidi.js';
import { rowActions, rowOps, findAct, placeOk, wrapLike, lastWriter } from './shared/rowacts.js';
import { addKinds, addById, formOf, nodeFrom, valuesOf, addIdOf, removers } from './shared/addkinds.js';
import { innerNode } from './shared/kinds.js';
import { fallThrough } from './shared/condwords.js';
import { titleOf, refNamed, freeTitle } from './shared/chapterwords.js';
import { isFace } from './shared/mediause.js';
import { chatFlow, chatAt, chatNames, planAdd, planEvent, planRemove, outAt, knowsAt, hiddenRows } from './shared/chatflow.js';
import { FEAR, TRUST, scaleOf, lockScales, partOfLock, condOfLock, freshLock } from './shared/locks.js';
import { OM } from './shared/optionops.js';

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
let clip = null; // скопированная строка – вставляется и в другую сцену, пока открыто окно
const VID = /\.mp4$/i;

// Слова из поля: переносы – \n; хвостовой перенос браузера не считается
function read(el) {
  let t = '';
  const walk = (n) => { for (const x of n.childNodes) if (x.nodeType === 3) t += x.data; else if (x.nodeName === 'BR') t += '\n'; else walk(x); };
  walk(el);
  return plain(t);
}
const plain = (t) => t.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/\n+$/, '');
// Слова поля так, как их сравнивают: неразрывный пробел – тот же пробел (браузер ставит их сам), и строка, которую только открыли и закрыли, остаётся байт в байт
const tidy = (x, t) => (x.sp.one ? plain(t).replace(/\s*\n\s*/g, ' ').trim() : plain(t));
const same = (x, t) => tidy(x, t) === tidy(x, x.was);

export function cardEdit(tree, first) {
  const { view, board } = tree;
  let io = first, f = null;  // открытое поле: { key, a, card, el, was, sp, host, box }
  let fresh = null;          // новая строка, ещё не записана: { key, after, to, who, row, card }
  let form = null;           // открытая форма в окошке: { done(), typed – в ней уже набрали слова }
  let hot = null, cardAt = ''; // строка с кнопками; карточка последней правки – она стоит на месте
  let drag = null, dead = false;
  const st = () => tree.get().story;
  const sceneName = (k) => st().scenes[k].name;
  const groupOf = (id) => tree.get().groups.get(id);
  const cardOf = (el) => el.closest('.t-cards > [data-id]');
  const rowOf = (el) => el.closest('[data-row]');
  const keyOf = (el) => { const r = rowOf(el), c = cardOf(el); return (r && r.dataset.in) || (c && (c.dataset.key || c.dataset.scene)) || ''; };
  const itemOf = (el) => { const r = rowOf(el); return r ? Number(r.dataset.row) : -1; };
  const nodeAt = (key, i) => { const s = st().scenes[key]; return s ? s.items[i] : null; };
  const withInner = (node, fields) => wrapLike(node, Object.assign({}, innerNode(node), fields));
  const say = (at, text) => tip(at, text);

  // можно ли править; нет – причина у места (у вышедшей серии – с замком)
  function ready(at) {
    if (!io.can) { say(at, io.why || CT.readOnly); return false; }
    if (!io.locked) return true;
    openPop(at, h('div', { className: 'cp-lock' }, lockEl({ state: io.locked, onUnlock: () => { closePop(false); io.unlock(); } })), { label: T.unlock });
    return false;
  }
  function run(op, mark, at) {
    const r = io.op(op, mark);
    if (r && !r.ok) say(at && at.isConnected ? at : board, r.msg || CT.refused);
    return r;
  }

  // ---------- что это за слова и какой правкой они меняются ----------
  function spec(key, a) {
    const [k, i, x, y, z] = a.split(':'), item = Number(i), sc = st().scenes[key];
    if (!sc) return null;
    if (k === 't') {
      const no = io.renameWhy(key);
      if (no) return { no };
      // в поле – то, что на карточке; названия нет – пусто; стёрли – имя снова без слов автора
      return { was: titleOf(st(), key), title: CT.editName, one: true, make: (t) => ({ op: 'renameScene', at: { scene: sc.name }, expect: io.items(key).head.expect, name: t || freeTitle(st(), key) }), empty: '' };
    }
    const L = io.items(key), it = L && L.items[item], node = nodeAt(key, item), n = innerNode(node);
    if (!it || !n) return null;
    if (k === 'r') {
      if (x === 'text') {
        if (!it.can.text || typeof it.words !== 'string') return { no: it.can.set ? CT.refused : CT.voteWhy };
        const cap = n.t === 'msg' && n.kind !== 'text';
        return { was: it.words, title: CT.editWords, one: !(n.t === 'msg' || n.t === 'author'), empty: cap ? '' : CT.emptyWords, make: (t) => ({ op: 'setText', at: { scene: sc.name, item }, expect: it.words, text: t }) };
      }
      if (!it.can.set) return { no: CT.voteWhy };
      if (x === 'value') return { was: n.value, title: 'Время', one: true, empty: CT.timeBad, check: (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim()); return m && +m[1] < 24 && +m[2] < 60 ? '' : CT.timeBad; }, make: (t) => rowOps.set(L, sc.name, item, withInner(node, { value: t.trim() })) };
      return { was: n.label, title: CT.phLabel, one: true, empty: CT.phLabel, check: (t) => (/[|\]]/.test(t) ? 'В подписи голоса не ставьте «|» и «]»' : ''), make: (t) => rowOps.set(L, sc.name, item, withInner(node, { label: t.trim() })) };
    }
    const opt = Number(x), v = io.optView(key, item, opt), o = n.options && n.options[opt];
    if (!v || !o) return null;
    if (!v.can.words) return { no: CT.voteWhy };
    const op = (act, more) => Object.assign({ op: 'option', act, at: { scene: sc.name, item, opt }, expect: v.expect }, more);
    if (y === 'label') return { was: v.label, title: T.pgEditLabel(opt + 1), one: true, opt, empty: CT.emptyWords, make: (t) => op('label', { text: t }) };
    if (y === 'desc') return { was: v.desc, title: CT.phDesc, one: true, opt, empty: '', make: (t) => op('desc', { text: t }) };
    if (y === 'lock') {
      if (!v.need) return null;
      return { was: v.lock, title: CT.phLock, one: true, opt, empty: '', make: (t) => op('why', { text: t }) };
    }
    if (v.send.media) return { no: OT.sendMedia };
    const j = Number(z), list = v.send.msgs;
    if (v.send.mode === 'own') return { was: list[j], title: CT.editWords, one: true, opt, empty: '', make: (t) => { const l = t ? list.map((q, w) => (w === j ? t : q)) : list.filter((_, w) => w !== j); return op('send', l.length ? { mode: 'own', msgs: l } : { mode: 'none', msgs: [] }); } };
    return { was: '', title: CT.phSay(me()), one: true, opt, empty: '', make: (t) => op('send', { mode: 'own', msgs: [t] }) };
  }
  const find = (card, key, a) => { const g = groupOf(card); if (!g) return null; return [...g.querySelectorAll(`[data-a="${CSS.escape(a)}"]`)].find((x) => keyOf(x) === key) || null; };

  // ---------- поле ----------
  // el – сами слова на карточке: они становятся полем, ничего не подменяется; pt – точка щелчка (каретка туда), нет – в конец
  function open(el, pt) {
    const key = keyOf(el), a = el.dataset.a, card = cardOf(el).dataset.id;
    if (f && f.el === el) return true;
    if (!ready(el)) return false;
    if (!closeAll()) return false;
    const at = el.isConnected ? el : find(card, key, a);
    if (!at) return false;
    const sp = spec(key, a);
    if (!sp) return false;
    if (sp.no) { say(at, sp.no); return false; }
    begin(at, { key, a, card, sp, was: sp.was }, pt);
    if (io.select) io.select(key, a === 't' ? undefined : Number(a.split(':')[1]), sp.opt);
    return true;
  }
  function begin(el, x, pt) {
    f = Object.assign(x, { el, shown: el.textContent });
    if (io.words) io.words(false); // новое поле – ещё ничего не набрали
    cardAt = x.card;
    if (el.textContent !== x.was) el.textContent = x.was;
    el.classList.add('on');
    el.setAttribute('contenteditable', 'plaintext-only');
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-label', x.sp.title);
    el.setAttribute('aria-multiline', String(!x.sp.one));
    el.setAttribute('spellcheck', 'true');
    el.focus({ preventScroll: true });
    caret(el, pt);
    const host = el.closest('.c-row, .c-head, .c-oh, .c-ob');
    f.host = host;
    f.box = h('div', { className: 'c-okno' }, btn('field-undo', CT.undo, 'no', 'c-ib no'), btn('field-done', CT.done, 'ok', 'c-ib ok'));
    f.box.addEventListener('pointerdown', (e) => e.preventDefault()); // фокус остаётся в поле
    host.classList.add('editing');
    host.append(f.box);
    tools(null);
    grow();
    lift();
  }
  function caret(el, pt) {
    const s = window.getSelection(), r = document.createRange();
    let hit = null;
    if (pt && document.caretRangeFromPoint) { const q = document.caretRangeFromPoint(pt.x, pt.y); if (q && el.contains(q.startContainer)) hit = q; }
    if (hit) r.setStart(hit.startContainer, hit.startOffset);
    else if (pt && beforeText(el, pt)) r.setStart(el, 0);
    else { r.selectNodeContents(el); r.collapse(false); }
    r.collapse(true);
    s.removeAllRanges();
    s.addRange(r);
  }
  const beforeText = (el, pt) => { const q = el.getClientRects()[0]; return !!q && (pt.y < q.top || (pt.y <= q.bottom && pt.x < q.left)); };
  const grow = () => { if (f) tree.grew(f.card); };
  // поле у края окна – подвинуть дерево, чтобы его было видно
  function lift() {
    const a = f.el.getBoundingClientRect(), b = view.getBoundingClientRect();
    if (a.bottom > b.bottom - 16) view.scrollTop += Math.min(a.bottom - b.bottom + 60, Math.max(0, a.top - b.top - 40));
    else if (a.top < b.top + 8) view.scrollTop -= b.top - a.top + 40;
  }
  function seal(x) {
    const { el, host, box } = x;
    if (x.err) x.err.remove();
    box.remove();
    host.classList.remove('editing');
    el.classList.remove('on');
    if (io.words) io.words(false);
    for (const k of ['contenteditable', 'role', 'aria-label', 'aria-multiline', 'spellcheck']) el.removeAttribute(k);
  }
  function fail(text) {
    if (!f.err) { f.err = h('div', { className: 'c-errl', role: 'alert' }); f.host.append(f.err); }
    f.err.textContent = text;
    f.el.focus({ preventScroll: true });
    grow();
    return false;
  }
  // «Готово»: одна правка; не прошла – поле остаётся с причиной
  function finish() {
    if (!f) return dropFresh();
    const x = f, text = tidy(x, read(x.el));
    if (same(x, text)) { cancel(true); return true; }
    if (!text.trim() && x.sp.empty) return fail(x.sp.empty);
    const bad = x.sp.check ? x.sp.check(text) : '';
    if (bad) return fail(bad);
    f = null;
    if (io.words) io.words(false); // набранное стало правкой: дважды не считать
    const r = x.save ? x.save(text) : io.op(x.sp.make(text), x.sp.mark);
    if (r && r.ok) { if (x.el.isConnected && x.el.classList.contains('on')) { seal(x); x.el.textContent = bidiShow(text); tree.grew(x.card); } return true; }
    f = x;
    if (io.words) io.words(true);
    return fail((r && r.msg) || CT.refused);
  }
  function cancel(quiet) {
    const x = f;
    f = null;
    if (!x) return;
    seal(x);
    if (x.el.textContent !== x.shown) x.el.textContent = x.shown;
    if (io.typing) io.typing(null);
    if (fresh) dropFresh(); else tree.grew(x.card);
    if (!quiet) { const r = rowOf(x.el) || cardOf(x.el); if (r) r.focus({ preventScroll: true }); }
  }
  // закрыть всё открытое, как «Готово»
  function closeAll() {
    if (form && form.typed && !form.done()) return false;
    closePop(false); closeMenu();
    return finish();
  }
  // Карточку перерисовали прямо под набором (файл поменяли в другом месте, вернулся черновик) – набранное не теряется:
  // то же поле с теми же словами; этой строки больше нет или в ней уже другое – слова остаются в строке внизу
  function again() {
    const x = f, text = read(x.el);
    f = null; fresh = null;
    if (io.words) io.words(false);
    if (same(x, text)) return;
    const el = x.a === 'new' ? null : find(x.card, x.key, x.a), sp = el ? spec(x.key, x.a) : null;
    if (sp && !sp.no && sp.was === x.was && open(el)) { f.el.textContent = text; caret(f.el); f.el.dispatchEvent(new Event('input', { bubbles: true })); return; }
    io.note(CT.lostWords(text), true);
  }
  function next(back) {
    const x = f, id = x.card, g = groupOf(id), list = () => [...groupOf(id).querySelectorAll('.c-head, [data-row], .c-ob [data-a]')].filter((q) => !q.matches('[data-row] [data-a]') && (!q.matches('[data-a]') || q.offsetParent));
    if (!g) return;
    const i = list().findIndex((q) => q.contains(x.el));
    if (!finish()) return;
    // строка без слов (звук, эффект) – мимо: дальше по словам
    const l = list(), words = (q) => q.matches('[data-a]') || !!q.querySelector('[data-a]:not(.c-cap:empty)'), step = back ? -1 : 1;
    let j = i + step;
    while (l[j] && !words(l[j])) j += step;
    const to = l[j];
    if (!to) { const c = groupOf(id); if (c) c.focus({ preventScroll: true }); return; }
    enterRow(to);
  }
  function enterRow(el) {
    const a = el.matches('[data-a]') ? el : el.querySelector('[data-a]:not(.c-cap:empty)');
    if (a && io.can && !io.locked) open(a); else el.focus({ preventScroll: true });
  }

  view.addEventListener('input', (e) => {
    if (!f || !f.el.contains(e.target)) return;
    const t = read(f.el);
    if (!t && f.el.firstChild) { f.el.textContent = ''; caret(f.el); }
    if (f.err) { f.err.remove(); f.err = null; }
    grow();
    const v = tidy(f, t);
    if (io.words) io.words(!same(f, v)); // «Сохранить» и «Отменить» уже есть к чему
    if (!io.typing || f.save) return;
    io.typing(same(f, v) || (!v && f.sp.empty) || (f.sp.check && f.sp.check(v)) ? null : f.sp.make(v), f.key, Number(f.a.split(':')[1]));
  });
  view.addEventListener('keydown', (e) => {
    if (dead) return;
    if (f && f.el.contains(e.target)) {
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey && !f.sp.one) { document.execCommand('insertLineBreak'); return; }
        const id = f.card, key = f.key, i = f.a.split(':')[1], isNew = !!f.save;
        if (finish() && !isNew) focusRow(id, key, i);
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
      // поле открылось само после «добавить», а слов ещё не меняли: Ctrl + Z – это «передумал добавлять»
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && f.auto && io.back && same(f, tidy(f, read(f.el)))) { e.preventDefault(); cancel(true); io.back(); }
      else if (e.key === 'Tab') { e.preventDefault(); next(e.shiftKey); }
      e.stopPropagation();
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); if (finish() && io.save) io.save(); }
      return;
    }
    rowKeys(e);
  });
  function focusRow(id, key, i) { const g = groupOf(id), r = g && [...g.querySelectorAll(`[data-row="${i}"]`)].find((x) => keyOf(x) === key); if (r) r.focus({ preventScroll: true }); else if (g) g.focus({ preventScroll: true }); }

  // ---------- щелчки ----------
  // → true – сделано (или сказана причина): выбирать карточку больше не нужно
  function click(e, n) {
    const t = e.target, act = (t.closest('[data-act]') || { dataset: {} }).dataset.act || '', b = t.closest('button, [data-act]'), pt = { x: e.clientX, y: e.clientY };
    if (f && f.el.contains(t)) return true;
    if (act === 'field-done') { finish(); return true; }
    if (act === 'field-undo') { cancel(); return true; }
    const card = n.id, row = rowOf(t), key = keyOf(t), i = itemOf(t);
    cardAt = card;
    if (act === 'play') { playOn(b, () => (b.sound.kind === 'sound' ? io.sound(b.sound.name) : io.media(b.sound.name)), () => say(b, T.pgNoSound)); return true; }
    if (act === 'play-video') { playVideo(b); return true; }
    if (act === 'card-menu') { if (closeAll()) { const c = groupOf(card); tree.menu(card, c && c.querySelector('[data-act="card-menu"]')); } return true; }
    if (act === 'say-own') { const w = b.parentElement.querySelector('.c-own'); if (w) open(w); return true; }
    if (act.startsWith('add-')) { if (ready(b)) { const w = b.closest('.c-add').dataset.where; add(act.slice(4), { card, key, after: w === 'end' ? null : Number(w) }, b); } return true; }
    if (act.startsWith('lock-') || (b && t.closest('.c-lock') && (act === 'plus' || act === 'minus'))) { const a = optAt(b); if (ready(b) && closeAll()) lockAct(act, card, key, a, b); return true; }
    if (row && row !== document.activeElement && !b) row.focus({ preventScroll: true });
    if (t.closest('[data-a]')) { if (row && !f) pickRow(key, i, n); return open(t.closest('[data-a]'), pt) || true; }
    if (b && act && !['card-menu'].includes(act) && (row || t.closest('.c-chip'))) { if (ready(b) && closeAll()) rowAct(act, card, key, i, card && refind(card, key, i, act, b)); return true; }
    if (row) {
      pickRow(key, i, n);
      // мимо букв, но в строке с сообщением – каретка в ближайшее место слов
      const a = row.querySelector('.c-msg, .c-author, .c-vt');
      if (a) { open(a, pt); return true; }
      if (row.classList.contains('v-vote')) say(row, CT.voteWhy);
      return true;
    }
    if (t.closest('.c-ask') || n.kind === 'voteopt' || n.kind === 'voteask' || n.kind === 'vote') { tree.choose(n); if (closeAll()) say(t.closest('[data-id]') === t ? pt : t, CT.voteWhy); return true; }
    if (n.kind === 'end' || n.kind === 'broken') { tree.choose(n); return true; }
    return !closeAll();
  }
  // после «Готово» карточка могла перерисоваться – та же кнопка в новой
  function refind(card, key, i, act, b) {
    if (b.isConnected) return b;
    const g = groupOf(card), r = g && [...g.querySelectorAll(`[data-row="${i}"]`)].find((x) => keyOf(x) === key);
    return (r && r.querySelector(`[data-act="${act}"]`)) || r || g || view;
  }
  function pickRow(key, i, n) { tree.choose(n, true); if (io.select) io.select(key, i); }

  function rowAct(act, card, key, i, at) {
    const L = io.items(key), node = nodeAt(key, i), n = innerNode(node), chip = at.closest('.c-chip');
    if (chip) { chipStep(chip, card, act, at); return; }
    const set = (fields) => { const it = L && L.items[i]; if (!it || !it.can.set) { say(at, CT.voteWhy); return null; } return run(rowOps.set(L, sceneName(key), i, withInner(node, fields)), i, at); };
    if (act === 'del') { removeRow(key, i, at); return; }
    if (act === 'row-menu') { rowMenu(card, key, i, at); return; }
    if (act === 'row-plus') { plusBar(card, key, i, at); return; }
    if (act === 'row-top') { plusBar(card, key, i - 1, at, -36); return; } // первая строка карточки: новое – над ней
    if (!n) return;
    if (n.t === 'removed' || n.t === 'returned') { if (act === 'who') pickHero(at, st(), { photo: io.media, title: n.t === 'removed' ? CT.whoOut : CT.whoBack, list: removers(st()), cur: n.who, run: (w) => { if (w !== n.who) set({ who: w }); } }); return; }
    // слова автора ↔ сообщение героя: слова те же, условие «если …» остаётся, один шаг назад. Без героя бывает только текст
    const auth = n.t === 'author', other = (x) => { const it = L && L.items[i]; if (!it || !it.can.set) say(at, CT.voteWhy); else run(rowOps.set(L, sceneName(key), i, wrapLike(node, x)), i, at); };
    if (act === 'who') pickHero(at, st(), { photo: io.media, title: CT.pickWho, list: writers(), cur: auth ? null : n.who, off: notYet(key, i - 1, chatAt(chatFlow(st()), key, i)),
      author: auth || (n.t === 'msg' && n.kind === 'text') ? { on: auth, run: () => { if (!auth) other({ t: 'author', text: n.text }); } } : null,
      run: (w) => { if (auth) other({ t: 'msg', who: w, kind: 'text', text: n.text }); else if (w !== n.who) set({ who: w }); },
      edit: (who) => editHero(at, st(), who, io, () => { const b = refind(card, key, i, 'who', at); if (b.isConnected) rowAct('who', card, key, i, b); }) });
    else if (act === 'pick-hero') {
      const d = n.var && own(st().vars, n.var) ? st().vars[n.var] : null, list = n.t === 'trust' ? writers() : d && d.per === 'char' ? d.heroes || writers() : [];
      if (list.length) pickHero(at, st(), { photo: io.media, title: '', list, cur: n.who, run: (w) => { if (w !== n.who) set({ who: w }); } }); else openForm(key, 'var', { i }, at);
    } else if (act === 'minus' || act === 'plus') {
      const d = act === 'plus' ? 1 : -1;
      if (n.t === 'typing') { if (n.sec + d >= 1) set({ sec: n.sec + d }); return; }
      const k = n.t === 'trust' ? 'delta' : 'value', v = n[k] + d;
      set({ [k]: v === 0 && n.op !== 'set' ? v + d : v });
    } else if (act === 'pick-sound') pickSound(at, soundIo(key, n.name, (x) => { if (x !== n.name) set({ name: x }); }, { i }));
    else if (act === 'pick-fx') pickEffect(at, n.name, (x) => { if (x !== n.name) set({ name: x }); });
    else if (act === 'pic') picBar(card, key, i, at, n, set);
    else if (act === 'form') { const id = addIdOf(node); if (id) openForm(key, id, { i }, at); else say(at, CT.voteWhy); }
  }
  // незнакомцу главный герой не пишет, пока тот не написал сам: { главный герой: почему }; chats – чаты этого места
  const strangerIn = (key, after, chats) => (chats.length === 1 && chats[0] && own(st().characters, chats[0]) && !knowsAt(st(), key, after, chats[0]) ? chats[0] : '');
  const notYet = (key, after, chats) => (strangerIn(key, after, chats) ? { [st().me]: CT.notFirstSub } : {});
  const me = () => st().me || 'Ира';
  const goneAt = (key, after) => { const fl = chatFlow(st()), g = outAt(fl, key, after); return g.out ? { out: g.out, shut: g.out === 'all' && chatAt(fl, key, after)[0] === '' } : null; };
  // что ушло из виду после правки: ниже остались сообщения общего чата
  const unseen = (was) => { if (hiddenRows(st(), true).length > was) io.note(CT.hiddenBelow(me()), true); };
  const writers = () => { const s = st(); return (s.charOrder || Object.keys(s.characters)).filter((n) => own(s.characters, n) && !s.characters[n].notInChat); };
  const soundIo = (key, cur, go, at) => ({ cur, assets: io.assets, sound: io.sound, none: () => io.note(T.pgNoSound), run: go, extra: formOf('sound', st(), {}, {})[0].options.map((x) => x[0]), own: io.own ? () => io.own(key, at, 'sound') : null });

  // −/+ у того, что меняет кнопка: свои числа кнопки или строка «если …» под ней
  function chipStep(chip, card, act, at) {
    const d = act === 'plus' ? 1 : -1, c = cardOf(chip), key = c.dataset.scene, step = (v) => (v + d === 0 ? v + 2 * d : v + d);
    if (chip.dataset.src) {
      const k = chip.dataset.scene, i = Number(chip.dataset.src), L = io.items(k), node = nodeAt(k, i), n = innerNode(node);
      if (L && L.items[i].can.set && n.op === 'add') run(rowOps.set(L, sceneName(k), i, withInner(node, { value: step(n.value) })), i, at);
      return;
    }
    const a = c.querySelector('[data-a^="o:"]').dataset.a.split(':'), item = Number(a[1]), opt = Number(a[2]), v = io.optView(key, item, opt), ei = Number(chip.dataset.ei);
    if (!v || !v.can.more) { say(at, CT.voteWhy); return; }
    if (io.released !== 'no') { say(at, CT.releasedOnly); return; } // вышедшая серия – только слова: такую правку не сохранить
    run({ op: 'option', act: 'effects', at: { scene: sceneName(key), item, opt }, expect: v.expect, effects: v.effects.map((e, k) => (k === ei && e.op !== 'kill' ? Object.assign({}, e, { value: e.op === 'set' ? e.value + d : step(e.value) }) : e)) }, item, at);
  }

  // ---------- замок на кнопке ----------
  const optAt = (el) => { const a = cardOf(el).querySelector('[data-a^="o:"]').dataset.a.split(':'); return { item: Number(a[1]), opt: Number(a[2]) }; };
  function lockAct(act, card, key, { item, opt }, b) {
    // после «Готово» карточка могла перерисоваться – та же кнопка в новой
    const at = b.isConnected ? b : (groupOf(card) && groupOf(card).querySelector(`[data-act="${act}"]`)) || groupOf(card) || view, s = st(), v = io.optView(key, item, opt);
    if (!v || !v.can.words) { say(at, CT.voteWhy); return; }
    if (io.released !== 'no') { say(at, CT.releasedOnly); return; }
    const set = (need) => run({ op: 'option', act: 'lock', at: { scene: sceneName(key), item, opt }, expect: v.expect, need }, item, at);
    if (act === 'lock-off') { set(null); return; }
    if (v.can.call) { say(at, OM.lockCall); return; }
    const p = act === 'lock-on' ? freshLock(s, key, item) : partOfLock(v.need);
    if (!p) { say(at, act === 'lock-on' ? CT.lockNobody : CT.lockHard); return; }
    if (act === 'lock-on') { set(condOfLock(p)); return; }
    const d = scaleOf(s, p.var), go = (q) => set(condOfLock(Object.assign({}, p, q)));
    if (act === 'lock-how') { const how = p.how === 'atMost' ? 'atLeast' : 'atMost'; go({ how, value: how === 'atMost' ? Math.max(d.min, Math.min(d.max - 1, p.value)) : Math.max(d.min + 1, p.value) }); return; }
    if (act === 'lock-who') {
      const groups = lockScales(s).map((x) => ({ var: x.var, heroes: x.heroes, name: String(x.var).replace(/_/g, ' '), title: x.var === TRUST ? CT.lockTrust : x.var === FEAR ? CT.lockFear : String(x.var).replace(/_/g, ' ') }));
      pickLock(at, s, { title: CT.lockWho, groups, cur: p, run: (name, who) => {
        if (name === p.var && who === p.who) return;
        const e = scaleOf(s, name);
        go({ var: name, who, value: Math.max(e.min + (p.how === 'atMost' ? 0 : 1), Math.min(e.max - (p.how === 'atMost' ? 1 : 0), p.value)) });
      } });
      return;
    }
    const n = p.value + (act === 'plus' ? 1 : -1);
    if (p.how === 'atMost' ? n < d.min || n > d.max - 1 : n < d.min + 1 || n > d.max) { say(at, CT.lockEdge); return; }
    go({ value: n });
  }

  function playVideo(b) {
    const box = b.closest('.c-pic'), v = box.querySelector('video');
    if (!v) return;
    if (box.classList.contains('live')) return;
    box.classList.add('live');
    v.muted = false; v.controls = true; v.currentTime = 0;
    v.play().catch(() => {});
    v.addEventListener('ended', () => { box.classList.remove('live'); v.controls = false; }, { once: true });
  }
  function picBar(card, key, i, at, n, set) {
    const box = at.closest('.c-pic') || at, photo = n.kind === 'photo';
    bar(box, [
      { act: 'pop-replace', label: CT.replace, run: () => pickMedia(box, { cur: n.file, assets: io.assets, media: io.media, own: io.own ? () => io.own(key, { i }, 'picture') : null, run: (x) => { if (x !== n.file) set(VID.test(x) ? { file: x, kind: 'video', hidden: '' } : { file: x, kind: n.kind === 'sticker' ? 'sticker' : 'photo' }); } }) },
      { act: 'pop-big', label: CT.big, run: () => bigMedia(box, { file: n.file, kind: n.kind, media: io.media }) },
      photo ? { act: 'pop-hide', label: n.hidden ? CT.show : CT.hide, run: () => set({ hidden: n.hidden ? '' : 'soft' }) } : null,
      n.kind !== 'sticker' ? { act: 'pop-caption', label: CT.caption, run: () => { const a = find(card, key, `r:${i}:text`); if (a) { a.classList.add('on'); open(a); } } } : null,
      { act: 'pop-remove', label: CT.remove, danger: true, run: () => removeRow(key, i, box) },
    ], CT.photo);
  }

  // ---------- корзина, «⋯», перестановка ----------
  function removeRow(key, i, at) {
    const L = io.items(key), it = L && L.items[i];
    if (!it || !it.can.remove) { say(at, innerNode(nodeAt(key, i)).t === 'end' ? CT.endWhy : CT.voteWhy); return null; }
    const list = planRemove(st(), chatFlow(st()), key, i), was = hiddenRows(st(), true).length;
    if (list.length < 2) { const q = run(rowOps.remove(L, sceneName(key), i), i, at); if (q && q.ok) unseen(was); return q; }
    // вместе с последним сообщением личного чата уходят его переключения; чат остальных строк проверяет io.ops
    const r = io.ops(key, list.map((k) => rowOps.remove(L, sceneName(key), k)), (k) => (list.includes(k) ? null : k - list.filter((q) => q < k).length), Math.max(0, i - list.length + 1));
    if (r && !r.ok) return run(rowOps.remove(L, sceneName(key), i), i, at);
    return r;
  }
  function groupsFor(key, i) {
    const L = io.items(key);
    if (!io.can || io.locked || !L) return [];
    const g = rowActions(st(), key, L, i, clip, (name) => io.itemsBy(name)), c = condActs(key, i, L);
    return g.concat(c.length ? [c] : [], [[{ act: 'open', label: CT.sceneOpen, openPage: true }]]);
  }
  // K5: условие «если» у строки; вышедшая серия – не меняется
  function condActs(key, i, L) {
    const node = nodeAt(key, i), it = L.items[i];
    if (io.released !== 'no' || !node || !it) return [];
    const inner = node.t === 'cond' ? node.node : node, jump = node.t === 'jump';
    if (!jump && (!it.can.set || !inner || ['choice', 'jump', 'end'].includes(inner.t))) return [];
    const cond = node.t === 'cond' ? node.cond : jump ? node.cond || null : null;
    return [{ act: 'cond', label: OT.cond, cond: { i, cond, jump } }].concat(cond ? [{ act: 'cond-off', label: OT.condOff, op: condOp(key, i, null, jump) }] : []);
  }
  const condOp = (key, i, cond, jump) => ({ op: 'option', act: 'cond', at: { scene: sceneName(key), item: i }, expect: jump ? io.lineOf(nodeAt(key, i).line) : io.items(key).items[i].expect, cond });
  function rowMenu(card, key, i, at, pt) {
    if (!ready(at) || !closeAll()) return;
    const g = groupsFor(key, i);
    if (g.length) openMenu(at.isConnected ? at : refind(card, key, i, 'row-menu', at), g, (a) => doAct(card, key, i, a, at), pt);
  }
  function doAct(card, key, i, a, at0) {
    const at = refind(card, key, i, 'row-menu', at0);
    if (a.openPage) { io.open(key, i); return null; }
    if (a.edit) { const x = find(card, key, `r:${i}:text`); if (x) { if (x.matches('.c-cap')) x.classList.add('on'); open(x); } return null; }
    if (a.clip) { clip = a.clip; io.note(T.pgCopied); return null; }
    if (a.add) { const g = goneAt(key, a.add.after); if (g && g.shut) add('priv', { card, key, after: a.add.after }, at); else startMsg({ card, key, after: a.add.after }, null, at); return null; }
    if (a.replace) { openForm(key, a.replace, { i }, at); return null; }
    if (a.cond) { openCond(key, a.cond, at); return null; }
    if (!a.op) return null;
    if (a.act === 'delete') return removeRow(key, i, at);
    const o = a.op, away = o.op === 'moveItem' && o.to.scene !== o.at.scene;
    const mark = away ? null : o.op === 'insertItem' ? o.at.after + 1 : o.op === 'moveItem' ? (o.to.after < i ? o.to.after + 1 : o.to.after) : i;
    const r = io.op(o, mark);
    if (r && !r.ok && !a.ask && o) say(at, r.msg || CT.refused);
    if (r && r.ok && away) io.note(T.pgMovedTo(refNamed(st(), o.to.scene)));
    if (r && r.ok && !away && Number.isInteger(mark)) focusRow(card, key, r.land === undefined ? mark : r.land); // над ней прибрали лишнее – номер другой
    return r;
  }
  function rowKeys(e) {
    const t = e.target, row = t instanceof Element ? rowOf(t) : null;
    if (!row || f || t.closest('.cp, video')) return;
    const card = cardOf(row).dataset.id, key = keyOf(row), i = itemOf(row), ctrl = e.ctrlKey || e.metaKey, inBtn = t !== row;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!e.altKey) { const l = [...groupOf(card).querySelectorAll('[data-row]')], to = l[l.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)]; e.preventDefault(); (to || groupOf(card)).focus({ preventScroll: true }); if (to) toView(to); return; }
    }
    if (e.key === 'Escape') { e.preventDefault(); groupOf(card).focus({ preventScroll: true }); return; }
    if ((e.key === 'Enter' || e.key === 'F2') && !inBtn && !ctrl) {
      e.preventDefault();
      const a = row.querySelector('[data-a]:not(.c-cap:empty)'), b = a ? null : row.querySelector('.c-pick, .c-pic, .c-pm');
      if (a) open(a); else if (b) b.click();
      return;
    }
    let name = '';
    if (e.key === 'Delete' && !ctrl && !e.altKey) name = 'delete';
    else if (ctrl && !e.altKey && e.code === 'KeyC' && !String(window.getSelection())) name = 'copy';
    else if (ctrl && !e.altKey && e.code === 'KeyD') name = 'dup';
    else if (ctrl && !e.altKey && e.code === 'KeyV') name = 'paste';
    else if (e.altKey && e.key === 'ArrowUp') name = 'up';
    else if (e.altKey && e.key === 'ArrowDown') name = 'down';
    else if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { e.preventDefault(); e.stopPropagation(); rowMenu(card, key, i, row); return; }
    if (!name) return;
    e.preventDefault();
    if (!ready(row)) return;
    const a = findAct(groupsFor(key, i), name);
    if (a) doAct(card, key, i, a, row);
  }
  function toView(el) { const a = el.getBoundingClientRect(), b = view.getBoundingClientRect(); if (a.top < b.top + 8) view.scrollTop -= b.top + 24 - a.top; else if (a.bottom > b.bottom - 8) view.scrollTop += a.bottom - b.bottom + 24; }
  view.addEventListener('contextmenu', (e) => {
    const row = e.target.closest && e.target.closest('.t-cards [data-row]');
    if (!row || (f && f.el.contains(e.target))) return;
    e.preventDefault();
    row.focus({ preventScroll: true });
    rowMenu(cardOf(row).dataset.id, keyOf(row), itemOf(row), row, { x: e.clientX, y: e.clientY });
  });

  // кнопки у строки под мышью: одни на всё дерево, переезжают; на место строк не влияют
  const left = h('div', { className: 'c-tl' }, btn('row-drag', CT.drag, 'grip', 'c-ib c-grip'), btn('row-plus', CT.plus, 'plus', 'c-ib c-rp'));
  const over = btn('row-top', CT.plusTop, 'plus', 'c-ib c-rp up'); // ещё один «+» – над первой строкой сцены
  const right = h('div', { className: 'c-tr' }, btn('del', CT.del, 'bin'), btn('row-menu', CT.more, 'dots'));
  function tools(row) {
    if (hot === row) return;
    hot = row;
    left.remove(); right.remove();
    if (!row || !io.can || (f && f.host === row) || row.dataset.row === 'new') return;
    const g = cardOf(row), one = g && g.dataset.key && !row.dataset.in && g.querySelector('[data-row]:not([data-in])') === row;
    if (one) left.append(over); else over.remove();
    row.append(left, right);
  }
  board.addEventListener('pointerover', (e) => { if (drag || e.buttons || board.classList.contains('far')) return; const r = e.target.closest('.t-cards [data-row]'); if (r && !r.classList.contains('c-ask')) tools(r); });
  board.addEventListener('pointerleave', () => { if (!drag && !popOpen()) tools(document.activeElement && document.activeElement.matches('[data-row]') ? document.activeElement : null); });
  board.addEventListener('focusin', (e) => { const r = e.target.closest('.t-cards [data-row]'); if (r && !drag && !r.classList.contains('c-ask')) tools(r); });

  // тянуть строку за ручку: линия места, у края окна дерево едет само, Esc – отмена
  function down(e) {
    const t = e.target;
    if (!t.closest) return false;
    if (t.closest('.c-grip')) {
      e.preventDefault();
      const row = rowOf(t);
      if (e.button || !row || !ready(row) || !closeAll()) return true;
      const r2 = row.isConnected ? row : hot;
      if (!r2 || !r2.isConnected) return true;
      drag = { row: r2, key: keyOf(r2), i: itemOf(r2), x: e.clientX, y: e.clientY, on: false, to: null, raf: 0 };
      for (const [n, fn] of LISTEN) document.addEventListener(n, fn, true);
      return true;
    }
    if (t.closest('.c-pic.live, [contenteditable]')) return true;
    return false;
  }
  const LISTEN = [['pointermove', dragMove], ['pointerup', dragUp], ['pointercancel', () => dragEnd()], ['keydown', (e) => { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); dragEnd(); } }]];
  function dragEnd() {
    const d = drag;
    drag = null;
    for (const [n, fn] of LISTEN) document.removeEventListener(n, fn, true);
    if (d) { cancelAnimationFrame(d.raf); d.row.classList.remove('c-drag'); view.classList.remove('t-rowdrag'); tree.dropHint(null); }
    return d;
  }
  function dragMove(e) {
    if (!drag) return;
    if (!drag.on) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return; drag.on = true; drag.row.classList.add('c-drag'); view.classList.add('t-rowdrag'); }
    e.preventDefault();
    drag.x = e.clientX; drag.y = e.clientY;
    drag.to = tree.rowTarget(drag.x, drag.y, null);
    tree.dropHint(drag.to);
    if (!drag.raf) drag.raf = requestAnimationFrame(edge);
  }
  function edge() {
    if (!drag || !drag.on) return;
    drag.raf = 0;
    const r = view.getBoundingClientRect(), E = 48, sp = (v) => Math.max(-24, Math.min(24, Math.ceil(v / 4))), off = (p, a, b) => (p < a + E ? sp(p - a - E) : p > b - E ? sp(p - b + E) : 0);
    const dx = off(drag.x, r.left, r.right), dy = off(drag.y, r.top, r.bottom), l = view.scrollLeft, t = view.scrollTop;
    if (!dx && !dy) return;
    view.scrollLeft = l + dx; view.scrollTop = t + dy;
    if (view.scrollLeft !== l || view.scrollTop !== t) { drag.to = tree.rowTarget(drag.x, drag.y, null); tree.dropHint(drag.to); }
    drag.raf = requestAnimationFrame(edge);
  }
  function dragUp() {
    const d = dragEnd();
    if (!d || !d.on) return;
    tree.onDragged();
    if (d.to) io.move(d.key, d.i, d.to);
  }

  // ---------- добавить ----------
  // at: { card, key, after } – после пункта after; null – в конец сцены (выше кнопок, перехода и конца)
  function place(at) {
    const L = io.items(at.key);
    if (!L) return null;
    let after = at.after === null ? L.items.length - 1 : at.after;
    if (at.after === null) while (after >= -1 && !placeOk(L, after)) after--;
    return after >= -1 && placeOk(L, after) ? after : null;
  }
  function plusBar(card, key, i, at, dy = 12) {
    const s = st(), b = addBar(500, { group: !!s.isGroup, any: chatFlow(s).any, gone: goneAt(key, i), me: me() }, String(i));
    b.classList.add('pop');
    for (const x of b.querySelectorAll('button')) x.addEventListener('click', () => { closePop(false); add(x.dataset.act.slice(4), { card, key, after: i }, at); });
    openPop(at, b, { label: CT.addTo, side: 'right', dy, cls: 'slim' }); // ниже линии места: строка над ним видна (у верхнего «+» – выше: видна строка под ним)
  }
  function add(what, at, el) {
    if (!closeAll()) return;
    const btnEl = el && el.isConnected ? el : groupOf(at.card), after = place(at);
    if (what === 'choice') { if (!tree.addChoice(at.card)) say(btnEl, CT.refused); return; }
    if (after === null) { say(btnEl, at.after === null ? CT.noPlace : CT.noPlaceEnd); return; }
    const spot = { card: at.card, key: at.key, after }, gone = goneAt(at.key, after), all = !!gone && gone.out === 'all';
    if (what === 'room') startMsg(spot, chatFlow(st()).any || st().isGroup ? '' : null, btnEl);
    else if (what === 'priv') {
      // незнакомцы – последними: написать им нельзя, пока не напишут сами
      const subs = {}, names = chatNames(st());
      for (const n of names) if (strangerIn(at.key, after, [n])) subs[n] = CT.first;
      pickHero(btnEl, st(), { photo: io.media, title: CT.privWith, list: names.filter((n) => !subs[n]).concat(names.filter((n) => subs[n])), subs, run: (n) => startMsg(spot, n, groupOf(at.card)), extra: all ? null : otherName(spot) });
    }
    else if (what === 'pic') pickMedia(btnEl, { assets: io.assets, media: io.media, own: io.own ? () => io.own(at.key, { after }, 'picture') : null, run: (x) => put(spot, { t: 'msg', who: writer(at.key, after), kind: VID.test(x) ? 'video' : 'photo', text: '', file: x }, null, btnEl) });
    else if (what === 'sound') pickSound(btnEl, soundIo(at.key, '', (x) => put(spot, { t: 'sound', name: x }, null, btnEl), { after }));
    else Promise.resolve(io.assets()).then((a) => {
      if (dead) return;
      const kinds = addKinds(st()).filter((k) => !['text', 'media', 'sound'].includes(k.id)).map((k) => (k.id === 'audio' && !((a && a.audio) || []).length ? Object.assign({}, k, { off: true, sub: T.pgNoVoice })
        : k.id === 'audio' && gone && gone.shut ? Object.assign({}, k, { off: true, sub: CT.privFirst })
        : k.id === 'removed' && all ? Object.assign({}, k, { off: true, sub: CT.goneNow(me()) })
        : k.id === 'returned' && !gone ? Object.assign({}, k, { off: true, sub: CT.notGone(me()) }) : k));
      if (!chatFlow(st()).any && !st().isGroup) kinds.push({ id: 'priv', group: '', label: 'Личное сообщение', sub: 'в другом чате' });
      if (io.own) kinds.push({ id: 'own', group: '', label: MT.plusOwn, sub: MT.plusOwnSub });
      kinds.sort((x, y) => (x.group ? 1 : 0) - (y.group ? 1 : 0));
      openGrid(btnEl.isConnected ? btnEl : groupOf(at.card), CT.addTo, kinds, (k) => (k.id === 'own' ? io.own(at.key, { after }) : k.id === 'priv' ? add('priv', { card: at.card, key: at.key, after }, groupOf(at.card)) : k.id === 'removed' || k.id === 'returned' ? pickEvent(k.id, spot, groupOf(at.card).querySelector('.c-add') || btnEl) : k.id === 'bg' ? pickBg(spot, groupOf(at.card).querySelector('.c-add') || btnEl) : openForm(at.key, k.id, { after }, groupOf(at.card).querySelector('.c-add') || btnEl)), () => {});
    });
  }
  // «Удалили из чата» и «Вернули в чат»: кто – и готово. Дальше на экране общий чат; строки лички, что шли ниже, остаются в ней
  function pickEvent(id, spot, el) {
    pickHero(el, st(), { photo: io.media, title: id === 'removed' ? CT.whoOut : CT.whoBack, list: removers(st()), run: (who) => {
      const s = st(), fl = chatFlow(s), L = io.items(spot.key), name = sceneName(spot.key), was = hiddenRows(s, true).length;
      const go = (keep) => { const p = planEvent(s, fl, spot.key, spot.after, { t: id, op: id, who }, keep); return io.ops(spot.key, p.list.map((x) => rowOps.insert(L, name, x.after, x.node)), (k) => k + p.list.filter((x) => x.after < k).length, p.at); };
      let r = go(false);
      if (r && !r.ok && r.msg === CT.chatsMoved) r = go(true);
      if (r && !r.ok) { say(el.isConnected ? el : groupOf(spot.card), r.msg || CT.refused); return; }
      focusRow(spot.card, spot.key, spot.after + 1);
      unseen(was);
    } });
  }
  // фон – теми же картинками, что у полосы слева, а не списком имён
  function pickBg(spot, el) {
    const go = (file) => { put(spot, { t: 'bg', file }, null, el); };
    pickMedia(el, { title: CT.bgPick, kinds: 'pictures', skip: (n) => isFace(st(), n), assets: io.assets, media: io.media, run: go, own: io.ownPic ? () => io.ownPic(go) : null, none: { label: CT.bgNone, run: () => go('') } });
  }
  // личный чат с кем-то, кого нет в списке героев («Неизвестный номер»)
  function otherName(spot) {
    const i = h('input', { className: 'cp-f', type: 'text', 'aria-label': CT.privNew, 'data-act': 'priv-new' });
    i.placeholder = CT.privNew;
    i.addEventListener('keydown', (e) => { const v = i.value.trim(); if (e.key === 'Enter' && v) { e.preventDefault(); if (/[\][·]/.test(v)) return; closePop(false); startMsg(spot, v, groupOf(spot.card)); } });
    return h('div', { className: 'cp-other' }, h('span', { text: CT.privOther }), i);
  }
  // кто писал последним в этом чате выше места; в новом личном – сам собеседник
  function writer(key, after, to) {
    const s = st(), fl = chatFlow(s), items = s.scenes[key].items, chat = to === undefined || to === null ? chatAt(fl, key, after)[0] || '' : to;
    if (strangerIn(key, after, [chat])) return chat; // незнакомец пишет первым
    for (let i = after; i >= 0; i--) { const n = innerNode(items[i]), c = chatAt(fl, key, i); if (n && n.t === 'msg' && n.who && c.length === 1 && c[0] === chat) return n.who; }
    return chat && own(s.characters, chat) ? chat : lastWriter(s, key, after);
  }
  // записать строку node после места; to – чат ('' – общий, null – тот, что там и есть)
  function put(spot, node, to, el) {
    const s = st(), fl = chatFlow(s), L = io.items(spot.key), name = sceneName(spot.key);
    if (to === null) { const r = run(rowOps.insert(L, name, spot.after, node), spot.after + 1, el); if (r && r.ok) focusRow(spot.card, spot.key, spot.after + 1); return r; }
    const go = (back) => {
      const p = planAdd(s, fl, spot.key, spot.after, to, node, back);
      if (p.error) { if (el) say(el, CT.mixed); return { ok: false, msg: CT.mixed }; }
      const ops = p.list.map((x) => rowOps.insert(L, name, x.after, x.node));
      return ops.length === 1 ? io.op(ops[0], p.at) : io.ops(spot.key, ops, (k) => k + p.list.filter((x) => x.after < k).length, p.at);
    };
    const r = go(false);
    if (r && !r.ok && r.msg === CT.chatsMoved) { const q = go(true); if (q && q.ok) return q; } // ниже – сообщения общего чата: вернуть его после лички
    return r;
  }
  // пустая строка на месте с кареткой; запишется, когда напишут слова
  function startMsg(spot, to, el, back) {
    if (!closeAll()) return;
    const n = tree.get().L.byId.get(spot.card);
    if (n && n.long && tree.place.folded.has(spot.key)) tree.fold(spot.key, true);
    const s = st(), fl = chatFlow(s), g = groupOf(spot.card), chat = chatAt(fl, spot.key, spot.after);
    if (to !== null && chat.length > 1) { say(el || g, CT.mixed); return; }
    const other = to !== null && chat[0] !== to, who = back ? back.who : writer(spot.key, spot.after, to), row = h('div', { className: 'c-row v-msg c-new', 'data-row': 'new' });
    const name = h('button', { className: 'c-who', type: 'button', 'data-act': 'new-who', title: CT.who }), words = h('span', { className: 'c-txt c-msg', 'data-ph': CT.phText });
    const paintWho = (w, au) => { if (!au) fresh.who = w; fresh.author = !!au; name.textContent = au ? CT.authorRow : w; name.className = 'c-who ' + (au ? 'c-auth' : ''); name.style.color = au ? '' : io.color(w); row.classList.toggle('au', !!au); row.classList.toggle('me', !au && w === s.me); if (au) delete row.dataset.l; else msgFace(row, s, w, tree.faces); };
    row.append(h('div', { className: 'c-say' }, name, h('span', { className: 'c-colon', text: ': ' }), words));
    let hold = row;
    if (other) hold = h('section', { className: 'c-sec ' + (to ? 'priv' : 'grp') }, h('div', { className: 'c-sh' }, to ? avatar(s, to, 'c-ava') : null, h('span', { text: to ? CT.priv(to) : s.isGroup ? CT.common : CT.base })), row);
    // место: после последней видимой строки не ниже after
    const rows = [...g.querySelectorAll('[data-row]')].filter((r) => !r.dataset.in), prev = rows.filter((r) => Number(r.dataset.row) <= spot.after).pop(), sec = prev && prev.closest('.c-sec');
    if (prev) (other && sec && !prev.nextElementSibling ? sec : prev).after(hold);
    else { const f0 = g.querySelector('.c-sec'); if (f0 && !other) f0.querySelector('.c-sh').after(hold); else g.querySelector('.c-head').after(hold); }
    for (const x of g.querySelectorAll('.c-none')) x.hidden = true;
    fresh = { spot, to, hold, card: spot.card, who };
    paintWho(who, back && back.author);
    name.addEventListener('pointerdown', (e) => e.preventDefault());
    const pick = () => pickHero(name, st(), { photo: io.media, title: CT.pickWho, list: writers(), cur: fresh.author ? null : fresh.who, author: { on: fresh.author, run: () => { paintWho('', true); if (f) f.el.focus({ preventScroll: true }); } }, off: notYet(spot.key, spot.after, to === null ? chat : [to]), run: (w) => { paintWho(w); if (f) f.el.focus({ preventScroll: true }); },
      // правка героя перерисует схему: строка ещё не записана – ставим её заново с теми же словами
      edit: (who) => {
        let was = null;
        editHero(name, st(), who, io, (now) => { if (was) startMsg(spot, to === who ? now : to, null, { who: was.who === who ? now : was.who, author: was.author, text: was.text }); else pick(); }, (op) => {
          const f0 = f, w = fresh, text = read(words);
          f = null; fresh = null;
          if (io.words) io.words(false);
          const r = io.person(op);
          if (r && r.ok) { was = { who: w.who, author: w.author, text }; w.hold.remove(); } else { f = f0; fresh = w; if (io.words) io.words(!!text); }
          return r;
        });
      } });
    name.addEventListener('click', (e) => { e.stopPropagation(); pick(); });
    begin(words, { key: spot.key, a: 'new', card: spot.card, was: '', sp: { title: CT.phText, empty: '', one: false }, save: (text) => {
      const w = fresh, r = put(spot, w.author ? { t: 'author', text } : { t: 'msg', who: w.who, kind: 'text', text }, to, null);
      if (r && r.ok) { fresh = null; w.hold.remove(); }
      return r;
    } }, null);
    if (back) { words.textContent = back.text; caret(words); if (io.words) io.words(!!back.text); grow(); pick(); return; }
    toView(row);
  }
  function dropFresh() {
    if (!fresh) return true;
    const x = fresh;
    fresh = null;
    const g = groupOf(x.card);
    x.hold.remove();
    if (g) { for (const q of g.querySelectorAll('.c-none')) q.hidden = false; tree.grew(x.card); }
    return true;
  }

  // ---------- редкое: форма вида, условие, меню карточки ----------
  function formPop(at, title, make) {
    const f0 = make(), x = { done: () => f0.done(), typed: false };
    f0.el.addEventListener('input', (e) => { if (!e.target.matches('textarea, input[type="text"]')) return; x.typed = true; if (io.words) io.words(true); });
    // набрали слова и щёлкнули мимо – то же «Готово»; не прошло – форма остаётся с причиной
    openPop(at && at.isConnected ? at : view, f0.el, { label: title, cls: 'form', keep: true, busy: () => x.typed, leave: () => !x.typed || x.done(),
      onClose: () => { if (form === x) form = null; if (x.typed && io.words) io.words(false); } });
    form = x;
    f0.focus();
  }
  function openForm(key, id, at, el) {
    const kind = addById(id);
    if (!kind) return;
    Promise.resolve(io.assets()).then((assets) => {
      if (dead) return;
      const set = Number.isInteger(at.i), old = set ? nodeAt(key, at.i) : null, was = set ? valuesOf(old) : {}, L = io.items(key);
      if (!was.who) was.who = lastWriter(st(), key, set ? at.i - 1 : at.after);
      formPop(el, kind.label, () => formCard({
        title: set ? T.pgReplaceTo(kind.label) : kind.label, values: was, fields: (v) => formOf(id, st(), assets || {}, v),
        done: (v) => {
          const n = nodeFrom(id, v, st(), old);
          if (n.error) return { ok: false, msg: n.error };
          const at0 = set ? at.i - 1 : at.after, str = n.node.t === 'msg' && n.node.who === st().me ? strangerIn(key, at0, chatAt(chatFlow(st()), key, set ? at.i : at0)) : '';
          if (str) return { ok: false, msg: CT.notFirst(me(), str) };
          const r = io.op(set ? rowOps.set(L, sceneName(key), at.i, wrapLike(old, n.node)) : rowOps.insert(L, sceneName(key), at.after, n.node), set ? at.i : at.after + 1);
          if (r && r.ok) closePop();
          return r;
        },
        cancel: () => closePop(), play: (what, value, b) => playOn(b, () => (what === 'sound' ? io.sound(value) : io.media(value)), () => io.note(T.pgNoSound)),
        extra: io.own && ['media', 'audio', 'sound'].includes(id) ? { label: MT.formOwn, act: 'pg-own', run: () => { closePop(false); io.own(key, at, { media: 'picture', audio: 'voice', sound: 'sound' }[id]); } } : null,
      }));
    });
  }
  function openCond(key, c, el) {
    const start = condValues(c.cond);
    let warned = null;
    formPop(el, OT.condTitle, () => {
      const card = formCard({
        title: OT.condTitle, values: start.values, fields: (v) => condFields(st(), v),
        done: (v) => {
          const x = condOf(st(), v, c.cond);
          if (x.error) return { ok: false, msg: x.error };
          const ft = c.jump && !c.cond ? fallThrough(st(), key, c.i) : null, sig = JSON.stringify(x.cond);
          if (ft && warned !== sig) { warned = sig; return { ok: false, msg: OT.condFall(refNamed(st(), ft.name)) }; }
          const r = io.op(condOp(key, c.i, x.cond, c.jump), c.i);
          if (r && r.ok) closePop();
          return r;
        },
        cancel: () => closePop(), play: () => {},
      });
      if (start.hard) card.el.insertBefore(h('p', { className: 'pg-note', text: OT.condHard }), card.el.children[1] || null);
      card.el.setAttribute('data-act', 'pg-cond');
      return card;
    });
  }
  // «⋯» у карточки: сначала своё, дальше – стрелки и ветки (tree-edit.js)
  function cardActs(n) {
    if (!n) return [];
    const out = [], g = groupOf(n.id), on = io.can && !io.locked, key = isScene(n) ? n.key : n.scene;
    if (isScene(n) && n.kind !== 'vote' && on) out.push({ act: 'rename', label: CT.rename, run: () => { const a = g.querySelector('[data-a="t"]'); if (a) open(a); } });
    if (n.view.t === 'option' && n.view.o.raw && on) {
      const o = n.view.o, v = io.optView(key, o.item, o.opt);
      if (v && v.can.words && !v.desc) out.push({ act: 'add-desc', label: CT.addDesc, run: () => { const a = g.querySelector('.c-desc'); a.classList.add('on'); open(a); } });
      if (v && v.can.words && !v.can.call && io.released === 'no') { const act = v.need ? 'lock-off' : 'lock-on'; out.push({ act, label: v.need ? CT.lockOffMenu : CT.lock, run: () => lockAct(act, n.id, key, { item: o.item, opt: o.opt }, g) }); }
      if (v && v.can.more && io.released === 'no') {
        const s = st();
        for (const name of Object.keys(s.vars || {})) {
          const hs = s.vars[name].per === 'char' ? s.vars[name].heroes || [] : [], used = new Set(v.effects.filter((e) => e.var === name).map((e) => e.who)), free = hs.filter((x) => !used.has(x));
          if (hs.length ? !free.length : used.size) continue;
          const go = (who) => run({ op: 'option', act: 'effects', at: { scene: sceneName(key), item: o.item, opt: o.opt }, expect: v.expect, effects: v.effects.concat([Object.assign({ op: 'add', var: name, value: 1 }, who ? { who } : {})]) }, o.item, g);
          out.push(Object.assign({ act: 'add-fx', label: CT.addFx(name.replace(/_/g, ' ')) }, free.length ? { list: () => free.map((w) => ({ act: 'fx-who', label: w, run: () => go(w) })) } : { run: () => go('') }));
        }
      }
    }
    if (key && st().scenes[key] && !['end', 'broken', 'ref', 'split'].includes(n.kind)) {
      const o = n.view.o && n.view.o.raw ? n.view.o : null;
      out.push({ act: 'open', label: CT.sceneOpen, run: () => io.open(key, o ? o.item : null, o ? o.opt : null, n) });
    }
    return out;
  }

  return {
    // новое поле: слова-заготовка выделены – печатаешь сразу своё
    openNew(el) { if (!open(el)) return false; f.auto = true; const s = window.getSelection(), r = document.createRange(); r.selectNodeContents(f.el); s.removeAllRanges(); s.addRange(r); return true; },
    ready, click, down, finish: closeAll, cancel: () => { closePop(false); closeMenu(); cancel(true); }, cardActs, open,
    editing: () => !!f || !!fresh || !!(form && form.typed),
    dragging: () => !!drag,
    card: () => (cardAt && groupOf(cardAt) ? cardAt : ''),
    enter(n) { const g = groupOf(n.id), r = g && g.querySelector('[data-row], .c-ob [data-a]'); if (r) enterRow(r); },
    use(next) { io = next; hot = null; },
    rebuilt() { if (hot && !hot.isConnected) hot = null; if (f && !f.el.isConnected) again(); },
    release() { cardAt = ''; },
    close() { dead = true; if (f || fresh) { f = null; fresh = null; if (io.words) io.words(false); if (io.typing) io.typing(null); } dragEnd(); closePop(false); closeMenu(); stopPlay(); },
  };
}
