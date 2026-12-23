// В каком чате идёт переписка: общий ('') или личка с героем (его имя). Правило чтения (js/engine.js): [чат Инга]
// открывает личку, [чат группа] – снова общий; ни кнопка, ни переход чат не меняют. Здесь – чтобы человеку об этом не
// думать: новое встаёт в нужный чат само, общий возвращается сам, и ни одно старое сообщение чат не меняет.
// Чистый модуль: без страницы. engine – { parseStory2, sceneKey }.
import { splitDoc, joinDoc } from '../editor/shared/lines.js';
import { sceneSpans, itemSpans } from '../editor/shared/markup.js';
import { innerNode } from '../editor/shared/kinds.js';
import { exitsOf } from '../editor/shared/mapmodel.js';
import { stable } from '../editor/shared/verify.js';
import { samePaths } from '../editor/shared/chatflow.js';

const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const isRoom = (n) => !!n && n.t === 'room';
const isGroupRow = (n) => !!n && (n.t === 'removed' || n.t === 'returned');

// ---- Правило чтения ----
// Место: { room – чат на экране ('' – общий), out – главного героя удалили из общего, met – незнакомцы, которые уже
// написали, dead – погибшие }. Шаг по строке – тот же, что в js/narrative/runner.js (groupEvent, friends, groupClosed):
// повторное «удалили» или «вернули» не меняет ничего, даже чат; удалить того, кому некому писать лично, нельзя
export const START_AT = { room: '', out: false, met: [], dead: [] };
const facts = new WeakMap();
function factsOf(story) {
  let f = facts.get(story);
  if (f) return f;
  let group = false; const die = new Set();
  const look = (n) => { if (isGroupRow(n)) group = true; else if (n.t === 'kill') die.add(n.who); else if (n.t === 'choice') for (const o of n.options) for (const e of o.effects || []) if (e.op === 'kill') die.add(e.who); };
  for (const k of story.sceneOrder) for (const x of story.scenes[k].items) look(innerNode(x) || x);
  let start = START_AT;
  for (const e of story.before || []) { if (e.op === 'removed') { start = Object.assign({}, start, { out: true }); group = true; } else if (e.op === 'kill') { start = Object.assign({}, start, { dead: start.dead.concat(e.who) }); die.add(e.who); } }
  // sure – кто-то точно жив и знаком: тогда «удалили» срабатывает всегда, и за знакомыми следить незачем
  const sure = story.charOrder.some((n) => { const c = story.characters[n]; return c.declared && !isMe(story, n) && !c.stranger && !die.has(n); });
  f = { group, sure, start };
  facts.set(story, f);
  return f;
}
const isMe = (story, who) => who === 'Я' || who === story.me;
export const startOf = (story) => factsOf(story).start;
// Есть ли, кому написать лично
export const hasFriend = (story, s) => story.charOrder.some((n) => { const c = story.characters[n]; return c.declared && !isMe(story, n) && !s.dead.includes(n) && (!c.stranger || s.met.includes(n)); });
const put = (s, x) => Object.assign({}, s, x);
export function roomStep(story, s, node) {
  const n = innerNode(node) || node;
  if (isRoom(n)) return s.room === (n.title || '') ? s : put(s, { room: n.title || '' });
  if (isGroupRow(n)) { const out = n.t === 'removed'; return s.out === out ? s : put(s, { room: '', out: out && hasFriend(story, s) }); }
  if (n.t === 'kill') return s.dead.includes(n.who) ? s : put(s, { dead: s.dead.concat(n.who) });
  if (n.t === 'msg' && has(story.characters, n.who) && story.characters[n.who].stranger && !s.met.includes(n.who) && !(s.out && !s.room && story.isGroup)) return put(s, { met: s.met.concat(n.who) });
  return s;
}
// Нажали кнопку: чат тот же, но кто-то мог погибнуть
export const optStep = (story, s, o) => (o.effects || []).reduce((a, e) => (e.op === 'kill' && !a.dead.includes(e.who) ? put(a, { dead: a.dead.concat(e.who) }) : a), s);

