// «Поделиться»: файл .txt через окно «Поделиться» телефона, где его нет – в загрузки. Сам файл никуда не уходит:
// кому его отдать, решает человек. Файл собран заранее – айфон открывает окно только в миг нажатия.
import { parseStory2 } from '../js/narrative/format.js';
import { storyInfo, NO_TITLE } from './info.js';
import { makeEdit } from './edit.js';
import { hasPhotos, findHoles } from './holes.js';
import { WARN_FILE, MAX_FILE, checkText } from './copyfile.js';
import { screen, h, ic, pageHead, note, field, toggle, btn, go, back, cameFrom, onLeave, toast, hideToast, toastNext, alive } from './ui.js';
import { pic } from './file.js';
import { T, countLine } from './texts.js';
import { handOver, appUrl, wordsToo } from './download.js';

// Название набрали и закрыли страницу: в базу не успеть, а в localStorage – сразу
const TYPED = 'own-title';
const typed = (id) => { try { const x = JSON.parse(localStorage.getItem(TYPED) || 'null'); return x && x.id === id && typeof x.v === 'string' ? x.v.slice(0, 80) : ''; } catch (e) { return ''; } };
const keep = (id, v) => { try { if (v) localStorage.setItem(TYPED, JSON.stringify({ id, v })); else localStorage.removeItem(TYPED); } catch (e) { /* нет памяти */ } };

export async function openSend(root, store, id) {
  const rec = await store.open(id);
  if (!rec) { toastNext(T.storyGone); go('#own', true); return; }
  const media = await store.media.list(id).catch(() => []), parsed = parseStory2(rec.text), photos = hasPhotos(parsed.story, media);
  let file = null, ok = !!rec.friendOk, base = rec.base, turn = 0, text = rec.text, stale = false, busy = false;
  const say = h('p', { class: 'o-warnline', role: 'status' });
  // слова для друга: как открыть файл
  const words = () => { const t = storyInfo(text).title; return T.shareWords(t === NO_TITLE ? '' : t, appUrl); }, wordsP = h('p', { class: 'o-note o-pick1' }, words());
  const copyB = h('button', { type: 'button', class: 'o-lk', onclick: async () => {
    try { await navigator.clipboard.writeText(words()); toast(T.shareCopied); } catch (e) { const r = document.createRange(); r.selectNodeContents(wordsP); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast(T.shareCopyNo); }
  } }, T.shareCopy);
  const send = btn(T.sendGo, 'pri', async () => {
    if (!ok) { toast(T.sendFirst); return; }
    if (!file) return;
    const r = await handOver(file, true, words());
    if (r === 'stop') return;
    if (!r) { toast(T.copyFail); return; }
    toast(r === 'saved' ? T.sendSaved : T.sendDone);
    await store.copied(id).catch(() => {});
  }, 'share');
  const word = send.lastChild; // надпись на кнопке – последней строкой
  const paint = () => { send.disabled = ok && !file; send.setAttribute('aria-disabled', String(!ok || !file)); word.textContent = busy && ok ? T.sendWait : T.sendGo; };
  async function pack() {
    const me = ++turn;
    file = null; stale = false; busy = true; paint();
    const f = await store.copyOut(id, appUrl).catch(() => null);
    if (me !== turn) return;
    busy = false; paint(); // отказ: «Готовлю файл» больше не пишем
    if (!f) { say.textContent = T.copyFail; return; }
    if (f.heavy) { say.textContent = T.sendHeavy; return; }
    const n = new Blob([f.text]).size;
    if (n > MAX_FILE) { say.textContent = T.sendHeavy; return; }
    const c = checkText(text);
    if (!c.ok) { say.textContent = c.code === 'broken' ? T.sendBroken : T.sendShut; return; } // у друга пределы строже, чем у своей копии
    file = f;
    say.textContent = [f.lost ? T.copyLost(f.lost) : '', n > WARN_FILE ? T.sendBig(Math.round(n / 1048576)) : ''].filter(Boolean).join(' ');
    paint();
  }
  const warn = (icon, words) => h('div', { class: 'o-li' }, h('span', { class: 'o-amb' }, ic(icon)), h('span', { class: 'm' }, words));
  let face = pic(rec.icon, rec.title);
  const card = h('b', {}, rec.title), named = rec.title !== NO_TITLE;
  // история без названия: другу нужно хоть что-то, кроме «Без названия»
  const name = named ? null : field(T.sendName, { placeholder: NO_TITLE, maxlength: '80', enterkeyhint: 'done' });
  // Кнопки не отнимают курсор у поля, поэтому change приходит не всегда: название берём, как только перестали печатать,
  // а до того файл не готов. flush – не ждать, line – записи идут по одной
  let begin = pack, wait = 0, line = Promise.resolve(), flush = () => {};
  if (name) {
    const put = async () => {
      const v = name.input.value, same = () => name.input.value === v, E = makeEdit(text);
      if (E.title(v.trim() || NO_TITLE).ok && E.text !== text) {
        const r = await store.save(id, E.text, base).catch(() => ({ ok: false }));
        if (r.ok) { base = r.rev; text = E.text; card.textContent = E.story.title; wordsP.textContent = words(); const f = pic(rec.icon, E.story.title); face.replaceWith(f); face = f; if (same()) keep(id, ''); } else toast(r.code === 'space' ? T.noSpace : T.notSaved);
      } else if (same()) keep(id, '');
      if (stale && same()) pack(); // набрали ещё – соберём после следующей записи
    };
    const now = () => { clearTimeout(wait); wait = 0; line = line.then(put); return line; };
    flush = () => { if (wait) now(); };
    name.input.addEventListener('input', () => { keep(id, name.input.value); turn++; file = null; stale = true; paint(); clearTimeout(wait); wait = setTimeout(now, 350); });
    name.input.addEventListener('change', now);
    onLeave(() => clearTimeout(wait)); // набранное осталось в localStorage
    name.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); name.input.blur(); } });
    const left = typed(id);
    if (left.trim()) { name.input.value = left; stale = true; begin = now; }
  }
  const holes = h('div', {});
  const me = screen(root, pageHead(T.toFriend, async () => { flush(); await line; back(cameFrom('#own/w/' + id)); }), h('main', { class: 'o-body' },
    h('div', { class: 'o-card' }, face, h('span', { class: 'm' }, card, h('small', {}, countLine(rec)), h('small', { class: 'o-fict' }, T.fict))), name ? name.el : null, holes,
    warn('one', T.sendReal), photos ? warn('photo', T.sendPhoto) : null,
    note(T.sendText), say, h('p', { class: 'o-grp' }, wordsToo() ? T.shareWith : T.shareAlone), wordsP, copyB), h('div', { class: 'o-foot pad' },
    toggle(photos ? T.sendOk : T.sendOkNo, '', ok, (v) => { ok = v; if (v) hideToast(); flush(); paint(); store.setFriendOk(id, v).catch(() => {}); }).el, send));
  await begin();
  await new Promise((r) => setTimeout(r, 60));
  if (alive(me) && findHoles(parsed, rec.text, media).bad.length) holes.replaceChildren(h('div', { class: 'o-li' }, h('span', { class: 'o-amb' }, ic('warn')), h('span', { class: 'm' }, T.sendHoles), h('button', { type: 'button', class: 'o-lk', onclick: async () => { flush(); await line; go('#own/c/' + id, true); } }, T.sendSee)));
}
