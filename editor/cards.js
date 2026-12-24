// Карточки дерева (техзадание 17): один рисовальщик и для просмотра, и для правки. Карточка – обычные элементы страницы
// в размерах дерева; что на ней – node.view из раскладки (shared/layout-tree.js, treecards.js). Сам ничего не меняет:
// места правки помечены data-a (что это за слова) и data-act (что за кнопка), их ведёт cardedit.js.
// data-a: «t» – название сцены; «r:пункт:text|value|label» – слова строки; «o:пункт:номер:label|desc|say:k» – слова кнопки.
// Всё – через textContent.
import { h } from './dom.js';
import { s } from './svg.js';
import { CT } from './card-texts.js';
import { chapterAt, chapterFull, titleOf } from './shared/chapterwords.js';
import { TT } from './tree-texts.js';
import { colorOf } from './scene.js';
import { whyNot } from '../js/narrative/rules.js';
import { bidiShow } from './shared/bidi.js';
import { pastOf } from './shared/chatview.js';
import { TRUST, FEAR, autoWords } from './shared/locks.js';
import { picBox, wideCard } from './shared/cardsize.js';
import { FOLD_MIN, FOLD_SHOW } from './shared/layout-tree.js';
import { exitsOf } from './shared/mapmodel.js';

export const ratios = new Map(); // файл → ширина к высоте: узнали, когда картинка загрузилась
export const isScene = (n) => n.id.startsWith('s:');

