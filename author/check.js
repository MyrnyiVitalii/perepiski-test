// «Проверка истории»: что мешает дочитать и что можно усилить. Каждая строка ведёт на своё место.
import { parseStory2 } from '../js/narrative/format.js';
import { findHoles } from './holes.js';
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
  const { bad, more } = findHoles(parseStory2(rec.text), rec.text, media);
  const row = (x, cls) => h('div', { class: 'o-li' }, ic(x.icon), h('span', { class: 'm' }, h('b', {}, x.title), h('small', { class: cls }, x.text)),
    h('button', { type: 'button', class: 'o-lk', 'aria-label': `${T[x.act]}: ${x.title}`, onclick: () => { jumpTo(id, x.go); back(edit); } }, T[x.act]));
  body.replaceChildren(note(bad.length ? T.checkBad(bad.length) : T.checkOk), ...bad.map((x) => row(x, 'o-warn')), ...(more.length ? [h('p', { class: 'o-grp', style: 'margin-top:22px!important' }, T.checkMore), ...more.map((x) => row(x, ''))] : []),
    ...(bad.length ? [] : [btn(T.toFriend, 'pri', () => go('#own/s/' + id, true), 'share')]));
}
