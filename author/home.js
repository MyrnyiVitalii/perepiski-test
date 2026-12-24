// Вход в свои истории: какой экран показать по адресу «#own…». Сюда приложение приходит одним import() из js/own.js –
// пока человек только читает, этот код не загружается.
import { db, askPersistent } from '../js/storage.js';
import { makeStore } from './store.js';
import { titleShown, storyInfo } from './info.js';
import { h, ic, screen, leaveScreen, onLeave, arrived, alive, pageHead, iconBtn, btn, note, li, sheet, toast, toastNext, showNext, stripe, go, back } from './ui.js';
import { openNew, openBegin, openZero } from './new.js';
import { openWrite, dropWaits, takeJump, forgetMarks } from './write.js';
import { wideTree, showFace } from '../js/own.js';
import { openRead } from './read.js';
import { openPaths } from './paths.js';
import { openSend } from './send.js';
import { openCheck } from './check.js';
import { openFile, pickFile, setFile, pic } from './file.js';
import { tabs } from './tabs.js';
import { saveCopy } from './download.js';
import { iconParts, mayWipe } from './keepicon.js';
import { ourVoice } from './oldvoice.js';
import { decode } from './player.js';
import { SOUND_SEC } from './media.js';
import { T, countLine, changedAt, versionAt, monthOf, agoAt } from './texts.js';

const store = makeStore(db, { persist: askPersistent, voice: (b) => ourVoice(b, decode, SOUND_SEC) });
let css = null;
const styles = () => css || (css = new Promise((ok) => { const l = h('link', { rel: 'stylesheet', href: new URL('author.css', import.meta.url).href }); l.onload = l.onerror = () => ok(); document.head.append(l); }));