export const ICON = {
  play: 'M5,3.2 L12.6,8 L5,12.8 Z', stop: 'M4.5,4.5 H11.5 V11.5 H4.5 Z',
  fx: 'M9.2,1.8 L3.6,9 H7.4 L6.6,14.2 L12.4,6.8 H8.6 Z',
  up: 'M8,13 V3.4 M4.2,7 L8,3.2 L11.8,7', down: 'M8,3 V12.6 M4.2,9 L8,12.8 L11.8,9',
  group: 'M5.6,7.6 a2.3,2.3 0 1,0 -.1,0 Z M10.9,7.6 a1.9,1.9 0 1,0 -.1,0 Z M1.4,13.2 c0,-3 1.6,-4.3 4.1,-4.3 s4.1,1.3 4.1,4.3 M10.4,9.1 c2.4,-.2 4.1,1 4.1,4.1',
  one: 'M8,7.8 a2.7,2.7 0 1,0 -.1,0 Z M3,13.6 c0,-3.2 2,-4.6 5,-4.6 s5,1.4 5,4.6',
  bin: 'M3,4.6 H13 M6.2,4.6 V3 H9.8 V4.6 M4.4,4.6 L5.2,13.2 H10.8 L11.6,4.6 M6.9,7 V11 M9.1,7 V11',
  left: 'M10,3.4 L5.4,8 L10,12.6',
  dots: 'M3.4,8 h.01 M8,8 h.01 M12.6,8 h.01', grip: 'M6,4 h.01 M10,4 h.01 M6,8 h.01 M10,8 h.01 M6,12 h.01 M10,12 h.01',
  ok: 'M3.2,8.6 L6.6,12 L13,4.6', no: 'M4,4 L12,12 M12,4 L4,12', plus: 'M8,3.4 V12.6 M3.4,8 H12.6', memo: 'M4,2.6 H12 V13.6 L8,10.8 L4,13.6 Z',
  words: 'M3,4 H13 M3,7 H13 M3,10 H13 M3,13 H9',
  cross: 'M8,3 V13.4 M4.8,6.2 H11.2', flag: 'M4,14 V2.6 H12.6 L10.4,5.6 L12.6,8.6 H4', dot: 'M8,8 h.01',
  lock: 'M3.8,7.4 H12.2 V13.6 H3.8 Z M5.6,7.4 V5 a2.4,2.4 0 0,1 4.8,0 V7.4 M8,10 V11.2', unlock: 'M3.8,7.4 H12.2 V13.6 H3.8 Z M5.6,7.4 V4.2 a2.4,2.4 0 0,1 4.6,-1 M8,10 V11.2',
  out: 'M9.4,3 H3.4 V13 H9.4 M7,8 H13.8 M11.2,5.2 L14,8 L11.2,10.8', back: 'M6.6,3 H12.6 V13 H6.6 M2,8 H9 M6.2,5.2 L9,8 L6.2,10.8',
};
export const icon = (name, cls) => s('svg', { class: 'ci ' + (cls || '') + ' ci-' + name, width: 16, height: 16, viewBox: '0 0 16 16' }, s('path', { d: ICON[name] || ICON.dot }));
export function btn(act, title, ic, cls, text) {
  const b = h('button', { className: cls || 'c-ib', type: 'button', 'data-act': act, title, 'aria-label': title, tabindex: '-1' });
  if (ic) b.append(icon(ic));
  if (text) b.append(h('span', { text }));
  return b;
}
// слова, которые можно менять прямо здесь
const words = (tag, cls, a, text, ph) => h(tag, { className: 'c-txt ' + cls, 'data-a': a, 'data-ph': ph || null, text: text || '' });
const avatar = (story, who, cls) => { const a = h('span', { className: cls || 'c-ava', 'aria-hidden': 'true', text: Array.from(String(who || '?'))[0] }); a.style.background = colorOf(story, who); return a; };
export { avatar };
// Кружок у сообщения рисует look.css (::before строки, отдельного элемента нет – их были бы сотни): буква на цвете героя,
// пришла картинка – она. faces – герой → адрес картинки (tree.js)
export const faceOn = (row, url) => { row.classList.add('pic'); row.style.setProperty('--face', `url("${String(url).replace(/["\\\n]/g, (x) => '%' + x.charCodeAt(0).toString(16).padStart(2, '0'))}")`); };
export function msgFace(row, story, who, faces) {
  const url = faces && faces.get(who);
  row.classList.remove('pic'); row.dataset.l = bidiShow(Array.from(String(who || '?'))[0]); row.dataset.face = who;
  row.style.setProperty('--tone', colorOf(story, who)); row.style.removeProperty('--face');
  if (url) faceOn(row, url);
  return row;
}
// Кружок героя с его картинкой: пока её нет – первая буква на цвете имени
export function faceOf(story, who, media, cls) {
  const a = avatar(story, who, cls), c = Object.prototype.hasOwnProperty.call(story.characters, who) ? story.characters[who] : null;
  if (c && c.avatar && media) Promise.resolve(media(c.avatar)).then((url) => { if (!url) return; const i = document.createElement('img'); i.alt = ''; i.src = url; i.addEventListener('load', () => { a.textContent = ''; a.append(i); }); }, () => {});
  return a;
}

// волна звука: столбики по имени – у разных звуков разные, у одного всегда одна и та же
function wave(name) {
  let x = 7;
  for (const ch of String(name)) x = (x * 31 + ch.codePointAt(0)) % 9973;
  const g = s('svg', { class: 'c-wave', width: 74, height: 20, viewBox: '0 0 74 20' });
  for (let i = 0; i < 15; i++) { x = (x * 73 + 41) % 9973; const hh = 4 + (x % 15); g.append(s('rect', { x: i * 5, y: (20 - hh) / 2, width: 2.6, height: hh, rx: 1.3, class: 'w' + (i % 4) })); }
  return g;
}

const plural3 = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'строка' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 > 20) ? 'строки' : 'строк');

// ---------- строки ----------
const whoEl = (name, color, act) => h(act ? 'button' : 'span', { className: 'c-who ' + color, type: act ? 'button' : null, tabindex: act ? '-1' : null, 'data-act': act ? 'who' : null, title: act ? CT.who : null, text: name });

