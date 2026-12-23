// Правки своей истории: действия экрана («добавить сообщение», «выше», «выбор») → правки editor/shared, по одной на
// «Шаг назад». Текст истории меняется только здесь. Чистый модуль: без страницы и без базы.
import { parseStory2, decisionIds, detectFormat } from '../js/narrative/format.js';
import { sceneKey } from '../js/parser.js';
import { runOps } from '../editor/shared/verify.js';
import { makeHistory } from '../editor/shared/history.js';
import { splitDoc } from '../editor/shared/lines.js';
import { sceneSpans, itemSpans } from '../editor/shared/markup.js';
import { optionBlock } from '../editor/shared/optionops.js';
import { innerNode } from '../editor/shared/kinds.js';
import { findHidden } from '../editor/shared/bidi.js';
import { nameProblem, personLine, COLOR_NAMES, MAX_PEOPLE } from '../editor/shared/newstory.js';
import { pathOp, lostWith, nameInWords, meetOf } from '../editor/shared/pathops.js';
import { OPEN_END, NO_TITLE, isOpenEnd } from './info.js';
import { freshLabel, isFresh, sceneEnd } from './model.js';
import { settle, placeIn, dropGroup, moveGroup, keepsPaths } from './rooms.js';
import { setTrust, shutChoices, trustOf } from './trust.js';
import { withHidden, setStranger, insertLine, groupLine, toAuthor } from './heroops.js';
import { stable } from '../editor/shared/verify.js';
import { isAutoName } from '../editor/shared/chapters.js';
import { pastLimit } from './copyfile.js';

export const engine = { parseStory2, decisionIds, detectFormat, sceneKey };
export const MAX_WORDS = 4000, MAX_TITLE = 80;
const MAX_LONG = 480000, MAX_SCENES = 390; // чуть меньше, чем берёт author/copyfile.js: своя история всегда помещается в файл

// Слова из поля: без невидимых знаков, лишних пробелов по краям и пустых строк в начале и конце. Пробелов подряд – до 60:
// файл с сотней author/copyfile.js не открыл бы
export function clean(s) {
  let t = String(s == null ? '' : s).replace(/\r\n?|[\u2028\u2029\u0085]/g, '\n').replace(/[\t\u00a0\u2800]/g, ' ').replace(/ {60,}/g, ' '.repeat(60)).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '');
  for (let h = findHidden(t); h; h = findHidden(t)) t = t.slice(0, h.index) + t.slice(h.index + h.ch.length);
  return t.split('\n').map((x) => x.trim()).join('\n').replace(/^\n+|\n+$/g, '').slice(0, MAX_WORDS);
}
// Сохраняем вторую копию рядом с первой: такое название уже есть – «Название (2)», занято и оно – (3). Хвост один: у копии
// с «(2)» он меняется, а не растёт; длинное название укорачиваем. titles – названия историй в списке → текст
export function otherName(text, titles) {
  const E = makeEdit(text), now = E.story.title || NO_TITLE, busy = new Set(titles);
  if (!busy.has(now)) return text;
  const base = now.replace(/ \(\d{1,2}\)$/, '');
  let n = 2, name = '';
  do { const tail = ` (${n++})`; name = base.slice(0, MAX_TITLE - tail.length).replace(/[\ud800-\udbff]$/, '').trim() + tail; } while (busy.has(name));
  E.title(name);
  return E.text;
}
const oneLine = (s, max = 200) => clean(s).replace(/\s+/g, ' ').replace(/->/g, '→').slice(0, max).trim();

