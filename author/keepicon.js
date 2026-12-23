// Как не потерять истории. Айфон стирает то, что лежит на сайте, если 7 дней на него не заходить; исключение у Apple одно –
// приложение, открытое с иконки на экране «Домой» (webkit.org/tracking-prevention). Поэтому про иконку говорим только на
// айфоне в браузере; на Android, на компьютере и с иконки истории и так лежат, пока их не удалят.
import { h, ic, note } from './ui.js';
import { saveCopy } from './download.js';
import { T } from './texts.js';

export const fromIcon = () => !!navigator.standalone || (!!window.matchMedia && matchMedia('(display-mode: standalone)').matches);
const iphone = () => /iP(hone|od|ad)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); // айпад называет себя компьютером
export const mayWipe = () => iphone() && !fromIcon();

// Три шага (или меньше) и слова к ним; n – сколько уже своих историй. Из Safari в иконку они сами не переезжают – сначала копия
export function iconParts(store, n) {
  const step = (icon, b, s, right) => h('div', { class: 'o-li' }, ic(icon), h('span', { class: 'm' }, h('b', {}, b), h('small', {}, s)), right || null);
  const load = h('button', { type: 'button', class: 'o-lk', onclick: async () => { const f = await store.copyAll(); if (await saveCopy(f, true)) for (const x of await store.list()) if (x.kind !== 'friend' && !f.shut.some((s) => s.id === x.id)) await store.copied(x.id).catch(() => {}); } }, T.download);
  if (!mayWipe()) return [note(fromIcon() ? T.keepApp : T.keepHere), ...(n ? [step('save', T.icon1, T.agoCopy, load)] : [])];
  return [note(T.iconText), ...(n ? [h('h2', { class: 'o-h2' }, T.iconHave(n)), step('save', '1. ' + T.icon1, T.icon1s, load), step('home', '2. ' + T.icon2, T.icon2s), step('file', '3. ' + T.icon3, T.icon3s)]
    : [h('h2', { class: 'o-h2' }, T.iconNone), step('home', '1. ' + T.icon2, T.icon2s), step('plus', '2. ' + T.iconNew, T.iconNewS)]), note(T.iconEnd)];
}

// Один раз, после первых сохранённых сообщений: спокойная полоска над лентой, писать не мешает. Второй раз – только строка в «Моих историях»
const ASKED = 'own-icon';
export function askOnce() {
  try { if (localStorage.getItem(ASKED)) return false; localStorage.setItem(ASKED, '1'); return true; } catch (e) { return false; } // нет памяти – спрашивали бы каждый раз
}
