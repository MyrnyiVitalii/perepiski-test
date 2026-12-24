// Карточка «Чат» над первой главой схемы (техзадание 23, пункт 5): картинка, название, кто в чате, «личный» или «группа».
// Название и картинка меняются прямо здесь, щелчок по участникам – экран «Герои». В дереве её нет: место – L.chat (layout-tree.js),
// правки – { op: 'chat' } (shared/chatops.js), у лички картинка – собеседника ({ op: 'people' }). Всё – через textContent.
import { h, clear } from './dom.js';
import { CT } from './card-texts.js';
import { openPop, closePop, tip } from './pop.js';
import { btn, faceOf, icon } from './cards.js';
import { photoAdd } from './newstory.js';
import { MAX_CHAT } from './shared/chatops.js';
import { bidiShow } from './shared/bidi.js';

const SHOW = 6; // столько участников по именам, дальше – «ещё 3»

// tree – дерево (tree.js); media(файл) → адрес; ready(место) – можно ли править (cardedit.js) → { el, … }
export function chatCard(tree, media, ready) {
  const el = h('section', { className: 'chatcard', role: 'group', tabindex: '-1', 'aria-label': CT.chat, 'data-act': 'chat-card' });
  let sig = '', f = null; // f – открытое поле названия { input, was, err }
  const io = () => tree.io(), st = () => tree.get().story;
  const on = () => !!io() && io().can;
  const members = (s) => (s.charOrder || Object.keys(s.characters)).filter((n) => s.characters[n] && !s.characters[n].notInChat && !s.characters[n].outside && !s.characters[n].stranger);

  // нарисовать заново, если что-то из показанного изменилось → true
  function draw() {
    const s = st(), head = io() && io().chatHead ? io().chatHead() : { title: s.chatTitle, avatar: s.chatAvatar }, other = (s.others || [])[0] || '', list = members(s);
    const next = JSON.stringify([s.chatTitle, s.chatAvatar, s.isGroup, head, on(), s.me, list.map((n) => [n, s.characters[n].color, s.characters[n].avatar])]);
    if (next === sig || f) return false;
    sig = next;
    const group = s.isGroup, who = group ? null : other, face = who ? faceOf(s, who, media, 'cc-face') : groupFace(s, 'cc-face');
    const pic = h(on() ? 'button' : 'span', on() ? { className: 'cc-pic', type: 'button', 'data-act': 'chat-pic', title: CT.heroPic, 'aria-label': CT.heroPic } : { className: 'cc-pic' }, face);
    const name = h(on() ? 'button' : 'b', on() ? { className: 'cc-name', type: 'button', 'data-act': 'chat-name', title: CT.chatName } : { className: 'cc-name' }, bidiShow(s.chatTitle));
    const more = list.length - SHOW;
    clear(el).append(
      h('div', { className: 'cc-top' }, pic, h('div', { className: 'cc-main' }, h('div', { className: 'cc-l' }, h('span', { text: CT.chat }), h('span', { className: 'cc-kind' }, icon(group ? 'group' : 'one'), h('span', { text: group ? CT.chatGroup : CT.chatOne }))), h('div', { className: 'cc-n' }, name))),
      h('button', { className: 'cc-who', type: 'button', 'data-act': 'chat-people', title: CT.chatPeople },
        list.slice(0, SHOW).map((n) => h('span', { className: 'cc-m' }, faceOf(s, n, media), h('span', { text: n }))), more > 0 ? h('span', { className: 'cc-m', text: CT.moreChats(more) }) : null),
      ...(!group && !head.title && other ? [h('p', { className: 'cc-note', text: CT.chatFollows(other) })] : []));
    return true;
  }
  function groupFace(s, cls) {
    const a = h('span', { className: cls, 'aria-hidden': 'true', text: Array.from(String(s.chatTitle || '?'))[0] });
    a.style.background = '#5c6bc0'; // тот же цвет, что у общего чата в читалке (js/chat.js)
    if (s.chatAvatar && media) Promise.resolve(media(s.chatAvatar)).then((url) => { if (!url) return; const i = document.createElement('img'); i.alt = ''; i.src = url; i.addEventListener('load', () => { a.textContent = ''; a.append(i); }); }, () => {});
    return a;
  }

  // ---------- название ----------
  function openName() {
    const b = el.querySelector('.cc-name');
    if (f || !b || !ready(b)) return;
    const s = st(), was = s.chatTitle, input = h('input', { className: 'cp-f cc-in', type: 'text', 'data-act': 'chat-title', 'aria-label': CT.chatName });
    input.value = was; input.maxLength = MAX_CHAT;
    const err = h('p', { className: 'ch-err', role: 'alert' }), done = btn('chat-ok', CT.done, 'ok', 'c-ib ok'), undo = btn('chat-undo', CT.undo, 'no', 'c-ib no');
    err.hidden = true;
    done.addEventListener('click', () => finish());
    undo.addEventListener('click', () => cancel());
    f = { input, was, err };
    el.querySelector('.cc-n').replaceChildren(input, undo, done);
    el.append(err);
    input.addEventListener('input', () => { err.hidden = true; if (io().words) io().words(input.value.trim() !== was); });
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') { e.preventDefault(); finish(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
    });
    input.focus({ preventScroll: true }); input.select();
    tree.chatGrew();
  }
  function shut() { f = null; sig = ''; if (io() && io().words) io().words(false); draw(); tree.chatGrew(); }
  function cancel() { if (f) { shut(); const b = el.querySelector('.cc-name'); if (b) b.focus({ preventScroll: true }); } }
  // «Готово»: пусто у лички – снова имя собеседника; у общего чата пустого названия не бывает – остаётся прежнее
  function finish() {
    if (!f) return true;
    const t = f.input.value.trim().replace(/\s+/g, ' ');
    if (t === f.was || (!t && st().isGroup)) { shut(); return true; }
    const x = f;
    f = null;
    if (io().words) io().words(false);
    const r = io().op({ op: 'chat', at: {}, title: t });
    if (r && (r.ok || r.code === 'same')) { sig = ''; if (draw()) tree.chatGrew(); return true; }
    f = x;
    if (io().words) io().words(true);
    f.err.textContent = (r && r.msg) || CT.refused; f.err.hidden = false;
    f.input.focus({ preventScroll: true });
    tree.chatGrew();
    return false;
  }

  // ---------- картинка ----------
  function openPic(at) {
    if (!ready(at)) return;
    const s = st(), other = s.isGroup ? '' : (s.others || [])[0] || '', urls = [], err = h('p', { className: 'ch-err', role: 'alert', 'data-act': 'ch-err' });
    err.hidden = true;
    let p = null;
    const say = (t) => { err.textContent = t || ''; err.hidden = !t; if (p) p.place(); };
    const done = (key) => { const r = other ? io().person({ op: 'people', at: {}, act: 'set', who: other, avatar: key }) : io().op({ op: 'chat', at: {}, avatar: key }); if (r && r.ok) closePop(false); else say((r && r.msg) || CT.refused); };
    p = openPop(at, h('div', { className: 'ch' }, h('p', { className: 'ch-sub', text: other ? CT.chatPicOther(other) : CT.chatPic }), photoAdd(other || 'чат', { label: CT.heroPic, upload: io().upload, urls, say, done }), err),
      { label: CT.heroPic, busy: () => !!urls.length, onClose: () => { for (const u of urls) URL.revokeObjectURL(u); } });
  }
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'), act = b && b !== el ? b.dataset.act : '';
    if (f) return;
    if (!tree.finish()) return;
    if (act === 'chat-name') openName();
    else if (act === 'chat-pic') openPic(b);
    else if (act === 'chat-people') { if (io() && io().people) io().people(); else tip(b, CT.readOnly); }
  });
  return { el, draw, finish, cancel, openName, editing: () => !!f, flash() { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); }, reset() { sig = ''; } };
}
