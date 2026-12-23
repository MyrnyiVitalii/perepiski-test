// Что вставляют в историю, кроме слов: фото, звук, голосовое, фон, звонок, голос за дверью, личка, «удалили из чата».
// Здесь – шторки и их кнопки; куда и как встаёт новое, решает экран письма (write.js) – он даёт ctx:
//   E – правки, S – состояние, shelf – фото и звуки, mark(), feed(), room(), partner() – место и чат,
//   face(кто) – картинка героя, put(node, more) – вставить, change(row, поля) – поменять, can(кто) – может ли писать здесь, draft() – запомнить
import { h, ic, sheet, field, btn, note, li, toggle, choose, toast, ava, colorOf } from './ui.js';
import { T } from './texts.js';
import { clean } from './edit.js';
import { pickOne, readPhoto } from './photo.js';
import { VOICE_SEC, FACE_SIDE } from './media.js';
import { MOODS } from './soundlist.js';
import { BACKS, backCanvas, backFile } from './backs.js';
import { playBtn, playSound, stopSound } from './player.js';
import { record, readSound } from './record.js';
import { silence } from './wav.js';
import { wave } from './icons.js';
import { placeAt } from './model.js';
import { hasFriend } from './rooms.js';

const OWN_SEC = 30; // свой звук: длиннее чтение не играет (js/storysounds.js)
const base = (name) => name.replace(/\.[^.]+$/, '');
export const clock = (s) => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const line1 = (s) => clean(s).replace(/\s+/g, ' ');
const badAdd = (r) => (r.code === 'full' ? T.mediaFull : r.code === 'space' ? T.noSpace : T.notSaved);

