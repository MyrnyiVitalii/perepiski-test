// Читать свою историю или историю друга: настоящий чат (js/chat.js) под полосой «Переписка / Редактор».
// Прогресс – только под ключом own|<id>, с сериями, голосами и доверием зрителя не смешивается.
import { openChat } from '../js/chat.js';
import { parseStory2 } from '../js/narrative/format.js';
import { calm, runTo, runAt, placeOf, whereNow } from './readrun.js';
import { screen, pageHead, onLeave, alive, h, iconBtn, go, back, sheet, btn, note, toast, toastNext, showNext } from './ui.js';
import { jumpTo } from './write.js';
import { T } from './texts.js';
import { namesIn, ownSounds, usedMedia } from './media.js';
import { soundUrls } from './soundlist.js';
import { soundName } from '../js/storysounds.js';
import { innerNode } from '../editor/shared/kinds.js';

const starts = new Map(); // id → место из редактора { row, picks }
export const readFrom = (id, x) => { starts.set(id, x); };

export async function openRead(root, store, id) {
  const rec = await store.open(id);
  if (!rec) { toastNext(T.storyGone); go('#own', true); return; }
  const friend = rec.kind === 'friend';
  const parsed = parseStory2(rec.text), story = calm(parsed.story), { errors } = parsed;
  // не читается: своя – обратно в редактор, чужая – страница со словами (на главной подсказок нет)
  const stuck = (words) => { if (friend) { screen(root, pageHead(T.friendStory, () => back('#')), h('main', { class: 'o-body' }, note(words))); return; } toastNext(words); go('#own/w/' + id, true); };
  if (errors.length) { stuck(T.readErr); return; }
  story.series = ''; story.episode = 0; // ни переноса между сериями, ни голосований зрителей

  // фото и звуки – только из этой истории; чего нет – табличка, в сеть за чужим адресом не ходим
  const urls = new Map(), mine = {}, media = await store.media.list(id).catch(() => []), ownS = new Set(ownSounds(media));
  for (const m of media) { const u = URL.createObjectURL(new Blob([m.bytes], { type: m.type })); urls.set(m.name, u); if (ownS.has(m)) mine[m.name.replace(/\.[^.]+$/, '')] = u; }
  const sounds = soundUrls(namesIn(story).sounds, mine); // те же файлы, что и в редакторе: только разрешённые и свои
  for (const k of story.sceneOrder) for (const x of story.scenes[k].items) { const n = innerNode(x); if (n && n.t === 'sound' && !sounds[soundName(n.name)]) n.name = ''; if (n && n.t === 'choice') for (const o of n.options) o.sounds = (o.sounds || []).filter((q) => sounds[soundName(q)]); } // чужого имени нет в списке – тишина
  onLeave(() => urls.forEach((u) => URL.revokeObjectURL(u)));

  const place = h('div', { class: 'o-chat' + (friend ? ' solo' : '') }), again = iconBtn('again', T.again, () => fromStart(), 'o-again');
  // история друга – как обычная: шапка и меню одни, у самой переписки
  const bar = friend ? null
    : h('nav', { class: 'o-modes top' }, h('div', { class: 'o-seg', role: 'group' }, h('button', { type: 'button', class: 'on', 'aria-pressed': 'true' }, T.read), h('button', { type: 'button', onclick: () => toEdit() }, T.edit)), again);
  const me = screen(root, bar, place);

  const start = starts.get(id); starts.delete(id);
  let run = null;
  try { run = start ? runTo(story, start.row, start.picks) : runAt(story, await store.place.get(id)); } catch (e) { console.warn(e); stuck(T.readLoop); return; } // пути ходят по кругу без единого слова
  const save = () => store.place.set(id, placeOf(run)).catch(() => {});
  save();
  const chatRec = { id: 'own|' + id, story, format: 2, errors: [], sig: '', date: '', next: null, files: [], resolve: (f) => urls.get(f) || '', sounds: Object.keys(sounds).length ? sounds : null };
  const chat = await openChat(place, chatRec, { onExit() {}, onNext() {}, preview: { runner: run.runner, lineOf: () => 0, own: true, save, mark: T.fictLow, back: friend ? () => back('#') : null, menu: friend ? [{ icon: 'restart', label: T.again, act: fromStart }, { icon: 'edit', label: T.ownVersion, act: ownVersion }, { icon: 'trash', label: T.friendDrop, act: dropIt }] : null } });
  onLeave(() => chat.close());
  if (friend) { const b = place.querySelectorAll('.top button'); b[0].setAttribute('aria-label', T.back); b[b.length - 1].setAttribute('aria-label', T.more); } // значки без слов – подписи для чтения вслух
  if (!alive(me)) return;
  showNext();

  function fromStart() { run = runTo(story, null); save(); chat.show(null, run.runner); }
  async function toEdit() {
    const w = whereNow(run), r = w.row;
    jumpTo(id, { picks: w.picks, row: !r ? '' : r.pick ? 'p:' + r.scene : r.opt !== undefined ? `o:${r.scene}:${r.i}:${r.opt}:${r.m}` : `i:${r.scene}:${r.i}` });
    go('#own/w/' + id, true);
  }
  async function ownVersion() {
    const c = await store.copyIn([{ text: rec.text, icon: rec.icon, media: usedMedia(story, media) }]);
    toast(c.ok ? T.ownVersionDone : c.code === 'space' ? T.noSpace : T.notSaved);
  }
  function dropIt() {
    const q = sheet(T.deleteAsk(story.title), [note(T.deleteText), btn(T.deleteYes, 'red', async () => { q.close(); await store.remove(id); back('#'); }), btn(T.keepIt, 'txt', () => q.close())]);
  }
}
