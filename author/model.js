// Лента редактора: что показать и в каком порядке. Из разобранной истории и из того, какие кнопки сейчас открыты
// (picks: сцена выбора → номер кнопки с нуля), получаются строки ленты. Экран рисует их, сам по истории не ходит.
// Чистый модуль: без страницы.
import { innerNode, kindOf } from '../editor/shared/kinds.js';
import { exitsOf, isReplay } from '../editor/shared/mapmodel.js';
import { wayScenes, meetOf } from '../editor/shared/pathops.js';
import { fxWords, soundWords } from '../editor/shared/chatview.js';
import { isOpenEnd, sentBy } from './info.js';
import { soundTitle } from './soundlist.js';
import { roomStep, optStep, startOf, START_AT } from './rooms.js';
import { trustOf } from './trust.js';

const up = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
// Кнопка, которой ещё не дали слов: в файле у неё есть имя (пустой кнопки формат не знает), на экране – «Напиши слова»
export const freshLabel = (n) => 'Кнопка ' + n;
export const isFresh = (o) => /^Кнопка [1-4]$/.test(o.label) && !(o.msgs && o.msgs.length);
export const soundName = (n) => soundTitle(n) || up(soundWords(n).replace(/^звук: /, ''));

// Пункт истории → как он выглядит в ленте: { look: 'msg' | 'pill' | 'strip', text, words, icon }.
// words – слова, которые можно править прямо в ленте (null – нельзя)
export function lookOf(node) {
  const n = innerNode(node) || node, t = n.text || '';
  const strip = (icon, text, words = null, more) => Object.assign({ look: 'strip', icon, text, words }, more);
  switch (n.t) {
    case 'msg':
      if (n.kind === 'text') return { look: 'msg', text: t, words: t };
      if (n.kind === 'deleted') return { look: 'msg', text: 'Сообщение удалено', words: null, dim: true };
      if (n.kind === 'photo' || n.kind === 'audio') return { look: 'msg', text: t, words: null, media: n.kind, file: n.file || '', hidden: !!n.hidden };
      return { look: 'msg', text: ({ video: 'Видео', sticker: 'Стикер' }[n.kind] || 'Файл') + (t ? ': ' + t : ''), words: null, dim: true, file: n.file || '' };
    case 'time': return { look: 'pill', text: n.value, words: n.value };
    case 'date': case 'system': return { look: 'pill', text: t, words: t };
    case 'transition': return { look: 'pill', text: t, words: null };
    case 'author': return strip('text', t, t);
    case 'sound': return strip('sound', soundName(n.name), null, { sound: n.name });
    case 'effect': return strip('shake', up(fxWords(n.name)));
    case 'vibrate': return strip('shake', 'Телефон дрожит');
    case 'typing': return strip('dots', `Печатает ${n.sec} с`);
    case 'call': return strip('call', 'Звонок: ' + n.name, null, { fixed: true });
    case 'voice': return strip('door', `${n.label}: ${t}`);
    case 'bg': return strip('bg', n.file ? 'Фон чата' : 'Фон закончился', null, { media: 'bg', file: n.file || '' });
    case 'removed': return strip('exit', 'Удалили из общего чата. Кто: ' + n.who);
    case 'returned': return strip('group', 'Вернули в общий чат. Кто: ' + n.who);
    default: { const k = kindOf(n); return strip('text', k ? k.label : 'Команда'); }
  }
}

const isMsg = (n) => !!n && n.t === 'msg';
const msgsIn = (sc) => sc.items.filter((x) => isMsg(innerNode(x))).length;

