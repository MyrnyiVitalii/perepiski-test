// Свои истории читателя: выключатель, вкладки на главной и единственный вход в папку author/.
// Код экранов загружается, только когда человек сам открыл «Создать» или «Мои истории»: чтение не становится медленнее.
import { h, avatar, ICONS, askYesNo, flashMsg } from './ui.js';
import { db } from './storage.js';
import { testMode } from './testpanel.js';

// Выключатель. Сейчас – только тестовый сайт и компьютер; на основном сайте – отдельным решением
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
// Строка – как у остальных историй: картинка чата, название, подпись, читали ли
const story = (r, title, sub, hash) => {
  const ava = avatar('', title, '#5c6bc0'), how = h('div', { class: 'story-progress' });
  showFace(r, ava);
  db.get('progress', 'own|' + r.id).then((p) => { const x = r.kind === 'friend' ? p : p && p.lib; how.textContent = x && x.taps > 0 ? 'Начата' : 'Не начата'; }).catch(() => {});
  return h('button', { type: 'button', class: 'story', onclick: () => { location.hash = hash; } }, ava,
    h('div', { class: 'story-body' }, h('div', { class: 'story-title' }, h('span', {}, title)), h('div', { class: 'story-sub' }, sub), how));
};
// Картинка чата (face – имя файла, author/info.js) встаёт в круг вместо буквы. Ключ файла запоминаем в записи истории (faceKey):
// искать его каждый раз – значит читать все её фото. Старая запись без face – разбираем текст и ищем один раз. Файла
// нет – запоминаем и это (faceNo: имя и какие файлы были): ищем снова, только когда файлы истории изменились
async function chatFace(r) {
  const key = 'own|' + r.id;
  let x = r;
  if (typeof x.face !== 'string') {
    if (typeof x.text !== 'string') x = (await db.get('stories', key)) || {};
    if (!/аватар|картинка/i.test(x.text || '')) return '';
    x = Object.assign({}, x, { face: (await load()).faceOf(x.text), faceKey: '' });
  }
  if (!x.face) return '';
  const fits = (m) => m && m.name === x.face && /^image\//.test(m.type), url = (m) => URL.createObjectURL(new Blob([m.bytes], { type: m.type }));
  if (x.faceKey) { const m = await db.get('assets', x.faceKey); if (fits(m)) return url(m); }
  // пока искали, историю могли править
  const note = (more) => db.update('stories', key, (now) => (now && (typeof now.face === 'string' ? now.face === x.face : now.text === x.text) ? Object.assign({}, now, { face: x.face }, more) : undefined)).catch(() => {});
  const keys = await db.keys('assets', key + '|'), no = x.face + '|' + keys.length + '|' + [...keys.join()].reduce((n, c) => (n * 31 + c.codePointAt(0)) | 0, 7);
  if (x.faceNo === no) return '';
  for (const k of keys) {
    const m = await db.get('assets', k);
    if (!fits(m)) continue;
    await note({ faceKey: k });
    return url(m);
  }
  await note({ faceNo: no, faceKey: '' });
  return '';
}
export const showFace = (r, box) => chatFace(r).then((url) => { if (url) box.replaceChildren(h('img', { src: url, alt: '', draggable: 'false', onload: () => URL.revokeObjectURL(url) })); }).catch(() => {});
const friendRow = (r) => h('div', { class: 'story-row own-fr' }, story(r, r.title || '?', 'Вымышленная история', '#own/r/' + r.id),
h('button', { type: 'button', class: 'own-del', 'aria-label': 'Удалить: ' + r.title, html: ICONS.trash, onclick: (e) => dropFriend(r, e.currentTarget.closest('.story-row')) }));

// Своя история, где нажали «Готово» (author/write.js): открывается, как история друга; правки видны сразу – запись одна
const mineRow = (r) => { const t = r.title && r.title !== 'Без названия' ? r.title : 'Новая история'; return h('div', { class: 'story-row own-fr' }, story(r, t, r.about || 'Твоя история', '#own/r/' + r.id + '/lib')); };

// Удалить историю друга, не открывая её: сломанную или злую иначе не убрать
async function dropFriend(r, row) {
  if (!(await askYesNo('Удалить историю друга?', `«${String(r.title || '').slice(0, 80)}» исчезнет с этого телефона. Вернуть её можно полчаса.`, { yes: 'Удалить', no: 'Оставить', danger: true }))) return;
  try { await db.update('stories', 'own|' + r.id, (x) => (x ? Object.assign({}, x, { gone: Date.now() }) : undefined)); r.gone = Date.now(); row.replaceWith(goneRow(r)); } catch (e) { console.warn(e); flashMsg('Не получилось. Попробуй ещё раз.'); }
}

// Главная: вкладки – сразу, «Мои истории» и «От друзей» – когда список историй уже на экране (ready)
export async function ownHome(root, ready) {
  from = '#';
  const lib = root.querySelector('.library'), list = root.querySelector('.lib-list');
  lib.append(tabBar('read', (name) => { location.hash = name === 'new' ? '#own/new' : '#own'; }));
  await ready;
  let friends = [], mine = [];
  try {
    const all = []; // прошлые сохранения не читаем: их сотни
    for (const key of await db.keys('stories', 'own|')) if (/^own\|[^|]+$/.test(key)) all.push(await db.get('stories', key));
    mine = all.filter((r) => r && r.ready && !r.gone && r.kind !== 'friend' && typeof r.text === 'string' && typeof r.id === 'string').sort((a, b) => b.at - a.at);
    friends = all.filter((r) => r && r.kind === 'friend' && typeof r.text === 'string' && typeof r.id === 'string').sort((a, b) => b.at - a.at);
  } catch (e) { /* база не ответила – без присланных */ }
  const old = friends.some((r) => r.gone && Date.now() - r.gone > TRASH);
  if (old) { friends = friends.filter((r) => !r.gone || Date.now() - r.gone <= TRASH); sweep(); }
  if (!list.isConnected) return;
  const pick = h('input', { type: 'file', accept: '.txt,text/plain', hidden: true });
  pick.addEventListener('change', () => { const f = pick.files && pick.files[0]; if (f) load().then((m) => m.friendFile(f)).catch(() => { location.hash = '#own'; }); });
  if (mine.length) list.append(h('p', { class: 'own-grp' }, 'Мои истории'), ...mine.map(mineRow));
  list.append(h('p', { class: 'own-grp' }, 'От друзей'),
    ...friends.filter((r) => !r.gone).map(friendRow), ...friends.filter((r) => r.gone).map(goneRow),
    h('button', { type: 'button', class: 'own-file', onclick: () => pick.click() }, h('span', { class: 'i', html: icon('<path d="M6 2h8l5 5v15H6z"/><path d="M14 2v6h5"/>') }), h('span', {}, h('b', {}, 'Открыть историю друга'), h('small', {}, 'файл, который тебе прислали'))), pick);
}