// Экран по адресу. from – откуда пришли (главная), если это первый экран своих историй
export async function openOwn(root, from) {
  leaveScreen();
  await styles();
  const hash = location.hash;
  if (!hash.startsWith('#own')) return;
  arrived(hash, from);
  const [, page = '', id = '', inner = ''] = hash.split('/');
  forgetMarks('wrpscv'.includes(page || '-') ? id : ''); // список или другая история – прежнюю закрыли
  try {
    if (page === 'w' && wideTree() && await toTree(id)) return;
    if (page === 'w') await openWrite(root, store, id);
    else if (page === 'r') await openRead(root, store, id, inner === 'lib');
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
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#own')) { leaveScreen(); forgetMarks(); } });
// Стереть насовсем то, что удалили больше получаса назад
export const sweep = () => store.list();
// Картинка чата в старой записи (js/own.js)
export const faceOf = (text) => storyInfo(text).face;
// Файл выбрали на главной: «Открыть историю друга»
export function friendFile(file) { setFile(file, false); if (location.hash === '#own/file') return; location.hash = '#own/file'; }

// ---------- Мои истории ----------
async function openMine(root) {
  const list = (await store.list()).filter((x) => x.kind !== 'friend');
  const rows = list.map((x) => h('div', { class: 'o-story' }, h('button', { type: 'button', class: 'op', onclick: () => go('#own/w/' + x.id) },
    h('span', { class: 'cv' }, x.icon && x.icon !== 'mine' ? ic(x.icon, 28) : [...titleShown(x.title)][0] || '?'), h('span', { class: 'm' }, h('b', {}, titleShown(x.title)), h('small', {}, x.ready ? '' : h('span', { class: 'dr' }, T.draftMark), countLine(x)), h('small', { class: 'when' }, `${T.changed} ${changedAt(x.at)}`))),
  iconBtn('dots', `${T.more}: ${titleShown(x.title)}`, () => rowMenu(root, x), 'dots')));
  // удалили – полчаса строка ждёт здесь, даже если приложение закрывали; потом история стирается насовсем
  list.forEach((x, i) => showFace(x, rows[i].querySelector('.cv')));
  const lost = await store.gone().catch(() => []), again = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const goneRows = lost.map((x) => h('div', { class: 'o-gone' }, h('span', { class: 'm' }, T.deletedOne, h('small', {}, titleShown(x.title))), h('button', { type: 'button', class: 'o-lk', 'aria-label': `${T.giveBack}: ${titleShown(x.title)}`, onclick: async () => { const r = await store.unremove(x.id); toastNext(r.ok ? T.returned : T.storyGone); again(); } }, T.giveBack)));
  const goneT = lost.length ? setTimeout(again, Math.min(...lost.map((x) => x.left)) + 1000) : 0;
  const net = h('div', {}), paint = () => net.replaceChildren(...[stripe()].filter(Boolean));
  const open = () => pickFile(true, () => go('#own/file'));
  screen(root, pageHead(T.tabMine, null, iconBtn('file', T.openCopy, open)), net, h('main', { class: 'o-body' }, list.length
    ? [...rows, ...goneRows, h('button', { type: 'button', class: 'o-keepline', onclick: () => go('#own/icon') }, (mayWipe() ? T.iconAsk : T.onlyHere) + '. ', h('span', {}, mayWipe() ? T.iconHow : T.howKeep))]
    : [...goneRows, h('div', { class: 'o-empty' }, h('h2', {}, T.emptyTitle), note(T.emptyText), btn(T.create, 'pri', () => go('#own/new')), btn(T.openCopy, 'txt', open))]), tabs('mine'));
  paint();
  window.addEventListener('online', paint); window.addEventListener('offline', paint);
  onLeave(() => { clearTimeout(goneT); window.removeEventListener('online', paint); window.removeEventListener('offline', paint); });
  showNext();
}
async function rowMenu(root, x) {
  const m = await store.copyMark(x.id).catch(() => null), then = (fn) => () => { s.close(); fn(); };
  const again = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const s = sheet(titleShown(x.title), [
    li('edit', T.edit, '', then(() => go('#own/w/' + x.id))),
    li('share', T.toFriend, T.toFriendText, then(() => go('#own/s/' + x.id))),
    li('warn', T.check, T.checkText, then(() => go('#own/c/' + x.id))),
    li('clock', T.versTitle, T.menuVers, then(() => go('#own/v/' + x.id))),
    li('save', T.menuCopy, m ? T.menuCopyAt(agoAt(m.at)) : T.menuCopyNo, then(async () => { const f = await store.copyOut(x.id); if (await saveCopy(f) && !f.shut.length) await store.copied(x.id).catch(() => {}); })),
    li('trash', T.menuDel, '', then(() => {
      const q = sheet(T.deleteAsk(titleShown(x.title)), [note(T.deleteText), btn(T.deleteYes, 'red', async () => {
        q.close();
        const r = await store.remove(x.id);
        if (!r.ok) { toast(T.notSaved); return; }
        dropWaits(x.id);
        toastNext(T.deleted, { label: T.giveBack, act: async () => { await r.undo(); toastNext(T.returned); again(); } });
        again();
      }), btn(T.keepIt, 'txt', () => q.close())]);
    }), 'red')]);
}

// ---------- Прошлые сохранения ----------
async function openVersions(root, id) {
  const r = await store.open(id);
  if (!r) { toastNext(T.storyGone); go('#own', true); return; }
  // за год их сотни: по месяцам, сначала последние, остальные – «Показать ещё»
  const times = await store.times(id), rows = h('div', {}), more = h('button', { type: 'button', class: 'o-lk', onclick: () => add() }, T.showMore);
  let at = 0, month = monthOf(Date.now()), any = false;
  const row = (b, x, right) => h('div', { class: 'o-li' }, h('span', { class: 'm' }, h('b', {}, b), h('small', {}, countLine(x))), right);
  const back1 = (v) => row(versionAt(v.at), v, h('button', { type: 'button', class: 'o-lk', onclick: async () => {
    const d = await store.restore(id, v.at);
    if (!d.ok) { if (alive(me)) toast(T.notSaved); return; }
    await store.draft.set(id, null).catch(() => {});
    toastNext(T.versDone(versionAt(v.at).toLowerCase()));
    go('#own/w/' + id, true);
  } }, T.giveBack));
  async function add() {
    more.disabled = true;
    const out = [];
    for (let n = 0; n < 30 && at < times.length; at++) {
      const v = await store.version(id, times[at]);
      if (!v || v.text === r.text) continue;
      const m = monthOf(v.at);
      if (m !== month) { month = m; out.push(h('p', { class: 'o-grp' }, m)); }
      out.push(back1(v)); n++; any = true;
    }
    rows.append(...out);
    more.disabled = false;
    more.classList.toggle('o-hide', at >= times.length);
  }
  await add();
  const me = screen(root, pageHead(T.versTitle, () => leave()), h('main', { class: 'o-body' }, note(T.versText), row(T.versNow, r), rows, more, any ? null : note(T.versNone)));
  const leave = () => back('#own/w/' + id);
}

// ---------- Как не потерять ----------
async function openIcon(root) {
  const n = (await store.list()).filter((x) => x.kind !== 'friend').length;
  screen(root, pageHead(T.iconTitle, () => back('#own')), h('main', { class: 'o-body' }, iconParts(store, n)));
}