// Строки ленты: { t, id, … }
//   item  { scene, i, node, look…, who, me }     opt  { scene, i, opt, m, text, auto }
//   pick  { scene, i, options: [{ label, fresh, n, count, empty, on }] }
//   meet  – пути сошлись;  fin { scene, choice, label } – путь кончился, что дальше?
//   end   { scene, i, title } – конец истории;  loop – отсюда история идёт по кругу
//   room  { scene, i, room } – отсюда личка с этим героем
// у каждой строки – room: в каком чате она ('' – общий), bg: какой за ней фон, out: главный герой не в группе
// at – то же для любого места: Map('сцена:пункт' → { room, bg, out, met }); met – незнакомцы, которые уже написали, dead – погибшие
// у строк пути – lane { scene, i, opt } (чей это путь). tail – место, куда встаёт новое, если метку не двигали
export function buildFeed(story, picks = {}) {
  const rows = [], lanes = [], shown = new Set(), laneOf = new Map(), at = new Map();
  let now = Object.assign({ bg: '' }, startOf(story));
  let k = story.sceneOrder[0], tail = null;
  const lane = () => lanes[lanes.length - 1] || null;
  const add = (r) => { r.lane = lane(); r.room = now.room; r.bg = now.bg; r.out = now.out && story.isGroup; rows.push(r); };
  while (k && story.scenes[k]) {
    if (shown.has(k)) { add({ t: 'loop', id: 'l:' + k }); break; }
    // вышли из пути в общее место – пути сошлись
    let out = false;
    while (lanes.length && !lane().mine.has(k)) { lanes.pop(); out = true; }
    if (out) add({ t: 'meet', id: 'm:' + k, scene: k });
    shown.add(k); laneOf.set(k, lane());
    const sc = story.scenes[k], e = exitsOf(story, k);
    let next = null, stop = false, last = -1;
    at.set(k + ':-1', now);
    for (let i = 0; i < sc.items.length && !stop; i++) {
      const n = sc.items[i];
      if (n.t === 'jump' && !n.cond) { next = n.target; stop = true; break; }
      if (n.t === 'end') {
        stop = true;
        if (isOpenEnd(n)) { if (lane()) add({ t: 'fin', id: 'f:' + k, scene: k }); } else add({ t: 'end', id: 'e:' + k, scene: k, i, title: n.title || '', words: n.kind ? null : n.title || '' });
        break;
      }
      if (n.t === 'choice') {
        stop = true;
        const cur = Math.min(Math.max(0, picks[k] || 0), n.options.length - 1), locked = !!n.vote || isReplay(n);
        const meet = meetOf(story, k), ways = n.options.map((o, j) => {
          const mine = wayScenes(story, k, j, meet);
          let c = isFresh(o) ? 0 : sentBy(o).length, body = 0;
          for (const s of mine) for (const x of story.scenes[s].items) { const y = innerNode(x); if (isMsg(y)) body++; else if (y && y.t === 'choice') body += y.options.reduce((a, q) => a + (isFresh(q) ? 0 : sentBy(q).length), 0); }
          // пусто – только пока путь не закончен: ответ кнопки и сразу общее – не пустой
          const unfinished = [...mine].some((s) => exitsOf(story, s).kind === 'none' || story.scenes[s].items.some(isOpenEnd));
          return { label: o.label, desc: o.desc || '', trust: trustOf(o), fresh: isFresh(o), n: j, count: c + body, empty: !body && (unfinished || !c), on: j === cur, mine };
        });
        const call = sc.items.slice(0, i).some((x) => (innerNode(x) || {}).t === 'call'); // на звонок отвечают две кнопки, без замков
        add({ t: 'pick', id: 'p:' + k, scene: k, i, locked, call, options: ways });
        const o = n.options[cur];
        lanes.push({ scene: k, i, opt: cur, label: o.label, fresh: isFresh(o), total: n.options.length, mine: ways[cur].mine });
        const own = o.msgs && o.msgs.length ? o.msgs : null;
        if (own) own.forEach((m, j) => add(Object.assign({ t: 'opt', id: `o:${k}:${i}:${cur}:${j}`, scene: k, i, opt: cur, m: j, who: story.me, me: true, auto: false }, lookOf(m))));
        else if (o.text && !isFresh(o)) add({ t: 'opt', id: `o:${k}:${i}:${cur}:0`, scene: k, i, opt: cur, m: 0, who: story.me, me: true, auto: true, look: 'msg', text: o.text, words: o.text });
        now = optStep(story, now, o);
        next = o.target;
        break;
      }
      const inner = innerNode(n), was = now.room;
      // правило чтения – author/rooms.js: какой чат, удалили ли, кто знаком; фон держится до следующего
      now = roomStep(story, now, n);
      if (inner.t === 'bg') now = Object.assign({}, now, { bg: inner.file || '' });
      at.set(k + ':' + i, now);
      last = i;
      if (inner.t === 'room') { if (now.room && now.room !== was) add({ t: 'room', id: `i:${k}:${i}`, scene: k, i }); continue; }
      add(Object.assign({ t: 'item', id: `i:${k}:${i}`, scene: k, i, node: n, cond: n.t === 'cond' || !!n.cond, who: isMsg(inner) ? inner.who : '', me: isMsg(inner) && (inner.who === story.me || inner.who === 'Я') }, lookOf(n)));
    }
    tail = { scene: k, after: last };
    if (!stop && e.kind === 'fall') next = e.targets[0];
    else if (!stop && lane()) add({ t: 'fin', id: 'f:' + k, scene: k });
    k = next;
  }
  return { rows, tail, laneOf, at };
}
export const placeAt = (feed, mark) => (mark && feed.at.get(mark.scene + ':' + mark.after)) || Object.assign({ bg: '' }, START_AT);
export const startRoom = (feed, scene) => (feed.at.get(scene + ':-1') || { room: '' }).room;

