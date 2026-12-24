// Читать свою историю или историю друга: настоящий чат (js/chat.js) под полосой «Переписка / Редактор».
// Прогресс – только под ключом own|<id>, с сериями, голосами и доверием зрителя не смешивается.
import { openChat } from '../js/chat.js';
import { parseStory2 } from '../js/narrative/format.js';
import { calm, hush, runTo, runAt, runFresh, placeOf, whereNow } from './readrun.js';
import { screen, pageHead, onLeave, alive, h, iconBtn, go, back, sheet, btn, note, toast, toastNext, showNext, waitPop } from './ui.js';
import { jumpTo } from './write.js';
import { T } from './texts.js';
import { flashMsg } from '../js/ui.js';
import { namesIn, ownSounds, usedMedia } from './media.js';
import { soundUrls } from './soundlist.js';
import { soundName } from '../js/storysounds.js';

const starts = new Map(); // id → место из редактора { row, picks }
export const readFrom = (id, x) => { starts.set(id, x); };

// lib – своя история из «Читать»: открывается, как история друга
export async function openRead(root, store, id, lib = false) {
  const rec = await store.open(id);
  if (!rec) { toastNext(T.storyGone); go('#own', true); return; }
  const friend = rec.kind === 'friend', solo = friend || lib;
  const parsed = parseStory2(rec.text), story = calm(parsed.story), { errors } = parsed;
  // не читается: своя – обратно в редактор, чужая – страница со словами (на главной подсказок нет)
  const stuck = (words) => { if (friend) { screen(root, pageHead(T.friendStory, () => back('#')), h('main', { class: 'o-body' }, note(words))); return; } toastNext(words); go('#own/w/' + id, true); };
  if (errors.length) { stuck(T.readErr); return; }

  // фото и звуки – только из этой истории; чего нет – табличка, в сеть за чужим адресом не ходим
  const urls = new Map(), mine = {}, media = await store.media.list(id).catch(() => []), ownS = new Set(ownSounds(media));
  for (const m of media) { const u = URL.createObjectURL(new Blob([m.bytes], { type: m.type })); urls.set(m.name, u); if (ownS.has(m)) mine[m.name.replace(/\.[^.]+$/, '')] = u; }
  const sounds = soundUrls(namesIn(story).sounds, mine); // те же файлы, что и в редакторе: только разрешённые и свои
  hush(story, (n) => sounds[soundName(n)]); // чужого имени нет в списке – тишина
  onLeave(() => urls.forEach((u) => URL.revokeObjectURL(u)));

  const place = h('div', { class: 'o-chat' + (solo ? ' solo' : '') }), again = iconBtn('again', T.again, () => fromStart(), 'o-again');
  // история друга и своя из «Читать» – как обычная: шапка и меню одни, у самой переписки
  const bar = solo ? null
    : h('nav', { class: 'o-modes top' }, h('div', { class: 'o-seg', role: 'group' }, h('button', { type: 'button', class: 'on', 'aria-pressed': 'true' }, T.read), h('button', { type: 'button', onclick: () => toEdit() }, T.edit)), again);
  const me = screen(root, bar, place);

  const start = starts.get(id); starts.delete(id);
  let run = null;
  try { const was = start ? null : await store.place.get(id, lib); const fresh = solo && !(was && was.taps > 0); if (fresh) runTo(story, null); run = fresh ? runFresh(story) : start ? runTo(story, start.row, start.picks) : runAt(story, was); } catch (e) { console.warn(e); stuck(T.readLoop); return; } // пути ходят по кругу без единого слова (у непрочитанной проверяем до «Старта»)
  const save = () => store.place.set(id, placeOf(run), lib).catch(() => {});
  save();
  const chatRec = { id: 'own|' + id, story, format: 2, errors: [], sig: '', date: '', next: null, files: [], resolve: (f) => urls.get(f) || '', sounds: Object.keys(sounds).length ? sounds : null };
  const chat = await openChat(place, chatRec, { onExit() {}, onNext() {}, preview: { runner: run.runner, lineOf: () => 0, own: true, start: solo, save, mark: T.fictLow, introMark: T.fict, back: solo ? () => back('#') : null, menu: lib && !friend ? [{ icon: 'restart', label: T.again, act: fromStart }, { icon: 'edit', label: T.toEdit, act: () => { waitPop(); toEdit(); } }, { icon: 'share', label: T.toFriend, act: () => { waitPop(); go('#own/s/' + id); } }, { icon: 'bookmark', label: T.finOff, act: () => { waitPop(); offIt(); } }] : friend ? [{ icon: 'restart', label: T.again, act: fromStart }, { icon: 'edit', label: T.ownVersion, act: ownVersion }, { icon: 'trash', label: T.friendDrop, act: dropIt }] : null } });
  onLeave(() => chat.close());
  if (solo) { const b = place.querySelectorAll('.top button'); b[0].setAttribute('aria-label', T.back); b[b.length - 1].setAttribute('aria-label', T.more); } // значки без слов – подписи для чтения вслух
  // доверия и других чисел у героев нет – экран «Герои» был бы пустым: значок не показываем
  if (!Object.values(story.vars || {}).some((v) => v && v.per === 'char')) place.querySelectorAll('.heroes-btn').forEach((b) => b.remove());
  if (!alive(me)) return;
  showNext();

  function fromStart() { run = solo ? runFresh(story) : runTo(story, null); save(); chat.show(null, run.runner); }
  async function toEdit() {
    const w = whereNow(run), r = w.row;
    jumpTo(id, { picks: w.picks, row: !r ? '' : r.pick ? 'p:' + r.scene : r.opt !== undefined ? `o:${r.scene}:${r.i}:${r.opt}:${r.m}` : `i:${r.scene}:${r.i}` });
    go('#own/w/' + id, true);
  }
  async function ownVersion() {
    const c = await store.copyIn([{ text: rec.text, icon: rec.icon, media: usedMedia(story, media) }]);
    toast(c.ok ? T.ownVersionDone : c.code === 'space' ? T.noSpace : T.notSaved);
  }
  async function offIt() {
    if (!(await store.setReady(id, false).catch(() => false))) { toast(T.notSaved); return; }
    back('#');
    flashMsg(T.finOffDone);
  }
  function dropIt() {
    const q = sheet(T.deleteAsk(story.title), [note(T.deleteText), btn(T.deleteYes, 'red', async () => { q.close(); await store.remove(id); back('#'); }), btn(T.keepIt, 'txt', () => q.close())]);
  }
}
