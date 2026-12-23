// Вход в свои истории: какой экран показать по адресу «#own…». Сюда приложение приходит одним import() из js/own.js –
// пока человек только читает, этот код не загружается.
import { db, askPersistent } from '../js/storage.js';
import { makeStore } from './store.js';
import { h, ic, screen, leaveScreen, onLeave, arrived, alive, pageHead, iconBtn, btn, note, li, sheet, toast, toastNext, showNext, stripe, go, back } from './ui.js';
import { openNew, openBegin, openZero } from './new.js';
import { openWrite, dropWaits, takeJump } from './write.js';
import { wideTree } from '../js/own.js';
import { openRead } from './read.js';
import { openPaths } from './paths.js';
import { openSend } from './send.js';
import { openCheck } from './check.js';
import { openFile, pickFile, setFile, pic } from './file.js';
import { tabs } from './tabs.js';
import { saveCopy } from './download.js';
import { ourVoice } from './oldvoice.js';
import { decode } from './player.js';
import { SOUND_SEC } from './media.js';
import { T, countLine, changedAt, versionAt, agoAt } from './texts.js';

const store = makeStore(db, { persist: askPersistent, voice: (b) => ourVoice(b, decode, SOUND_SEC) });
let css = null;
const styles = () => css || (css = new Promise((ok) => { const l = h('link', { rel: 'stylesheet', href: new URL('author.css', import.meta.url).href }); l.onload = l.onerror = () => ok(); document.head.append(l); }));

const standalone = () => !!navigator.standalone || (!!window.matchMedia && matchMedia('(display-mode: standalone)').matches);

// Экран по адресу. from – откуда пришли (главная), если это первый экран своих историй
export async function openOwn(root, from) {
  leaveScreen();
  await styles();
  const hash = location.hash;
  if (!hash.startsWith('#own')) return;
  arrived(hash, from);
  const [, page = '', id = '', inner = ''] = hash.split('/');
  try {
    if (page === 'w' && wideTree() && await toTree(id)) return;
    if (page === 'w') await openWrite(root, store, id);
    else if (page === 'r') await openRead(root, store, id);
    else if (page === 'p') { let k = ''; try { k = decodeURIComponent(inner); } catch (e) { /* битый адрес – вся карта */ } await openPaths(root, store, id, k); }
    else if (page === 's') await openSend(root, store, id);
    else if (page === 'c') await openCheck(root, store, id);
    else if (page === 'v') await openVersions(root, id);
    else if (page === 'icon') await openIcon(root);
    else if (page === 'file') await openFile(root, store);
    else if (page === 'new' && id === 'zero') openZero(root, store);
    else if (page === 'new' && id) openBegin(root, store, +id);
    else if (page === 'new') openNew(root);
    else await openMine(root);
  } catch (e) {
    console.error(e);
    screen(root, pageHead(T.tabMine, () => back('#')), h('main', { class: 'o-body' }, h('div', { class: 'o-empty' }, note(T.dbDown))), tabs('mine'));
  }
}
// Широкое окно и мышь: эта же история открывается деревом (editor/index.html). Место, куда вели проверка, карта или
// переписка, уходит вместе с ней. false – истории нет: слова об этом скажет экран письма
async function toTree(id) {
  if (!(await store.open(id))) return false;
  try { const j = takeJump(id); if (j) sessionStorage.setItem('own-jump|' + id, JSON.stringify(j)); } catch (e) { /* нет памяти – откроется там, где писали */ }
  location.replace('editor/index.html#own/' + id);
  return true;
}
// ушли из своих историй (на главную, в серию) – дописать начатое
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#own')) leaveScreen(); });
// Стереть насовсем то, что удалили больше получаса назад
export const sweep = () => store.list();
// Файл выбрали на главной: «Открыть историю друга»
export function friendFile(file) { setFile(file, false); if (location.hash === '#own/file') return; location.hash = '#own/file'; }

