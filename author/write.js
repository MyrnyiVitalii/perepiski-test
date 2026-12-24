// Редактор истории на телефоне: писать прямо в ленте, как в мессенджере. Текст меняет edit.js, строки ленты – model.js,
// рисует feedview.js; здесь – кто пишет, куда встаёт новое, клавиатура, сохранение и шторки.
import { parseStory2 } from '../js/narrative/format.js';
import { innerNode } from '../editor/shared/kinds.js';
import { makeEdit, clean, otherName } from './edit.js';
import { buildFeed, carryMark, goodMark, placeAt, startRoom } from './model.js';
import { storyInfo, titleShown, NO_TITLE } from './info.js';
import { findHoles } from './holes.js';
import { makeFeedView, pathColor } from './feedview.js';
import { h, ic, screen, alive, leaveScreen, onLeave, onSize, viewH, go, back, sheet, hasSheet, toast, hideToast, showNext, toastNext, btn, iconBtn, li, note, field, toggle, stepper, choose, stripe, ava, colorOf, colorHex, takeFocus } from './ui.js';
import { COLOR_NAMES } from '../editor/shared/newstory.js';
import { T, whyNot, hhmm, agoAt } from './texts.js';
import { saveCopy } from './download.js';
import { iconParts, mayWipe, wipeText, askOnce } from './keepicon.js';
import { makeShelf } from './shelf.js';
import { usedMedia } from './media.js';
import { makeInsert } from './insert.js';
import { playSound, stopSound } from './player.js';
import { trustOf, trusters, lockState, trustFrom, START } from './trust.js';
import { strangerProblem } from './heroops.js';
import { dropWait, dropWaits, dropFound, keepWait, leftWords, readWait, waitTexts } from './wait.js';

const FALLBACK = 'own-draft'; // недописанное в миг закрытия: в базу уже не успеть, в localStorage – сразу
const HUGE = 3000; // строк ленты: у живых историй – сотни
const desktop = () => !!window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches;
export { dropWaits };
// Откуда вернулись: из переписки или с карты – { row, picks } (место в истории и открытые кнопки)
const jumps = new Map();
export const jumpTo = (id, j) => { jumps.set(id, j); };
// для редактора на компьютере: место забирает он (home.js)
export const takeJump = (id) => { const j = jumps.get(id) || null; jumps.delete(id); return j; };
// Отметка «новое встанет сюда», пока историю не закрыли: ушли в «Переписку» или «Поделиться» и вернулись – она на месте
const stays = new Map();
export const forgetMarks = (id = '') => { for (const k of [...stays.keys()]) if (k !== id) stays.delete(k); };