// ---- Новая история ----
const PALETTE = ['голубой', 'зелёный', 'оранжевый', 'розовый', 'фиолетовый', 'красный', 'синий'];
export const heroColor = (i) => PALETTE[i % PALETTE.length];
// Имена из поля «Кто ещё в чате» – через запятую; неподходящие знаки убираем, повторы – один раз
export function namesFrom(line, taken = []) {
  const out = [], has = new Set(taken.map((x) => x.toLowerCase()));
  for (const raw of String(line).split(/[,;\n]/)) {
    const n = goodName(raw);
    if (n && !has.has(n.toLowerCase())) { has.add(n.toLowerCase()); out.push(n); }
  }
  return out.slice(0, MAX_PEOPLE - 1);
}
export function goodName(s) {
  const n = clean(s).replace(/[^\p{L}\p{N} .'’-]/gu, '').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, '').slice(0, 30).trim();
  return n && !nameProblem(n) ? n : '';
}
// time – время, с которого начинается переписка («23:48»)
export function newText({ me, people, time = '' }) {
  const group = people.length > 1;
  return [`Название: ${NO_TITLE}`, 'Формат: 2', ...(group ? ['Чат: Общий чат'] : []), `Тип: ${group ? 'группа' : 'личный'}`, `Я: ${me}`, 'Персонажи:',
    ...[me, ...people].map((n, i) => personLine(n, heroColor(i), '')), '', '== начало ==', ...(time ? [`[время ${time}]`] : []), `[конец ${OPEN_END}]`, ''].join('\n');
}

// ---- Правка ----
const ROOMS = /^\s*(?:если\s.*:\s*)?\[(?:чат|удалили|вернули)\s/im;
export function makeEdit(text) {
  const apply = (t, op) => {
    let r = { ok: true, text: t };
    for (const o of op.list) {
      r = o.path ? pathOp(engine, r.text, o.path, OPEN_END) : o.trust ? setTrust(engine, r.text, o.trust)
        : o.op === 'people' ? withHidden(engine, r.text, (x) => runOps(engine, x, [o]), { from: o.act === 'set' ? o.who : '', to: o.name })
          : o.narrate ? toAuthor(engine, r.text, o.narrate) : o.stranger ? setStranger(engine, r.text, o.stranger, o.on) : o.line ? insertLine(engine, r.text, o.scene, o.after, o.line) : o.ungroup ? dropGroup(engine, r.text, o.scene, o.i) : o.regroup ? moveGroup(engine, r.text, o.scene, o.i, o.to, o.after)
            : runOps(engine, r.text, [typeof o.make === 'string' ? build(r.text, o) : o]);
      if (!r.ok) return r;
    }
    // личка и общий чат: каждое старое сообщение – в том же чате, что и было
    // название главы чатов не двигает
    if (r.text !== t && op.list[0].op !== 'renameScene' && (ROOMS.test(t) || ROOMS.test(r.text))) {
      const raw = r, was = parseStory2(t).story, kept = (x) => keepsPaths(was, parseStory2(x.text).story, op.list);
      if (!r.settled) { r = settle(engine, r.text, t); if (!r.ok) return r; }
      // на одном из путей всё-таки уехало: может, без новых строк «[чат …]» все на местах, а нет – так не делаем
      if (!kept(r)) { if (raw.text === r.text || !kept(raw)) return { ok: false, code: 'rooms' }; r = raw; }
    }
    if (/^\s*нужно\s*:/im.test(r.text)) { const n = (x) => shutChoices(parseStory2(x).story).length; if (n(r.text) > n(t)) return { ok: false, code: 'allshut' }; }
    if (r.text.length > t.length && (r.text.length > MAX_LONG || (r.text.match(/\n==/g) || []).length > MAX_SCENES)) return { ok: false, code: 'long' };
    // такой файл потом не открылся бы ни у друга, ни из копии – как в редакторе на компьютере
    const over = r.text === t ? '' : pastLimit(t, r.text);
    if (over) return { ok: false, code: over === 'broken' ? 'unread' : over };
    return r;
  };
  const hist = makeHistory({ text, run: (t, ops) => apply(t, ops[0]) });
  let cache = { text: null, parsed: null };
  const parsed = () => { if (cache.text !== hist.text) cache = { text: hist.text, parsed: parseStory2(hist.text) }; return cache.parsed; };

  // Строки пункта – их правка сверяет перед записью
  function rowsOf(t, p, scene, i) {
    const doc = splitDoc(t), sp = sceneSpans(doc, sceneKey).find((s) => s.key === scene), sc = p.story.scenes[scene];
    if (!sp || !sc) return '';
    if (i < 0) return doc.lines[sp.header].text;
    const at = itemSpans(doc, sc, sp).items[i];
    return at ? doc.lines.slice(at.start, at.own).filter((l) => !l.text.trim().startsWith('//') || sc.items[i].t === 'choice').map((l) => l.text).join('\n') : '';
  }
  const cur = (scene, i) => rowsOf(hist.text, parsed(), scene, i);
  const nameOf = (scene) => parsed().story.scenes[scene].name;
  // правки, которым нужен уже изменённый текст
  function build(t, o) {
    const p = parseStory2(t);
    if (o.make === 'insert') return { op: 'insertItem', at: { scene: p.story.scenes[o.scene].name, after: o.after }, expect: rowsOf(t, p, o.scene, o.after), node: o.node };
    if (o.make === 'option') { const doc = splitDoc(t), b = optionBlock(doc, p.story.scenes[o.scene].items[o.i].options[o.opt]); return Object.assign({ op: 'option', at: { scene: p.story.scenes[o.scene].name, item: o.i, opt: o.opt }, expect: doc.lines.slice(b.first, b.end).map((l) => l.text).join('\n') }, o.op); }
    throw new Error('make');
  }
  // list – правки подряд; back – где была метка: «Шаг назад» вернёт её туда
  // Предел несохранённых правок в history.js – для компьютера с кнопкой «Сохранить»; здесь каждая правка сохраняется сама,
  // поэтому отмечаем записанное и пишем дальше без предела: старые шаги уходят, текст цел
  const go = (list, back) => { if (hist.size >= 100) hist.saved(hist.text); return hist.do({ op: 'own', list, back }); };
  const nodeAt = (row) => { const sc = parsed().story.scenes[row.scene]; return sc && sc.items[row.i]; };
  const withInner = (node, change) => (node.t === 'cond' ? Object.assign({}, node, { node: withInner(node.node, change) }) : Object.assign({}, node, change));

  // где теперь этот пункт: лишние строки «[чат …]» могли уйти, и номер сдвинулся
  function near(scene, i, node) {
    const same = (x) => stable(JSON.parse(JSON.stringify(x, (k, v) => (k === 'line' || v === '' || v === false || v === null ? undefined : v)))), it = parsed().story.scenes[scene].items, want = same(node);
    for (let d = 0; d < it.length; d++) for (const j of [i - d, i + d]) if (it[j] && same(it[j]) === want) return { scene, i: j };
    return { scene, i: Math.max(0, Math.min(i, it.length - 1)) };
  }

  const E = {
    get text() { return hist.text; },
    get story() { return parsed().story; },
    parsed,
    get canUndo() { return hist.canUndo; },
    get canRedo() { return hist.canRedo; },
    undo: () => hist.undo(),
    redo: () => hist.redo(),

    // новый пункт на место mark → { ok, at: { scene, i } }. chat { room, start } – в каком чате он должен оказаться и с
    // какого чата начинается эта сцена (from – её начало целиком, из ленты); без chat – в том, что на этом месте открыт
    insert(node, mark, chat = null) {
      const st = parsed().story, p = chat ? placeIn(st, mark, chat.room, chat.from || chat.start) : { after: mark.after, pre: [], post: [] }, list = [];
      const room = (row) => ({ t: 'room', title: /^\[чат группа\]$/.test(row) ? '' : row.slice(5, -1), sub: '' });
      [...p.pre.map(room), node, ...p.post.map(room)].forEach((n, i) => list.push({ make: 'insert', scene: mark.scene, after: p.after + i, node: n }));
      const r = go(list, mark);
      return r.ok ? Object.assign(r, { at: near(mark.scene, p.after + 1 + p.pre.length, node) }) : r;
    },
    say(who, words, mark, chat = null) {
      const t = clean(words);
      return t ? E.insert({ t: 'msg', who, kind: 'text', text: t, file: '' }, mark, chat) : { ok: false, code: 'empty' };
    },
    // звонок: на него отвечают кнопками, поэтому сразу за ним – выбор «Ответить / Сбросить» (если его там ещё нет)
    call(node, mark, labels) {
      const next = parsed().story.scenes[mark.scene].items[mark.after + 1];
      if (next && next.t === 'choice' && !next.vote && next.options.length === 2 && !next.options.some((o) => o.need)) return E.insert(node, mark);
      const none = (opt) => ({ make: 'option', scene: mark.scene, i: mark.after + 2, opt, op: { act: 'send', mode: 'none' } });
      const r = go([{ make: 'insert', scene: mark.scene, after: mark.after, node }, { path: { act: 'choice', scene: mark.scene, after: mark.after + 1, labels } }, none(0), none(1)], mark);
      return r.ok ? Object.assign(r, { at: { scene: mark.scene, i: mark.after + 1 }, pick: true }) : r;
    },
    // главного героя удалили из группы или вернули. Ниже шла личка – она и остаётся личкой
    group(out, who, mark, here = '') {
      const rest = parsed().story.scenes[mark.scene].items.slice(mark.after + 1), list = [{ line: groupLine(out, who), scene: mark.scene, after: mark.after }];
      if (here && rest.length && rest[0].t !== 'end' && !['room', 'removed', 'returned'].includes(rest[0].t)) list.push({ make: 'insert', scene: mark.scene, after: mark.after + 1, node: { t: 'room', title: here, sub: '' } });
      const r = go(list, mark);
      return r.ok ? Object.assign(r, { at: { scene: mark.scene, i: mark.after + 1 } }) : r;
    },
    // подпись, «спрятать», другой файл у фото и голосового
    change(row, change, mark) {
      const node = nodeAt(row), n = innerNode(node);
      if (Object.keys(change).every((k) => (n[k] || '') === (change[k] || ''))) return { ok: true, changed: false };
      return go([{ op: 'setItem', at: { scene: nameOf(row.scene), item: row.i }, expect: cur(row.scene, row.i), node: withInner(node, change) }], mark);
    },
    // слова строки ленты (сообщение, слова автора, дата, время, конец, ответ кнопки)
    words(row, words, mark) {
      const t = clean(words);
      if (t === (row.words || '')) return { ok: true, changed: false };
      if (!t) return { ok: false, code: 'empty' };
      if (row.t === 'end') return go([{ path: { act: 'end', scene: row.scene, title: oneLine(t.replace(/[[\]]/g, ''), 80) } }], mark);
      if (row.t === 'opt') {
        const o = nodeAt(row).options[row.opt], list = o.msgs && o.msgs.length ? o.msgs.map((m) => m.text) : [''];
        list[row.m] = oneLine(t, MAX_WORDS);
        return go([{ make: 'option', scene: row.scene, i: row.i, opt: row.opt, op: { act: 'send', mode: 'own', msgs: list } }], mark);
      }
      const n = innerNode(nodeAt(row)), one = n.t !== 'msg' && n.t !== 'author';
      if (n.t === 'time') return go([{ op: 'setItem', at: { scene: nameOf(row.scene), item: row.i }, expect: cur(row.scene, row.i), node: withInner(nodeAt(row), { value: oneLine(t, 20) }) }], mark);
      return go([{ op: 'setText', at: { scene: nameOf(row.scene), item: row.i }, expect: n.text, text: one ? oneLine(t.replace(/[[\]]/g, ''), 300) : t }], mark);
    },
    who(row, who, mark) {
      const node = nodeAt(row);
      return go([{ op: 'setItem', at: { scene: nameOf(row.scene), item: row.i }, expect: cur(row.scene, row.i), node: withInner(node, { who }) }], mark);
    },
    // сообщение → слова автора (who пусто) и обратно в сообщение героя: слова те же → { ok, at }
    speak(row, who, mark) {
      const node = nodeAt(row), text = innerNode(node).text, x = who ? { t: 'msg', who, kind: 'text', text, file: '' } : { t: 'author', text };
      const swap = (n) => (n.t === 'cond' ? Object.assign({}, n, { node: swap(n.node) }) : x), to = swap(node);
      const r = go([{ op: 'setItem', at: { scene: nameOf(row.scene), item: row.i }, expect: cur(row.scene, row.i), node: to }], mark);
      return r.ok ? Object.assign(r, { at: near(row.scene, row.i, to) }) : r;
    },
    remove(row, mark) {
      if (row.t === 'end') return go([{ path: { act: 'end', scene: row.scene, title: OPEN_END } }], mark);
      if (row.t === 'opt') {
        const o = nodeAt(row).options[row.opt], list = (o.msgs || []).map((m) => m.text).filter((x, j) => j !== row.m);
        return go([{ make: 'option', scene: row.scene, i: row.i, opt: row.opt, op: list.length && !row.auto ? { act: 'send', mode: 'own', msgs: list } : { act: 'send', mode: 'none' } }], mark);
      }
      if (row.t === 'pick') return go([{ path: { act: 'dropChoice', scene: row.scene, item: row.i } }], mark);
      const x = nodeAt(row);
      if (x && (x.t === 'removed' || x.t === 'returned')) return go([{ ungroup: true, scene: row.scene, i: row.i }], mark);
      return go([{ op: 'removeItem', at: { scene: nameOf(row.scene), item: row.i }, expect: cur(row.scene, row.i) }], mark);
    },
    // сколько сообщений уйдёт вместе с выбором или кнопкой
    lost: (x) => { const r = lostWith(engine, hist.text, x, OPEN_END); return r.ok ? r.lost + r.own : 0; },
    move(row, to, mark) {
      const was = nodeAt(row);
      const place = sceneEnd(parsed().story, to.scene), after = Math.min(to.after, place ? place.after : to.after);
      const x = was && innerNode(was), group = x && (x.t === 'removed' || x.t === 'returned');
      const r = go([group ? { regroup: true, scene: row.scene, i: row.i, to: to.scene, after } : { op: 'moveItem', at: { scene: nameOf(row.scene), item: row.i }, expect: cur(row.scene, row.i), to: { scene: nameOf(to.scene), after }, toExpect: cur(to.scene, after) }], mark);
      return r.ok ? Object.assign(r, { at: near(to.scene, to.scene === row.scene && after > row.i ? after : after + 1, was) }) : r;
    },

    // ---- выбор и пути ----
    choice(mark) {
      const r = go([{ path: { act: 'choice', scene: mark.scene, after: mark.after, labels: [freshLabel(1), freshLabel(2)] } }], mark);
      return r.ok ? Object.assign(r, { at: { scene: mark.scene, i: mark.after + 1 } }) : r;
    },
    addWay(row, mark) {
      const n = nodeAt(row).options, used = new Set(n.map((o) => o.label));
      let k = n.length + 1;
      while (used.has(freshLabel(k)) && k > 1) k--;
      return go([{ path: { act: 'way', scene: row.scene, item: row.i, label: used.has(freshLabel(k)) ? freshLabel(k) + '.' : freshLabel(k) } }], mark);
    },
    // слова кнопки и что напишет главный герой ('' – то же, что на кнопке)
    option(row, opt, { label, send, lock, gives }, mark) {
      const o = nodeAt(row).options[opt], list = [], add = (op) => list.push({ make: 'option', scene: row.scene, i: row.i, opt, op });
      let l = oneLine(label, 120), d = '';
      const br = /^(.*?\S)\s*\(([^()]+)\)$/.exec(l); // «Открыть (страшно)» – скобки станут мелкой подписью
      if (br) { l = br[1]; d = br[2].trim(); }
      l = l.replace(/^\[+|^\?+/, '').trim();
      if (!l) l = o.label;
      if (l !== o.label) add({ act: 'label', text: l });
      if (d !== (o.desc || '')) add({ act: 'desc', text: d });
      const own = o.msgs && o.msgs.length ? o.msgs.map((m) => m.text) : null, none = !!o.msgs && !o.msgs.length, t = oneLine(send, MAX_WORDS);
      if (t !== (own ? own[0] : '')) {
        if (!t) add(own && own.length > 1 ? { act: 'send', mode: 'own', msgs: own.slice(1) } : { act: 'send', mode: 'label' });
        else add({ act: 'send', mode: 'own', msgs: [t, ...(own ? own.slice(1) : [])] });
      } else if (none && !t && send !== null && l !== o.label && isFresh(o)) add({ act: 'send', mode: 'label' });
      const now = trustOf(o), diff = {};
      if (lock !== undefined && JSON.stringify(lock) !== JSON.stringify(now.lock)) diff.lock = lock;
      if (gives !== undefined && JSON.stringify(gives) !== JSON.stringify(now.gives)) diff.gives = gives;
      if (Object.keys(diff).length) list.push({ trust: Object.assign({ scene: row.scene, i: row.i, opt }, diff) });
      return list.length ? go(list, mark) : { ok: true, changed: false };
    },
    dropWay: (row, opt, mark) => go([{ path: { act: 'dropWay', scene: row.scene, item: row.i, opt } }], mark),
    join: (scene, choice, mark) => go([{ path: { act: 'join', scene, choice: { scene: choice.scene, item: choice.i } } }], mark),
    end: (scene, title, mark) => go([{ path: { act: 'end', scene, title } }], mark),
    // можно ли поставить конец на это место: после него ничего нет
    canEnd(mark) {
      const it = parsed().story.scenes[mark.scene].items, rest = it.slice(mark.after + 1);
      return !rest.length || (rest.length === 1 && isOpenEnd(rest[0]));
    },

    // Название главы ('' – убрать) – прежнее переименование сцены: вместе со всеми стрелками на неё → { ok, to: новый ключ }.
    // Общее место, куда дошёл один путь, узнают по имени «дальше N» (pathops.js, meetOf): переименовать его нельзя – 'meet'
    chapter(scene, words, mark) {
      const st = parsed().story, sc = st.scenes[scene], was = sc && (sc.name || scene), has = (k) => Object.prototype.hasOwnProperty.call(st.scenes, k);
      if (!sc) return { ok: false, code: 'other' };
      const said = oneLine(words, 60);
      let name = Array.from(said.replace(/[–—]/g, '-')).map((c) => (/\p{L}|\p{N}|[ _-]/u.test(c) ? c : ' ')).join('').replace(/\s+/g, ' ').replace(/^[ _-]+/, '').trim().slice(0, 40).trim();
      if (said && !name) return { ok: false, code: 'name' };
      if (name === was || (!name && isAutoName(was))) return { ok: true, changed: false, to: scene };
      if (name && isAutoName(name)) return { ok: false, code: 'auto' };
      if (!name) for (let n = 1; !name || has(sceneKey(name)); n++) name = 'глава ' + n;
      const to = sceneKey(name), list = [{ op: 'renameScene', at: { scene: was }, expect: cur(scene, -1), name }];
      if (to !== scene && has(to)) return { ok: false, code: 'taken' };
      const r = apply(hist.text, { list });
      if (!r.ok) return { ok: false, code: 'other' };
      const now = parseStory2(r.text).story, moved = (k) => (k === scene ? to : k);
      for (const k of st.sceneOrder) if (moved(meetOf(st, k)) !== meetOf(now, moved(k))) return { ok: false, code: 'meet' };
      return Object.assign(go(list, mark), { to });
    },

    // ---- герои и название ----
    title: (title, mark) => go([{ path: { act: 'head', title: oneLine(title, MAX_TITLE) || NO_TITLE } }], mark),
    // в истории на двоих названия у чата может не быть ('' – строка «Чат:» уходит): тогда он зовётся как второй герой
    chat: (chat, mark) => go([{ path: { act: 'head', chat: oneLine(chat, 60) || (parsed().story.isGroup ? 'Общий чат' : '') } }], mark),
    get chatNamed() { return /^[ \t]*чат[ \t]*:[ \t]*\S/im.test(hist.text.split(/^[ \t]*==/m)[0]); },
    // картинка чата; '' – без картинки
    chatFace: (file, mark) => go([{ path: { act: 'head', avatar: file } }], mark),
    addHero(name, mark) {
      const st = parsed().story, list = [{ op: 'people', act: 'add', at: {}, expect: '', name, color: freeColor(st) }];
      if (!st.isGroup && st.charOrder.length >= 2) list.push({ path: { act: 'head', group: true, chat: 'Общий чат' } });
      return go(list, mark);
    },
    // words – поменять имя и внутри сообщений
    renameHero(who, name, words, mark) {
      const list = [{ op: 'people', act: 'set', at: {}, expect: '', who, name }];
      if (words) list.push({ path: { act: 'words', from: who, to: name } });
      return go(list, mark);
    },
    // цвет (слово из шапки) и картинка героя (имя файла, '' – без неё)
    look: (who, { color, avatar }, mark) => go([Object.assign({ op: 'people', act: 'set', at: {}, expect: '', who }, color !== undefined ? { color } : {}, avatar !== undefined ? { avatar } : {})], mark),
    dropHero: (who, mark) => go([{ op: 'people', act: 'remove', at: {}, expect: '', who }], mark),
    stranger: (who, on, mark) => go([{ stranger: who, on }], mark),
    nameIn: (who) => nameInWords(engine, hist.text, who),
    // '' – имя годится, иначе код: empty, bad, taken
    heroProblem(name, except = '') {
      const n = clean(name);
      if (!n) return 'empty';
      if (goodName(n) !== n) return 'bad';
      return parsed().story.charOrder.some((x) => x !== except && x.toLowerCase() === n.toLowerCase()) ? 'taken' : '';
    },
    heroUsed: (who) => heroUsed(parsed().story, who),
    // Героя «Автор» завели ради слов автора: все его обычные сообщения – слова автора, и если больше он нигде не нужен, героя
    // убираем; всё – один шаг назад → { ok, n – сколько сообщений, left – фото, голосовых и другого, gone – героя убрали }
    allToAuthor(who, mark) {
      const st = parsed().story, w = toAuthor(engine, hist.text, who);
      if (!w.ok) return w;
      const drop = st.charOrder.length > 2 && !heroUsed(w.parsed.story, who), list = w.n ? [{ narrate: who }] : [], gone = drop ? [{ op: 'people', act: 'remove', at: {}, expect: '', who }] : [];
      if (!w.n && !drop) return { ok: true, n: 0, left: w.left, gone: false, same: true };
      const all = go([...list, ...gone], mark);
      // героя не убрать – слова автора всё равно остаются
      return all.ok || !drop || !w.n ? Object.assign(all, { n: w.n, left: w.left, gone: all.ok && drop }) : Object.assign(go(list, mark), { n: w.n, left: w.left, gone: false });
    },
  };
  return E;
}
// Нужен ли герой где-то ещё: пишет, есть его личка, от него зависят замки и доверие
function heroUsed(st, who) {
  return who === st.me || st.sceneOrder.some((k) => st.scenes[k].items.some((x) => { const n = innerNode(x); return n && (n.who === who || (n.t === 'room' && n.title === who) || (n.t === 'choice' && n.options.some((o) => { const t = trustOf(o); return (t.lock && t.lock.who === who) || t.gives.some((g) => g.who === who); }))); }));
}
function freeColor(st) {
  const used = new Set(st.charOrder.map((n) => st.characters[n].color));
  return PALETTE.find((c) => !used.has(c)) || COLOR_NAMES[st.charOrder.length % COLOR_NAMES.length];
}