// Место «новое встанет сюда» → перед какой строкой его нарисовать; -1 – в самом конце, рисовать не нужно
export function markRow(feed, mark) {
  const { rows } = feed;
  if (!mark) return -1;
  for (let j = 0; j < rows.length; j++) {
    const r = rows[j];
    if ((r.t === 'item' || r.t === 'room') && r.scene === mark.scene && r.i > mark.after) return j;
    if ((r.t === 'pick' || r.t === 'end') && r.scene === mark.scene) return j;
    if (r.t === 'fin' && r.scene === mark.scene) return j;
  }
  // сцена кончается переходом: метка – за последней её строкой, а в пустом пути – сразу за кнопками
  const l = feed.laneOf.get(mark.scene) || null;
  let last = -1;
  rows.forEach((r, j) => { if (r.scene === mark.scene ? r.t === 'item' || r.t === 'room' || r.t === 'meet' : l && (r.t === 'pick' || r.t === 'opt') && r.scene === l.scene) last = j; });
  return last < 0 || last + 1 >= rows.length ? -1 : last + 1;
}

// Есть ли такое место: сцена на месте и пункт после – не за выходом; иначе null
export function goodMark(story, feed, mark) {
  if (!mark || !story.scenes[mark.scene] || !feed.laneOf.has(mark.scene)) return null;
  const items = story.scenes[mark.scene].items, exit = items.findIndex((n) => (n.t === 'jump' && !n.cond) || n.t === 'choice' || n.t === 'end');
  const max = (exit < 0 ? items.length : exit) - 1;
  return Object.assign({ scene: mark.scene, after: Math.max(-1, Math.min(mark.after, max)) }, mark.hand ? { hand: true } : null);
}
// Место «новое встанет сюда» после правки: между теми же сообщениями и в том же чате. gone – пункт, который убрали, put – куда
// его переставили ({ scene, i }); остальное видно по общему началу и концу сцены. Строки «[чат …]» редактор ставит сам – не считаем
export function carryMark(was, now, picks, mark, { gone = null, put = null } = {}) {
  const k = mark.scene;
  if (!was.scenes[k] || !now.scenes[k]) return mark;
  const own = (st, end = Infinity) => st.scenes[k].items.slice(0, end).filter((n) => n.t !== 'room').map((n) => JSON.stringify(n, (x, v) => (x === 'line' ? undefined : v)));
  const a = own(was); let c = own(was, mark.after + 1).length, p = 0, s = 0;
  if (gone && gone.scene === k) { const g = own(was, gone.i).length; a.splice(g, 1); if (c > g) c--; }
  const b = own(now), min = Math.min(a.length, b.length), top = put && put.scene === k ? own(now, put.i).length : min;
  while (p < Math.min(min, top) && a[p] === b[p]) p++;
  while (s < min - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  if (c > p) { if (a.length - c <= s) c += b.length - a.length; else { const j = b.indexOf(a[c - 1], p); c = j >= 0 ? j + 1 : a.length === b.length ? c : p; } }
  const items = now.scenes[k].items, room = placeAt(buildFeed(was, picks), mark).room, feed = buildFeed(now, picks);
  let i = -1;
  while (c > 0) if (items[++i].t !== 'room') c--;
  for (let j = i; j === i || (items[j] && items[j].t === 'room'); j++) if (placeAt(feed, { scene: k, after: j }).room === room) return { scene: k, after: j };
  return { scene: k, after: i };
}
// Последнее место сцены: перед её выходом
export const sceneEnd = (story, scene) => goodMark(story, { laneOf: new Map([[scene, null]]) }, { scene, after: 1e9 });

// Куда можно передвинуть строку: между строками общего и открытого пути → [{ before: номер строки, to: { scene, after } }].
// В личку встают только слова её двоих; в общий чат – только тех, кто в нём есть
export function slotsFor(feed, id, story) {
  const out = [], from = feed.rows.findIndex((r) => r.id === id), me = feed.rows[from];
  if (!me || me.t !== 'item') return out;
  const fits = (room) => me.look !== 'msg' || (room ? me.me || me.who === room : !(story && story.isGroup && (story.characters[me.who] || {}).outside));
  // «удалили» и «вернули» до надписи «Личка» и сразу после неё – одно и то же место
  const event = ['removed', 'returned'].includes((innerNode(me.node) || me.node).t), isRoom = (j) => !!feed.rows[j] && feed.rows[j].t === 'room';
  const idle = (j) => event && (j === from || j === from + 1 || (j === from - 1 && isRoom(j)));
  const put = (j, scene, after, fin) => {
    if (scene === me.scene && (after === me.i || after === me.i - 1 || idle(j))) return;
    if (event && isRoom(j - 1)) return;
    const last = fin ? Math.max(-1, ...[...feed.at.keys()].filter((k) => k.startsWith(scene + ':')).map((k) => +k.slice(scene.length + 1))) : after;
    if (fits(placeAt(feed, { scene, after: last }).room)) out.push({ before: j, to: { scene, after } });
  };
  feed.rows.forEach((r, j) => {
    const p = feed.rows[j - 1];
    // личка кончилась: место в самом её конце – отдельно от места сразу за ней
    if (!event && p && p.t === 'item' && p.room && p.room !== r.room && r.scene === p.scene && r.i > p.i + 1) put(j, p.scene, p.i);
    if (r.t === 'fin') { if (me.scene !== r.scene || feed.rows.some((q) => q.t === 'item' && q.scene === r.scene && q.i > me.i)) put(j, r.scene, 1e9 - 1, true); } else if (['item', 'room', 'pick', 'end'].includes(r.t)) put(j, r.scene, r.i - 1);
  });
  // история не закончена: место и под самым последним
  const n = feed.rows.length, end = feed.rows[n - 1];
  if (end.t === 'item' && feed.tail && end.scene === feed.tail.scene) put(n, end.scene, end.i);
  return out;
}

// Кнопки, которые надо нажать, чтобы сцена оказалась в ленте: { сцена выбора: номер } или null – до неё не дойти
export function picksTo(story, scene) {
  const start = story.sceneOrder[0], from = new Map([[start, null]]), q = [start];
  while (q.length) {
    const k = q.shift();
    if (k === scene) break;
    const e = exitsOf(story, k);
    e.targets.concat(e.cond.map((c) => c.target)).forEach((t, i) => { if (story.scenes[t] && !from.has(t)) { from.set(t, { k, opt: e.choice && i < e.choice.options.length ? i : null }); q.push(t); } });
  }
  if (!from.has(scene)) return null;
  const out = {};
  for (let s = from.get(scene); s; s = from.get(s.k)) if (s.opt !== null) out[s.k] = s.opt;
  return out;
}

export { meetOf, msgsIn };