const likeAuthor = (n) => /^(?:автор|рассказчик|слова автора)$/i.test(n); // имя, под которым пишут слова автора
export async function openWrite(root, store, id) {
  const rec = await store.open(id);
  if (!rec) { toastNext(T.storyGone); go('#own', true); return; }
  const wait = readWait(id, rec), E = makeEdit(wait ? wait.text : rec.text);
  const S = { picks: {}, who: E.story.me, mark: null, sel: null, edit: null, move: null, panel: false, fresh: null, room: null, rec: null, opt: null, author: false }; // author – пишем слова автора; who при этом – герой, который был до них
  let feed = null, closed = false;

  // ---------- Что было недописано ----------
  let left = await store.draft.get(id);
  try {
    const f = JSON.parse(localStorage.getItem(FALLBACK) || 'null');
    if (f && f.id === id) { if (!left || f.at >= (left.at || 0)) left = f; localStorage.removeItem(FALLBACK); }
  } catch (e) { /* нет памяти – нет и запаса */ }
  left = left && typeof left === 'object' ? left : {};
  if (wait && (left.at || 0) < wait.at) left = Object.assign({}, left, { text: '', ed: null, opt: null }); // эти слова уже отправлены
  if (left.picks && typeof left.picks === 'object') for (const k of Object.keys(left.picks)) if (Object.prototype.hasOwnProperty.call(E.story.scenes, k) && Number.isInteger(left.picks[k])) S.picks[k] = left.picks[k];
  if (E.story.charOrder.includes(left.who)) S.who = left.who;
  S.author = left.author === true;
  const stay = stays.get(id); stays.delete(id);
  if (typeof left.room === 'string' && (!left.mark || stay)) S.room = left.room; // чат выбирали для того места, а пишем теперь в конце
  if (left.rec && typeof left.rec.name === 'string') S.rec = { name: left.rec.name, own: !!left.rec.own, quiet: !!left.rec.quiet };
  const shelf = await makeShelf(store, id);
  const jump = jumps.get(id); jumps.delete(id);
  if (jump) Object.assign(S.picks, jump.picks);

  // ---------- Каркас ----------
  const title = h('b', {}), st = h('span', { class: 'st' }), undoB = iconBtn('undo', T.undo, () => undo()), finB = h('button', { type: 'button', class: 'o-finish', onclick: () => finish() }, T.done);
  const bar = h('header', { class: 'o-bar' }, iconBtn('back', T.toMine, () => leave()), h('div', { class: 'o-ttl', onclick: (e) => { if (saved.bad && st.contains(e.target)) failSheet(); else chatSheet(); } }, h('button', { type: 'button', class: 'o-tt', 'aria-haspopup': 'dialog' }, title), st), undoB, iconBtn('dots', T.more, () => menu()), finB);
  const pathsB = h('button', { type: 'button', class: 'o-ways', onclick: () => { settle(); go('#own/p/' + id); } }, ic('fork', 21), T.paths);
  const modes = h('nav', { class: 'o-modes' }, h('div', { class: 'o-seg', role: 'group' }, h('button', { type: 'button', onclick: () => toRead() }, T.read), h('button', { type: 'button', class: 'on ed', 'aria-pressed': 'true' }, T.edit)), pathsB);
  const net = h('div', {}), tipB = h('div', {}), pathbar = h('div', {});
  const chatB = h('button', { type: 'button', class: 'o-chat1', onclick: () => chatSheet() }); // чат – первой строкой, над сообщениями
  const box = h('div', { class: 'o-in0' }), feedEl = h('main', { class: 'o-feed', onclick: (e) => { if (!e.target.closest('button, textarea, .o-pick, .o-fin')) tapAway(); } }, chatB, box);
  const who = h('div', { class: 'o-who', role: 'group', 'aria-label': T.who });
  const msg = h('textarea', { rows: '1', enterkeyhint: 'send', maxlength: '4000', autocomplete: 'off' });
  const plusB = iconBtn('plus', T.add, () => togglePanel(), '', 26), sendB = h('button', { type: 'button', class: 'o-send', 'aria-label': T.send, onclick: () => send() }, ic('send', 21));
  const inp = h('div', { class: 'o-inp' }, plusB, msg, sendB), comp = h('div', {}, who, inp), acts = h('div', { class: 'o-hide' });
  const endB = h('button', { type: 'button', class: 'o-toend o-hide', onclick: () => toEnd() }, ic('dn1', 19), T.markHere); // отметку прокрутили – конец всё равно под рукой
  const foot = h('div', { class: 'o-foot' }, endB, comp, acts), panel = h('div', { class: 'o-panel o-hide', role: 'group' });
  const bgEl = h('div', { class: 'o-bgl', 'aria-hidden': 'true' }), me = screen(root, bgEl, bar, modes, net, tipB, pathbar, feedEl, foot, panel);
  // картинка из этой истории: только своя, из телефона; нет её – буква
  const picOf = (name) => { const m = name ? shelf.get(name) : null; return m && m.w ? m.url : ''; };
  const faceOf = (n) => picOf((E.story.characters[n] || {}).avatar);
  const view = makeFeedView(box, {
    tap: (rid) => tap(rid), file: (name) => shelf.get(name), face: faceOf,
    play: async (rid) => {
      const r = rowOf(rid), m = r && r.file ? shelf.get(r.file) : null, url = m ? m.url : r ? shelf.soundUrl(r.sound) : '';
      if (!url || !(await playSound(m ? 'в:' + r.file : 'л:' + rid, url, 3))) toast(T.soundNone);
    },
    slot: (to) => moveTo(to), way: (rid, n) => openWay(rowOf(rid), n), pen: (rid, n) => optSheet(rowOf(rid).scene, n),
    addWay: (rid) => addWay(rowOf(rid)), dropPick: (rid) => dropPick(rowOf(rid)),
    join: (rid) => { const r = rowOf(rid); if (act(() => E.join(r.scene, { scene: r.lane.scene, i: r.lane.i }, mark()))) { S.mark = S.room = null; draw('end'); } },
    endHere: (rid) => { const r = rowOf(rid); if (act(() => E.end(r.scene, T.endName, mark()))) draw('keep'); },
    morePick: (rid) => addChoice(endOf(rowOf(rid).scene)), toEnd: () => toEnd(),
    edBind: (el) => bindField(el, () => endEdit(true)),
  });

  const rowOf = (rid) => feed.rows.find((r) => r.id === rid) || null;
  const mark = () => goodMark(E.story, feed, S.mark) || feed.tail;
  const endOf = (scene) => goodMark(E.story, feed, { scene, after: 1e9 });

  // ---------- В каком чате пишем ----------
  // S.room – чат, который выбрали сами; null – тот, что открыт на месте метки. Дописали – дальше там же
  const place = () => placeAt(feed, mark());
  const room = () => (S.room !== null ? S.room : place().room);
  // с кем переписка: личка – с её героем, в истории на двоих – со вторым; '' – общий чат
  const partner = () => room() || (E.story.isGroup ? '' : E.story.charOrder.find((n) => n !== E.story.me) || '');
  const inRoom = () => { const r = room(), st = E.story; return st.charOrder.filter((n) => n === st.me || (r ? n === r : !st.characters[n].outside || !st.isGroup)); };
  // Можно ли здесь писать этому герою; нет – говорим почему
  function can(n) {
    const p = partner(), c = p && E.story.characters[p], at = place();
    if (!p && at.out) { toast(T.wherePick, { label: T.whereAct, act: () => ins.where() }); return false; }
    if (n === E.story.me && c && c.stranger && !at.met.includes(p)) { toast(T.strangerFirst(n, p)); return false; }
    return true;
  }
  // фото, голосовое, «Удалённое», «Печатает…» – от героя
  const hero = () => { if (S.author) toast(T.authorNo); return !S.author; };
  const chat = () => ({ room: room(), start: startRoom(feed, mark().scene), from: feed.at.get(mark().scene + ':-1') });
  function setRoom(r) {
    S.room = r;
    if (r && S.who !== E.story.me && S.who !== r) S.who = r;
    const p = partner(), c = p && E.story.characters[p];
    if (S.who === E.story.me && c && c.stranger && !place().met.includes(p)) S.who = p; // незнакомец пишет первым
    drawFoot(); draftSoon();
  }
  const ins = makeInsert({ E, S, shelf, face: faceOf, mark, feed: () => feed, room, can, setRoom, hero: () => heroSheet(), draft: () => putDraft(),
    put: (node, { chat: own = true } = {}) => add((at) => E.insert(node, at, own ? (node.t === 'msg' ? chat() : null) : null)),
    change: (row, x) => { S.sel = null; if (act(() => E.change(row, x, mark()))) draw(row.id); else draw('keep'); },
    call: (node) => { const r = act(() => E.call(node, mark(), [T.callYes, T.callNo])); if (!r) return; if (!r.pick) { S.fresh = `i:${r.at.scene}:${r.at.i}`; draw(S.fresh); return; } S.picks[r.at.scene] = 0; S.mark = wayEnd(r.at.scene, 0); S.room = null; draw('p:' + r.at.scene, true); },
    group: (out, n) => {
      const p = place(), r = add((at) => E.group(out, n, at, p.room));
      if (!r) return;
      if (out && feed.rows.some((x) => x.out && x.room === '' && x.look === 'msg')) toast(T.outBelow, { label: T.giveBack, act: undo });
      else if (out) ins.where();
    } });

  // ---------- Сохранение ----------
  const saved = { at: rec.at, now: false, busy: 0, bad: '' };
  let busyTimer = 0;
  function showSaved() {
    const set = (cls, icon, text) => { const k = cls + text; if (st.dataset.k === k) return; st.dataset.k = k; st.className = 'st ' + cls; const i = cls ? 0 : text.indexOf(' '); st.replaceChildren(...(icon ? [ic(icon)] : []), ...(i > 0 ? [h('span', {}, text.slice(0, i)), ' ', h('span', {}, text.slice(i + 1))] : [text])); }; // тесно – видно только «Сохранено», без обрезанного времени
    if (saved.bad) set('bad', 'warn', T.notSaved);
    else if (saved.busy) set('', '', store.freeing() > 3500 ? T.freeing : T.saving); // кончилось место: ждать дольше обычного
    else set('', 'ok', saved.now && Date.now() - saved.at < 60000 ? T.savedNow : T.savedAt(hhmm(saved.at)));
  }
  let turn = 0, rev = rec.base;
  async function save() {
    const n = ++turn, text = E.text;
    keepWait(id, text, rev, store.tab);
    clearTimeout(busyTimer);
    busyTimer = setTimeout(function look() { saved.busy = 1; showSaved(); busyTimer = setTimeout(look, 500); }, 350); // обычно быстрее – слово «Сохраняю» не мелькает
    const r = await store.save(id, text, rec.base, storyInfo(text, E.parsed()));
    if (r.ok) rev = r.rev;
    if (n !== turn) return r; // после этой записи ушла более новая – скажет она
    clearTimeout(busyTimer);
    saved.busy = 0;
    const was = saved.bad;
    saved.bad = r.ok ? '' : r.code;
    if (r.ok) { dropWait(id, store.tab); if (wait) dropFound(wait); tidy(); }
    if (r.ok) { saved.at = r.at || Date.now(); saved.now = true; }
    if (closed) return r;
    if (r.ok) tipIcon();
    showSaved();
    window.onbeforeunload = saved.bad ? (e) => { e.preventDefault(); e.returnValue = ''; } : null;
    if (!r.ok && !was) failSheet();
    if (r.ok && was) toast(T.savedAgain);
    return r;
  }
  // Айфон или Safari на Mac, приложение открыто не с иконки: после первых сообщений – один раз и без шторки, курсор остаётся в поле
  function tipIcon() {
    if (tipB.firstChild || !mayWipe() || storyInfo(E.text, E.parsed()).msgs < 3 || !askOnce()) return;
    const drop = () => { tipB.replaceChildren(); };
    tipB.replaceChildren(h('div', { class: 'o-stripe o-tip', role: 'status' }, ic('home'), h('span', { class: 'm' }, T.iconAsk), h('button', { type: 'button', class: 'o-lk', onclick: async () => {
      const n = (await store.list().catch(() => [])).filter((x) => x.kind === 'own').length;
      if (alive(me) && !hasSheet()) { drop(); msg.blur(); sheet(T.iconTitle, iconParts(store, n)); } // без клавиатуры видны все три шага
    } }, T.iconHow), iconBtn('x', T.iconLater, drop)));
  }
  const tick = setInterval(showSaved, 15000);
  // Лишние фото и звуки – один раз за открытие и только когда текст с экрана уже в базе. past – все тексты с открытия:
  // «Шаг назад» вернёт любой из них, и фото в нём должно быть на месте
  let past = [E.text], tidied = false;
  function tidy() {
    if (tidied || closed) return;
    tidied = true;
    store.media.tidy(id, [], () => ({ names: S.rec ? [S.rec.name] : [], texts: [...past, E.text, ...waitTexts(id)] })).catch(() => {}).then(() => { past = null; });
  }

  // from – слова другой вкладки (wait.js); без них – то, что на экране
  async function saveApart(from = null) {
    const near = (await store.list().catch(() => [])).filter((x) => x.kind === 'own').map((x) => x.title);
    const r = await store.create(otherName(from ? from.text : E.text, near), { icon: rec.icon, hint: rec.hint });
    if (!r.ok) { toast(T.notSaved); return; }
    // вместе с фото и звуками: они лежат у прежней истории
    try {
      const all = await store.media.list(id), used = new Set(usedMedia(from ? parseStory2(from.text).story : E.story, all));
      for (const m of all) if (used.has(m) && !(await store.media.put(r.id, m.bytes, { name: m.name, type: m.type, exact: true })).ok) throw new Error('место');
    } catch (e) { await store.wipe(r.id).catch(() => {}); toast(T.notSaved); return; }
    if (from) dropFound(from); else { window.onbeforeunload = null; saved.bad = ''; dropWait(id, store.tab); }
    toastNext(T.savedAgain);
    go('#own/w/' + r.id, true);
  }
  function failSheet() {
    if (hasSheet()) return;
    if (saved.bad === 'other') { const s = sheet(T.otherTitle, [note(T.otherText), btn(T.otherMine, 'pri', () => { s.close(); saveApart(); }), btn(T.otherTake, '', () => { s.close(); dropWait(id, store.tab); saved.bad = ''; window.onbeforeunload = null; closed = true; leaveScreen(); openWrite(root, store, id); })]); return; }
    if (saved.bad === 'gone') { const s = sheet(T.goneTitle, [note(T.goneText), btn(T.goneMine, 'pri', () => { s.close(); saveApart(); })]); return; }
    const say = h('p', { class: 'o-warnline', role: 'status' }), s = sheet(T.failTitle, [note(saved.bad === 'space' ? T.failText : T.failDb),
      btn(T.failCopy, 'pri', async () => { s.close(); await saveCopy(await store.packOne({ title: E.story.title || NO_TITLE, icon: rec.icon, text: E.text }, id)); }),
      btn(saved.bad === 'space' ? T.failAgain : T.failRetry, '', async (e) => {
        const b = e.currentTarget;
        b.disabled = true; say.textContent = '';
        const r = await save();
        b.disabled = false;
        // не вышло снова – говорим здесь же, шторка остаётся
        if (r.ok) s.close(); else say.textContent = r.code === 'space' ? T.failStill : T.failStillDb;
      }), say]);
  }

  // Недописанные слова: поле внизу и сообщение, которое правят
  let draftTimer = 0;
  function draftNow() {
    const r = S.edit && rowOf(S.edit), ed = view.ed;
    return { id, text: msg.value, who: S.who, author: S.author, picks: S.picks, mark: S.mark, room: S.room, rec: S.rec, at: Date.now(), ed: r && ed && ed.value !== (r.words || '') ? { id: r.id, was: r.words || '', v: ed.value } : null, opt: S.opt && S.opt.typed ? S.opt : null };
  }
  const putDraft = () => { clearTimeout(draftTimer); draftTimer = 0; if (!closed) store.draft.set(id, draftNow()).catch(() => {}); };
  const draftSoon = () => { if (!draftTimer) draftTimer = setTimeout(putDraft, 200); };
  const onHide = () => {
    if (document.visibilityState !== 'hidden' || closed) return;
    try { const d = draftNow(); if (d.text || d.ed || d.opt) localStorage.setItem(FALLBACK, JSON.stringify(d)); else localStorage.removeItem(FALLBACK); } catch (e) { /* нет места – остаётся база */ }
    putDraft();
    if (saved.bad) save();
  };
  document.addEventListener('visibilitychange', onHide);
  const onGone = () => { try { const d = draftNow(); if (!closed && (d.text || d.ed || d.opt)) localStorage.setItem(FALLBACK, JSON.stringify(d)); } catch (e) { /* нет */ } putDraft(); };
  window.addEventListener('pagehide', onGone);

  // Одна правка: удалась – сохраняем, нет – говорим словами. → ответ edit.js или null
  // hint – что именно убрали и куда поставили: отметка остаётся между теми же сообщениями
  function act(fn, hint = null) {
    const was = E.story, r = fn();
    if (!r || !r.ok) { toast(whyNot(r && r.code)); return null; }
    if (r.changed !== false) { if (S.mark) S.mark = carryMark(was, E.story, S.picks, S.mark, hint ? hint(r) : {}); hideToast(); if (past) past.push(E.text); save(); }
    return r;
  }

  // ---------- Лента ----------
  let gap = 0, seenH = 0; // gap – сколько ленты ниже экрана: клавиатура открылась – низ остаётся на месте
  const measure = () => { gap = Math.max(0, feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight); seenH = feedEl.clientHeight; };
  feedEl.addEventListener('scroll', () => { if (feedEl.clientHeight === seenH) measure(); if (!bgWait) bgWait = requestAnimationFrame(paintBg); }, { passive: true });
  // фон чата – тот, что стоит у последней видимой строки: крутишь ленту – меняется, как при чтении
  let bgWait = 0;
  function paintBg() {
    bgWait = 0;
    paintEnd();
    if (closed || !feed) return;
    let name = '';
    if (feed.rows.some((r) => r.bg)) { const y = feedEl.getBoundingClientRect().bottom - 20; for (let j = feed.rows.length - 1; j >= 0; j--) { const el = view.el(feed.rows[j].id); if (el && (el.getBoundingClientRect().top < y || !j)) { name = feed.rows[j].bg; break; } } }
    const url = name ? shelf.url(name) : '';
    if (bgEl.dataset.u === url) return;
    bgEl.dataset.u = url;
    bgEl.style.backgroundImage = url ? `linear-gradient(rgba(11,18,27,.4), rgba(11,18,27,.4)), url("${url}")` : '';
  }
  // «Писать в конце» над полем – когда саму отметку на экране не видно: у неё такая же кнопка
  function paintEnd() {
    const m = !closed && feed && S.mark && !S.sel && !S.move && !S.panel ? view.el('mark') : null, f = feedEl.getBoundingClientRect(), r = m && m.getBoundingClientRect(), hide = !m || (r.bottom > f.top + 30 && r.top < f.bottom - 30);
    if (endB.classList.contains('o-hide') === hide) return;
    const low = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 4; // лента в конце – там и остаётся
    endB.classList.toggle('o-hide', hide);
    feedEl.classList.toggle('endb', !hide); // место внизу: последнее сообщение не под кнопкой
    if (low) feedEl.scrollTop = feedEl.scrollHeight;
    measure();
  }
  function toEnd() { S.mark = S.room = null; draw('end'); draftSoon(); }
  const ro = new ResizeObserver(() => {
    if (feedEl.clientHeight === seenH) return;
    feedEl.scrollTop = feedEl.scrollHeight - feedEl.clientHeight - gap;
    seenH = feedEl.clientHeight;
    keepSight();
    paintEnd();
  });
  ro.observe(feedEl);
  function showEl(el, pad = 10) {
    if (!el) return;
    const f = feedEl.getBoundingClientRect(), r = el.getBoundingClientRect(), up = foot.querySelector('.o-toast'), low = up ? up.getBoundingClientRect().top : f.bottom;
    if (r.bottom > low - pad) feedEl.scrollTop += Math.min(r.bottom - low + pad, r.top - f.top - pad);
    else if (r.top < f.top + pad) feedEl.scrollTop += r.top - f.top - pad;
    measure();
  }
  // то, с чем сейчас работают, всегда видно над клавиатурой
  let said = ''; // только что написанное: клавиатура открылась или поле стало ниже – оно остаётся на экране, пока ленту не тронули
  for (const e of ['touchmove', 'wheel']) feedEl.addEventListener(e, () => { said = ''; }, { passive: true });
  function keepSight() { if (S.edit) showEl(view.el(S.edit)); else if (kb()) { if (S.mark && view.el('mark')) showMark(); else if (said) showEl(view.el(said), 6); } }
  // место для нового – не у самого края: видно и что до него, и что после
  const showMark = () => showEl(view.el('mark'), Math.round(feedEl.clientHeight * 0.32));

  // how: 'end' – в конец, 'keep' – не двигать, иначе ключ строки: показать её; top – ставить её у верха
  function draw(how = 'keep', top = false) {
    said = '';
    const f0 = feedEl.getBoundingClientRect();
    const held = how === 'keep' ? [...box.children].filter((x) => { const r = x.getBoundingClientRect(); return r.bottom > f0.top && r.top < f0.bottom; }).map((el) => ({ el, y: el.getBoundingClientRect().top })) : [];
    feed = buildFeed(E.story, S.picks);
    const huge = feed.rows.length > HUGE;
    box.classList.toggle('huge', huge);
    if (S.mark) {
      S.mark = goodMark(E.story, feed, S.mark);
      if (S.mark && S.mark.scene === feed.tail.scene && S.mark.after >= feed.tail.after) S.mark = null;
    }
    for (const k of ['sel', 'edit', 'move']) if (S[k] && !rowOf(S[k])) S[k] = null;
    const empty = !feed.rows.some((r) => r.t !== 'item' || r.look !== 'pill'), hint = rec.hint || {};
    view.draw(feed, E.story, S, empty ? [hint.odd ? `${T.hintFirst} Например: «${hint.odd}»` : T.hintFirst, ...(hint.odd ? [] : [T.hintSample]), ...(hint.ban ? [T.hintBan(hint.ban)] : [])] : null);
    S.fresh = null;
    if (how === 'end') {
      feedEl.style.paddingBottom = ''; // место под прошлой плашкой (ui.js, toast)
      feedEl.scrollTop = feedEl.scrollHeight;
      if (huge) requestAnimationFrame(() => { if (!closed) { feedEl.scrollTop = feedEl.scrollHeight; measure(); } }); // высота строк у низа стала настоящей
    }
    else if (how === 'keep') { const a = held.find((x) => x.el.isConnected); if (a) feedEl.scrollTop += a.el.getBoundingClientRect().top - a.y; }
    else { const el = view.el(how); if (el && top) feedEl.scrollTop += el.getBoundingClientRect().top - feedEl.getBoundingClientRect().top - 8; else showEl(el); }
    measure();
    paintBg();
    drawHead();
    drawFoot();
  }

  const kb = () => (document.activeElement === msg || (!!view.ed && document.activeElement === view.ed)) && !kbDown;
  function drawHead() {
    title.textContent = titleShown(E.story.title);
    drawChat();
    undoB.disabled = !E.canUndo;
    showSaved();
    modes.classList.toggle('off', S.panel || (kb() && !desktop()));
    me.classList.toggle('kb', S.panel || (kb() && !desktop()));
    pathsB.classList.toggle('o-hide', !feed.rows.some((r) => r.t === 'pick'));
    const s = stripe();
    if (!!s !== !!net.firstChild) net.replaceChildren(...(s ? [s] : []));
    // где пишем: полоса пути
    const lane = (S.mark || feed.tail) && feed.laneOf.get((S.mark || feed.tail).scene);
    const k = lane ? `${lane.scene}|${lane.opt}|${lane.label}|${lane.total}` : '';
    if (pathbar.dataset.k === k) return;
    pathbar.dataset.k = k;
    if (!lane) { pathbar.replaceChildren(); return; }
    const next = (lane.opt + 1) % lane.total, pid = 'p:' + lane.scene;
    pathbar.replaceChildren(h('nav', { class: 'o-pathbar', style: `--pc:${pathColor(lane.opt)}` }, h('i'), h('span', { class: 'now' }, T.wayHere(lane.opt + 1, lane.fresh ? '' : lane.label)),
      h('button', { type: 'button', class: 'oth', onclick: () => openWay(rowOf(pid), next) }, T.wayOther)));
  }

  // Чат этой истории: на двоих картинка – у второго героя, в группе – своя
  const second = () => (E.story.isGroup ? '' : E.story.others[0] || '');
  const chatAva = (cls = '') => { const st = E.story, n = second(); return n ? ava(n, colorOf(st, n), cls, faceOf(n)) : ava(st.chatTitle || '?', '#5c6bc0', cls, picOf(st.chatAvatar)); };
  const inChat = () => E.story.charOrder.filter((n) => !E.story.isGroup || !E.story.characters[n].outside);
  function drawChat() {
    const st = E.story, n = second(), k = JSON.stringify([st.chatTitle, st.isGroup, n, n && colorOf(st, n), n ? faceOf(n) : picOf(st.chatAvatar), inChat().length]);
    if (chatB.dataset.k === k) return;
    chatB.dataset.k = k;
    chatB.setAttribute('aria-label', `${T.chatTitle}: ${st.chatTitle}`);
    chatB.replaceChildren(chatAva(), h('span', { class: 'm' }, h('b', {}, st.chatTitle), h('small', {}, T.chatCard(st.isGroup, inChat().length))), ic('edit', 20));
  }

  // ---------- Низ: кто пишет ----------
  // у каждого имени – «⋯»: имя, картинка и цвет героя
  const chips = (cur, fn, list = E.story.charOrder) => list.map((n) => { const c = colorOf(E.story, n), on = n === cur ? ' on' : ''; return h('span', { class: 'o-chw' + on, style: `--hc:${c}` }, h('button', { type: 'button', class: 'o-chip' + on, 'aria-pressed': String(n === cur), onclick: () => fn(n) }, ava(n, c, '', faceOf(n)), h('span', { class: 't' }, n)), h('button', { type: 'button', class: 'o-chd', 'aria-label': T.heroMore(n), onclick: () => heroEdit(n) }, ic('dots', 19))); });
  const showChip = (row) => { const on = row.querySelector('.on'); if (on) { const a = on.getBoundingClientRect(), b = row.getBoundingClientRect(), au = row.querySelector('.o-auw'), left = au ? au.getBoundingClientRect().right : b.left; if (au && au.contains(on)) return; if (a.right + row.scrollLeft <= b.right - 8) row.scrollLeft = 0; else if (a.right > b.right - 8) row.scrollLeft += a.right - b.right + 12; else if (a.left < left) row.scrollLeft += a.left - left - 8; } };
  // «Автор» – первым, отдельно от героев: на месте, сколько бы их ни было
  const authorChip = (on, fn) => h('span', { class: 'o-auw' }, h('button', { type: 'button', class: 'o-chip au' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: fn }, ic('text', 20), E.story.charOrder.some(likeAuthor) ? T.authorYes : T.authorChip)); // героя уже зовут «Автор» – две одинаковые кнопки рядом путают
  function drawFoot() {
    const mode = S.move ? 'move' : S.sel ? 'sel' : 'write';
    comp.classList.toggle('o-hide', mode !== 'write');
    acts.classList.toggle('o-hide', mode === 'write');
    finB.classList.toggle('o-hide', mode !== 'write'); // правят сообщение – «Готово» одно, внизу
    if (mode === 'write') {
      if (S.room && !E.story.charOrder.includes(S.room)) S.room = null;
      const here = inRoom(), r = room(), part = E.story.isGroup || !!r;
      if (!here.includes(S.who)) S.who = r && here.includes(r) ? r : E.story.me;
      const k = JSON.stringify([S.who, S.author, E.story.charOrder.some(likeAuthor), part && r, part, here.map((n) => [n, colorOf(E.story, n), faceOf(n)])]);
      if (who.dataset.k !== k) {
        who.dataset.k = k;
        const x = who.scrollLeft;
        who.replaceChildren(authorChip(S.author, () => pickAuthor()), ...(part ? [h('button', { type: 'button', class: 'o-chip room' + (r ? ' priv' : ''), 'aria-label': `${T.whereTitle}: ${r ? T.privateOf(E.story.me, r) : T.whereAll}`, onclick: () => { msg.blur(); ins.where(); } }, ic(r ? 'one' : 'group', 21), r ? T.chipPrivate : T.chipAll)] : []), ...chips(S.author ? null : S.who, setWho, here), h('button', { type: 'button', class: 'o-chip add', 'aria-label': T.heroNew, onclick: () => heroSheet() }, ic('plus', 20)));
        who.scrollLeft = x;
        showChip(who);
        inp.style.setProperty('--hc', S.author ? '#9fb0c1' : colorOf(E.story, S.who));
        inp.classList.toggle('me', !S.author && S.who === E.story.me);
        inp.classList.toggle('au', S.author);
        // личка: видно, кто кому пишет
        inp.classList.toggle('priv', !!r && !S.author);
        msg.placeholder = S.author ? T.authorWrites : r ? T.writesTo(S.who, S.who === r ? E.story.me : r) : T.writes(S.who);
        msg.setAttribute('aria-label', S.author ? T.authorWrites : `${T.message}. ${r ? T.privateOf(E.story.me, r) + '. ' : ''}${T.writes(S.who)}`);
      }
      sendB.disabled = !clean(msg.value);
      return;
    }
    const b = (icon, label, fn, cls = '', long = '') => h('button', { type: 'button', class: cls, 'aria-label': long || null, onclick: fn }, ic(icon), label);
    const two = (words) => h('span', { class: 'two' }, words); // в две строки
    if (mode === 'move') { acts.replaceChildren(h('div', { class: 'o-acts' }, b('x', T.noMove, () => { S.move = null; draw(); }))); return; }
    const r = rowOf(S.sel), said = r.t === 'item' ? innerNode(r.node) : null, isAuthor = !!said && said.t === 'author', msgRow = r.t === 'item' && (r.look === 'msg' || isAuthor);
    const edit = ins.editOf(r), st = E.story, inHere = st.charOrder.filter((n) => n === r.who || n === st.me || (r.room ? n === r.room : !st.characters[n].outside));
    const line = msgRow || edit ? h('div', { class: 'o-who', role: 'group', 'aria-label': msgRow ? T.who : null }, edit ? h('button', { type: 'button', class: 'o-chip act', onclick: () => { stopSound(); edit(); } }, ic('edit', 19), T.change) : null, isAuthor || (msgRow && said.kind === 'text') ? authorChip(isAuthor, () => { if (!isAuthor) speak(''); }) : null, msgRow ? chips(isAuthor ? null : r.who, (n) => (isAuthor ? speak(n) : setAuthor(n)), inHere) : null) : null;
    acts.replaceChildren(...(line ? [line] : []), h('div', { class: 'o-acts' },
      b('trash', T.del, () => remove(), 'del'),
      r.t === 'item' && !r.fixed ? b('move', T.move, () => { const rid = S.sel; endEdit(); S.move = rid; draw(rid); showEl(view.el(rid), Math.round(feedEl.clientHeight * 0.4)); }) : null,
      r.t === 'opt' ? null : b('up1', two(T.above), () => putMark(-1), '', T.above), r.t === 'end' ? null : b('dn1', two(T.below), () => putMark(0), '', T.below), b('ok', T.done, () => endEdit(true), 'ok')));
    if (line) showChip(line);
  }
  function setWho(n) { S.who = n; S.author = false; drawFoot(); draftSoon(); }
  function pickAuthor() { S.author = true; drawFoot(); draftSoon(); }

  // ---------- Поля и клавиатура ----------
  const grow = (el, max = 1e4) => {
    const y = feedEl.scrollTop, g = gap;
    el.style.height = 'auto'; el.style.height = Math.min(max, Math.max(el === msg ? 44 : 0, el.scrollHeight + (el === msg ? 3 : 0))) + 'px';
    if (el === msg) el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
    // поле внизу на миг стало ниже – лента успела съехать: возвращаем её низ на место
    if (el === msg) { feedEl.scrollTop = feedEl.scrollHeight - feedEl.clientHeight - g; gap = g; seenH = feedEl.clientHeight; } else if (feedEl.scrollTop !== y) feedEl.scrollTop = y;
  };
  // Enter: на айфоне – keydown, на Android – только beforeinput с переводом строки, на старых – уже готовый перевод строки
  function bindField(el, enter) {
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); enter(); } });
    let broke = false;
    el.addEventListener('beforeinput', (e) => { broke = e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph'; if (broke && e.cancelable && !shift) { e.preventDefault(); broke = false; enter(); } });
    let shift = false;
    el.addEventListener('keydown', (e) => { shift = e.shiftKey; });
    el.addEventListener('keyup', (e) => { shift = e.shiftKey; });
    el.addEventListener('input', () => {
      if (broke && !shift) { broke = false; const c = el.selectionStart; if (el.value[c - 1] === '\n') { el.value = el.value.slice(0, c - 1) + el.value.slice(c); enter(); return; } }
      grow(el, el === msg ? 112 : 1e4);
      if (el === msg) sendB.disabled = !clean(el.value); else keepSight();
      draftSoon();
    });
  }
  bindField(msg, () => send());
  let kbDown = false, maxH = viewH();
  me.addEventListener('focusin', (e) => {
    if (e.target !== msg && e.target !== view.ed) return;
    kbDown = false;
    if (S.panel) { S.panel = false; drawPanel(); }
    drawHead(); keepSight();
  });
  me.addEventListener('focusout', () => setTimeout(() => { if (alive(me) && feed) { drawHead(); if (!S.edit) putDraft(); } }, 0));
  let lastH = viewH();
  // Android прячет клавиатуру кнопкой «назад», а курсор в поле остаётся: видимая часть снова полная
  onSize(() => {
    const n = viewH();
    if (n > maxH) maxH = n;
    if (n < lastH - 80) { kbDown = false; kbH = maxH - n; } else if (n > lastH + 80 && n >= maxH - 60) kbDown = true;
    lastH = n;
    if (feed) drawHead();
  });
  let kbH = 0;
  // курсор в поле – сразу, пока айфон считает это нажатием: иначе клавиатура не откроется
  const focus = (el) => { if (!el) return; el.focus({ preventScroll: true }); const n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) { /* не страшно */ } };

  // ---------- Новое сообщение ----------
  function add(fn, how) {
    const at = mark(), had = !!S.mark, r = act(() => fn(at));
    if (!r) return null;
    S.mark = had ? { scene: r.at.scene, after: r.at.i } : null;
    S.fresh = `i:${r.at.scene}:${r.at.i}`;
    const key = S.fresh;
    S.room = null; // чат теперь – тот, где новое и встало
    draw(how || (S.mark ? 'mark' : 'end'));
    if (how) return r;
    // метку рисуем не всегда (конец пути – сразу над «Что дальше?»): тогда показываем само новое сообщение
    if (!S.mark) showNew(); else if (!view.el('mark')) showEl(view.el(key), 6);
    said = key;
    return r;
  }
  // путь не последний на экране – новое может быть не в самом низу ленты
  function showNew() { const t = feed.tail, el = view.el(`i:${t.scene}:${t.after}`); if (el) showEl(el, 6); }
  function send() {
    const words = msg.value;
    if (!clean(words) || (!S.author && !can(S.who))) return;
    const was = S.room, r = add((at) => (S.author ? E.insert({ t: 'author', text: clean(words) }, at) : E.say(S.who, words, at, chat())));
    if (!r) return;
    if (S.author && was !== null) { S.room = was; drawFoot(); } // чат, который выбрали сами, ждёт следующего сообщения
    msg.value = '';
    grow(msg, 112);
    keepSight(); // длинные слова: поле было выше, лента – ниже
    sendB.disabled = true;
    putDraft();
  }

  // ---------- Правка сообщения ----------
  let back2msg = false; // до правки писали в поле – после «Готово» клавиатура остаётся
  function tap(rid) {
    if (S.move) return;
    const typing = document.activeElement === msg;
    if (S.edit || S.sel) endEdit();
    const r = rowOf(rid);
    if (!r) return;
    hideToast();
    back2msg = typing;
    if (S.panel) { S.panel = false; drawPanel(); }
    S.sel = rid;
    S.edit = r.words != null ? rid : null;
    if (S.edit) { const keep = comp.classList; draw('keep'); keep.remove('o-hide'); focus(view.ed); drawFoot(); grow(view.ed); drawHead(); showEl(view.el(rid)); } else { if (typing) msg.blur(); draw(rid); }
  }
  // слова из поля – в историю; само поле остаётся
  function commit() {
    const r = S.edit && rowOf(S.edit), ed = view.ed;
    if (!r || !ed || !clean(ed.value) || clean(ed.value) === (r.words || '')) return;
    act(() => E.words(r, ed.value, mark()));
  }
  function endEdit(finish = false) {
    if (!S.sel && !S.edit) return;
    commit();
    const keep = finish && back2msg;
    if (keep) { comp.classList.remove('o-hide'); focus(msg); }
    S.sel = S.edit = null;
    back2msg = false;
    draw('keep');
    putDraft();
  }
  function tapAway() {
    if (S.sel || S.edit) endEdit();
    else if (document.activeElement === msg) msg.blur();
    else if (S.panel) { S.panel = false; drawPanel(); draw(); }
  }
  // уходим с экрана или меняем его: всё начатое – записать
  const settle = () => { stopSound(); endEdit(); if (S.move) S.move = null; if (S.panel) { S.panel = false; drawPanel(); } };
  function setAuthor(n) { const r = rowOf(S.sel); if (r.who === n) return; if (act(() => E.who(r, n, mark()))) { draw('keep'); showEl(view.el(S.sel)); } }

  // «Автор» у сообщения и герой у слов автора: слова из поля сначала записываем, курсор остаётся
  function speak(n) {
    const typing = !!view.ed && document.activeElement === view.ed;
    commit();
    const r = rowOf(S.sel), at = placeAt(feed, { scene: r.scene, after: r.i - 1 }), p = at.room || (E.story.isGroup ? '' : E.story.charOrder.find((x) => x !== E.story.me) || ''), c = p && E.story.characters[p];
    if (n && !p && at.out) { toast(T.wherePick); return; }
    if (n && n === E.story.me && c && c.stranger && !at.met.includes(p)) { toast(T.strangerFirst(n, p)); return; }
    const d = act(() => E.speak(r, n, mark()));
    if (!d) return;
    S.sel = S.edit = `i:${d.at.scene}:${d.at.i}`;
    draw('keep');
    if (typing) focus(view.ed);
    showEl(view.el(S.sel));
  }

  function remove() {
    const r = rowOf(S.sel);
    if (r.t === 'pick') { dropPick(r); return; }
    S.edit = S.sel = null;
    const backs = () => (E.text.match(/^\s*\[вернули /gim) || []).length, had = r.node && r.node.t === 'removed' ? backs() : 0;
    if (!act(() => E.remove(r, mark()), () => ({ gone: r.t === 'item' ? r : null }))) { draw(); return; }
    back2msg = false;
    draw('keep');
    stopSound();
    toast(r.t === 'end' ? T.gone.end : r.look === 'msg' ? T.gone.msg : r.sound ? T.gone.sound : had > backs() ? T.gone.pair : T.gone.other, { label: T.giveBack, act: undo });
  }
  function undo() {
    settle();
    const was = E.story, r = E.undo();
    if (!r) return;
    hideToast();
    save();
    const b = r.op && r.op.back;
    S.room = null;
    // отметку после той правки поставили сами – держится она, иначе – та, что была до правки
    if (S.mark && S.mark.hand && E.story.scenes[S.mark.scene]) S.mark = Object.assign(carryMark(was, E.story, S.picks, S.mark), { hand: true });
    else S.mark = b && E.story.scenes[b.scene] ? b : null;
    draw('keep');
    keepSight();
  }
  function redo() { settle(); const was = E.story; if (E.redo()) { if (S.mark) S.mark = carryMark(was, E.story, S.picks, S.mark); hideToast(); save(); draw('keep'); } }
  // «Вписать выше», «Вписать ниже»: метка встаёт рядом, клавиатура открыта
  function putMark(d) {
    const r = rowOf(S.sel);
    let m = { scene: r.scene, after: r.i + d };
    if (d === 0 && (r.t === 'opt' || r.t === 'pick')) { const first = [...feed.laneOf].find(([, l]) => l && l.scene === r.scene); m = first ? { scene: first[0], after: -1 } : null; }
    commit();
    comp.classList.remove('o-hide');
    focus(msg);
    S.sel = S.edit = null; back2msg = false;
    S.mark = m && Object.assign(m, { hand: true }); S.room = null;
    draw('keep');
    if (S.mark) showMark(); else draw('end');
  }
  function moveTo(to) {
    const r = rowOf(S.move);
    S.move = null;
    const hid = () => feed.rows.filter((x) => x.out && x.room === '' && x.look === 'msg').length, had = hid();
    const d = act(() => E.move(r, to, mark()), (x) => ({ gone: r, put: x.at }));
    if (!d) { draw(); return; }
    draw(`i:${d.at.scene}:${d.at.i}`);
    toast(hid() > had ? T.outBelow : T.moved, { label: T.giveBack, act: undo });
    showEl(view.el(S.sel) || view.el(`i:${d.at.scene}:${d.at.i}`)); // перенесённое – не под плашкой
  }

  // ---------- Выбор и пути ----------
  // конец пути opt выбора scene: туда встаёт новое
  function wayEnd(scene, opt) {
    feed = buildFeed(E.story, S.picks);
    let k = null;
    for (const [key, l] of feed.laneOf) if (l && l.scene === scene && l.opt === opt) k = key;
    return k ? endOf(k) : null;
  }
  function openWay(r, n) { settle(); hideToast(); S.room = null; S.picks[r.scene] = n; S.mark = wayEnd(r.scene, n); draw('p:' + r.scene, true); draftSoon(); }
  function addChoice(at) {
    settle(); S.room = null;
    const r = act(() => E.choice(at));
    if (!r) return;
    S.picks[r.at.scene] = 0;
    S.mark = wayEnd(r.at.scene, 0);
    draw('p:' + r.at.scene, true);
    optSheet(r.at.scene, 0, null, true);
  }
  function addWay(r) {
    settle();
    const n = r.options.length;
    if (!act(() => E.addWay(r, mark()))) return;
    S.picks[r.scene] = n;
    S.mark = wayEnd(r.scene, n);
    draw('p:' + r.scene, true);
    optSheet(r.scene, n);
  }
  // typed – слова, которые набрали до того, как страницу закрыли; both – новый выбор: за первой кнопкой сразу вторая
  function optSheet(scene, n, typed = null, both = false) {
    settle(); draw('keep');
    const r = rowOf('p:' + scene), node = innerNode(E.story.scenes[scene].items[r.i]), o = node.options[n], fresh = r.options[n].fresh;
    const own = o.msgs && o.msgs.length ? o.msgs[0].text : '', more = o.msgs ? o.msgs.length - 1 : 0, hero = E.story.me;
    const w = field(T.optWords, { value: typed ? typed.label : fresh ? '' : o.label + (o.desc ? ` (${o.desc})` : ''), enterkeyhint: both && !n ? 'next' : 'done', maxlength: '120' }), first = both && !n; // первая из двух: дальше сразу вторая
    const s2 = field(T.optSays(hero), { value: typed ? typed.says : own, placeholder: T.optSame, rows: '1', enterkeyhint: 'done', maxlength: '4000' }, 'textarea');
    // поле одно: что уйдёт в чат – тихой строкой, второе поле открывают, когда нужны другие слова
    let two = !!typed && (typed.open || clean(typed.says) !== own);
    const quiet = h('div', { class: 'o-says' }, h('p', { class: 'o-note' }, own ? T.optGoes(own, more) : o.msgs && !o.msgs.length && !fresh ? T.optNone : T.optSameAs(hero)),
      h('button', { type: 'button', class: 'o-lk', onclick: () => { two = true; paintTwo(); keep(); focus(s2.input); tall(); } }, own ? T.change : T.optOther));
    const okB = btn(first ? T.next : T.done, 'pri', () => done()); // сразу под полем: клавиатура её не закрывает
    const warn = h('p', { class: 'o-warnline sayit o-hide', role: 'status' }); // первая кнопка без слов: дальше не пускаем
    w.input.addEventListener('input', () => warn.classList.add('o-hide'));
    const paintTwo = () => { s2.el.classList.toggle('o-hide', !two); quiet.classList.toggle('o-hide', two); if (okB.parentNode) (two ? s2.el : warn).after(okB); };
    const tall = () => { s2.input.style.height = 'auto'; s2.input.style.height = s2.input.scrollHeight + 2 + 'px'; };
    const keep = () => { if (S.opt) { Object.assign(S.opt, { label: w.input.value, says: s2.input.value, open: two, typed: true }); draftSoon(); } };
    let drop = false;
    // «Готово» и Enter; следующая шторка открывается в тот же миг нажатия – клавиатура айфона остаётся
    const done = () => {
      if (first && !clean(w.input.value)) { warn.textContent = T.optEmpty; warn.classList.remove('o-hide'); focus(w.input); w.el.scrollIntoView({ block: 'nearest' }); return; }
      s.close(); if (first && alive(me)) optSheet(scene, 1, null, true);
    };
    const tr = r.call ? null : trustPart(scene, r, n);
    const s = sheet(both ? T.optTitleOf(n + 1, 2) : T.optTitle(n + 1), [w.el, warn, okB, quiet, s2.el, ...(tr ? tr.els : []), btn(T.optDrop, 'txt rd', () => { drop = true; s.close(); dropWay(scene, n); })], {
      onClose: () => {
        S.opt = null; draftSoon();
        if (drop) return;
        const label = clean(w.input.value), says = clean(s2.input.value), t = tr ? tr.get() : {};
        if (!label && fresh && !says && !t.lock && !(t.gives || []).length) return;
        act(() => E.option(rowOf('p:' + scene), n, Object.assign({ label, send: says }, t), mark()));
        draw('keep');
      },
    });
    paintTwo();
    S.opt = { scene, n, was: o.label, label: w.input.value, says: s2.input.value, open: two, typed: !!typed };
    for (const x of [w.input, s2.input]) x.addEventListener('input', keep);
    for (const x of [w.input, s2.input]) x.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (x === w.input && two && !clean(s2.input.value)) focus(s2.input); else done(); } });
    s2.input.addEventListener('input', tall);
    // два поля на маленьком экране: клавиатура встала – кнопка под вторым полем видна
    s2.input.addEventListener('focus', () => setTimeout(() => { if (s.open) okB.scrollIntoView({ block: 'nearest' }); }, 320));
    if (two) tall();
    if (fresh) focus(w.input);
  }
  // «Открывается не всем» и «Меняет доверие» в шторке кнопки → { els, get() → { lock, gives } }
  function trustPart(scene, r, n) {
    const st = E.story, was = r.options[n].trust, all = trusters(st);
    if (was.odd) return { els: [note(T.lockOdd)], get: () => ({}) };
    if (!all.length) return null;
    let lock = was.lock ? Object.assign({}, was.lock) : null;
    const gives = new Map(was.gives.map((g) => [g.who, g.delta])), warn = h('p', { class: 'o-warnline', role: 'status' });
    const boxL = h('div', { class: 'o-box' }), boxG = h('div', { class: 'o-box' }), say = h('p', { class: 'o-note' });
    const words = field(T.lockSee, { value: lock ? lock.words || T.lockWords(lock.who) : '', maxlength: '60', enterkeyhint: 'done' });
    words.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); words.input.blur(); } });
    const tell = () => { const from = trustFrom(st, scene, lock.who), s = lockState(st, scene, lock); say.textContent = [from.length ? T.lockFrom(lock.who, from) : '', s === 'some' ? T.lockSome(from.length) : s === 'all' ? T.lockEvery : from.length ? T.lockNever : lock.min <= START ? T.lockNever : T.lockNoWay(lock.who)].filter(Boolean).join(' '); };
    function paint() {
      boxL.classList.toggle('o-hide', !lock);
      if (!lock) return;
      boxL.replaceChildren(h('p', {}, T.lockWho), choose(all, lock.who, (x) => { if (words.input.value === T.lockWords(lock.who)) words.input.value = T.lockWords(x); lock.who = x; tell(); }, T.lockWho), stepper(T.lockMin, T.lockMinText, lock.min, 1, 10, (v) => { lock.min = v; tell(); }), words.el, say);
      tell();
    }
    const swL = toggle(T.lockOn, T.lockOnText, !!lock, (v) => {
      if (v && r.options.every((o, j) => j === n || o.trust.lock || o.trust.odd)) { warn.textContent = T.lockAll; return false; }
      warn.textContent = '';
      lock = v ? { who: all[0], min: 7, words: '' } : null;
      if (v) words.input.value = T.lockWords(all[0]);
      paint();
      return true;
    });
    const swG = toggle(T.gives, T.givesText, gives.size > 0, (v) => { if (!v) gives.clear(); else if (all.length === 1) gives.set(all[0], 2); paintG(v); return true; });
    const paintG = (on) => { boxG.classList.toggle('o-hide', !on); boxG.replaceChildren(...all.map((x) => stepper(x, '', gives.get(x) || 0, -5, 5, (v) => { if (v) gives.set(x, v); else gives.delete(x); }, (v) => (v > 0 ? '+' + v : String(v).replace('-', '–'))))); };
    paint(); paintG(gives.size > 0);
    return { els: [swL.el, warn, boxL, swG.el, boxG], get: () => ({ lock: lock ? { who: lock.who, min: lock.min, words: clean(words.input.value).replace(/\s+/g, ' ') || T.lockWords(lock.who) } : null, gives: [...gives].map(([w, d]) => ({ who: w, delta: d })) }) };
  }
  function askThen(q, text, yes, fn) { const s = sheet(q, [text ? note(text) : '', btn(yes, 'red', () => { s.close(); fn(); }), btn(T.keepIt, 'txt', () => s.close())].filter(Boolean)); }
  function dropWay(scene, n) {
    const r = rowOf('p:' + scene);
    if (r.options.length < 3) { toast(T.two); return; }
    const lost = E.lost({ act: 'dropWay', scene, item: r.i, opt: n });
    const go_ = () => {
      if (!act(() => E.dropWay(rowOf('p:' + scene), n, mark()))) return;
      S.picks[scene] = 0; S.mark = wayEnd(scene, 0);
      draw('p:' + scene, true);
      toast(T.optGone, { label: T.giveBack, act: undo });
    };
    if (lost > 0) askThen(T.dropWayAsk(lost), '', T.del, go_); else go_();
  }
  function dropPick(r) {
    settle(); draw('keep');
    r = rowOf('p:' + r.scene);
    const lost = E.lost({ act: 'dropChoice', scene: r.scene, item: r.i });
    const go_ = () => {
      if (!act(() => E.remove(rowOf(r.id), mark()))) return;
      delete S.picks[r.scene]; S.mark = null;
      draw('keep');
      toast(T.gone.pick, { label: T.giveBack, act: undo });
    };
    if (lost > 0) askThen(T.dropPickAsk(lost), T.dropPickText, T.del, go_); else go_();
  }

  // ---------- «+» ----------
  function togglePanel() {
    if (S.panel) { S.panel = false; focus(msg); drawPanel(); draw(S.mark ? 'mark' : 'keep'); return; }
    const open = () => { S.panel = true; drawPanel(); drawHead(); };
    if (!kb() || desktop()) { open(); return; }
    // клавиатура уезжает не сразу: панель встаёт на её место, когда экран снова полный
    msg.blur();
    let done = false;
    const once = () => { if (done || !alive(me)) return; done = true; open(); };
    const t = setTimeout(once, 260);
    (window.visualViewport || window).addEventListener('resize', () => { clearTimeout(t); once(); }, { once: true });
  }
  function drawPanel() {
    panel.classList.toggle('o-hide', !S.panel);
    paintEnd();
    plusB.replaceChildren(ic(S.panel ? 'x' : 'plus', 26));
    plusB.setAttribute('aria-label', S.panel ? T.close : T.add);
    if (!S.panel) { panel.replaceChildren(); return; }
    panel.style.height = Math.round(Math.max(200, Math.min(372, kbH || 372, viewH() * 0.52))) + 'px';
    const k = (icon, label, fn) => h('button', { type: 'button', onclick: fn }, ic(icon), label), at = mark();
    const shut = (fn) => () => { S.panel = false; drawPanel(); drawHead(); fn(); };
    const quick = (node) => shut(() => { if (node.t !== 'msg' || can(node.who)) add((m) => E.insert(node, m, node.t === 'msg' ? chat() : null)); }), out = place().out;
    const big = (icon, label, cls, fn) => h('button', { type: 'button', class: 'o-tile ' + cls, onclick: fn }, ic(icon, 27), label);
    panel.replaceChildren(
      h('div', { class: 'o-tiles' }, big('photo', T.addPhoto, '', () => { if (hero() && can(S.who)) shut(() => ins.photo())(); }), big('sound', T.addSound, '', shut(() => ins.sound())), big('fork', T.addPick, 'au', () => addChoice(mark())), big('one', T.addRoom, 'tl', shut(() => ins.where()))),
      h('h3', {}, T.gSend), h('div', { class: 'o-kinds' }, k('mic', T.gVoice, () => { if (hero()) shut(() => ins.voice())(); }), k('call', T.gCall, shut(() => ins.call())), k('gone', T.gDeleted, () => { if (hero()) quick({ t: 'msg', who: S.who, kind: 'deleted', text: '', file: '' })(); }), k('dots', T.gTyping, () => { if (hero()) quick({ t: 'typing', sec: 3 })(); })),
      h('h3', {}, T.gScare), h('div', { class: 'o-kinds' }, k('bg', T.gBack, shut(() => ins.back())), k('door', T.gDoor, shut(() => ins.door())), k('shake', T.gShake, quick({ t: 'effect', name: 'тряска' }))),
      h('h3', {}, T.gStory), h('div', { class: 'o-kinds' }, k('clock', T.gTime, () => timeSheet()), k('text', T.gAuthor, () => { S.panel = false; drawPanel(); pickAuthor(); drawHead(); focus(msg); }), E.story.isGroup ? k('exit', T.gInOut, () => inOutSheet()) : null, E.story.isGroup ? k(out ? 'group' : 'gone', out ? T.gIn : T.gOut, shut(() => ins.inOut(!out))) : null,
        E.canEnd(at) ? k('flag', T.gEnd, () => { S.panel = false; drawPanel(); const m = mark(); if (act(() => E.end(m.scene, T.endName, m))) { draw('end'); } }) : null));
  }
  function form(titleText, body, ok, fn, onClose = null) {
    const f = () => { const r = fn(); if (r !== false) s.close(); };
    const s = sheet(titleText, [...body, btn(ok, 'pri', f)], { onClose });
    for (const x of s.panel.querySelectorAll('input')) x.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); f(); } });
    return s;
  }
  function timeSheet() {
    S.panel = false; drawPanel();
    // время последнего сообщения перед меткой, иначе – сейчас
    const m = mark();
    let last = '';
    for (const r of feed.rows) { if (r.t === 'item' && r.node.t === 'time' && /^\d{1,2}:\d{2}$/.test(r.text)) last = r.text.padStart(5, '0'); if (r.scene === m.scene && r.i >= m.after) break; }
    const f = field(T.gTime, { type: 'time', value: last || hhmm(Date.now()) });
    form(T.timeTitle, [f.el, note(T.timeText)], T.put, () => { const v = f.input.value; if (!/^\d{2}:\d{2}/.test(v)) return false; add((at) => E.insert({ t: 'time', value: v.slice(0, 5) }, at)); return true; });
  }
  function inOutSheet() {
    S.panel = false; drawPanel();
    const others = E.story.charOrder.filter((n) => n !== E.story.me);
    let n = others.includes(S.who) ? S.who : others[others.length - 1];
    const list = h('div', { class: 'o-chips' });
    const paint = () => list.replaceChildren(...others.map((x) => h('button', { type: 'button', class: x === n ? 'on' : '', 'aria-pressed': String(x === n), onclick: () => { n = x; paint(); } }, x)));
    paint();
    const she = () => /[ая]$/i.test(n) && !/^(илья|никита|миша|саша|паша|гоша|лёша|леша|гриша|дима|рома|серёжа|сережа|ваня|петя|коля|костя|толя|вася|федя|саня|слава|кузя|дядя .*|папа|дедушка)$/i.test(n);
    const put = (a, b) => { s.close(); add((at) => E.insert({ t: 'system', text: `${n} ${she() ? b : a} чат` }, at)); };
    const s = sheet(T.inOutTitle, [h('p', { class: 'o-grp' }, T.inOutWho), list, btn(T.came, 'pri', () => put('вступил в', 'вступила в')), btn(T.left, '', () => put('покинул', 'покинула'))]);
  }

  // ---------- Герои ----------
  function heroSheet(then = null) {
    if (S.panel) { S.panel = false; drawPanel(); }
    const f = field(T.heroName, { placeholder: T.heroHint, maxlength: '30', enterkeyhint: 'done' }), warn = h('p', { class: 'o-warnline' });
    let after = then; // выбрали «Автор» – сразу к полю, а не туда, откуда пришли
    const author = () => { after = null; s.close(); pickAuthor(); focus(msg); };
    // sure – сказали: «Это имя героя»
    const put = (n, sure = false) => {
      if (!sure && likeAuthor(n)) {
        let next = then;
        after = null; s.close();
        const q = sheet(T.authorAsk(n), [note(T.authorAskText), btn(T.authorYes, 'pri', () => { next = null; q.close(); pickAuthor(); focus(msg); }), btn(T.authorHero, '', () => { if (!put(n, true)) toast(warn.textContent); q.close(); })], { onClose: () => { if (next) setTimeout(() => { if (alive(me)) next(); }, 0); } });
        return true;
      }
      const r = E.addHero(n, mark());
      if (!r.ok) { warn.textContent = r.code === 'people' ? T.heroFull : whyNot(r.code); return false; }
      hideToast(); save(); S.who = n; S.author = false; draw('keep');
      return true;
    };
    const s = form(T.heroNew, [f.el, h('button', { type: 'button', class: 'o-lk o-notme', onclick: author }, ic('text', 19), T.authorLine), warn], T.heroAdd, () => {
      const n = clean(f.input.value), bad = E.heroProblem(n);
      if (bad) { warn.textContent = T.nameBad[bad]; return false; }
      return put(n);
    }, () => { if (after) setTimeout(() => { if (alive(me)) after(); }, 0); });
    focus(f.input);
  }
  // Картинка героя или чата в шторке: кружок и кнопки. draw_() – кружок, has() – своя картинка есть, put(имя файла или '')
  function facePart(label, draw_, has, put, sheetOpen) {
    const pic = h('div', { class: 'o-face', role: 'group', 'aria-label': label }), say = h('p', { class: 'o-warnline', role: 'status' });
    const small = (words, fn) => h('button', { type: 'button', class: 'o-small', onclick: fn }, words);
    const set = (name) => { if (put(name)) { paint(); draw('keep'); } };
    const paint = () => pic.replaceChildren(draw_(), h('div', { class: 'bs' }, small(T.faceSet, () => ins.face(set, (x) => { say.textContent = x; }, sheetOpen)), has() ? small(T.faceDrop, () => set('')) : null));
    paint();
    return { els: [pic, say], paint };
  }
  // Настройка чата: картинка, название, кто в нём; сюда же – нажатием на шапку
  function chatSheet() {
    if (hasSheet()) return;
    settle(); msg.blur(); draw('keep');
    const st = E.story, n2 = second(), named = E.chatNamed, group = st.isGroup;
    const c = field(T.chatName, { value: group || named ? st.chatTitle : '', placeholder: n2 || st.chatTitle, maxlength: '60', enterkeyhint: 'done' });
    const f = field(T.storyName, { value: st.title === NO_TITLE ? '' : st.title, placeholder: titleShown(''), maxlength: '80', enterkeyhint: 'done' });
    const face = facePart(T.chatFace, () => chatAva('big'), () => !!(n2 ? faceOf(n2) : picOf(E.story.chatAvatar)), (name) => act(() => (n2 ? E.look(n2, { avatar: name }, mark()) : E.chatFace(name, mark()))), () => s.open);
    const put = () => {
      const v = clean(c.input.value), t = clean(f.input.value) || NO_TITLE;
      if (v ? v !== E.story.chatTitle : named && !group) act(() => E.chat(v, mark()));
      if (t !== E.story.title) act(() => E.title(t, mark()));
      draw('keep');
    };
    const then = (fn) => () => { s.close(); fn(); };
    const s = sheet(T.chatTitle, [...face.els, n2 ? note(T.chatFaceOf(n2)) : '', c.el, named || group || !n2 ? '' : note(T.chatFollows(n2)), h('p', { class: 'o-grp' }, `${T.heroes}: ${T.chatKind(group, inChat().length).toLowerCase()}`),
      ...st.charOrder.map((n) => h('button', { type: 'button', class: 'o-li', onclick: then(() => heroEdit(n, chatSheet)) }, ava(n, colorOf(st, n), '', faceOf(n)), h('span', { class: 'm' }, h('b', {}, n), n === st.me ? h('small', {}, T.main) : st.characters[n].stranger ? h('small', {}, T.stranger) : null), ic('edit', 20))),
      btn(T.heroNew, 'txt', then(() => heroSheet(chatSheet)), 'plus'), f.el, btn(T.done, 'pri', () => s.close())].filter(Boolean), { onClose: put });
    for (const x of [c, f]) x.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); x.input.blur(); } });
  }
  // Герой: картинка, имя, цвет. Закрыли – записали; then – что открыть потом (список, из которого пришли)
  function heroEdit(n, then = null) {
    if (hasSheet()) return;
    if (S.panel) { S.panel = false; drawPanel(); }
    if (S.edit) { commit(); S.edit = null; draw('keep'); }
    const typing = document.activeElement === msg && !then;
    msg.blur();
    const st = E.story, f = field(T.heroName, { value: n, maxlength: '30', enterkeyhint: 'done' }), warn = h('p', { class: 'o-warnline', role: 'status' });
    const face = facePart(n, () => ava(n, colorOf(E.story, n), 'big', faceOf(n)), () => !!faceOf(n), (name) => act(() => E.look(n, { avatar: name }, mark())), () => s.open);
    const dots = h('div', { class: 'o-dots', role: 'group', 'aria-label': T.heroColor });
    const paintDots = () => dots.replaceChildren(...COLOR_NAMES.map((x) => { const on = colorHex(x) === colorOf(E.story, n); return h('button', { type: 'button', class: on ? 'on' : '', style: `--hc:${colorHex(x)}`, 'aria-label': x, 'aria-pressed': String(on), onclick: () => { if (!on && act(() => E.look(n, { color: x }, mark()))) { paintDots(); face.paint(); draw('keep'); } } }, on ? ic('ok', 21) : null); }));
    paintDots();
    let odd = !!st.characters[n].stranger, over = false;
    const alien = n === st.me ? null : toggle(T.stranger, T.strangerText(st.me), odd, (v) => { const why = v ? strangerProblem(E.story, n, buildFeed(E.story, S.picks).rows) : ''; warn.textContent = why ? T.strangerNo[why] : ''; if (why) return false; odd = v; return true; });
    const rename = (to, words) => { if (!act(() => E.renameHero(n, to, words, mark()))) return; if (S.who === n) S.who = to; if (S.room === n) S.room = to; draw('keep'); };
    const after = () => { if (then && alive(me)) then(); };
    const put = () => {
      if (over) return;
      const to = clean(f.input.value), named = !E.heroProblem(to, n);
      if (alien && odd !== !!E.story.characters[n].stranger) { act(() => E.stranger(n, odd, mark())); draw('keep'); }
      const k = named && to !== n ? E.nameIn(n) : 0;
      if (named && to !== n && !k) rename(to, false);
      if (!k && typing) focus(msg);
      setTimeout(() => {
        if (!alive(me)) return;
        if (!k) { after(); return; }
        const q = sheet(T.renameAsk(k), [btn(T.renameYes, 'pri', () => { rename(to, true); q.close(); }), btn(T.renameNo, '', () => { rename(to, false); q.close(); })], { onClose: () => setTimeout(after, 0) });
      }, 0);
    };
    // «Готово» с плохим именем – говорим, что не так, и не закрываем
    const ok = () => { const to = clean(f.input.value), bad = to === n ? '' : E.heroProblem(to, n); if (bad) { warn.textContent = T.nameBad[bad]; return; } s.close(); };
    const s = sheet(T.heroTitle(n), [...face.els, f.el, h('p', { class: 'o-grp' }, T.heroColor), dots, alien ? alien.el : '', warn, btn(T.done, 'pri', ok)].filter(Boolean), { onClose: put });
    f.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    if (n !== st.me && likeAuthor(n)) s.panel.append(h('button', { type: 'button', class: 'o-lk o-notme', onclick: () => { over = true; s.close(); heroToAuthor(n, after); } }, ic('text', 19), T.authorAll));
    if (!E.heroUsed(n) && E.story.charOrder.length > 2) s.panel.append(btn(T.heroDrop, 'txt', () => { over = true; s.close(); if (act(() => E.dropHero(n, mark()))) { draw('keep'); toast(T.heroDropped, { label: T.giveBack, act: undo }); } else setTimeout(after, 0); }));
  }

  // Герой, которого завели ради слов автора: его сообщения разом – слова автора
  function heroToAuthor(n, after) {
    const r = act(() => E.allToAuthor(n, mark()));
    if (!r) { setTimeout(after, 0); return; }
    if (S.who === n) { S.who = E.story.me; S.author = true; }
    draw('keep'); putDraft();
    toast(r.left ? T.authorLeft(r.left) : r.gone ? T.authorAllDone : T.authorStays, r.same ? undefined : { label: T.giveBack, act: undo });
  }

  // ---------- Меню истории ----------
  async function menu() {
    settle(); draw('keep');
    const m = await store.copyMark(id).catch(() => null);
    if (!alive(me)) return;
    const then = (fn) => () => { s.close(); fn(); };
    const s = sheet(titleShown(E.story.title), [
      li('share', T.toFriend, T.toFriendText, then(async () => { await save(); go('#own/s/' + id); })),
      li('warn', T.check, T.checkText, then(async () => { await save(); go('#own/c/' + id); })),
      li('clock', T.versTitle, T.menuVers, then(async () => { await save(); go('#own/v/' + id); })),
      li('save', T.menuCopy, m ? T.menuCopyAt(agoAt(m.at)) : T.menuCopyNo, then(() => copy())),
      li('one', T.chatTitle, '', then(() => chatSheet())),
      E.canRedo ? li('redo', T.redo, '', then(redo)) : '',
      li('trash', T.menuDel, '', then(() => askThen(T.deleteAsk(titleShown(E.story.title)), T.deleteText, T.deleteYes, async () => {
        const r = await store.remove(id);
        if (!r.ok) { toast(T.notSaved); return; }
        closed = true;
        dropWaits(id);
        toastNext(T.deleted, { label: T.giveBack, act: async () => { await r.undo(); toastNext(T.returned); window.dispatchEvent(new HashChangeEvent('hashchange')); } });
        back('#own');
      })), 'red')].filter(Boolean));
  }
  async function copy() {
    await save();
    const f = await store.copyOut(id), ok = await saveCopy(f);
    if (ok && !f.shut.length) await store.copied(id).catch(() => {});
    return ok;
  }

  // ---------- «Готово» ----------
  // Всё и так записано; здесь история попадает в «Читать». Названия нет – спрашиваем сразу, пока айфон считает это нажатием
  function finish() {
    settle(); draw('keep');
    if (!storyInfo(E.text, E.parsed()).msgs) { toast(T.rdyEmpty); return; }
    if (E.story.title && E.story.title !== NO_TITLE) { msg.blur(); ready(); return; }
    const f = field(T.storyName, { placeholder: T.finHint, maxlength: '80', enterkeyhint: 'done' }), warn = h('p', { class: 'o-warnline', role: 'status' });
    form(T.finName, [f.el, warn], T.done, () => {
      const t = clean(f.input.value);
      if (!t) { warn.textContent = T.finNoName; return false; }
      if (!act(() => E.title(t, mark()))) return false;
      draw('keep');
      f.input.blur();
      setTimeout(() => { if (alive(me)) ready(); }, 0);
      return true;
    });
    focus(f.input);
  }
  // История просто не дописана – не «недоделанное»: о ней не говорим
  async function ready() {
    const r = await save();
    if (!alive(me) || !r.ok) return; // не записалось – об этом уже сказали
    const ok = await store.setReady(id, true).catch(() => false), media = await store.media.list(id).catch(() => []);
    if (!alive(me) || hasSheet()) return;
    if (!ok) { toast(T.notSaved); return; }
    const n = findHoles(E.parsed(), E.text, media).bad.filter((x) => x.title !== T.hole.end).length, then = (fn) => () => { s.close(); fn(); };
    const s = sheet(T.rdyTitle, [note(T.finText), n ? h('p', { class: 'o-note o-finbad' }, T.finBad(n), h('button', { type: 'button', class: 'o-lk', onclick: then(() => go('#own/c/' + id)) }, T.finLook)) : '',
      btn(T.finRead, 'pri', then(async () => { const { readFrom } = await import('./read.js'); readFrom(id, { row: null, picks: {} }); go('#own/r/' + id + '/lib'); })),
      btn(T.toFriend, '', then(() => go('#own/s/' + id)), 'share'), btn(T.toEdit, 'txt', () => s.close())].filter(Boolean));
  }

  // ---------- Уйти ----------
  // место, которое сейчас на экране: выбранная строка или последняя целиком видимая
  function onScreen() {
    if (S.sel && rowOf(S.sel)) return rowOf(S.sel);
    const f = feedEl.getBoundingClientRect(), list = feed.rows.filter((r) => ['item', 'opt', 'pick', 'end'].includes(r.t));
    if (gap < 24) return list[list.length - 1] || null;
    let best = null;
    for (const r of list) { const el = view.el(r.id); if (el && el.getBoundingClientRect().bottom <= f.bottom + 6) best = r; }
    return best || list[0] || null;
  }
  async function toRead() {
    if (!feed.rows.some((r) => r.look === 'msg')) { toast(T.nothing); return; }
    const row = onScreen();
    settle();
    if (saved.bad) { failSheet(); return; }
    const { readFrom } = await import('./read.js');
    readFrom(id, { row: row && rowOf(row.id) ? row : null, picks: Object.assign({}, S.picks) });
    putDraft();
    go('#own/r/' + id, true);
  }
  async function leave() {
    settle();
    if (saved.bad) { failSheet(); return; }
    putDraft();
    const due = await store.copyDue(id, !mayWipe()).catch(() => null);
    if (!due || !alive(me)) { back('#own'); return; }
    const s = sheet(T.keepTitle, [note(mayWipe() ? wipeText() : T.keepIcon), note(due.at ? T.keepLast(agoAt(due.at), due.more) : T.keepNever),
      btn(T.menuCopy, 'pri', async () => { s.close(); await copy(); back('#own'); }), btn(T.later, 'txt', () => { s.close(); back('#own'); })]);
  }

  onLeave(() => {
    stopSound();
    setTimeout(() => shelf.close(), 0);
    if (!closed) { commit(); if (S.mark) stays.set(id, { mark: S.mark, story: E.story }); clearTimeout(draftTimer); store.draft.set(id, draftNow()).catch(() => {}); }
    closed = true;
    clearInterval(tick); clearTimeout(busyTimer); clearTimeout(draftTimer);
    ro.disconnect();
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onGone);
    window.removeEventListener('online', drawHead); window.removeEventListener('offline', drawHead);
    window.onbeforeunload = null;
  });
  window.addEventListener('online', drawHead); window.addEventListener('offline', drawHead);

  // ---------- Первый показ ----------
  if (typeof left.text === 'string') msg.value = left.text.slice(0, 4000);
  // открыли заново – пишем в конце; отметка возвращается, только если историю не закрывали
  if (jump && jump.scene) { feed = buildFeed(E.story, S.picks); S.mark = endOf(jump.scene); }
  else if (stay) S.mark = Object.assign(carryMark(stay.story, E.story, S.picks, stay.mark), { hand: !!stay.mark.hand });
  draw('end');
  if (wait) save(); else if (!turn) tidy();
  // в другом окне остались слова, которые в базу не легли, – спрашиваем, а не стираем
  const other = leftWords(id, store.tab, wait ? wait.key : '');
  if (other && !hasSheet()) { const s = sheet(T.leftTitle, [note(T.leftText), btn(T.leftKeep, 'pri', () => { s.close(); saveApart(other); }), btn(T.leftDrop, '', () => { s.close(); dropFound(other); })]); }
  // правили сообщение, и страницу закрыли – слова на месте
  if (left.ed && typeof left.ed.v === 'string') { const r = rowOf(left.ed.id); if (r && r.words === left.ed.was && clean(left.ed.v) && clean(left.ed.v) !== r.words && act(() => E.words(r, left.ed.v, mark()))) draw('end'); }
  grow(msg, 112);
  takeFocus(msg);
  if (jump && jump.sel && rowOf(jump.sel)) tap(jump.sel);
  // набирали слова кнопки – шторка снова открыта с ними
  if (left.opt && !jump && typeof left.opt.label === 'string' && typeof left.opt.says === 'string') { const x = left.opt, r = rowOf('p:' + x.scene); if (r && !r.locked && r.options[x.n] && r.options[x.n].label === x.was) setTimeout(() => { if (alive(me) && !hasSheet()) optSheet(x.scene, x.n, { label: x.label.slice(0, 120), says: x.says.slice(0, 4000), open: !!x.open }); }, 0); }
  if (jump && jump.pen !== undefined && rowOf(jump.top)) { const r = rowOf(jump.top); setTimeout(() => { if (alive(me)) optSheet(r.scene, jump.pen); }, 0); }
  if (jump && jump.row) { const el = view.el(jump.row); if (el) { feedEl.scrollTop += el.getBoundingClientRect().bottom - feedEl.getBoundingClientRect().bottom + 12; measure(); } } else if (jump && jump.top === 'first') { feedEl.scrollTop = 0; measure(); } else if (jump && jump.top) draw(jump.top, true);
  else if (S.mark) showMark();
  showNext();
}