const MAX_AT = 64; // столько разных начал у одной сцены; больше бывает только в злом файле
// С каких мест может начаться каждая сцена: Map(сцена → [место]); первое – то, что встретилось раньше
export function placeStarts(story) {
  const { group, sure, start } = factsOf(story), out = new Map(), keys = new Map(), work = [];
  const no = new Map(story.charOrder.map((n, i) => [n, i])), nums = (l) => l.map((n) => (no.has(n) ? no.get(n) : n)).sort();
  const key = (s) => (!group ? s.room : JSON.stringify(sure ? [s.room, s.out] : [s.room, s.out, nums(s.met), nums(s.dead)])); // героев – номерами: имя бывает длинным
  const go = (k, s) => { if (!has(story.scenes, k)) return; if (!keys.has(k)) { keys.set(k, new Set()); out.set(k, []); } const q = key(s), l = keys.get(k); if (l.has(q) || l.size >= MAX_AT) return; l.add(q); out.get(k).push(s); work.push([k, s]); };
  go(story.sceneOrder[0], start);
  while (work.length) {
    let [k, s] = work.shift(), ch = null;
    const e = exitsOf(story, k);
    for (const n of story.scenes[k].items) {
      s = roomStep(story, s, n);
      if (n.t === 'jump' && n.cond) go(n.target, s);
      if (n.t === 'choice') ch = n;
      if ((n.t === 'jump' && !n.cond) || n.t === 'choice' || n.t === 'end') break;
    }
    e.targets.forEach((t, j) => go(t, ch && ch.options[j] ? optStep(story, s, ch.options[j]) : s));
  }
  return out;
}
const roomsOf = (list) => [...new Set(list.map((s) => s.room))];
// С каких чатов может начаться каждая сцена: Map(сцена → [чаты])
export const roomStarts = (story) => new Map([...placeStarts(story)].map(([k, l]) => [k, roomsOf(l)]));
// Место «после пункта after» сцены; start – место её начала или только его чат
export function placeAfter(story, scene, after, start = '') {
  let s = typeof start === 'object' ? start : (placeStarts(story).get(scene) || []).find((x) => x.room === start) || put(START_AT, { room: start });
  const it = story.scenes[scene].items;
  for (let i = 0; i <= after && i < it.length; i++) s = roomStep(story, s, it[i]);
  return s;
}
export const roomAt = (story, scene, after, start = '') => placeAfter(story, scene, after, start).room;

// Строки «удалили» и «вернули» по порядку: { k, i, t, who, room – чат после неё (null – зависит от пути), works – меняет ли
// хоть что-то, idle – повтор: до неё и так удалили или вернули, up и down – соседи }
export function groupRows(story, starts = placeStarts(story)) {
  const out = [];
  if (!factsOf(story).group) return out;
  for (const k of story.sceneOrder) {
    let now = starts.get(k) || [];
    const it = story.scenes[k].items, by = (i, d) => { for (let j = 0; j < 20 && it[i] && (isRoom(innerNode(it[i])) || isGroupRow(innerNode(it[i]))); j++) i += d; const n = it[i] && innerNode(it[i]); return n ? `${n.t}|${n.who || ''}|${n.text || ''}` : ''; };
    it.forEach((x, i) => {
      const n = innerNode(x) || x, was = now;
      now = was.map((s) => roomStep(story, s, n));
      if (!isGroupRow(n)) return;
      const r = roomsOf(now);
      out.push({ k, i, t: n.t, who: n.who, line: n.line || x.line, room: r.length === 1 ? r[0] : null, up: by(i - 1, -1), down: by(i + 1, 1), works: was.some((s, j) => s !== now[j]), idle: was.length > 0 && was.every((s) => s.out === (n.t === 'removed')) });
    });
  }
  return out;
}

// ---- Правка строк ----
// fn(doc, story, items(сцена) → места пунктов) меняет { repl, del, ins }; новых ошибок быть не должно
export function lineEdit(engine, text, fn) {
  const doc = splitDoc(text), was = engine.parseStory2(text), eol = (doc.lines.find((l) => l.eol) || { eol: '\n' }).eol;
  const spans = new Map(sceneSpans(doc, engine.sceneKey).map((s) => [s.key, s]));
  const E = { repl: new Map(), del: new Set(), ins: new Map(), put: (i, ...rows) => E.ins.set(i, [...(E.ins.get(i) || []), ...rows]) };
  const r = fn(doc, was.story, (k) => itemSpans(doc, was.story.scenes[k], spans.get(k)), E, spans);
  if (r && r.ok === false) return r;
  const lines = [];
  const add = (row) => { if (lines.length && !lines[lines.length - 1].eol) lines[lines.length - 1].eol = eol; lines.push({ text: row, eol }); };
  for (const row of E.ins.get(-1) || []) add(row);
  doc.lines.forEach((l, i) => { if (!E.del.has(i)) lines.push({ text: E.repl.has(i) ? E.repl.get(i) : l.text, eol: l.eol }); for (const row of E.ins.get(i) || []) add(row); });
  const res = joinDoc({ bom: doc.bom, lines }), now = engine.parseStory2(res);
  const old = was.errors.map((e) => e.msg);
  for (const e of now.errors) { const i = old.indexOf(e.msg); if (i < 0) return { ok: false, code: 'guard', msg: e.msg }; old.splice(i, 1); }
  return { ok: true, text: res, parsed: now };
}
const roomLine = (r) => `[чат ${r || 'группа'}]`;

