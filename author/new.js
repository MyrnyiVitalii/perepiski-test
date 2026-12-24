// Новая история: с нуля (четыре поля) или готовое начало.
import { parseStory2 } from '../js/narrative/format.js';
import { BEGINS } from './begins.js';
import { newText, namesFrom, goodName, clean } from './edit.js';
import { buildFeed } from './model.js';
import { storyInfo } from './info.js';
import { h, ic, screen, onLeave, pageHead, btn, note, field, go, back, toast, ava, colorOf, stripe, holdFocus } from './ui.js';
import { T, hhmm } from './texts.js';

export function openNew(root) {
  screen(root, pageHead(T.newTitle, () => back('#own')), stripe(), h('main', { class: 'o-body' },
    h('div', { style: 'height:12px' }), btn(T.zero, 'pri tall', () => go('#own/new/zero'), 'plus'),
    h('p', { class: 'o-grp', style: 'margin-top:20px!important' }, T.orBegin),
    BEGINS.map((b, i) => h('button', { type: 'button', class: 'o-beg', onclick: () => go('#own/new/' + (i + 1)) }, h('span', { class: 'o-pic' }, ic(b.icon, 32)), h('span', {}, h('b', {}, b.title), h('p', {}, b.about)))),
    note(T.canChange)));
}

const SHOW = 5; // столько сообщений начала видно до «Взять»
export function openBegin(root, store, n) {
  const b = BEGINS[n - 1];
  if (!b) { go('#own/new', true); return; }
  const { story } = parseStory2(b.text), info = storyInfo(b.text), rows = buildFeed(story).rows.filter((r) => r.look === 'msg').slice(0, SHOW);
  const feed = h('main', { class: 'o-feed', style: 'padding-top:12px' }, rows.map((r, i) => {
    const first = !rows[i - 1] || rows[i - 1].who !== r.who, last = !rows[i + 1] || rows[i + 1].who !== r.who, c = colorOf(story, r.who);
    return h('div', { class: `o-r ${r.me ? 'out' : 'in'}${first ? ' first' : ''}${last ? ' last' : ''}` }, r.me ? null : ava(r.who, c, last ? '' : 'sp'),
      h('div', { class: 'o-b' }, first && !r.me ? h('span', { class: 'o-nm', style: `color:${c}` }, r.who) : null, h('span', { class: 'tx' }, r.text)));
  }), h('div', { style: 'padding:4px 10px' }, note(T.more17(info.msgs - rows.length, info.choices))));
  let busy = false;
  screen(root, pageHead(b.title, () => back('#own/new')), feed, h('div', { class: 'o-foot pad' }, btn(T.take, 'pri', async () => {
    if (busy) return;
    busy = true;
    const r = await store.create(b.text, { icon: b.icon });
    busy = false;
    if (r.ok) go('#own/w/' + r.id, true); else toast(r.code === 'space' ? T.noSpace : T.notSaved);
  }), btn(T.otherBegin, 'txt', () => back('#own/new'))));
}

const KEEP = 'own-zero'; // ответы переживают случайное закрытие страницы
export function openZero(root, store) {
  let old = {};
  try { old = JSON.parse(sessionStorage.getItem(KEEP) || '{}') || {}; } catch (e) { /* нет */ }
  const v = (k) => (typeof old[k] === 'string' ? old[k] : '');
  const me = field(T.askMe, { value: v('me'), maxlength: '30', enterkeyhint: 'next' }), others = field(T.askOthers, { value: v('others'), enterkeyhint: 'next' });
  others.el.append(h('small', {}, T.askOthersHint));
  const odd = field(T.askOdd, { value: v('odd'), placeholder: T.oddHint, maxlength: '120', enterkeyhint: 'next' }), ban = field(T.askBan, { value: v('ban'), placeholder: T.banHint, maxlength: '120', enterkeyhint: 'done' });
  const all = { me, others, odd, ban };
  const keep = () => { try { sessionStorage.setItem(KEEP, JSON.stringify(Object.fromEntries(Object.entries(all).map(([k, f]) => [k, f.input.value])))); } catch (e) { /* нет */ } };
  const chips = (f, list) => h('div', { class: 'o-chips' }, list.map((x) => h('button', { type: 'button', onclick: () => { f.input.value = x; keep(); } }, x)));
  let busy = false, made = false; // история создана – её ответы новой истории не нужны
  const start = async () => {
    if (busy) return;
    busy = true;
    holdFocus(); // сразу можно писать первое сообщение
    const hero = goodName(me.input.value) || T.me, people = namesFrom(others.input.value, [hero]);
    const low = (s) => { const t = clean(s).replace(/\s+/g, ' '); return t; };
    const hint = { odd: low(odd.input.value), ban: low(ban.input.value) };
    const r = await store.create(newText({ me: hero, people: people.length ? people : [hero === T.friend ? T.me : T.friend], time: hhmm(Date.now()) }), { hint: hint.odd || hint.ban ? hint : null });
    busy = false;
    if (!r.ok) { toast(r.code === 'space' ? T.noSpace : T.notSaved); return; }
    made = true;
    try { sessionStorage.removeItem(KEEP); } catch (e) { /* нет */ }
    go('#own/w/' + r.id, true);
  };
  const scr = screen(root, pageHead(T.zero, () => back('#own/new')), h('main', { class: 'o-body' }, me.el, others.el, odd.el, chips(odd, T.odd), ban.el, chips(ban, T.ban), note(T.skip)), h('div', { class: 'o-foot pad' }, btn(T.start, 'pri', start)));
  const list = Object.values(all).map((f) => f.input);
  scr.addEventListener('input', keep);
  list.forEach((x, i) => x.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (list[i + 1]) { list[i + 1].focus(); } else start(); } }));
  onLeave(() => { if (!made) keep(); });
}
