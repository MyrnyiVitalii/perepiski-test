// Выбор и пути для телефона (author/write.js, техзадание 20): правки текста истории, где «путь» – всё, что идёт после
// кнопки. Одна правка = один «Шаг назад». pathOp(engine, text, x) → { ok, text, parsed, at?, removed } или { ok: false, code }.
//   choice { scene, after, labels: [а, б] } – выбор на этом месте: то, что было ниже, становится общим «дальше»;
//   way { scene, item, label }              – ещё кнопка со своим пустым путём;
//   join { scene, choice: { scene, item } } – конец пути ведёт в общее «дальше» (нет его – заводится);
//   end { scene, title }                    – здесь конец; title = open – снова «ещё не написано»;
//   dropWay { scene, item, opt } / dropChoice { scene, item } – убрать кнопку или выбор вместе с их путями;
//   head { title?, about?, chat?, avatar?, group? } – строки шапки (avatar – картинка чата); words { from, to } – имя внутри слов.
// open – название конца, которого ещё нет (author/info.js OPEN_END): каждая сцена кончается явно, и ни один путь не
// проваливается в соседний. Нетронутые сцены обязаны остаться теми же (проверка в конце), новых ошибок быть не должно.
// Чистый модуль: без страницы и без node:*. Голосования канала здесь не правят.
import { splitDoc, joinDoc } from './lines.js';
import { sceneSpans, itemSpans } from './markup.js';
import { exitsOf, outsOf, isReplay } from './mapmodel.js';
import { innerNode } from './kinds.js';
import { branchScenes, MAX_OPTIONS, MIN_OPTIONS } from './tree-intents.js';
import { stable } from './verify.js';

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const no = (code) => ({ ok: false, code });

// Все сцены, куда можно дойти с начала
export function reached(story, from = story.sceneOrder[0]) {
  const seen = new Set(), go = [from];
  while (go.length) {
    const k = go.pop();
    if (seen.has(k) || !own(story.scenes, k)) continue;
    seen.add(k);
    const e = outsOf(story, k);
    go.push(...e.targets, ...e.last);
  }
  return seen;
}
// Где пути этого выбора сходятся ('' – нигде). Пока в общее место дошёл только один путь (остальные не дописаны), оно
// узнаётся по имени «дальше N» – так его называют join и choice; общее место выбора внутри пути сюда не годится.
// Иначе – первая сцена, куда ведут из пути и которая ни одному пути не принадлежит
const COMMON = /^дальше \d+$/;
const known = new WeakMap(); // разобранная история → { сцена: где сходятся }: разбор не меняется, второй раз не считаем
export function meetOf(story, scene) {
  if (!known.has(story)) known.set(story, new Map());
  const m = known.get(story);
  if (!m.has(scene)) { m.set(scene, ''); m.set(scene, findMeet(story, scene)); }
  return m.get(scene);
}
// Сцены, из которых можно дойти до scene (и она сама): обход назад по стрелкам, список стрелок – один на историю
const backs = new WeakMap();
function leadsTo(story, scene) {
  let back = backs.get(story);
  if (!back) {
    backs.set(story, back = new Map());
    for (const k of Object.keys(story.scenes)) { const e = outsOf(story, k); for (const t of new Set([...e.targets, ...e.first])) { if (!back.has(t)) back.set(t, []); back.get(t).push(k); } }
  }
  const seen = new Set([scene]), go = [scene];
  while (go.length) for (const k of back.get(go.pop()) || []) if (!seen.has(k)) { seen.add(k); go.push(k); }
  return seen;
}
function findMeet(story, scene) {
  const ch = exitsOf(story, scene).choice;
  if (!ch) return '';
  const all = ch.options.map((o, i) => branchScenes(story, scene, i + 1));
  for (const mine of all) {
    const inner = new Set([...mine].map((k) => meetOf(story, k)));
    for (const k of story.sceneOrder) if (mine.has(k) && COMMON.test(k) && !inner.has(k)) return k;
  }
  const outs = (k) => { const e = outsOf(story, k); return [...e.targets, ...e.first]; };
  const lead = leadsTo(story, scene);
  for (let i = 0; i < all.length; i++) {
    const mine = all[i], out = mine.has(ch.options[i].target) ? [] : [ch.options[i].target];
    for (const k of story.sceneOrder) if (mine.has(k)) out.push(...outs(k));
    for (const k of out) if (!mine.has(k) && own(story.scenes, k) && !lead.has(k)) return k;
  }
  return '';
}
// Сцены только этой кнопки (n – с нуля): до общего места
export function wayScenes(story, scene, n, meet = meetOf(story, scene)) {
  const mine = branchScenes(story, scene, n + 1), out = new Set(), go = [exitsOf(story, scene).choice.options[n].target];
  while (go.length) {
    const k = go.pop();
    if (k === meet || out.has(k) || !mine.has(k)) continue;
    out.add(k);
    const e = outsOf(story, k);
    go.push(...e.targets, ...e.last);
  }
  return out;
}