// Каждая сцена – в том же чате, что и раньше. before – текст до правки. Сначала убираем лишние строки «[чат …]» (две
// подряд, тот же чат ещё раз), потом там, где пути пришли из разных чатов, ставим «[чат …]» первой строкой
export function settle(engine, text, before) {
  const r = keepRooms(engine, text, before);
  return r.ok ? tidy(engine, r.text) : r;
}
// То же, но лишние строки остаются. line – номер строки, за которым следим: перед ней могли встать новые
function keepRooms(engine, text, before, line = 0) {
  const was = engine.parseStory2(before).story, starts0 = placeStarts(was), old = new Map([...starts0].map(([k, l]) => [k, roomsOf(l)])), rows0 = groupRows(was, starts0);
  let t = text, at = 0, seat = line;
  for (let turn = 0; turn < 60; turn++) {
    const st = engine.parseStory2(t).story, places = placeStarts(st), now = new Map([...places].map(([k, l]) => [k, roomsOf(l)]));
    let k = null, want = '';
    for (const [key, list] of now) {
      const o = old.get(key), w = o && o.length === 1 ? o[0] : list[0];
      if (list.length === 1 && list[0] === w) continue;
      if (!o || o.length > 1) continue; // и раньше зависело от пути (или это новая сцена под новым выбором) – не наше дело
      if (leads(st, key, places.get(key))) continue;
      k = key; want = w; break;
    }
    // «удалили» или «вернули» теперь срабатывает иначе – то, что под ней, остаётся в прежнем чате
    const g = k ? null : shifted(was, rows0, st, groupRows(st, places)).find((x) => !isRoom(st.scenes[x.k].items[x.i + 1]));
    if (!k && !g) break;
    const r = lineEdit(engine, t, (doc, story, items, E) => { at = (k ? items(k).headEnd : items(g.k).items[g.i].end) - 1; E.put(at, roomLine(k ? want : g.want)); });
    if (!r.ok) return r;
    t = r.text;
    if (at < seat) seat++;
  }
  return { ok: true, text: t, line: seat };
}
// Строки о группе, после которых чат стал другим. Какая из них какая была, видно по всему порядку строк. Из
// стоящих подряд важна последняя: сообщения – под ней
const rowKeys = new WeakMap();
function rowsKeys(story) {
  let l = rowKeys.get(story);
  if (l) return l;
  l = [];
  for (const k of story.sceneOrder) story.scenes[k].items.forEach((n, i) => { const x = innerNode(n) || n, p = l[l.length - 1]; if (isRoom(x)) return; if (p && p.k === k && p.own) p.last = !isGroupRow(x); l.push({ k, i, own: isGroupRow(x), last: true, key: stable(JSON.parse(JSON.stringify(n, (a, b) => (a === 'line' || a === 'voteLine' || a === 'ids' ? undefined : b)))) }); });
  rowKeys.set(story, l);
  return l;
}
function shifted(was, rows0, now, rows1) {
  if (!rows0.length || !rows1.length) return [];
  const a = rowsKeys(was), b = rowsKeys(now), out = [], find = (l, x) => l.find((r) => r.k === x.k && r.i === x.i);
  const pairs = new Map(), taken = new Set(), pair = (x, y) => { if (x.own) { pairs.set(y, x); taken.add(x); } };
  // последняя из стоящих подряд, если остальные под ней – без пары: их поставили или убрали
  const low = (l, x, busy) => { for (let j = l.indexOf(x); !l[j].last && !busy(l[j + 1]); j++) x = l[j + 1]; return x; };
  const check = (x0, y0) => { const x = low(a, x0, (r) => taken.has(r)), y = low(b, y0, (r) => pairs.has(r)); if (!x.last) return; const p = find(rows0, x), q = find(rows1, y); if (p && q && p.room !== null && p.room !== q.room) out.push(Object.assign({}, q, { want: p.room })); };
  let i = 0, n = a.length, m = b.length;
  while (i < n && i < m && a[i].key === b[i].key) { pair(a[i], b[i]); i++; }
  const from = i, tail = [];
  while (n > from && m > from && a[n - 1].key === b[m - 1].key) tail.push([a[--n], b[--m]]);
  const h = n - from, w = m - from;
  if (h && w && h * w <= 1e6) {
    // самый длинный общий порядок; строки о группе важнее остальных
    const L = Array.from({ length: h + 1 }, () => new Uint32Array(w + 1)), up = (y, x) => (a[from + y].key === b[from + x].key ? (a[from + y].own ? 3 : 2) : 0);
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const v = up(y, x); L[y][x] = Math.max(L[y + 1][x], L[y][x + 1], v ? v + L[y + 1][x + 1] : 0); }
    for (let y = 0, x = 0; y < h && x < w;) { const v = up(y, x); if (v && L[y][x] === v + L[y + 1][x + 1]) { pair(a[from + y], b[from + x]); y++; x++; } else if (L[y + 1][x] >= L[y][x + 1]) y++; else x++; }
  }
  for (const [x, y] of tail.reverse()) pair(x, y);
  for (const [y, x] of pairs) check(x, y);
  return out;
}

