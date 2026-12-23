// Как не потерять истории. Safari стирает то, что лежит на сайте, если 7 дней на него не заходить, – и на айфоне (там любой
// браузер – тот же Safari), и на Mac; исключение у Apple одно – приложение, открытое с иконки: на экране «Домой» или в Dock
// (webkit.org/tracking-prevention). Там говорим про иконку. В Chrome и других браузерах айфона это правило включено тоже (webkit.org,
// «App-Bound Domains»: ITP во всех приложениях), но про срок у них Apple прямо не пишет – говорим «может», а шаги у Chrome свои
// (support.google.com/chrome/answer/9658361). В остальных браузерах спрашиваем, обещает ли он хранить
// (askPersistent): нет – лишнего не обещаем и советуем копию.
import { h, ic, note } from './ui.js';
import { saveCopy } from './download.js';
import { T } from './texts.js';
import { askPersistent } from '../js/storage.js';

export const fromIcon = () => !!navigator.standalone || (!!window.matchMedia && matchMedia('(display-mode: standalone)').matches);
const iphone = () => /iP(hone|od|ad)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); // айпад называет себя компьютером
const mac = () => !iphone() && /Macintosh.*Version\/[\d.]+.* Safari\//.test(navigator.userAgent) && !/Chrom|Edg|OPR|Firefox/.test(navigator.userAgent);
const safari = () => /Version\/[\d.]+.* Safari\//.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|GSA\//.test(navigator.userAgent);
export const mayWipe = () => (iphone() || mac()) && !fromIcon();
export const wipeText = () => (mac() ? T.keepMac : T.keepText); // напоминание про копию при выходе

// Три шага (или меньше) и слова к ним; n – сколько уже своих историй. Из Safari в иконку они сами не переезжают – сначала копия
export function iconParts(store, n) {
  const step = (icon, b, s, right) => h('div', { class: 'o-li' }, ic(icon), h('span', { class: 'm' }, h('b', {}, b), h('small', {}, s)), right || null);
  const load = h('button', { type: 'button', class: 'o-lk', onclick: async () => { const f = await store.copyAll(); if (await saveCopy(f, true)) for (const x of await store.list()) if (x.kind !== 'friend' && !f.shut.some((s) => s.id === x.id)) await store.copied(x.id).catch(() => {}); } }, T.download);
  if (!mayWipe()) {
    const sure = iphone() || mac(), say = note(sure ? T.keepApp : T.keepMaybe);
    if (!sure) askPersistent().then((yes) => { if (yes) say.textContent = fromIcon() ? T.keepApp : T.keepHere; });
    return [say, ...(n ? [step('save', T.icon1, T.agoCopy, load)] : [])];
  }
  const m = mac(), how = m ? T.icon2mac : safari() ? T.icon2s : /CriOS/.test(navigator.userAgent) ? T.icon2chrome : T.icon2other;
  return [note(m ? T.iconMac : safari() ? T.iconText : T.iconTextMay), ...(n ? [h('h2', { class: 'o-h2' }, T.iconHave(n)), step('save', '1. ' + T.icon1, T.icon1s, load), step('home', '2. ' + T.icon2, how), step('file', '3. ' + T.icon3, T.icon3s)]
    : [h('h2', { class: 'o-h2' }, T.iconNone), step('home', '1. ' + T.icon2, how), step('plus', '2. ' + T.iconNew, T.iconNewS)]), note(m ? T.iconEndMac : T.iconEnd)];
}

// Один раз, после первых сохранённых сообщений: спокойная полоска над лентой, писать не мешает. Второй раз – только строка в «Моих историях»
const ASKED = 'own-icon';
export function askOnce() {
  try { if (localStorage.getItem(ASKED)) return false; localStorage.setItem(ASKED, '1'); return true; } catch (e) { return false; } // нет памяти – спрашивали бы каждый раз
}