export function pathOp(engine, text, x, open) {
  const doc = splitDoc(text), parsed = engine.parseStory2(text), st = parsed.story;
  const eol = (doc.lines.find((l) => l.eol) || { eol: '\n' }).eol;
  const spans = new Map(sceneSpans(doc, engine.sceneKey).map((s) => [s.key, s]));
  const E = { repl: new Map(), del: new Set(), ins: new Map(), touched: new Set() };
  const put = (i, rows) => { if (!E.ins.has(i)) E.ins.set(i, []); E.ins.get(i).push(...rows); };
  const has = (k) => typeof k === 'string' && own(st.scenes, k) && spans.has(k);
  const names = new Set(st.sceneOrder);
  const fresh = (base) => { for (let n = 1; ; n++) { const nm = `${base} ${n}`, k = engine.sceneKey(nm); if (!names.has(k)) { names.add(k); return nm; } } };
  const nameOf = (k) => st.scenes[k].name;
  const at = (k) => { E.touched.add(k); const sp = spans.get(k); return { sc: st.scenes[k], sp, its: itemSpans(doc, st.scenes[k], sp) }; };
  const lastRow = (k) => { const sp = spans.get(k); let i = sp.end - 1; while (i > sp.header && !doc.lines[i].text.trim()) i--; return i; };
  const END = `[конец ${open}]`;
  const isOpen = (n) => n.t === 'end' && !n.kind && (n.title || '').trim() === open;
  // выход сцены: пункт, на котором она кончается; -1 – явного нет
  const exitAt = (sc) => sc.items.findIndex((n) => (n.t === 'jump' && !n.cond) || n.t === 'choice' || n.t === 'end');
  const setExit = (k, row) => {
    const { sc, its } = at(k), i = exitAt(sc);
    if (i >= 0) E.repl.set(its.items[i].start, row); else put(lastRow(k), [row]);
  };
  const choiceAt = (k, i) => {
    if (!has(k)) return null;
    const n = st.scenes[k].items[i];
    return n && n.t === 'choice' && !n.vote && !isReplay(n) ? n : null;
  };
  const optRow = (label, to) => `? ${label} -> ${to}`;
  let where = null, prune = false;

  if (x.act === 'choice') {
    if (!has(x.scene) || x.after < -1 || x.after >= st.scenes[x.scene].items.length) return no('stale');
    const { sc, sp, its } = at(x.scene), ei = exitAt(sc);
    if (ei >= 0 && x.after >= ei) return no('stale');
    const from = x.after < 0 ? its.headEnd : its.items[x.after].end, rest = sc.items.slice(x.after + 1), e = exitsOf(st, x.scene);
    let to = '', head = [];
    if (!rest.length) { if (e.kind === 'fall') to = nameOf(e.targets[0]); } // дальше шла следующая сцена файла
    else if (rest.length === 1 && isOpen(rest[0])) E.del.add(its.items[x.after + 1].start);
    else if (rest.length === 1 && rest[0].t === 'jump' && !rest[0].cond && own(st.scenes, rest[0].target)) { to = nameOf(rest[0].target); E.del.add(its.items[x.after + 1].start); }
    else { to = fresh('дальше'); head = ['', `== ${to} ==`]; }
    const a = fresh('путь'), b = fresh('путь'), out = to ? `-> ${to}` : END;
    // то, что ниже, остаётся на своих строках – только получает заголовок
    put(from - 1, [optRow(x.labels[0], a), optRow(x.labels[1], b), '', `== ${a} ==`, out, '', `== ${b} ==`, out, ...head]);
    where = { scene: x.scene, item: x.after + 1 };
  } else if (x.act === 'way') {
    const ch = choiceAt(x.scene, x.item);
    if (!ch) return no('stale');
    if (ch.options.length >= MAX_OPTIONS) return no('full');
    const { its } = at(x.scene), nm = fresh('путь');
    put(its.items[x.item].own - 1, [optRow(x.label, nm)]);
    put(lastRow(x.scene), ['', `== ${nm} ==`, END]);
    where = { scene: engine.sceneKey(nm), opt: ch.options.length };
  } else if (x.act === 'join') {
    if (!has(x.scene) || !x.choice || !choiceAt(x.choice.scene, x.choice.item)) return no('stale');
    if (st.scenes[x.scene].items.some((n) => n.t === 'choice' || (n.t === 'jump' && !n.cond))) return no('notend');
    const m = meetOf(st, x.choice.scene);
    let to = m ? nameOf(m) : '';
    if (!to) { to = fresh('дальше'); put(lastRow(x.scene), ['', `== ${to} ==`, END]); }
    if (engine.sceneKey(to) === x.scene || reached(st, engine.sceneKey(to)).has(x.scene)) return no('loop');
    const { sc, its } = at(x.scene), i = exitAt(sc);
    if (i >= 0) E.repl.set(its.items[i].start, `-> ${to}`);
    else { const r = lastRow(x.scene); E.ins.set(r, [`-> ${to}`, ...(E.ins.get(r) || [])]); }
    where = { scene: engine.sceneKey(to) };
  } else if (x.act === 'end') {
    if (!has(x.scene) || typeof x.title !== 'string' || /[\]\r\n[]/.test(x.title)) return no('stale');
    const sc = st.scenes[x.scene], i = exitAt(sc);
    if (i >= 0 && sc.items[i].t !== 'end') return no('notend'); // дальше ещё что-то есть
    setExit(x.scene, `[конец${x.title.trim() ? ' ' + x.title.trim() : ''}]`);
    where = { scene: x.scene };
  } else if (x.act === 'dropWay') {
    const ch = choiceAt(x.scene, x.item);
    if (!ch || !ch.options[x.opt]) return no('stale');
    if (ch.options.length <= MIN_OPTIONS) return no('few');
    const { its } = at(x.scene), a = ch.options[x.opt].line - 1, b = x.opt + 1 < ch.options.length ? ch.options[x.opt + 1].line - 1 : its.items[x.item].own;
    for (let i = a; i < b; i++) E.del.add(i);
    // в общее место вёл только этот путь – чтобы оно не пропало, туда поведут недописанные пути других кнопок
    const m = meetOf(st, x.scene);
    if (m && branchScenes(st, x.scene, x.opt + 1).has(m)) ch.options.forEach((o, i) => { if (i !== x.opt) for (const k of wayScenes(st, x.scene, i, m)) { const e = exitAt(st.scenes[k]); if (e >= 0 && isOpen(st.scenes[k].items[e])) setExit(k, `-> ${nameOf(m)}`); } });
    prune = true;
    where = { scene: x.scene, item: x.item };
  } else if (x.act === 'dropChoice') {
    const ch = choiceAt(x.scene, x.item);
    if (!ch) return no('stale');
    const m = meetOf(st, x.scene), { its } = at(x.scene), sp = its.items[x.item];
    for (let i = sp.start + 1; i < sp.own; i++) E.del.add(i);
    E.repl.set(sp.start, m ? `-> ${nameOf(m)}` : END);
    prune = true;
    where = { scene: x.scene, item: x.item };
  } else if (x.act === 'head') {
    const rows = [];
    if (x.title !== undefined) rows.push(['Название', x.title]);
    if (x.about !== undefined) rows.push(['Описание', x.about]);
    if (x.chat !== undefined) rows.push(['Чат', x.chat]);
    if (x.avatar !== undefined) rows.push(['Аватар чата', x.avatar]);
    if (x.group !== undefined) rows.push(['Тип', x.group ? 'группа' : 'личный']);
    const top = spans.size ? Math.min(...[...spans.values()].map((s) => s.header)) : doc.lines.length;
    for (const [key, val] of rows) {
      if (typeof val !== 'string' || /[\r\n]/.test(val)) return no('stale');
      const re = new RegExp('^\\s*' + key + '\\s*:', 'i');
      let i = 0;
      while (i < top && !re.test(doc.lines[i].text)) i++;
      if (i < top) { if (val) E.repl.set(i, `${key}: ${val}`); else if (key === 'Название') return no('stale'); else E.del.add(i); } else if (val) put(0, [`${key}: ${val}`]);
    }
  } else if (x.act === 'words') {
    const swap = nameSwap(x.from, x.to);
    eachWords(doc, st, spans, (i, a, b) => { const t = doc.lines[i].text, n = t.slice(0, a) + swap(t.slice(a, b)) + t.slice(b); if (n !== t) E.repl.set(i, n); }, E.touched);
  } else return no('stale');

  const build = (d, ed) => {
    const out = [];
    d.lines.forEach((l, i) => {
      const t = ed.repl.has(i) ? ed.repl.get(i) : l.text;
      if (!ed.del.has(i)) out.push({ text: t, eol: l.eol });
      for (const r of ed.ins.get(i) || []) { if (out.length && !out[out.length - 1].eol) out[out.length - 1].eol = eol; out.push({ text: r, eol }); }
    });
    return joinDoc({ bom: d.bom, lines: out });
  };
  let res = build(doc, E), next = engine.parseStory2(res), removed = [], lost = 0;
  if (prune) { // сцены, до которых после правки не дойти, а раньше можно было, – уходят вместе с путём
    const was = reached(st), now = reached(next.story), d2 = splitDoc(res), del = new Set();
    for (const s of sceneSpans(d2, engine.sceneKey)) if (was.has(s.key) && !now.has(s.key)) { removed.push(s.key); lost += wordsIn(st.scenes[s.key]); for (let i = s.header; i < s.end; i++) del.add(i); }
    if (removed.length) { res = build(d2, { repl: new Map(), del, ins: new Map() }); next = engine.parseStory2(res); }
  }
  // проверка: чужие сцены те же, новых ошибок нет
  const bare = (sc) => stable(JSON.parse(JSON.stringify(sc.items, (k, v) => (k === 'line' || k === 'voteLine' || k === 'ids' ? undefined : v))));
  for (const k of st.sceneOrder) if (!E.touched.has(k) && !removed.includes(k) && (!own(next.story.scenes, k) || bare(st.scenes[k]) !== bare(next.story.scenes[k]))) return no('guard');
  const errs = (l) => l.map((e) => e.msg).sort(), old = errs(parsed.errors);
  for (const m of errs(next.errors)) { const i = old.indexOf(m); if (i < 0) return no('guard'); old.splice(i, 1); }
  return { ok: true, text: res, parsed: next, at: where, removed, lost };
}