// Убрать строку «удалили» или «вернули»: то, что под ней, остаётся в своём чате. Вместе с «удалили» уходит и «вернули»,
// которому больше нечего возвращать
export function dropGroup(engine, text, scene, i) {
  const rows = groupRows(engine.parseStory2(text).story), at = rows.findIndex((x) => x.k === scene && x.i === i);
  if (at < 0) return { ok: false, code: 'stale' };
  const cut = (t, list) => lineEdit(engine, t, (doc, story, items, E) => { for (const x of list) { const it = items(x.k).items[x.i]; for (let j = it.start; j < it.own; j++) E.del.add(j); if (x.room !== null) E.put(it.start, roomLine(x.room)); } });
  const r = cut(text, [rows[at]]);
  if (!r.ok || rows[at].t !== 'removed') return r;
  const left = rows.filter((x, j) => j !== at), orphans = groupRows(r.parsed.story).map((x, j) => Object.assign({}, x, { room: left[j].room, was: left[j].works })).filter((x) => x.t === 'returned' && x.was && x.idle);
  return orphans.length ? cut(r.text, orphans) : r;
}
// Перенести строку «удалили» или «вернули»: она открывает общий чат – то, что было под ней и что окажется под ней на новом
// месте, остаётся в своих чатах
export function moveGroup(engine, text, scene, i, to, after) {
  const x = groupRows(engine.parseStory2(text).story).find((r) => r.k === scene && r.i === i);
  if (!x) return { ok: false, code: 'stale' };
  // сначала убираем – остальные строки о группе срабатывают по-своему, потом ставим на новое место
  let rows = [], line = 0;
  let r = lineEdit(engine, text, (doc, story, items, E) => {
    const it = items(scene).items[i], t = items(to);
    rows = doc.lines.slice(it.start, it.own).map((l) => l.text); line = (after < 0 ? t.headEnd : t.items[after].end) - 1;
    for (let j = it.start; j < it.own; j++) E.del.add(j);
    if (x.room !== null) E.put(it.start, roomLine(x.room));
    if (line >= it.own) line += (x.room !== null) - rows.length;
  });
  if (r.ok) r = keepRooms(engine, r.text, text, line);
  if (!r.ok) return r;
  const was = r.text, seat = r.line;
  r = lineEdit(engine, was, (doc, story, items, E) => {
    const t = items(to), at = t.items.findIndex((q) => q.end - 1 === seat);
    if (at < 0 && t.headEnd - 1 !== seat) return { ok: false, code: 'stale' };
    const here = roomsOf((placeStarts(story).get(to) || []).map((s) => placeAfter(story, to, at, s)));
    E.put(seat, ...rows, ...(here.length === 1 ? [roomLine(here[0])] : []));
  });
  return r.ok ? Object.assign(settle(engine, r.text, was), { settled: true }) : r;
}
// сцена сама называет чат раньше первого сообщения
function leads(st, k, starts) { for (const n of st.scenes[k].items) { if (isRoom(n) || (isGroupRow(n) && starts.every((s) => s.out !== (n.t === 'removed')))) return true; if (['msg', 'typing', 'choice', 'jump', 'end', 'cond', 'react', 'edit', 'pin'].includes(n.t)) return false; } return false; }