export function rowEl(q, n, story, faces) {
  const r = q.r, i = q.item, a = `r:${i}:text`;
  const row = h('div', { className: `c-row v-${q.view} i-${r.kind || r.icon || 'x'}` + (q.me ? ' me' : '') + (q.view === 'msg' && !r.deleted && ['photo', 'video', 'sticker'].includes(r.media) ? ' m-pic' : ''), 'data-row': String(i), 'data-tm': (r.media !== 'audio' && q.tm) || null, tabindex: '-1', role: 'group' });
  if (q.pre) row.append(h('div', { className: 'c-if', text: q.pre.replace(/:\s*$/, '') }));
  const put = (...kids) => { row.append(...kids.filter(Boolean)); return row; };
  switch (q.view) {
    case 'msg': msgFace(row, story, r.me ? story.me || r.who : r.who, faces); return put(...msg(q, n, story, a));
    case 'time': return put(h('div', { className: 'c-mid' }, words('span', 'c-pill', `r:${i}:value`, r.text)));
    case 'center': return put(h('div', { className: 'c-mid' }, words('span', 'c-pill' + (r.trans ? ' trans' : ''), a, r.text)));
    // место «Кто пишет» – то же, что у сообщения: нажал – тот же список (cardedit.js)
    case 'author': return put(h('div', { className: 'c-say' }, whoEl(CT.authorRow, 'c-auth', true)), words('div', 'c-author', a, r.text, CT.phAuthor));
    case 'voice': return put(h('div', { className: 'c-voice' }, r.file ? soundBtn('file', r.file) : null, h('div', null, h('div', { className: 'c-vh' }, h('span', { text: CT.voice + ': ' }), words('span', 'c-vl', `r:${i}:label`, r.label, CT.phLabel)), words('div', 'c-vt', a, r.text, CT.phVoice))));
    case 'dead': return put(h('div', { className: 'c-dead' }, icon('cross'), h('span', { text: r.text })));
    case 'group': return put(h('div', { className: 'c-mid' }, h('span', { className: 'c-gr ' + (r.out ? 'out' : 'in') }, icon(r.out ? 'out' : 'back'),
      h('span', null, h('button', { className: 'c-who', type: 'button', tabindex: '-1', 'data-act': 'who', title: r.out ? CT.whoOut : CT.whoBack, text: r.who }), h('span', { text: r.text.slice(String(r.who).length) })))));
    case 'vote': return put(h('div', { className: 'c-votel', text: r.text }));
    case 'jump': return put(h('div', { className: 'c-line' }, h('span', { text: '→ ' + r.text })));
    default:
  }
  if (r.kind === 'sound') return put(h('div', { className: 'c-sound' }, soundBtn('sound', r.sound), wave(r.sound), h('button', { className: 'c-pick', type: 'button', tabindex: '-1', 'data-act': 'pick-sound', title: CT.replaceSound }, h('span', { className: 'c-kind', text: CT.sound }), h('span', { className: 'c-sname', text: q.text.replace(/^звук:\s*/, '') }))));
  if (r.icon === 'fx') return put(h('div', { className: 'c-fx' }, icon('fx'), h('button', { className: 'c-pick', type: 'button', tabindex: '-1', 'data-act': r.kind === 'effect' ? 'pick-fx' : 'form', title: CT.replace }, h('span', { className: 'c-kind', text: CT.fx }), h('span', { text: r.text.replace(/^эффект:\s*/, '') }))));
  if (r.icon === 'measure') return put(h('div', { className: 'c-mline' }, measure(q.text, r)));
  if (r.icon === 'dots') return put(h('div', { className: 'c-line' }, h('span', { className: 'c-typing', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { text: 'печатает ' }), stepper(r.text.replace(/^печатает…\s*/, ''))));
  return put(h('div', { className: 'c-line' }, icon(r.icon === 'memo' ? 'memo' : 'dot'), h('span', { text: q.text })));
}
const soundBtn = (kind, name) => { const b = btn('play', CT.play, 'play', 'c-play'); b.setAttribute('data-sound', bidiShow(name)); b.sound = { kind, name }; return b; };
// «страх Аня +1»: стрелка вверх или вниз; −/+ появляются на своих местах под мышью
function measure(text, r) {
  const m = /^(.*?)\s*([+−–-]\s?\d+|=\s?-?\d+)$/.exec(text), val = m ? m[2] : '', up = /^\+/.test(val), bad = /^(страх)/i.test(text) ? up : /^[−–-]/.test(val);
  return h('span', { className: 'c-meas ' + (/^=/.test(val) ? 'set' : bad ? 'bad' : 'good') }, icon(/^=/.test(val) ? 'dot' : up ? 'up' : 'down'), h('button', { className: 'c-pick', type: 'button', tabindex: '-1', 'data-act': 'pick-hero', text: m ? m[1] : text }), m ? stepper(val) : null);
}
const stepper = (val) => h('span', { className: 'c-step' }, h('button', { className: 'c-pm', type: 'button', tabindex: '-1', 'data-act': 'minus', title: CT.less, 'aria-label': CT.less, text: '−' }), h('b', { text: val }), h('button', { className: 'c-pm', type: 'button', tabindex: '-1', 'data-act': 'plus', title: CT.bigger, 'aria-label': CT.bigger, text: '+' }));

// «Имя: » одним куском – двоеточие не уезжает на новую строку от имени
const by = (who, sub) => { const c = h('span', { className: 'c-colon', text: ': ' }); return h('span', { className: 'c-by' }, who, sub, c); };
function msg(q, n, story, a) {
  const r = q.r, who = whoEl(q.who, q.color, true), out = [];
  const subs = [r.forwarded ? CT.fwd(r.forwarded) : '', r.replyTo ? CT.reply(r.replyTo) : '', r.edited ? CT.edited : '', typeof r.vanish === 'number' ? CT.vanish(r.vanish) : ''].filter(Boolean);
  const sub = subs.length ? h('span', { className: 'c-sub', text: ' · ' + subs.join(' · ') }) : null;
  if (r.deleted) return [h('div', { className: 'c-say' }, by(who, sub), h('span', { className: 'c-quiet', text: CT.deleted }))];
  if (['photo', 'video', 'sticker'].includes(r.media)) {
    out.push(h('div', { className: 'c-say' }, who, sub), pic(r, n));
    out.push(words('div', 'c-cap', a, r.text, CT.phCap));
    return out;
  }
  if (r.media === 'audio') {
    out.push(h('div', { className: 'c-say' }, who, sub), h('div', { className: 'c-sound msg', 'data-tm': q.tm || null }, soundBtn('file', r.file), wave(r.file), h('button', { className: 'c-pick', type: 'button', tabindex: '-1', 'data-act': 'form', title: CT.replace }, h('span', { className: 'c-kind', text: CT.voiceMsg }), h('span', { className: 'c-sname', text: String(r.file || '').replace(/\.[^.]+$/, '').replace(/_/g, ' ') }))));
    out.push(words('div', 'c-cap', a, r.text, CT.phCap));
    return out;
  }
  return [h('div', { className: 'c-say' }, by(who, sub), words('span', 'c-msg', a, r.text, CT.phText))];
}

const size = (box, b) => { box.style.width = b.w + 'px'; box.style.height = b.h + 'px'; };
export const sizePic = (box, w) => size(box, picBox(w, ratios.get(box.dataset.thumb))); // узнали стороны картинки
// Фото и видео: по середине карточки, целиком; сама картинка приезжает, когда место на экране (tree.js)
function pic(r, n) {
  const sticker = r.media === 'sticker', b = sticker ? { w: 88, h: 88 } : picBox(n.w, ratios.get(r.file));
  const box = h('div', { className: `c-pic k-${r.media}` + (r.hidden ? ' hid' : ''), 'data-thumb': r.file, 'data-kind': r.media, 'data-act': 'pic', tabindex: '-1' },
    h('span', { className: 'c-pic-w', text: CT.loading }),
    h('span', { className: 'c-pic-k', text: r.media === 'video' ? CT.video : sticker ? CT.sticker : CT.photo }),
    r.hidden ? h('span', { className: 'c-pic-h', text: CT.hidden }) : null);
  size(box, b);
  if (r.media === 'video') box.append(btn('play-video', CT.playVideo, 'play', 'c-vplay'));
  return h('div', { className: 'c-picl' + (r.media === 'video' ? ' film' : '') }, box);
}

// Карточка стала шире или уже: она та же самая – открытое поле и фокус на месте
export function fitCard(el, w) {
  el.style.width = w + 'px';
  el.classList.toggle('wide', wideCard(w));
  for (const b of el.querySelectorAll('.c-pic:not(.k-sticker)')) sizePic(b, w);
  for (const b of el.querySelectorAll('.c-add [data-act]')) { const t = (wideCard(w) ? CT.add : CT.addShort)[b.dataset.t]; if (t && b.textContent !== t) b.textContent = t; }
}

// ---------- карточки ----------
// c: { story, edit – можно править }
export function cardEl(n, c) {
  const v = n.view, scene = isScene(n), name = n.kind === 'vote' ? TT.voteShort : scene ? chapterFull(c.story, n.key) : '';
  const label = scene ? (n.kind === 'vote' ? TT.vote : TT.scene(name)) : n.n ? TT.option(n.n, String(n.tip || '').split('\n')[0]) : v.text || v.title || '';
  const el = h('div', { className: (scene ? 'card' : 'ocard') + ' k-' + n.kind + (n.folded ? ' folded' : '') + (wideCard(n.w) ? ' wide' : '') + (c.edit ? ' can-edit' : '') + (v.open === true ? ' is-open' : ''), 'data-id': n.id, 'data-key': scene ? n.key : null,
    'data-scene': scene ? null : n.scene, tabindex: '0', role: 'group', 'aria-label': label });
  const box = h('div', { className: 'c-box' });
  el.append(box);
  if (v.t === 'scene') sceneCard(box, n, v, c);
  else if (v.t === 'vote') voteCard(box, n, v, c);
  else if (v.t === 'option') optionCard(box, n, v.o, c);
  else if (v.t === 'fold') box.append(v.o.cond ? '' : h('span', { className: 'num-o', text: String(n.n) }), v.o.lock ? icon('lock', 'c-lki') : '', h('div', { className: 'c-flab', text: v.o.label }), v.note ? h('div', { className: v.bad ? 'c-fnote bad' : 'c-fnote', text: v.note }) : '');
  else if (v.t === 'note') box.append(h('div', { className: 'c-nt' }, v.end && !v.open ? icon('flag') : null, h('span', { text: v.title })), v.words ? h('div', { className: 'c-nw', text: v.words }) : '');
  else if (v.t === 'split') box.append(icon('fx', 'fork'), h('span', { text: v.text }));
  else box.append(h('span', { text: v.text }));
  if (scene) el.append(h('div', { className: 'c-far', 'aria-hidden': 'true' }, h('span', { text: name })));
  return el;
}

// Шапка: номер пути (если карточка на пути), «Глава 2», название или тихое «+ название»
function chapterHead(c, key) {
  const ch = chapterAt(c.story, key) || { n: 0, path: 0, title: '' };
  return [ch.path ? h('span', { className: 'c-way', title: CT.wayTip(ch.path), text: String(ch.path) }) : null, h('span', { className: 'c-num', text: `Глава ${ch.n}` }), words('span', 'c-name', 't', titleOf(c.story, key), c.edit ? CT.addTitle : '')];
}
export const hasPick = (story, key) => !!exitsOf(story, key).choice; // у главы уже есть выбор
function sceneCard(box, n, v, c) {
  const sc = v.sc, all = sc.rows || [], long = all.length > FOLD_MIN, list = long && v.folded ? all.slice(0, FOLD_SHOW) : all;
  box.append(h('div', { className: 'c-head' }, chapterHead(c, n.key), h('span', { className: 'c-badges' }), h('span', { className: 'c-meta', text: sc.meta || '' }), btn('card-menu', CT.more, 'dots', 'c-ib c-more')));
  rowsInto(box, list, n, c);
  if (!all.length) box.append(h('div', { className: 'c-row c-none', text: CT.empty }));
  if (sc.more) box.append(h('div', { className: 'c-row c-none', text: sc.more }));
  if (long) {
    const more = all.length - FOLD_SHOW;
    box.append(h('button', { className: 'c-fold', type: 'button', 'data-fold': '1', tabindex: '-1', text: v.folded ? `ещё ${more} ${plural3(more)} – развернуть` : 'свернуть' }));
  }
  if (c.edit) box.append(addBar(n.w, Object.assign(sectionsOf(c, sc.gone), { pick: !hasPick(c.story, n.key) }), 'end')); // выбор уже есть – рядом «+ вариант»
}
const sectionsOf = (c, gone) => ({ group: !!c.story.isGroup, any: !!c.anyRoom, gone: gone || null, me: c.story.me || 'Ира' });
// «Аня вне чата»: всё, что внутри, зритель видит, пока её не вернули, – только лички
function goneBox(sec, c) {
  const me = c.story.me || 'Ира', by = (sec.by || []).filter((w) => w && w !== '?');
  return h('section', { className: 'c-out', 'data-out': sec.out, 'aria-label': sec.out === 'all' ? CT.gone(me) : CT.goneSome(me) },
    h('div', { className: 'c-outh' }, icon('out'), h('b', { text: sec.out === 'all' ? CT.gone(me) : CT.goneSome(me) }), by.length ? h('span', { text: by.map((w) => `${pastOf(c.story, w, 'удалил', 'удалила')} ${w}`).join(' или ') }) : null));
}
// Названия чатов для заголовка части: длинное – с многоточием, много разных – первые четыре
const cutName = (s) => (s.length > 60 ? s.slice(0, 59) + '…' : s);
const eitherNames = (l) => CT.either(l.length > 5 ? l.slice(0, 4).concat(CT.moreChats(l.length - 4)) : l);
// Строки частями: «Общий чат», «Личка: Вики»; чат один на всю историю – без частей
function rowsInto(box, list, n, c) {
  let sec = null, host = box, out = null, part = '';
  for (const q of list) {
    const gone = q.sec && q.sec.out ? q.sec.out : '';
    if (q.sec && gone !== (out ? out.dataset.out : '')) { out = gone ? goneBox(q.sec, c) : null; if (out) box.append(out); sec = null; host = out || box; }
    if (q.sec && (!sec || part !== q.sec.id)) {
      part = q.sec.id;
      const priv = q.sec.chats.every(Boolean), both = q.sec.chats.length > 1, base = c.story.isGroup ? CT.common : CT.base;
      const unseen = gone === 'all' && !both && !priv;
      const name = both ? eitherNames(q.sec.chats.map((x) => (x ? CT.priv(cutName(x)) : base))) : priv ? CT.priv(cutName(q.sec.chats[0])) : base;
      sec = h('section', { className: 'c-sec ' + (both ? 'mix' : priv ? 'priv' : 'grp') + (unseen ? ' unseen' : ''), 'data-sec': part.length > 300 ? '' : part, 'aria-label': name },
        h('div', { className: 'c-sh' }, priv && !both ? avatar(c.story, q.sec.chats[0], 'c-ava') : icon('group'), h('span', { text: name }), unseen ? h('span', { className: 'c-un', text: CT.unseen(c.story.me || 'Ира') }) : null, priv && !both ? icon('one', 'end') : null));
      host = sec;
      (out || box).append(sec);
    }
    host.append(rowEl(q, n, c.story, c.faces));
  }
}

// Полоса «добавить»: те же слова внизу карточки и у «+» между строками; главный герой вне общего чата – только личка
export function addBar(w, secs, where) {
  const T = wideCard(w) ? CT.add : CT.addShort, chats = secs.group || secs.any, g = secs.gone, all = !!g && g.out === 'all';
  const b = (act, t, cls) => h('button', { className: 'c-ab ' + (cls || ''), type: 'button', tabindex: where === 'end' ? '-1' : '0', 'data-act': 'add-' + act, 'data-t': t, text: T[t] });
  return h('div', { className: 'c-add', 'data-where': where, role: 'group', 'aria-label': CT.addTo },
    g ? h('div', { className: 'c-ah' }, icon('out'), h('span', { text: all ? CT.goneHint(secs.me) : CT.goneHintSome(secs.me) })) : null,
    all ? null : b('room', chats ? 'room' : 'msg'), chats ? b('priv', 'priv', 'prv') : null, all && g.shut ? null : b('pic', 'pic'), b('sound', 'sound'), secs.pick ? b('choice', 'choice') : null, b('more', 'more'));
}

function voteCard(box, n, v, c) {
  box.append(h('div', { className: 'c-head' }, h('span', { className: 'c-vname', text: TT.vote }), h('span', { className: 'c-badges' }), n.key ? btn('card-menu', CT.more, 'dots', 'c-ib c-more') : ''));
  const rows = (v.sc && v.sc.rows) || [], ask = rows.find((q) => q.c === 't-vote');
  if (v.v && v.v.question) box.append(h('div', { className: 'c-ask', 'data-row': ask ? String(ask.item) : null, text: v.v.question }));
  rowsInto(box, rows.filter((q) => q !== ask).map((q) => Object.assign({}, q, { sec: null })), n, c);
}

const goes = (first) => (first ? h('span', { className: 'c-goes', text: CT.sayIs + ': ' }) : null);
function optionCard(box, n, o, c) {
  const at = o.raw && Number.isInteger(o.item) ? `o:${o.item}:${o.opt}` : '', l = at && !o.vote ? o.lock : null, me = c.story.me || 'Ира';
  if (!o.cond) box.append(h('span', { className: 'num-o', title: at && c.edit && !o.vote ? TT.orderTip : null, text: String(n.n) }));
  const body = h('div', { className: 'c-ob' });
  box.append(body);
  if (at && c.edit && !o.vote) body.append(h('div', { className: 'c-ol', text: CT.btnText }));
  body.append(h('div', { className: 'c-oh' }, l ? icon('lock', 'c-lki') : null, at ? words('span', 'c-lab', at + ':label', o.raw.label || o.raw.text) : h('span', { className: 'c-lab', text: o.label }),
    !l && at && !o.vote && c.free ? btn('lock-on', CT.lockOn, 'unlock', 'c-ib c-lockb') : null, at ? btn('card-menu', CT.more, 'dots', 'c-ib c-more') : null));
  if (at) body.append(words('div', 'c-desc', at + ':desc', o.raw.desc, CT.phDesc)); else if (o.desc) body.append(h('div', { className: 'c-desc', text: o.desc }));
  if (at) {
    // Одно поле – слова на кнопке. Что уйдёт в чат, сказано под ним; другие слова – по ссылке (техзадание 23, пункт 2)
    const m = o.raw.msgs, can = c.edit && !o.vote;
    const other = (text, link) => { const t = h('div', { className: 'c-say same' }, h('span', { className: 'c-quiet', text })); if (can) t.append(' ', h('button', { className: 'c-other', type: 'button', tabindex: '-1', 'data-act': 'say-own', text: link }), words('span', 'c-own', at + ':say:0', '', CT.phSay(me))); return t; };
    if (Array.isArray(m) && !m.length) body.append(other(CT.silent(me), CT.saySome));
    else if (Array.isArray(m)) m.forEach((x, k) => body.append(h('div', { className: 'c-say' }, goes(k === 0), x.kind === 'text' ? words('span', '', `${at}:say:${k}`, x.text) : h('span', { className: 'c-quiet', text: CT.photo.toLowerCase() }))));
    else if (o.say && o.say.text !== o.label) body.append(h('div', { className: 'c-say' }, goes(true), words('span', '', at + ':say:0', o.say.text)));
    else body.append(other(CT.same(me), CT.sayOwn));
  }
  const chips = [];
  for (const e of o.effects || []) chips.push(h('span', { className: 'c-chip ' + e.tone, 'data-ei': Number.isInteger(e.ei) ? String(e.ei) : null, 'data-src': e.src ? `${e.src.item}` : null, 'data-scene': e.src ? e.src.scene : null }, chipBody(e)));
  if (o.canon) chips.push(h('span', { className: 'c-chip up', text: CT.canon }));
  if (o.remember) chips.push(h('span', { className: 'c-chip mem' }, icon('memo'), h('span', { text: CT.remember })));
  if (chips.length) body.append(h('div', { className: 'c-chips' }, chips));
  if (l) body.append(lockBox(l, at, o, c));
  if (o.own && o.own.length) {
    body.append(h('div', { className: 'c-ownh', text: CT.own }));
    for (const m of o.own) body.append(h('div', { className: 'c-row v-msg own', 'data-row': String(m.src.item), 'data-in': m.src.scene, tabindex: '-1' }, h('div', { className: 'c-say' }, whoEl(m.who, m.color, true), h('span', { text: ': ' }), m.raw.kind === 'text' ? words('span', '', `r:${m.src.item}:text`, m.raw.text) : h('span', { text: m.text }))));
  }
}
// Замок: кому откроется, какие слова увидят остальные и от чего это зависит
export function lockWho(p) { const v = String(p.var).replace(/_/g, ' '); return p.who ? `${v[0].toUpperCase() + v.slice(1)}: ${p.who}` : v; }
function lockBox(l, at, o, c) {
  const p = l.part, on = !!c.free, pick = (act, text, title) => h(on ? 'button' : 'span', { className: 'c-pick ' + act, type: on ? 'button' : null, tabindex: on ? '-1' : null, 'data-act': on ? act : null, title: on ? title : null, text });
  const auto = autoWords(c.story, o.raw.need, whyNot);
  return h('div', { className: 'c-lock' + (on ? ' free' : '') },
    h('div', { className: 'c-lh' }, h('span', { text: CT.lock }), on ? h('button', { className: 'c-sw', type: 'button', role: 'switch', 'aria-checked': 'true', tabindex: '-1', 'data-act': 'lock-off', title: CT.lockOff, 'aria-label': CT.lockOff }) : null),
    p ? h('div', { className: 'c-lq ' + (p.var === TRUST ? 'trust' : p.var === FEAR ? 'fear' : '') }, pick('lock-who', lockWho(p), CT.lockWho), pick('lock-how', p.how === 'atMost' ? CT.atMost : CT.atLeast, CT.lockHow), on ? stepper(String(p.value)) : h('span', { className: 'c-step' }, h('b', { text: String(p.value) })))
      : h('div', { className: 'c-lq', title: CT.lockHard }, h('span', { text: l.text })),
    h('div', { className: 'c-lw' }, h('span', { className: 'c-lk', text: CT.lockSee + ' ' }), words('span', '', at + ':lock', o.raw.lock, auto || CT.phLock)),
    on && l.hint && l.hint.text ? h('div', { className: 'c-ln' + (l.hint.warn ? ' warn' : ''), text: l.hint.text }) : null,
    on && l.shut ? h('div', { className: 'c-ln warn', text: CT.lockShut }) : null);
}
function chipBody(e) {
  const m = /^(.*?)\s*([+–−-]\s?\d+)$/.exec(e.text);
  if (!m) return [h('span', { text: e.text })];
  return [icon(/^\+/.test(m[2]) ? 'up' : 'down'), h('span', { text: m[1] }), stepper(m[2])];
}