const wordsIn = (sc) => sc.items.reduce((n, raw) => { const x = innerNode(raw); return n + (x && x.t === 'msg' ? 1 : x && x.t === 'choice' ? x.options.reduce((m, o) => m + ((o.msgs && o.msgs.length) || (o.text ? 1 : 0)), 0) : 0); }, 0);
// Сколько сообщений уйдёт вместе с выбором или кнопкой (opt)
export function lostWith(engine, text, x, open) {
  const r = pathOp(engine, text, x, open);
  if (!r.ok) return r;
  const st = engine.parseStory2(text).story, ch = st.scenes[x.scene].items[x.item];
  const opts = x.act === 'dropWay' ? [ch.options[x.opt]] : ch.options;
  return { ok: true, lost: r.lost, own: opts.reduce((m, o) => m + ((o.msgs && o.msgs.length) || 0), 0) };
}

// ---- Имя героя внутри слов ----
const NAME = (s) => new RegExp('(^|[^\\p{L}\\p{N}])' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'gu');
const nameSwap = (from, to) => (s) => s.replace(NAME(from), (m, a) => a + to);
// Каждая строка со словами людей: fn(номер строки, с какого знака слова, до какого)
function eachWords(doc, st, spans, fn, touched = new Set()) {
  for (const k of st.sceneOrder) {
    const sp = spans.get(k);
    if (!sp) continue;
    const its = itemSpans(doc, st.scenes[k], sp);
    st.scenes[k].items.forEach((raw, i) => {
      const n = innerNode(raw), { start, own: end } = its.items[i];
      if (!n || (raw !== n && n.t !== 'msg')) return;
      if (n.t === 'msg') {
        touched.add(k);
        const t = doc.lines[start].text, w = raw !== n ? t.lastIndexOf(n.who + ':') : t.indexOf(':') - n.who.length;
        if (w >= 0) fn(start, w + n.who.length + 1, doc.lines[start].text.length);
        for (let j = start + 1; j < end; j++) if (doc.lines[j].text.trim().startsWith('|')) fn(j, 0, doc.lines[j].text.length);
      } else if (n.t === 'choice') {
        touched.add(k);
        for (let j = start; j < end; j++) {
          const t = doc.lines[j].text, s = t.trim();
          if (/^текст\s*:/i.test(s)) fn(j, t.indexOf(':') + 1, t.length);
          else if (s.startsWith('?')) fn(j, t.indexOf('?') + 1, t.indexOf('->'));
        }
      } else if (n.t === 'author' || n.t === 'system') { touched.add(k); for (let j = start; j < end; j++) fn(j, 0, doc.lines[j].text.length); }
    });
  }
}
export function nameInWords(engine, text, name) {
  const doc = splitDoc(text), st = engine.parseStory2(text).story, spans = new Map(sceneSpans(doc, engine.sceneKey).map((s) => [s.key, s]));
  let n = 0;
  eachWords(doc, st, spans, (i, a, b) => { if (NAME(name).test(doc.lines[i].text.slice(a, b))) n++; });
  return n;
}