// Лишние «[чат …]»: сразу за ней другая такая же; чат уже этот. Со своей подписью – не трогаем
function tidy(engine, text) {
  let t = text;
  // длинная история – меньше проходов: своя правка оставляет одну-две лишние строки, а тысячи их – только в злом файле
  const turns = Math.min(200, Math.max(6, Math.ceil(2e6 / text.length)));
  for (let turn = 0; turn < turns; turn++) {
    const st = engine.parseStory2(t).story, starts = placeStarts(st);
    let hit = null;
    for (const k of st.sceneOrder) {
      const it = st.scenes[k].items;
      let now = starts.get(k) || [];
      for (let i = 0; i < it.length && !hit; i++) {
        const was = now.length && now.every((s) => s.room === now[0].room) ? now[0].room : null; // чат перед этой строкой
        now = now.map((s) => roomStep(st, s, it[i]));
        if (!isRoom(it[i]) || it[i].sub) continue;
        const next = it[i + 1];
        if (isRoom(next) || (was !== null && was === (it[i].title || '')) || !next || next.t === 'end') hit = { k, i };
      }
      if (hit) break;
    }
    if (!hit) return { ok: true, text: t };
    const r = lineEdit(engine, t, (doc, story, items, E) => { E.del.add(items(hit.k).items[hit.i].start); });
    if (!r.ok || !sameRooms(engine, t, r.text)) return { ok: true, text: t };
    t = r.text;
  }
  return { ok: true, text: t };
}

// Все сообщения и их чаты по порядку – чтобы убедиться, что никто никуда не уехал
export function roomsList(story) {
  const starts = placeStarts(story), out = [];
  for (const k of story.sceneOrder) {
    let now = starts.get(k); // место на этой строке – для каждого начала
    if (!now) continue;
    story.scenes[k].items.forEach((n) => {
      const x = innerNode(n);
      now = now.map((s) => roomStep(story, s, n));
      if (!x || x.t === 'room' || x.t === 'jump' || x.t === 'end') return;
      out.push([k, roomsOf(now).sort().join('|'), stable(JSON.parse(JSON.stringify(n, (a, b) => (a === 'line' || a === 'voteLine' || a === 'ids' ? undefined : b))))]);
    });
  }
  return out;
}
const sameRooms = (engine, a, b) => JSON.stringify(roomsList(engine.parseStory2(a).story)) === JSON.stringify(roomsList(engine.parseStory2(b).story));

