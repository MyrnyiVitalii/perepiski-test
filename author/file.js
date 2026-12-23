// Открыть файл с историей: от друга или свою копию. До нажатия кнопки в телефон ничего не кладём.
import { unpackCopy, checkText, titleIn, MAX_FILE } from './copyfile.js';
import { hasHidden, SOUND_SEC, MAX_BYTES } from './media.js';
import { oldVoices } from './oldvoice.js';
import { decode } from './player.js';
import { redraw } from './photo.js';
import { storyInfo, NO_TITLE } from './info.js';
import { h, ic, screen, pageHead, btn, note, go, back, toast, toastNext } from './ui.js';
import { hasIcon } from './icons.js';
import { T, countLine } from './texts.js';

let got = null; // { mine, file } – что выбрали
export const setFile = (file, mine) => { got = { file, mine }; };
// Окно выбора файла; .txt – как отдаёт приложение
export function pickFile(mine, then) {
  const i = h('input', { type: 'file', accept: '.txt,text/plain', hidden: true });
  i.addEventListener('change', () => { const f = i.files && i.files[0]; i.remove(); if (f) { setFile(f, mine); then(); } });
  document.body.append(i);
  i.click();
}

async function readFile(file, mine) {
  if (file.size > MAX_FILE) return { code: 'big' };
  let r;
  try { r = await unpackCopy(await file.text(), { mine }); } catch (e) { return { code: 'broken' }; }
  if (!r.ok) return r;
  const list = [], skip = []; // skip – названия историй своей копии, которые открыть нельзя: остальные из-за них не пропадают
  let lost = 0, why = '', room = 3 * MAX_BYTES; // на весь файл: честная копия с самыми длинными голосовыми втрое не вырастает
  for (const s of r.stories) {
    const c = checkText(s.text, { mine }), no = (code) => { why = why || code; skip.push(titleIn(s.text) || NO_TITLE); };
    if (!c.ok) { if (!mine) return c; no(c.code); continue; }
    let torn = false;
    // голосовые из своей прежней копии – в wav; не получилось – история открывается без них, и об этом говорим
    if (s.media.some((m) => m.old)) { const v = await oldVoices(s.media, decode, SOUND_SEC, Math.min(MAX_BYTES, room)); s.media = v.media; lost += v.lost; room -= v.size; }
    // чужие фото рисуем заново: что спрятано внутри файла картинки – место съёмки, лишние данные – сюда не попадёт.
    // В своей копии – только если там и правда что-то есть: иначе вернулась бы не точка в точку
    for (const m of s.media) {
      if (!/^image/.test(m.type) || (mine && !hasHidden(m.bytes))) continue;
      try { m.bytes = (await redraw(new Blob([m.bytes], { type: m.type }))).bytes; m.type = 'image/jpeg'; } catch (e) { if (!mine) return { code: 'broken' }; torn = true; break; }
    }
    if (torn) { no('broken'); continue; }
    list.push(Object.assign({}, s, { info: storyInfo(s.text, c.parsed), big: c.big }));
  }
  return list.length ? { ok: true, list, lost, skip } : { code: why };
}

export const pic = (icon, title, big) => h('span', { class: 'o-pic' + (big ? ' big' : '') }, icon && icon !== 'mine' && hasIcon(icon) ? ic(icon, big ? 42 : 32) : [...String(title)][0] || '?');

export async function openFile(root, store) {
  const g = got;
  if (!g) { go('#own', true); return; }
  const home = g.mine ? '#own' : '#', head = (t) => pageHead(t, () => back(home));
  const me = screen(root, head(T.openTitle), h('main', { class: 'o-body' }, note(T.reading)));
  const r = g.ready || (g.ready = await readFile(g.file, g.mine));
  if (!me.isConnected) return;
  if (!r.ok) {
    screen(root, head(T.openTitle), h('main', { class: 'o-body' }, h('div', { class: 'o-empty' }, h('h2', {}, T.badTitle), note(r.code === 'big' ? T.bigText : r.code === 'newer' ? T.newerText : r.code === 'long' ? T.longText : r.code === 'gaps' ? T.gapsText : r.code === 'many' ? T.manyText : r.code === 'voice' ? T.voiceOld : g.mine ? T.badMine : T.badText),
      btn(T.other, 'blue', () => pickFile(g.mine, () => openFile(root, store))), btn(T.toHome, 'txt', () => back('#')))));
    return;
  }
  const have = async (s, kind) => { for (const x of await store.list()) if (x.kind === kind && x.title === s.info.title && x.msgs === s.info.msgs) { const o = await store.open(x.id); if (o && o.text === s.text) return x.id; } return ''; };
  const s = r.list[0];
  let busy = false;
  const once = (fn) => async () => { if (busy) return; busy = true; try { await fn(); } catch (e) { console.warn(e); toast(T.notSaved); } busy = false; };
  const put = async (list, kind) => { const c = await store.copyIn(list, { kind }); if (!c.ok) { toast(c.code === 'space' ? T.noSpace : T.notSaved); return null; } return c.ids; };

  if (!g.mine && r.list.length === 1) { // 9B: прислал друг
    screen(root, head(T.friendStory), h('main', { class: 'o-body' }, h('div', { class: 'o-empty', style: 'min-height:auto;padding-top:26px' }, pic(s.icon, s.info.title, true), h('h2', {}, s.info.title), s.info.about ? note(s.info.about) : null, note(countLine(s.info, true)), h('p', { class: 'o-fict' }, T.author))),
      h('div', { class: 'o-foot pad' }, btn(T.tabRead, 'blue', once(async () => { const id = (await have(s, 'friend')) || (await put([s], 'friend') || [])[0]; if (id) go('#own/r/' + id, true); })),
        btn(T.ownVersion, '', once(async () => { if (await put([s], 'own')) { toastNext(T.ownVersionDone); go('#own', true); } }))));
    return;
  }
  const news = [], rows = [];
  for (const x of r.list) { const old = await have(x, 'own'); if (!old) news.push(x); rows.push(h('div', { class: 'o-li' }, pic(x.icon, x.info.title), h('span', { class: 'm' }, h('b', {}, x.info.title), h('small', {}, countLine(x.info) + (old ? ' – ' + T.has : ''))))); }
  if (!me.isConnected) return;
  screen(root, head(T.copyTitle), h('main', { class: 'o-body' }, rows, news.length ? null : note(T.already), r.skip.length ? h('p', { class: 'o-warnline', role: 'status' }, T.skipped(r.skip)) : null,
    news.some((x) => x.big) ? h('p', { class: 'o-warnline', role: 'status' }, T.slowOpen(news.filter((x) => x.big).map((x) => x.info.title), news.length)) : null, news.length && r.lost ? h('p', { class: 'o-warnline', role: 'status' }, T.voiceLost(r.lost)) : null),
    h('div', { class: 'o-foot pad' }, news.length ? btn(T.addMine, 'pri', once(async () => { if (await put(news, 'own')) { toastNext(T.added(news.length)); go('#own', true); } })) : null, btn(news.length ? T.noNeed : T.back, news.length ? 'txt' : '', () => back(home))));
}
