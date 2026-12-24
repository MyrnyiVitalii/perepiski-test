// Лента редактора на экране: строки buildFeed (model.js) → элементы. Что не изменилось – остаётся тем же элементом:
// ничего не мигает, а поле в сообщении не теряет курсор.
import { h, ic, ava, colorOf } from './ui.js';
import { playBtn } from './player.js';
import { clock } from './insert.js';
import { wave } from './icons.js';
import { T, msgs } from './texts.js';
import { markRow, slotsFor, placeAt } from './model.js';
import { pathColor as shared } from '../editor/shared/chapters.js';

// цвет пути по номеру кнопки с нуля – те же цвета, что в схеме на компьютере
export const pathColor = (i) => shared(i + 1);
const isMsg = (r) => !!r && (r.t === 'item' || r.t === 'opt') && r.look === 'msg';
const same = (a, b) => isMsg(a) && isMsg(b) && a.who === b.who && a.lane === b.lane && a.room === b.room;

// on – действия: file(имя) – фото или звук из телефона, face(герой) – его картинка, tap(id), play(id), slot(место), way(id, n), pen(id, n), addWay(id), dropPick(id), join(id), endHere(id), morePick(id), toEnd(), edInput, edKey
export function makeFeedView(box, on) {
  const kept = new Map(); // ключ → { el, sig, edit }
  let ed = null;          // поле в сообщении, которое правят

  function editor(r, words, label) {
    ed = h('textarea', { class: 'o-ed', rows: '1', 'aria-label': label, enterkeyhint: 'done', maxlength: '4000', autocomplete: 'off' });
    ed.value = words;
    on.edBind(ed);
    return ed;
  }

  function msgEl(r, f, story) {
    const color = r.me ? '' : colorOf(story, r.who);
    const name = () => (r.me ? null : h('span', { class: 'o-nm', style: `color:${color}` }, r.who));
    const cls = `o-r ${r.me ? 'out' : 'in'}${f.first ? ' first' : ''}${f.last ? ' last' : ''}${f.sel ? ' sel' : ''}${f.edit ? ' editing' : ''}${f.moving ? ' o-moving' : ''}`;
    if (r.media) return h('div', { class: cls }, r.me ? null : ava(r.who, color, f.last ? '' : 'sp', on.face(r.who)), mediaEl(r, f.first ? name() : null));
    const b = f.edit ? h('div', { class: 'o-b' }, name(), editor(r, r.words, T.words))
      : h('button', { type: 'button', class: 'o-b' + (r.dim ? ' dim' : ''), onclick: () => on.tap(r.id) }, f.first ? name() : null, h('span', { class: 'tx' }, r.text || ' '));
    return h('div', { class: cls }, r.me ? null : ava(r.who, color, f.last ? '' : 'sp', on.face(r.who)), b);
  }
  // фото и голосовое – как увидит читатель; нажатие выбирает сообщение, ▶ – слушает
  function mediaEl(r, name) {
    const m = on.file(r.file), tap = () => on.tap(r.id), cap = r.text ? h('span', { class: 'tx' }, r.text) : null;
    if (!m) return h('button', { type: 'button', class: 'o-b lost', onclick: tap }, name, h('span', { class: 'tx' }, ic(r.media === 'photo' ? 'photo' : 'mic', 20), r.media === 'photo' ? T.photoGone : T.hole.voiceText), cap);
    if (r.media === 'audio') return h('div', { class: 'o-b o-vm' }, name, h('div', { class: 'l' }, playBtn('в:' + r.file, T.voiceTitle, () => on.play(r.id)), h('button', { type: 'button', class: 'w', 'aria-label': `${T.voiceTitle}, ${r.who}`, onclick: tap }, wave(), h('span', { class: 'n' }, clock(m.sec)))), cap);
    const k = m.w && m.h ? Math.max(0.62, Math.min(1.9, m.w / m.h)) : 1;
    return h('button', { type: 'button', class: 'o-b ph', 'aria-label': `${T.photoOf(r.who)}${r.text ? '. ' + r.text : ''}`, onclick: tap }, name, h('span', { class: 'im', style: `aspect-ratio:${k.toFixed(3)}` }, h('img', { src: m.url, alt: '', loading: 'lazy', decoding: 'async' }), r.hidden ? h('span', { class: 'hd' }, ic('eye', 18), T.photoHidden) : null), cap);
  }
  // герой или соседи поменялись, пока сообщение правят: поле – то же самое
  function msgUpdate(el, r, f, story) {
    const box_ = el.firstChild, b = box_.querySelector('.o-b');
    const fresh = msgEl(Object.assign({}, r), Object.assign({}, f, { edit: false }), story);
    box_.className = fresh.className + ' editing';
    box_.querySelectorAll(':scope > .o-ava').forEach((x) => x.remove());
    const a = fresh.querySelector('.o-ava');
    if (a) box_.insertBefore(a, b);
    b.querySelectorAll('.o-nm').forEach((x) => x.remove());
    if (!r.me) b.insertBefore(h('span', { class: 'o-nm', style: `color:${colorOf(story, r.who)}` }, r.who), b.firstChild);
  }

  // фон чата: сама картинка, стоячая, как экран; место под неё занято сразу – лента не прыгает
  function backEl(r, f) {
    const m = on.file(r.file);
    return h('div', { class: `o-strip bgrow${f.sel ? ' sel' : ''}${f.moving ? ' o-moving' : ''}` }, h('button', { type: 'button', class: 't', onclick: () => on.tap(r.id) },
      h('span', { class: 'bgp' }, m ? h('img', { src: m.url, alt: '', loading: 'lazy', decoding: 'async' }) : ic('bg', 24)), h('span', {}, r.text, h('small', { class: m ? '' : 'no' }, m ? T.backFrom : T.photoGone))));
  }
  function stripEl(r, f) {
    const cls = `o-strip${f.sel ? ' sel' : ''}${f.moving ? ' o-moving' : ''}`;
    const left = r.sound ? playBtn('л:' + r.id, r.text, () => on.play(r.id), { cls: 'o-ib au' }) : h('span', { class: 'i' }, ic(r.icon));
    const t = f.edit ? h('div', { class: 't' }, editor(r, r.words, T.words)) : h('button', { type: 'button', class: 't', onclick: () => on.tap(r.id) }, r.text || ' ');
    return h('div', { class: cls }, left, t, r.sound ? wave() : null);
  }
  function pillEl(r, f) {
    const cls = `o-pill${f.sel ? ' sel' : ''}${f.moving ? ' o-moving' : ''}`;
    return f.edit ? h('div', { class: cls }, editor(r, r.words, T.words)) : h('button', { type: 'button', class: cls, onclick: () => on.tap(r.id) }, r.text || ' ');
  }
  function endEl(r, f) {
    const cls = `o-fin end${f.sel ? ' sel' : ''}`, cap = h('small', {}, r.lane ? T.endPath : T.endCard);
    return h('div', { class: cls }, ic('flag', 21), f.edit ? h('div', { class: 't' }, cap, editor(r, r.words || '', T.words))
      : h('button', { type: 'button', class: 't', onclick: () => on.tap(r.id) }, cap, h('span', {}, r.title ? `«${r.title}»` : '–')));
  }
  // замок и доверие – строчкой на кнопке: видно, не открывая её
  const marks = (t) => { const l = [t.lock ? T.lockMark(t.lock) : '', ...t.gives.map(T.giveMark)].filter(Boolean); return l.length || t.odd ? h('small', { class: 'lk' }, t.lock || t.odd ? ic('lock', 15) : null, l.join(', ')) : null; };
  // нажали на кнопку – её путь, на карандаш – её слова; слов ещё нет – сразу поле
  function pickEl(r, f) {
    const rows = r.options.map((o) => h('div', { class: 'o-opt', style: `--pc:${pathColor(o.n)}` },
      h('button', { type: 'button', class: 'go' + (o.on ? ' on' : ''), 'aria-pressed': String(o.on), onclick: () => (o.fresh && !r.locked ? on.pen : on.way)(r.id, o.n) }, h('span', { class: 'n' }, String(o.n + 1)),
        h('span', {}, h('b', { class: o.fresh ? 'fresh' : '' }, o.fresh ? T.emptyOpt : o.label), h('small', {}, o.empty ? T.emptyWay : (o.on ? T.shown + ', ' : '') + msgs(o.count)), marks(o.trust))),
      r.locked ? null : h('button', { type: 'button', class: 'pen', 'aria-label': T.editOpt(o.n + 1), onclick: () => on.pen(r.id, o.n) }, ic('edit', 21))));
    return h('section', { class: 'o-pick' + (f.sel ? ' sel' : '') },
      h('header', {}, ic('fork', 21), h('span', {}, r.call ? T.callPick : T.pickTitle), r.locked ? null : h('button', { type: 'button', class: 'o-ib', 'aria-label': T.dropPick, onclick: () => on.dropPick(r.id) }, ic('trash'))),
      ...rows, r.locked ? h('p', { class: 'o-note' }, T.locked) : r.options.length < 4 && !r.call ? h('button', { type: 'button', class: 'o-addopt', onclick: () => on.addWay(r.id) }, ic('plus', 20), T.addOpt) : null);
  }
  function finEl(r, empty) {
    const l = r.lane, b = (label, cls, fn) => h('button', { type: 'button', class: 'o-btn ' + cls, onclick: () => fn(r.id) }, label);
    return h('section', { class: 'o-fin' }, h('b', {}, empty ? T.finEmpty(l.fresh ? '' : l.label) : T.finTitle(l.fresh ? T.way(l.opt + 1) : l.label)),
      h('div', { class: 'two' }, b(T.join, 'pri', on.join), b(T.endHere, '', on.endHere), b(T.morePick, 'txt', on.morePick)));
  }

  // Нарисовать. S – состояние экрана { sel, edit, move, mark, fresh }, hint – подсказка пустого чата
  function draw(feed, story, S, hint) {
    const want = [], rows = feed.rows;
    const at = S.move ? -1 : markRow(feed, S.mark), slots = new Map((S.move ? slotsFor(feed, S.move, story) : []).map((s) => [s.before, s.to]));
    let room = ''; // чат строки, которую сейчас ставим: личка – на бирюзовой полосе
    const push = (key, sig, make, lane, more) => want.push(Object.assign({ key, sig: sig + (lane ? '~' + lane.opt : '') + (room ? '~л' : ''), make, lane, room }, more));
    const slot = (j, lane) => { if (slots.has(j)) { const to = slots.get(j); push('s:' + j, JSON.stringify(to), () => h('button', { type: 'button', class: 'o-slot', onclick: () => on.slot(to) }, T.slot), lane); } };
    rows.forEach((r, j) => {
      // место для нового – над «Что дальше?» не рисуем: и так понятно, что путь продолжается отсюда
      const laneHere = r.t === 'fin' ? r.lane : (r.t === 'meet' && rows[j - 1] ? rows[j - 1].lane : r.lane);
      room = rows[j - 1] && rows[j - 1].room === r.room ? r.room : '';
      slot(j, laneHere);
      room = placeAt(feed, S.mark).room;
      if (j === at && r.t !== 'fin' && S.mark) push('mark', '', () => h('div', { class: 'o-mark' }, h('span', {}, T.mark), h('button', { type: 'button', onclick: () => on.toEnd() }, T.markHere)), feed.laneOf.get(S.mark.scene));
      room = r.room || '';
      const f = { sel: S.sel === r.id, edit: S.edit === r.id, moving: S.move === r.id };
      if (isMsg(r)) { f.first = !same(rows[j - 1], r); f.last = !same(r, rows[j + 1]); }
      const flags = JSON.stringify(f), add = (sig, make, more) => push(r.id, flags + sig, make, r.lane, Object.assign({ edit: f.edit, fresh: S.fresh === r.id }, more));
      if (isMsg(r)) add(`${r.who}|${r.me}|${colorOf(story, r.who)}|${r.me ? '' : on.face(r.who)}|${r.text}|${r.media ? r.file + r.hidden + !!on.file(r.file) : ''}`, () => msgEl(r, f, story), r.media ? null : { update: (el) => msgUpdate(el, r, f, story) });
      else if (r.t === 'item') add(`${r.look}|${r.icon}|${r.sound || ''}|${r.text}|${r.file ? r.file + !!on.file(r.file) : ''}`, () => (r.look === 'pill' ? pillEl(r, f) : r.media === 'bg' && r.file ? backEl(r, f) : stripEl(r, f)));
      else if (r.t === 'room') add(r.room, () => h('div', { class: 'o-room' }, ic('one', 21), h('span', {}, T.privateOf(story.me, r.room))));
      else if (r.t === 'end') add(r.title, () => endEl(r, f));
      else if (r.t === 'pick') add(JSON.stringify([r.locked, r.call, r.options.map((o) => [o.label, o.fresh, o.count, o.empty, o.on, o.trust])]), () => pickEl(r, f));
      else if (r.t === 'fin') { const prev = rows[j - 1], empty = !prev || prev.t === 'pick' || prev.t === 'opt'; add(`${r.lane.label}|${r.lane.opt}|${empty}`, () => finEl(r, empty)); }
      else if (r.t === 'meet') add('', () => { const s = ic('fork', 20); s.setAttribute('class', 'dn'); return h('div', { class: 'o-meet' }, s, h('span', {}, T.meet)); });
      else if (r.t === 'loop') add('', () => h('div', { class: 'o-meet' }, ic('again', 20), h('span', {}, T.loop)));
    });
    room = rows.length ? rows[rows.length - 1].room : ''; // место под последним – в его чате
    slot(rows.length, null);
    room = '';
    if (hint) push('hint', JSON.stringify(hint), () => h('div', { class: 'o-hintrow' }, hint.map((x) => h('span', {}, x))), null);

    const now = new Set();
    for (const w of want) {
      const old = kept.get(w.key);
      let el;
      if (old && old.sig === w.sig) el = old.el;
      else if (old && w.edit && old.edit && w.update && old.up) { el = old.el; w.update(el); old.sig = w.sig; }
      else {
        el = h('div', { class: 'o-w' + (w.lane ? ' rail' : '') + (w.room ? ' priv' : '') + (w.fresh ? ' o-new' : ''), style: w.lane ? `--pc:${pathColor(w.lane.opt)}` : null }, w.make());
        if (old && old.el.isConnected) old.el.replaceWith(el);
        kept.set(w.key, { el, sig: w.sig, edit: w.edit, up: !!w.update }); // up – было сообщением: у слов автора строка другая
      }
      el.dataset.id = w.key;
      now.add(w.key);
    }
    for (const [k, v] of [...kept]) if (!now.has(k)) { v.el.remove(); kept.delete(k); }
    let cur = box.firstChild;
    for (const w of want) { const el = kept.get(w.key).el; if (el === cur) cur = cur.nextSibling; else box.insertBefore(el, cur); }
    if (ed && !ed.isConnected) ed = null;
    return ed;
  }
  return { draw, el: (key) => (kept.has(key) ? kept.get(key).el : null), get ed() { return ed; } };
}
