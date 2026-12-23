// «Отправить другу»: файл .txt через окно «Поделиться» телефона, где его нет – в загрузки. Сам файл никуда не уходит:
// кому его отдать, решает человек. Файл собран заранее – айфон открывает окно только в миг нажатия.
import { parseStory2 } from '../js/narrative/format.js';
import { NO_TITLE } from './info.js';
import { makeEdit } from './edit.js';
import { hasPhotos, findHoles } from './holes.js';
import { WARN_FILE, MAX_FILE } from './copyfile.js';
import { screen, h, ic, pageHead, note, field, toggle, btn, go, back, cameFrom, toast, toastNext, alive } from './ui.js';
import { pic } from './file.js';
import { T, countLine } from './texts.js';
import { handOver } from './download.js';

// Название набрали и закрыли страницу: в базу не успеть, а в localStorage – сразу
const TYPED = 'own-title';
const typed = (id) => { try { const x = JSON.parse(localStorage.getItem(TYPED) || 'null'); return x && x.id === id && typeof x.v === 'string' ? x.v.slice(0, 80) : ''; } catch (e) { return ''; } };
const keep = (id, v) => { try { if (v) localStorage.setItem(TYPED, JSON.stringify({ id, v })); else localStorage.removeItem(TYPED); } catch (e) { /* нет памяти */ } };

export async function openSend(root, store, id) {
  const rec = await store.open(id);
  if (!rec) { toastNext(T.storyGone); go('#own', true); return; }
  const media = await store.media.list(id).catch(() => []), parsed = parseStory2(rec.text), photos = hasPhotos(parsed.story, media);
  let file = null, ok = !!rec.friendOk, base = rec.base, turn = 0, text = rec.text;
  const say = h('p', { class: 'o-warnline', role: 'status' });
  const send = btn(T.sendGo, 'pri', async () => {
    if (!file || send.disabled) return;
    const r = await handOver(file);
    if (r === 'stop') return;
    if (!r) { toast(T.copyFail); return; }
    toast(r === 'saved' ? T.sendSaved : T.sendDone);
    await store.copied(id).catch(() => {});
  }, 'share');
  const word = send.lastChild; // надпись на кнопке – последней строкой
  const paint = () => { send.disabled = !ok || !file; word.textContent = file || !ok ? T.sendGo : T.sendWait; };
  async function pack() {
    const me = ++turn;
    file = null; paint();
    const f = await store.copyOut(id).catch(() => null);
    if (me !== turn) return;
    if (!f) { say.textContent = T.copyFail; return; }
    const n = new Blob([f.text]).size;
    if (n > MAX_FILE) { say.textContent = T.sendHeavy; return; }
    file = f;
    say.textContent = n > WARN_FILE ? T.sendBig(Math.round(n / 1048576)) : '';
    paint();
  }
  const warn = (icon, words) => h('div', { class: 'o-li' }, h('span', { class: 'o-amb' }, ic(icon)), h('span', { class: 'm' }, words));
  let face = pic(rec.icon, rec.title);
  const card = h('b', {}, rec.title), named = rec.title !== NO_TITLE;
  // история без названия: другу нужно хоть что-то, кроме «Без названия»
  const name = named ? null : field(T.sendName, { placeholder: NO_TITLE, maxlength: '80', enterkeyhint: 'done' });
  let begin = pack;
  if (name) {
    const put = async () => {
      const t = name.input.value.trim(), E = makeEdit(text);
      if (!t || !E.title(t).ok || E.text === text) { keep(id, ''); return; }
      const r = await store.save(id, E.text, base);
      if (!r.ok) { toast(r.code === 'space' ? T.noSpace : T.notSaved); return; }
      keep(id, ''); base = r.rev; text = E.text; card.textContent = E.story.title; const f = pic(rec.icon, E.story.title); face.replaceWith(f); face = f; pack();
    };
    name.input.addEventListener('input', () => keep(id, name.input.value));
    name.input.addEventListener('change', put);
    name.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); name.input.blur(); } });
    const left = typed(id);
    if (left.trim()) { name.input.value = left; begin = async () => { await put(); if (!file && !turn) await pack(); }; }
  }
  const holes = h('div', {});
  const me = screen(root, pageHead(T.toFriend, () => back(cameFrom('#own/w/' + id))), h('main', { class: 'o-body' },
    h('div', { class: 'o-card' }, face, h('span', { class: 'm' }, card, h('small', {}, countLine(rec)), h('small', { class: 'o-fict' }, T.fict))), name ? name.el : null, holes,
    warn('one', T.sendReal), photos ? warn('photo', T.sendPhoto) : null,
    toggle(photos ? T.sendOk : T.sendOkNo, '', ok, (v) => { ok = v; paint(); store.setFriendOk(id, v).catch(() => {}); }).el, note(T.sendText), say), h('div', { class: 'o-foot pad' }, send));
  await begin();
  await new Promise((r) => setTimeout(r, 60));
  if (alive(me) && findHoles(parsed, rec.text, media).bad.length) holes.replaceChildren(h('div', { class: 'o-li' }, h('span', { class: 'o-amb' }, ic('warn')), h('span', { class: 'm' }, T.sendHoles), h('button', { type: 'button', class: 'o-lk', onclick: () => go('#own/c/' + id, true) }, T.sendSee)));
}
