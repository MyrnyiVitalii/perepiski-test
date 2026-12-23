// Свои истории читателя: выключатель, вкладки на главной и единственный вход в папку author/.
// Код экранов загружается, только когда человек сам открыл «Создать» или «Мои истории»: чтение не становится медленнее.
import { h, avatar, ICONS, askYesNo, flashMsg } from './ui.js';
import { db } from './storage.js';
import { testMode } from './testpanel.js';

// Выключатель. Сейчас – только тестовый сайт и компьютер; на основном сайте – когда Виталик скажет «да»
export const OWN_STORIES = testMode();

// Компьютер: широкое окно и мышь – своя история открывается деревом (editor/index.html); уже или пальцем – экран телефона
export const wideTree = () => !!window.matchMedia && matchMedia('(min-width: 1100px) and (hover: hover) and (pointer: fine)').matches;

const load = () => import('../author/home.js');
export const isOwnHash = () => OWN_STORIES && /^#own(\/|$)/.test(location.hash);

let from; // на экран своих историй пришли с главной
export async function openOwn(root) {
  const f = from;
  from = undefined;
  let m;
  try { m = await load(); } catch (e) {
    console.error(e);
    const btn = (label, fn) => h('button', { type: 'button', class: 'own-file', onclick: fn }, h('b', {}, label));
    root.replaceChildren(h('div', { class: 'library' }, h('div', { class: 'lib-head' }, h('h1', {}, 'Мои истории')),
      h('div', { class: 'lib-list' }, h('div', { class: 'lib-empty' }, 'Не открылось. Проверь интернет. Если он есть – обнови айфон: нужна система 15 или новее. Твои истории на месте.'), btn('Попробовать ещё раз', () => location.reload()), btn('На главную', () => location.replace('#')))));
    return;
  }
  await m.openOwn(root, f);
}

const icon = (d, w = 24) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TABS = [
  ['read', 'Читать', icon('<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 1h13v-3"/>')],
  ['new', 'Создать', icon('<path d="M12 5v14M5 12h14"/>', 22)],
  ['mine', 'Мои истории', icon('<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/><path d="M9 12h8M9 9h5"/>')],
];
// Три вкладки внизу; on – какая открыта, act(имя) – нажали другую
export const tabBar = (on, act) => h('nav', { class: 'own-tabs' }, TABS.map(([name, label, svg]) => h('button', { type: 'button', class: (on === name ? 'on' : '') + (name === 'new' ? ' mk' : ''), 'aria-current': on === name ? 'page' : null, onclick: () => { if (on !== name) act(name); } }, h('span', { class: 'i', html: svg }), label)));

// Полчаса удалённую можно вернуть – как и свои (TRASH в author/store.js); потом она стирается насовсем
const TRASH = 30 * 60000;
const sweep = () => load().then((m) => m.sweep()).catch(() => {});
const goneRow = (r) => {
  const row = h('div', { class: 'own-gone' }, h('span', {}, 'Удалённая история', h('small', {}, r.title)), h('button', { type: 'button', 'aria-label': 'Вернуть: ' + r.title, onclick: async () => {
    let ok = false;
    try { await db.update('stories', 'own|' + r.id, (x) => { if (!x) return undefined; ok = true; const y = Object.assign({}, x); delete y.gone; return y; }); } catch (e) { flashMsg('Не получилось. Попробуй ещё раз.'); return; }
    if (ok) { delete r.gone; row.replaceWith(friendRow(r)); } else row.remove();
  } }, 'Вернуть'));
  setTimeout(() => { if (row.isConnected && r.gone) { row.remove(); sweep(); } }, Math.max(0, r.gone + TRASH - Date.now()) + 1000);
  return row;
};
const friendRow = (r) => h('div', { class: 'story-row own-fr' }, h('button', { type: 'button', class: 'story', onclick: () => { location.hash = '#own/r/' + r.id; } }, avatar('', r.title || '?', '#5c6bc0'),
  h('div', { class: 'story-body' }, h('div', { class: 'story-title' }, h('span', {}, r.title)), h('div', { class: 'story-sub' }, 'Вымышленная история'))),
h('button', { type: 'button', class: 'own-del', 'aria-label': 'Удалить: ' + r.title, html: ICONS.trash, onclick: (e) => dropFriend(r, e.currentTarget.closest('.story-row')) }));

// Удалить историю друга, не открывая её: сломанную или злую иначе не убрать
async function dropFriend(r, row) {
  if (!(await askYesNo('Удалить историю друга?', `«${String(r.title || '').slice(0, 80)}» исчезнет с этого телефона. Вернуть её можно полчаса.`, { yes: 'Удалить', no: 'Оставить', danger: true }))) return;
  try { await db.update('stories', 'own|' + r.id, (x) => (x ? Object.assign({}, x, { gone: Date.now() }) : undefined)); r.gone = Date.now(); row.replaceWith(goneRow(r)); } catch (e) { console.warn(e); flashMsg('Не получилось. Попробуй ещё раз.'); }
}

// Главная: вкладки – сразу, «От друзей» – когда список историй уже на экране (ready)
export async function ownHome(root, ready) {
  from = '#';
  const lib = root.querySelector('.library'), list = root.querySelector('.lib-list');
  lib.append(tabBar('read', (name) => { location.hash = name === 'new' ? '#own/new' : '#own'; }));
  await ready;
  let friends = [];
  try { friends = (await db.all('stories', 'own|')).map((x) => x.value).filter((r) => r && r.kind === 'friend' && typeof r.text === 'string' && typeof r.id === 'string').sort((a, b) => b.at - a.at); } catch (e) { /* база не ответила – без присланных */ }
  const old = friends.some((r) => r.gone && Date.now() - r.gone > TRASH);
  if (old) { friends = friends.filter((r) => !r.gone || Date.now() - r.gone <= TRASH); sweep(); }
  if (!list.isConnected) return;
  const pick = h('input', { type: 'file', accept: '.txt,text/plain', hidden: true });
  pick.addEventListener('change', () => { const f = pick.files && pick.files[0]; if (f) load().then((m) => m.friendFile(f)).catch(() => { location.hash = '#own'; }); });
  list.append(h('p', { class: 'own-grp' }, 'От друзей'),
    ...friends.filter((r) => !r.gone).map(friendRow), ...friends.filter((r) => r.gone).map(goneRow),
    h('button', { type: 'button', class: 'own-file', onclick: () => pick.click() }, h('span', { class: 'i', html: icon('<path d="M6 2h8l5 5v15H6z"/><path d="M14 2v6h5"/>') }), h('span', {}, h('b', {}, 'Открыть историю друга'), h('small', {}, 'файл, который тебе прислали'))), pick);
}
