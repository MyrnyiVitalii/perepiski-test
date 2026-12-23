// «Проверка истории»: что мешает дочитать и что можно усилить. Каждая строка ведёт на своё место.
import { parseStory2 } from '../js/narrative/format.js';
import { findHoles, isUnwritten } from './holes.js';
import { jumpTo } from './write.js';
import { screen, h, ic, pageHead, note, btn, go, back, cameFrom, toastNext } from './ui.js';
import { T } from './texts.js';

export async function openCheck(root, store, id) {
  const rec = await store.open(id);
  if (!rec) { toastNext(T.storyGone); go('#own', true); return; }
  const edit = '#own/w/' + id, body = h('main', { class: 'o-body' }, note(T.checkWait));
  const me = screen(root, pageHead(T.checkTitle, () => back(cameFrom(edit))), body);
  const media = await store.media.list(id).catch(() => []);
  await new Promise((r) => setTimeout(r, 30)); // сначала – экран, потом счёт
  if (!me.isConnected) return;
  const { bad, more, part } = findHoles(parseStory2(rec.text), rec.text, media), open = bad.filter(isUnwritten), wrong = bad.filter((x) => !isUnwritten(x));
  const group = (title, list) => (list.length ? [h('p', { class: 'o-grp', style: 'margin-top:22px!important' }, title), ...list.map((x) => row(x, ''))] : []);
  const row = (x, cls) => h('div', { class: 'o-li' }, ic(x.icon), h('span', { class: 'm' }, h('b', {}, x.title), h('small', { class: cls }, x.text)),
    h('button', { type: 'button', class: 'o-lk', 'aria-label': `${T[x.act]}: ${x.title}`, onclick: () => { jumpTo(id, x.go); back(edit); } }, T[x.act]));
  body.replaceChildren(note(wrong.length ? T.checkBad(wrong.length) : open.length ? T.checkOpenOk : part ? T.checkPart : T.checkOk), ...wrong.map((x) => row(x, 'o-warn')), ...group(T.checkOpen, open), ...group(T.checkMore, more),
    ...(bad.length ? [] : [btn(T.toFriend, 'pri', () => go('#own/s/' + id, true), 'share')]));
}