// ---- Проверка: на каждом пути каждое старое сообщение – в своём чате ----
// settle смотрит на чаты сцены все вместе; если пути пришли в неё из разных чатов (или в одну личку, но на одном из путей
// героя удалили из общего), одной строкой «[чат …]» всех не удержать – такую правку не делаем. list – правки из edit.js
const rowKey = (n) => stable(JSON.parse(JSON.stringify(n, (a, b) => (a === 'line' || a === 'voteLine' || a === 'ids' ? undefined : b))));
export function keepsPaths(a, b, list) {
  // имена и слова сразу во всей истории чатов не двигают, а названия личных чатов меняют
  if (list.some((o) => o.op === 'people' || (o.path && ['head', 'words'].includes(o.path.act)))) return true;
  const rows = new Map(a.sceneOrder.map((k) => [k, a.scenes[k].items.map((n, i) => ({ k, i, room: isRoom(n) }))])), K = (o) => o.scene || Object.keys(a.scenes).find((k) => a.scenes[k].name === o.at.scene);
  const add = (k, after, room = false) => rows.get(k).splice(after + 1, 0, { room });
  let paths = false, ways = false; // ways – в выборе прибавили или убрали кнопку: это тот же выбор
  for (const o of list) {
    if (o.path) { paths = true; ways = ways || ['way', 'dropWay'].includes(o.path.act); }
    else if (o.make === 'insert') add(o.scene, o.after, isRoom(o.node));
    else if (o.line) add(o.scene, o.after);
    else if (o.ungroup || o.op === 'removeItem') rows.get(K(o)).splice(o.ungroup ? o.i : o.at.item, 1);
    else if (o.op === 'setItem') rows.get(K(o))[o.at.item] = { room: false };
    else if (o.regroup || o.op === 'moveItem') {
      const from = K(o), i = o.regroup ? o.i : o.at.item, to = o.regroup ? o.to : K({ at: o.to }), after = o.regroup ? o.after : o.to.after;
      rows.get(from).splice(i, 1);
      add(to, from === to && after > i ? after - 1 : after);
    }
  }
  // какая старая строка какой стала: «[чат …]» могли встать и уйти, остальные – по порядку
  const solid = (st, k) => st.scenes[k].items.map((n, i) => ({ n, i })).filter((x) => !isRoom(x.n)), pairs = new Map(), put = (x, k, i) => pairs.set(x.k + '|' + x.i, [k, i]);
  const rest = [];
  for (const [k, l] of rows) {
    const old = l.filter((x) => !x.room), now = b.scenes[k] ? solid(b, k) : [];
    if (!paths && old.length === now.length) { old.forEach((x, j) => { if (x.k) put(x, k, now[j].i); }); continue; }
    rest.push(...lcs(old, now, a, ways).filter(([x, y]) => (y ? (put(x, k, y.i), false) : true)).map(([x]) => x));
  }
  // новый выбор уносит то, что было под ним, в новую сцену
  for (const k of b.sceneOrder) if (rest.length && !a.scenes[k]) lcs(rest.filter((x) => !pairs.has(x.k + '|' + x.i)), solid(b, k), a, ways).forEach(([x, y]) => { if (y) put(x, k, y.i); });
  return samePaths(a, b, (i, k) => pairs.get(k + '|' + i) || null);
}
// Самый длинный общий порядок → [[старая, новая или null]]
function lcs(old, now, a, ways) {
  const key = (n) => (ways && n.t === 'choice' ? 'choice' : rowKey(n)), A = old.map((x) => (x.k ? key(a.scenes[x.k].items[x.i]) : null)), B = now.map((x) => key(x.n)), out = [];
  let s = 0, n = A.length, m = B.length;
  while (s < n && s < m && A[s] === B[s]) { out.push([old[s], now[s]]); s++; }
  while (n > s && m > s && A[n - 1] === B[m - 1]) { n--; m--; out.push([old[n], now[m]]); }
  const h = n - s, w = m - s;
  if (h && w && h * w <= 1e6) {
    const L = Array.from({ length: h + 1 }, () => new Uint32Array(w + 1));
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) L[y][x] = A[s + y] === B[s + x] ? L[y + 1][x + 1] + 1 : Math.max(L[y + 1][x], L[y][x + 1]);
    for (let y = 0, x = 0; y < h && x < w;) { if (A[s + y] === B[s + x]) { out.push([old[s + y], now[s + x]]); y++; x++; } else if (L[y + 1][x] >= L[y][x + 1]) y++; else x++; }
  }
  const has = new Set(out.map(([x]) => x));
  for (const x of old) if (x.k && !has.has(x)) out.push([x, null]);
  return out.filter(([x]) => x.k);
}

// Куда и чем вставить новое в чат room на место mark → { after, pre: [строка перед], post: [строка после], shift }.
// after – после какого пункта; shift – сколько строк «[чат …]» встанет перед новым
export function placeIn(story, mark, room, start) {
  start = placeAfter(story, mark.scene, -1, start);
  const it = story.scenes[mark.scene].items, here = roomAt(story, mark.scene, mark.after, start);
  if (here === room) return { after: mark.after, pre: [], post: [], shift: 0 };
  // стоим сразу за возвратом в другой чат, а до него был нужный – новое встаёт перед этой строкой
  if (isRoom(it[mark.after]) && !it[mark.after].sub && roomAt(story, mark.scene, mark.after - 1, start) === room) return { after: mark.after - 1, pre: [], post: [], shift: 0 };
  const rest = it.slice(mark.after + 1);
  // дальше сразу открывается нужный чат – новое станет в нём первым
  if (isRoom(rest[0]) && !rest[0].sub && (rest[0].title || '') === room) return { after: mark.after + 1, pre: [], post: [], shift: 0 };
  const back = !(!rest.length || (rest.length === 1 && rest[0].t === 'end') || isRoom(rest[0]));
  return { after: mark.after, pre: [roomLine(room)], post: back ? [roomLine(here)] : [], shift: 1 };
}