export function makeInsert(ctx) {
  const { E, S, shelf } = ctx;
  let busy = false;
  const once = (fn) => async () => { if (busy) return; busy = true; try { await fn(); } catch (e) { console.warn(e); toast(T.notSaved); } busy = false; };

  // ---------- Фото ----------
  // row – фото уже в ленте: меняем подпись, картинку, «спрятать»
  function photo(row = null) {
    if (row) { photoSheet(null, row); return; }
    if (ctx.can(S.who)) pickOne('image/*', (f) => photoSheet(f, null));
  }
  function photoSheet(file, row) {
    let got = null, url = row ? shelf.url(row.file) : '', temp = '', turn = 0, hide = !!(row && row.hidden);
    const box = h('div', { class: 'o-ph' }), say = h('p', { class: 'o-warnline', role: 'status' });
    const cap = field(T.photoCap, { value: row ? row.text : '', maxlength: '500', enterkeyhint: 'done' });
    const ok = btn(row ? T.done : T.putWho(S.who), 'pri', once(async () => {
      let name = row ? row.file : '';
      if (got) { const r = await shelf.add(E.story, 'фото', { bytes: got.bytes, type: 'image/jpeg', ext: 'jpg' }); if (!r.ok) { say.textContent = badAdd(r); return; } name = r.name; }
      if (!name) return;
      const x = { file: name, text: line1(cap.input.value), hidden: hide ? 'soft' : '' };
      s.close();
      if (row) ctx.change(row, x); else ctx.put(Object.assign({ t: 'msg', who: S.who, kind: 'photo' }, x));
    }));
    const paint = (state) => {
      ok.disabled = state !== 'ok';
      box.replaceChildren(state === 'ok' ? h('img', { src: url, alt: '' }) : h('span', { class: 'o-note' }, state === 'wait' ? T.photoWait : row ? T.photoGone : T.photoNone));
      box.classList.toggle('wait', state !== 'ok'); box.classList.toggle('no', state === 'no');
    };
    async function take(f) {
      const me = ++turn;
      say.textContent = '';
      paint('wait');
      const r = await readPhoto(f);
      if (me !== turn || !s.open) return;
      if (!r.ok) { say.textContent = T.photoBad[r.code] || T.photoBad.other; paint(url ? 'ok' : 'no'); return; }
      got = r;
      if (temp) URL.revokeObjectURL(temp);
      url = temp = URL.createObjectURL(new Blob([r.bytes], { type: 'image/jpeg' }));
      say.textContent = r.moving ? T.photoGif : '';
      paint('ok');
    }
    const s = sheet(T.addPhoto, [box, h('div', { class: 'o-mid' }, h('button', { type: 'button', class: 'o-small', onclick: () => pickOne('image/*', take) }, T.photoOther)), say, cap.el,
      toggle(T.photoHide, T.photoHideText, hide, (v) => { hide = v; }).el, note(T.photoAsk), ok], { onClose: () => { turn++; if (temp) setTimeout(() => URL.revokeObjectURL(temp), 1000); } });
    cap.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); cap.input.blur(); } });
    paint(url ? 'ok' : 'no');
    if (file) take(file);
  }

  // Картинка героя или чата: выбрать → use(имя файла); say(слова) – что идёт не так, open() – шторка ещё здесь
  function face(use, say, open) {
    pickOne('image/*', async (f) => {
      say(T.photoWait);
      const r = await readPhoto(f, FACE_SIDE);
      if (!open()) return;
      if (!r.ok) { say(T.photoBad[r.code] || T.photoBad.other); return; }
      const a = await shelf.add(E.story, 'фото', { bytes: r.bytes, type: 'image/jpeg', ext: 'jpg' });
      if (!open()) return;
      say(a.ok ? '' : badAdd(a));
      if (a.ok) use(a.name);
    });
  }

  // ---------- Звук ----------
  let tab = MOODS[0].id;
  function sound(row = null) {
    const tabs = h('div', { class: 'o-tabs', role: 'group' }), list = h('div', { class: 'o-snds' });
    const use = (name) => { s.close(); if (row) ctx.change(row, { name }); else ctx.put({ t: 'sound', name }); };
    const one = (name, title, sec, url) => h('div', { class: 'o-snd' }, playBtn('з:' + name, title, async () => { if (!(await playSound('з:' + name, url, sec))) toast(T.soundNone); }, { size: 18 }),
      h('span', { class: 'm' }, h('b', {}, title), h('small', { class: 'a' }, T.secs(sec)), h('small', { class: 'b' }, T.soundPlays)), h('button', { type: 'button', class: 'o-lk au', 'aria-label': `${T.put}: ${title}`, onclick: () => use(name) }, T.put));
    const say = h('p', { class: 'o-warnline', role: 'status' });
    function paint() {
      stopSound();
      tabs.replaceChildren(...[...MOODS, { id: 'my', title: T.soundsMine }].map((m) => h('button', { type: 'button', class: m.id === tab ? 'on' : '', 'aria-pressed': String(m.id === tab), onclick: () => { tab = m.id; paint(); } }, m.title)));
      const on = tabs.querySelector('.on');
      if (on && on.offsetParent) tabs.scrollLeft = on.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2;
      list.scrollTop = 0;
      if (tab !== 'my') { list.replaceChildren(...MOODS.find((m) => m.id === tab).list.map((x) => one(x.name, x.title, x.sec, shelf.soundUrl(x.name)))); return; }
      list.replaceChildren(note(T.mineText), btn(T.mineRec, '', () => { s.close(); voice(null, true); }, 'mic'), btn(T.mineFile, '', () => pickOne('audio/*,.mp3,.m4a,.wav,.ogg', take), 'file'), say, note(T.mineMusic),
        ...shelf.mine().map((m) => one(base(m.name), base(m.name)[0].toUpperCase() + base(m.name).slice(1), m.sec, m.url)));
    }
    async function take(f) {
      say.textContent = T.soundWait;
      const r = await readSound(f, OWN_SEC);
      if (!s.open) return;
      if (!r.ok) { say.textContent = T.soundBad[r.code]; return; }
      const a = await shelf.add(E.story, 'мой звук', r);
      if (!s.open) return;
      if (!a.ok) { say.textContent = badAdd(a); return; }
      paint();
      say.textContent = r.quiet ? T.recQuiet : r.cut ? T.soundCut : '';
    }
    const s = sheet(T.soundTitle, [tabs, list], { full: true, onClose: stopSound });
    paint();
  }

  // ---------- Голосовое и свой звук ----------
  // S.rec – запись, которую ещё не вставили: закрыли шторку или приложение – она на месте
  function voice(row = null, own = false) {
    const who = row ? row.who : S.who;
    if (!row && !own && !ctx.can(who)) return;
    const body = h('div', { class: 'o-rec' });
    let rec = null, left = false;
    const max = own ? OWN_SEC : VOICE_SEC;
    const s = sheet(own ? T.recTitle : T.voiceTitle, body, { onClose: () => { left = true; stopSound(); if (rec) rec.stop(); } });
    const h2 = s.panel.querySelector('h2'), name = (t) => { h2.textContent = t; };
    const round = (cls, label, fn, on = true) => h('button', { type: 'button', class: 'o-round ' + cls, 'aria-label': label, disabled: on ? null : true, onclick: fn }, cls === 'stop' ? h('i') : ic('mic', 34));
    function idle(say = '') {
      name(own ? T.recTitle : T.voiceTitle);
      body.replaceChildren(h('b', { class: 'o-sec' }, '0:00'), h('p', { class: 'o-note' }, own ? T.recTapSound : T.recTap, ' ', T.recMax(max) + '.'), round('go', T.recStart, start), say ? h('p', { class: 'o-warnline', role: 'status' }, say) : h('p', { class: 'o-note' }, own ? T.recSound : T.recWho(who)));
    }
    async function start() {
      if (rec || busy) return;
      busy = true;
      stopSound();
      const wait = setTimeout(() => { if (!rec && !left) body.lastChild.textContent = T.recAsk; }, 500);
      const sec = h('b', { class: 'o-sec', role: 'timer' }, '0:00'), bars = h('div', { class: 'o-bars', 'aria-hidden': 'true' }, Array.from({ length: 21 }, () => h('i')));
      let last = 0, t0 = 0, asked = false, cut = false, tm = 0;
      const r = await record({ max, raw: own, onLevel: (v) => { const n = Date.now(); if (n - last < 70) return; last = n; const b = bars.firstChild; b.style.height = Math.round(6 + v * 38) + 'px'; bars.append(b); }, onStop: () => { clearInterval(tm); if (!asked && !left && Date.now() - t0 < max * 1000 - 300) cut = true; if (!left) saving(); } });
      clearTimeout(wait);
      busy = false;
      if (r.code === 'away') { if (!left) idle(T.recAway); return; } // слова ждут, пока вернутся
      if (r.code) { if (!left) noMic(r.code); return; }
      rec = r;
      t0 = Date.now();
      tm = setInterval(() => { sec.textContent = clock((Date.now() - t0) / 1000); }, 200);
      if (left) rec.stop(); else {
        name(T.recOn);
        body.replaceChildren(sec, bars, round('stop', T.recStop, () => { asked = true; rec && rec.stop(); }), h('p', { class: 'o-note' }, own ? T.recSound : T.recWho(who)));
      }
      const out = await r.done;
      rec = null;
      if (!out.ok) { if (!left) idle(out.code === 'short' ? T.recShort : T.recFail); return; }
      const a = await shelf.add(E.story, own ? 'мой звук' : 'голос', out);
      if (!a.ok) { if (!left) idle(badAdd(a)); else toast(badAdd(a)); return; }
      S.rec = { name: a.name, own, quiet: !!out.quiet };
      ctx.draft();
      if (!left) listen(a.name, cut ? T.recCut : '', out.quiet);
    }
    function saving() { body.replaceChildren(h('b', { class: 'o-sec' }, ''), h('p', { class: 'o-note' }, T.recSaving)); }
    function listen(file, say = '', quiet = false) {
      const m = shelf.get(file), title = own ? T.recTitle : T.voiceTitle;
      name(title);
      const put = () => { s.close(); if (S.rec && S.rec.name === file) S.rec = null; if (row) ctx.change(row, { file }); else if (own) ctx.put({ t: 'sound', name: base(file) }); else ctx.put({ t: 'msg', who, kind: 'audio', file, text: '' }); ctx.draft(); };
      body.replaceChildren(h('div', { class: 'o-vm big' }, playBtn('г:' + file, title, async () => { if (!(await playSound('г:' + file, m.url, m.sec))) toast(T.soundNone); }), wave(), h('span', { class: 'n' }, clock(m.sec))),
        // микрофон закрыли пальцем или он не слышит – спрашиваем, пока не поздно
        quiet ? h('p', { class: 'o-warnline', role: 'status' }, T.recQuiet) : h('p', { class: 'o-note' }, say || T.recListen), row && row.file === file ? btn(T.done, 'pri', () => s.close()) : btn(own ? T.put : T.recPut(who), quiet ? '' : 'pri', put), btn(T.recAgain, quiet ? 'pri' : 'txt', () => { stopSound(); S.rec = null; ctx.draft(); start(); }));
    }
    function noMic(code) {
      name(own ? T.recTitle : T.voiceTitle);
      const app = !!navigator.standalone || (!!window.matchMedia && matchMedia('(display-mode: standalone)').matches);
      body.replaceChildren(...(code === 'none' ? [note(T.micNone)] : [note(T.micNo), note(app ? T.micHowApp : T.micHow)]), btn(T.micAgain, 'pri', start), ...(own ? [] : [btn(T.micSilent, '', once(async () => {
        const a = await shelf.add(E.story, 'голос', { bytes: silence(), type: 'audio/wav', ext: 'wav' });
        if (!a.ok) { toast(badAdd(a)); return; }
        s.close();
        if (row) ctx.change(row, { file: a.name }); else ctx.put({ t: 'msg', who, kind: 'audio', file: a.name, text: '' });
      }))]));
      body.classList.add('left');
    }
    const kept = S.rec && !!S.rec.own === own && shelf.get(S.rec.name) ? S.rec.name : '';
    if (kept) listen(kept, '', S.rec.quiet); else if (row && shelf.get(row.file)) listen(row.file); else idle();
  }

  // ---------- Фон ----------
  function back(row = null) {
    const now = row ? row.file : placeAt(ctx.feed(), ctx.mark()).bg, grid = h('div', { class: 'o-backs' }), say = h('p', { class: 'o-warnline', role: 'status' });
    let sel = null, own = null, temp = '';
    const ok = btn(T.backPut, 'pri', once(async () => {
      if (sel === null) return;
      const bytes = sel === -1 ? own.bytes : await backFile(BACKS[sel]), r = await shelf.add(E.story, 'фон', { bytes, type: 'image/jpeg', ext: 'jpg' });
      if (!r.ok) { say.textContent = badAdd(r); return; }
      put(r.name);
    }));
    const put = (file) => { s.close(); if (row) ctx.change(row, { file }); else ctx.put({ t: 'bg', file }, { chat: false }); };
    const cell = (k, title, pic) => h('button', { type: 'button', class: 'o-back' + (sel === k ? ' on' : ''), 'aria-pressed': String(sel === k), onclick: () => { if (k === -1) { pickOne('image/*', take); return; } sel = k; paint(); } }, pic, h('span', {}, title));
    const pics = BACKS.map(() => h('canvas', { width: '10', height: '14' }));
    function paint() {
      grid.replaceChildren(cell(-1, T.backPhone, own ? h('img', { src: temp, alt: '' }) : h('span', { class: 'i' }, ic('photo', 28))), ...BACKS.map((b, i) => cell(i, b.title, pics[i])));
      ok.disabled = sel === null;
    }
    async function take(f) {
      say.textContent = T.photoWait;
      const r = await readPhoto(f);
      if (!s.open) return;
      if (!r.ok) { say.textContent = T.photoBad[r.code] || T.photoBad.other; return; }
      say.textContent = '';
      own = r; sel = -1;
      if (temp) URL.revokeObjectURL(temp);
      temp = URL.createObjectURL(new Blob([r.bytes], { type: 'image/jpeg' }));
      paint();
    }
    const s = sheet(T.backTitle, [note(T.backText), grid, say, ok, now ? btn(T.backNo, 'txt', () => put('')) : ''].filter(Boolean), { onClose: () => { if (temp) setTimeout(() => URL.revokeObjectURL(temp), 1000); } });
    paint();
    // картинки рисуются по одной: шторка выезжает без задержки
    let i = 0;
    const next = () => { if (!s.open || i >= BACKS.length) return; const c = backCanvas(BACKS[i], 220); c.setAttribute('aria-hidden', 'true'); pics[i] = c; i++; paint(); setTimeout(next, 30); };
    setTimeout(next, 240);
  }

  // ---------- Звонок ----------
  function call(row = null) {
    const n = row ? row.node : null, others = E.story.charOrder.filter((x) => x !== E.story.me);
    const who = field(T.callWho, { value: n ? n.name : others.includes(S.who) ? S.who : '', placeholder: T.callHint, maxlength: '40', enterkeyhint: 'next' }), num = field(T.callNum, { value: n ? n.number : '', maxlength: '30', enterkeyhint: 'done' });
    const plain = (x) => line1(x).replace(/[[\]·|]/g, '').trim();
    const go = () => { const v = { name: plain(who.input.value), number: plain(num.input.value) }; if (!v.name) { who.input.focus(); return; } s.close(); if (row) ctx.change(row, v); else ctx.call(Object.assign({ t: 'call' }, v)); };
    const chips = h('div', { class: 'o-chips' }, others.map((x) => h('button', { type: 'button', onclick: () => { who.input.value = x; } }, x)));
    const s = sheet(T.callTitle, [who.el, chips, num.el, note(T.callText), btn(row ? T.done : T.put, 'pri', go)]);
    for (const f of [who, num]) f.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (f === who) num.input.focus(); else go(); } });
  }

  // ---------- Голос за дверью ----------
  function door(row = null) {
    const n = row ? row.node : null, list = n && n.label && !T.doorPlaces.includes(n.label) ? [n.label, ...T.doorPlaces] : T.doorPlaces;
    let where = n && n.label ? n.label : list[0];
    const words = field(T.doorWords, { value: n ? n.text : '', placeholder: T.doorHint, rows: '2', maxlength: '300', enterkeyhint: 'done' }, 'textarea');
    const go = () => { const text = line1(words.input.value).replace(/[[\]|]/g, '').trim(); if (!text) { words.input.focus(); return; } s.close(); if (row) ctx.change(row, { label: where, text }); else ctx.put({ t: 'voice', label: where, text, file: '' }); };
    const s = sheet(T.doorTitle, [h('p', { class: 'o-grp' }, T.doorWhere), choose(list, where, (x) => { where = x; }, T.doorWhere), words.el, note(T.doorText), btn(row ? T.done : T.put, 'pri', go)]);
    words.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    if (!row) words.input.focus({ preventScroll: true });
  }

  // ---------- Где пишут дальше ----------
  function where() {
    const st = E.story, me = st.me, others = st.charOrder.filter((n) => n !== me), room = ctx.room(), out = placeAt(ctx.feed(), ctx.mark()).out;
    if (!st.isGroup) { const s = sheet(T.whereTitle, [note(T.roomTwo), btn(T.heroNew, 'pri', () => { s.close(); ctx.hero(); }, 'plus')]); return; }
    const go = (r) => { s.close(); ctx.setRoom(r); };
    const here = (r) => (r === room ? h('span', { class: 'o-here' }, ic('ok', 21)) : null), row = (el, r) => { if (here(r)) { el.append(here(r)); el.setAttribute('aria-current', 'true'); } return el; };
    const all = row(li('group', T.whereAll, out ? T.whereOut : T.whereSee([me, ...others.filter((n) => !st.characters[n].outside)]), () => go('')), '');
    if (out) all.disabled = true;
    const s = sheet(T.whereTitle, [out ? note(T.wherePick) : '', all, h('p', { class: 'o-grp' }, T.wherePair), ...others.map((n) => row(h('button', { type: 'button', class: 'o-li', onclick: () => go(n) }, ava(n, colorOf(st, n), '', ctx.face(n)), h('span', { class: 'm' }, h('b', {}, T.pair(me, n)), st.characters[n].stranger ? h('small', {}, T.stranger) : null)), n))].filter(Boolean));
  }

  // ---------- Удалили из чата, вернули ----------
  function inOut(out) {
    const st = E.story, all = st.charOrder.filter((n) => n !== st.me && st.characters[n].declared), list = all.filter((n) => !st.characters[n].outside), friend = !out || hasFriend(st, placeAt(ctx.feed(), ctx.mark()));
    if (!list.length || !friend) { toast(T.outOne); return; }
    let who = list.includes(S.who) ? S.who : list[0];
    const s = sheet(out ? T.outTitle : T.inTitle, [h('p', { class: 'o-grp' }, out ? T.outWho : T.inWho), choose(list, who, (x) => { who = x; }), note(out ? T.outText(st.me) : T.inText(st.me)), btn(T.put, 'pri', () => { s.close(); ctx.group(out, who); })]);
  }

  // Поменять то, что уже в ленте; null – такого экрана нет
  const EDIT = { photo, audio: (r) => voice(r), sound, bg: back, call, voice: door };
  const editOf = (row) => { if (!row || row.t !== 'item' || row.cond) return null; const k = row.media || (row.node && row.node.t); return EDIT[k] ? () => EDIT[k](row) : null; };
  return { photo, face, sound, voice, back, call, door, where, inOut, editOf };
}