// ---------- Мои истории ----------
async function openMine(root) {
  const list = (await store.list()).filter((x) => x.kind !== 'friend');
  const rows = list.map((x) => h('div', { class: 'o-story' }, h('button', { type: 'button', class: 'op', onclick: () => go('#own/w/' + x.id) },
    h('span', { class: 'cv' }, x.icon && x.icon !== 'mine' ? ic(x.icon, 28) : [...String(x.title)][0] || '?'), h('span', { class: 'm' }, h('b', {}, x.title), h('small', {}, countLine(x)), h('small', { class: 'when' }, `${T.changed} ${changedAt(x.at)}`))),
  iconBtn('dots', `${T.more}: ${x.title}`, () => rowMenu(root, x), 'dots')));
  // удалили – полчаса строка ждёт здесь, даже если приложение закрывали; потом история стирается насовсем
  const lost = await store.gone().catch(() => []), again = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const goneRows = lost.map((x) => h('div', { class: 'o-gone' }, h('span', { class: 'm' }, T.deletedOne, h('small', {}, x.title)), h('button', { type: 'button', class: 'o-lk', 'aria-label': `${T.giveBack}: ${x.title}`, onclick: async () => { const r = await store.unremove(x.id); toastNext(r.ok ? T.returned : T.storyGone); again(); } }, T.giveBack)));
  const goneT = lost.length ? setTimeout(again, Math.min(...lost.map((x) => x.left)) + 1000) : 0;
  const net = h('div', {}), paint = () => net.replaceChildren(...[stripe()].filter(Boolean));
  const open = () => pickFile(true, () => go('#own/file'));
  screen(root, pageHead(T.tabMine, null, iconBtn('file', T.openCopy, open)), net, h('main', { class: 'o-body' }, list.length
    ? [...rows, ...goneRows, h('button', { type: 'button', class: 'o-keepline', onclick: () => go('#own/icon') }, T.onlyHere + '. ', h('span', {}, T.howKeep))]
    : [...goneRows, h('div', { class: 'o-empty' }, h('h2', {}, T.emptyTitle), note(T.emptyText), btn(T.create, 'pri', () => go('#own/new')), btn(T.openCopy, 'txt', open))]), tabs('mine'));
  paint();
  window.addEventListener('online', paint); window.addEventListener('offline', paint);
  onLeave(() => { clearTimeout(goneT); window.removeEventListener('online', paint); window.removeEventListener('offline', paint); });
  showNext();
}
async function rowMenu(root, x) {
  const m = await store.copyMark(x.id).catch(() => null), then = (fn) => () => { s.close(); fn(); };
  const again = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const s = sheet(x.title, [
    li('edit', T.edit, '', then(() => go('#own/w/' + x.id))),
    li('share', T.toFriend, T.toFriendText, then(() => go('#own/s/' + x.id))),
    li('warn', T.check, T.checkText, then(() => go('#own/c/' + x.id))),
    li('clock', T.versTitle, T.menuVers, then(() => go('#own/v/' + x.id))),
    li('save', T.menuCopy, m ? T.menuCopyAt(agoAt(m.at)) : T.menuCopyNo, then(async () => { if (await saveCopy(await store.copyOut(x.id))) await store.copied(x.id).catch(() => {}); })),
    li('trash', T.menuDel, '', then(() => {
      const q = sheet(T.deleteAsk(x.title), [note(T.deleteText), btn(T.deleteYes, 'red', async () => {
        q.close();
        const r = await store.remove(x.id);
        if (!r.ok) { toast(T.notSaved); return; }
        dropWaits(x.id);
        toastNext(T.deleted, { label: T.giveBack, act: async () => { await r.undo(); toastNext(T.returned); again(); }, keep: true });
        again();
      }), btn(T.keepIt, 'txt', () => q.close())]);
    }), 'red')]);
}

// ---------- Прошлые сохранения ----------
async function openVersions(root, id) {
  const r = await store.open(id);
  if (!r) { toastNext(T.storyGone); go('#own', true); return; }
  const list = (await store.versions(id)).filter((v) => v.text !== r.text);
  const row = (b, x, right) => h('div', { class: 'o-li' }, h('span', { class: 'm' }, h('b', {}, b), h('small', {}, countLine(x))), right);
  const me = screen(root, pageHead(T.versTitle, () => leave()), h('main', { class: 'o-body' }, note(T.versText), row(T.versNow, r), list.map((v) => row(versionAt(v.at), v, h('button', { type: 'button', class: 'o-lk', onclick: async () => {
    const d = await store.restore(id, v.at);
    if (!d.ok) { if (alive(me)) toast(T.notSaved); return; }
    await store.draft.set(id, null).catch(() => {});
    toastNext(T.versDone(versionAt(v.at).toLowerCase()));
    go('#own/w/' + id, true);
  } }, T.giveBack))), list.length ? null : note(T.versNone)));
  const leave = () => back('#own/w/' + id);
}

// ---------- Как не потерять ----------
async function openIcon(root) {
  const n = (await store.list()).filter((x) => x.kind !== 'friend').length, here = standalone();
  const step = (icon, b, s, right) => h('div', { class: 'o-li' }, ic(icon), h('span', { class: 'm' }, h('b', {}, b), h('small', {}, s)), right || null);
  const load = h('button', { type: 'button', class: 'o-lk', onclick: async () => { if (await saveCopy(await store.copyAll())) for (const x of await store.list()) if (x.kind !== 'friend') await store.copied(x.id).catch(() => {}); } }, T.download);
  const steps = here ? [h('h2', { class: 'o-h2' }, T.iconIs), ...(n ? [step('save', T.icon1, T.agoCopy, load)] : [])]
    : n ? [h('h2', { class: 'o-h2' }, T.iconHave(n)), step('save', '1. ' + T.icon1, T.icon1s, load), step('home', '2. ' + T.icon2, T.icon2s), step('file', '3. ' + T.icon3, T.icon3s)]
      : [h('h2', { class: 'o-h2' }, T.iconNone), step('home', '1. ' + T.icon2, T.icon2s), step('plus', '2. ' + T.iconNew, T.iconNewS)];
  screen(root, pageHead(T.iconTitle, () => back('#own')), h('main', { class: 'o-body' }, note(T.iconText), steps, note(T.iconEnd)));
}
