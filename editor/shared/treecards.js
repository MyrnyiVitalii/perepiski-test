// Дерево серии: что написано на карточках (сцена, вариант, голосование). Без размеров и без страницы –
// размеры считает editor/shared/layout-tree.js. На входе – история из движка и схема buildEpisodeMap.
// «Только после этой кнопки» – строки «если …» в сцене, где ветки сходятся: их видит только тот, кто нажал эту кнопку.
import { w as our, named } from './words.js';
import { bidiShow } from './bidi.js';
import { chatRows } from './chatview.js';
import { chatFlow, chatAt, titleOf, outOf, outAt } from './chatflow.js';
import { lockOf, lockHint, allShut } from './locks.js';
import { sayCond } from './condwords.js';
import { isIf, tooManyIfs } from './mapmodel.js';
import { chapterAt, chapterFull, chapterRef } from './chapterwords.js';
import { timesOf } from './msgtime.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const clean = (s) => bidiShow(String(s == null ? '' : s).replace(/\s+/g, ' ').trim());
export const human = (s) => clean(s).replace(/_/g, ' ');
export const plural = (n, a, b, c) => `${n} ` + (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 > 20) ? b : c);
export const msgCount = (n) => plural(n, 'сообщение', 'сообщения', 'сообщений');
const signed = (n) => (n < 0 ? '–' : '+') + Math.abs(n);

// цвет героя – имя класса (editor/tree.css), только из своего списка
const COLORS = {
  'фиолетовый': 'violet', 'оранжевый': 'orange', 'розовый': 'pink', 'синий': 'blue', 'голубой': 'sky', 'зелёный': 'green', 'зеленый': 'green',
  'красный': 'red', 'жёлтый': 'yellow', 'желтый': 'yellow', 'бирюзовый': 'teal', 'коричневый': 'brown', 'чёрный': 'black', 'черный': 'black',
};
export function colorClass(story, who) {
  const c = own(story.characters, who) ? story.characters[who] : null;
  const name = String((c && c.color) || '').toLowerCase();
  return 'h-' + (own(COLORS, name) ? COLORS[name] : 'gray');
}

const KIND = { photo: 'фото', video: 'видео', audio: 'голосовое', sticker: 'стикер', deleted: 'сообщение удалено' };
const msgOf = (story, n) => {
  const me = n.who === 'Я' || n.who === story.me;
  const who = me ? story.me || n.who : n.who;
  return { who: clean(who), color: colorClass(story, who), text: clean(n.text) || KIND[n.kind] || (n.file ? 'фото' : '…') };
};

// Условие простыми словами – продолжение слова «если»: «раньше выбрали «взяли ключ»», «Аня боится не меньше чем на 5»
export const condWords = (c, story) => clean(sayCond(c, story, { flag: (name, not) => `раньше ${not ? 'не ' : ''}выбрали «${name}»` })) || 'выполнено условие';

// Что меняет строка: { text, tone }. Страх растёт – красным, падает – зелёным; остальное – наоборот
function effectOf(e, short) {
  if (!e || typeof e !== 'object') return null;
  if (e.op === 'kill' || e.t === 'kill') return { text: `${clean(e.who)} погибает`, tone: 'dead' };
  if (typeof e.var !== 'string') return null;
  const who = e.who ? clean(e.who) + (short ? ' ' : ': ') : '', name = short ? '' : clean(e.var) + ' ';
  if (e.op === 'set') return { text: `${who}${name}= ${e.value}`, tone: 'set' };
  if (e.op !== 'add' || typeof e.value !== 'number') return null;
  return { text: `${who}${name}${signed(e.value)}`, tone: (e.value >= 0) === (e.var !== 'страх') ? 'up' : 'down' };
}

// Строки сцены на карточке (R13): все пункты по порядку, теми же словами, что на странице сцены (chatRows).
// Кнопки – свои карточки, конец – своя карточка, переход без условия – стрелка; строки «если …», которые
// показаны на карточке кнопки (skip), здесь не повторяются. → [{ item, who, color, text, pre, c, view, r, sec, me?, tm?, thumb?, sound? }]
// tm – время у сообщения, как его покажет читалка (msgtime.js)
// Фон – полосой слева от дерева (bgflow.js), строки «открыть чат» – заголовками частей (sec), своих строк у них нет.
// view, r – строка экрана chatRows; sec – в каком чате: { id, chats: [имена, '' – общий], out?, by? } (null – чат один на всю историю);
// thumb – картинка у строки (фото, видео, стикер): { file, kind, hidden }; sound – имя звука (▶ у строки)
function sceneRows(story, key, skip, flow) {
  const out = [], fl = flow && (flow.any || flow.group) ? flow.scenes.get(key) : null;
  const items = story.scenes[key].items, times = timesOf(story, key), secs = new Map(); // одинаковый набор чатов – один заголовок
  // out – главный герой вне общего чата: 'all' или 'some' (зависит от прошлых решений), by – кто удалил;
  // сами строки «удалили» и «вернули» стоят в общем чате
  const secOf = (i) => {
    if (!fl) return null;
    const x = inner(items[i]), event = !!x && (x.t === 'removed' || x.t === 'returned'), l = fl.rows.get(i) || fl.end;
    const known = event ? items : l;
    if (secs.has(known)) return secs.get(known);
    const chats = event ? [''] : [...new Set(l.map(titleOf))], gone = event ? [] : l.filter((v) => outOf(v)), out = !gone.length ? '' : gone.length === l.length ? 'all' : 'some';
    const sec = { id: chats.join('\u0001') + (out ? '\u0002' + out : ''), chats };
    if (out) { sec.out = out; sec.by = [...new Set(gone.map((v) => clean(outOf(v))))]; }
    secs.set(known, sec);
    return sec;
  };
  for (const r of chatRows(story, key)) {
    if (skip.has(r.item) || r.view === 'choice' || r.view === 'end' || r.kind === 'bg' || r.kind === 'room' || (r.view === 'jump' && !r.cond)) continue;
    const pre = r.cond ? clean(r.cond) + ': ' : '';
    let who = '', color = '', text = '', c = 't-line', thumb = null, sound = '', mine = false;
    switch (r.view) {
      case 'msg': {
        const me = r.who === 'Я' || r.who === story.me, w = me ? story.me || r.who : r.who;
        who = clean(w); color = colorClass(story, w); c = ''; mine = me;
        text = r.deleted ? 'сообщение удалено' : [r.mediaWords, r.text].map(clean).filter(Boolean).join(' – ') || '…';
        if (r.deleted) c = 'quiet';
        if (r.file && ['photo', 'video', 'sticker'].includes(r.media) && !r.deleted) {
          thumb = { file: r.file, kind: r.media, hidden: !!r.hidden };
          if (r.hidden) text += ' · скрыто под нажатие';
        }
        break;
      }
      case 'voice': text = 'голос: ' + [r.label, r.text].map(clean).filter(Boolean).join(' – '); c = 'quiet'; break;
      case 'author': text = clean(r.text); c = 'quiet'; break;
      case 'center': text = clean(r.text); c = 'quiet'; break;
      case 'time': text = 'время ' + clean(r.text); break;
      case 'dead': text = clean(r.text); c = 't-dead'; break;
      case 'group': text = clean(r.text); c = 't-group'; break;
      case 'vote': text = clean(r.text); c = 't-vote'; break;
      default: text = human(r.text); // звук, страх: имена и меры – без «_»
        if (r.sound) sound = r.sound;
    }
    const row = { item: r.item, who, color, text: text || '…', pre, c, view: r.view, r, sec: secOf(r.item) };
    if (mine) row.me = true; // справа, как в читалке
    if (r.view === 'msg' && times[r.item]) row.tm = times[r.item];
    if (thumb) row.thumb = thumb;
    if (sound) row.sound = sound;
    out.push(row);
  }
  return out;
}

const inner = (n) => { let x = n; while (x && x.t === 'cond') x = x.node; return x; };
const choiceOf = (story, key) => (own(story.scenes, key) ? story.scenes[key].items.find((n) => n.t === 'choice') || null : null);
const optFlags = (o) => (o.flags || []).concat(o.remember ? [o.remember] : []);

// Замок кнопки для карточки: что это за замок, от чего зависит и не закрываются ли все кнопки сразу
export function lockAt(story, key, item, o) {
  const l = lockOf(story, o);
  l.hint = lockHint(story, key, item, l.part);
  const ch = story.scenes[key].items[item];
  l.shut = ch.options[ch.options.length - 1] === o ? allShut(story, key, item) : ''; // одной строкой – под последней кнопкой
  return l;
}

const SHOW = 30;
// → { scenes: Map(ключ → карточка), options: Map('сцена:номер' → карточка), votes: Map(сцена с голосованием → …), ends: Map(ключ → { title, text }) }
export function treeCards(model, story) {
  const flow = chatFlow(story);
  const pockets = model.pockets.concat(model.loosePockets || []);
  // где ставится каждый флаг: сцены с кнопками и строки «запомнить» посреди сцены
  const setBy = new Map();
  const put = (f, at) => { if (!setBy.has(f)) setBy.set(f, new Set()); setBy.get(f).add(at); };
  for (const k of Object.keys(story.scenes)) {
    for (const n of story.scenes[k].items) {
      if (n.t === 'choice') for (const o of n.options) for (const f of optFlags(o)) put(f, k);
      const x = inner(n);
      if (x && x.t === 'flag') put(x.name, 'строка в ' + k);
    }
  }
  const into = new Map(); // куда → из каких сцен
  for (const e of model.edges) { if (!into.has(e.to)) into.set(e.to, new Set()); into.get(e.to).add(e.from); }

  // строки «если …», которые относятся к одной кнопке: пункт сцены → больше на карточке сцены не показываем
  const claimed = new Set(), brief = tooManyIfs(story); // строк «если …» тысячи: на карточке – первые SHOW
  const options = new Map();
  // условие по номеру строки: у сцены бывает много переходов «если …» – ищем их один раз
  const conds = new Map();
  const condOf = (k, line) => {
    if (!conds.has(k)) { const m = new Map(); for (const x of own(story.scenes, k) ? story.scenes[k].items : []) if (x.cond && !m.has(x.line)) m.set(x.line, x.cond); conds.set(k, m); }
    return conds.get(k).get(line) || null;
  };
  for (const p of pockets) {
    const ch = choiceOf(story, p.from);
    const isChoice = !!ch && !ch.vote && p.rows.length === ch.options.length && p.rows.every((r, i) => r.line === ch.options[i].line);
    const list = p.rows.map((r, i) => {
      const o = isChoice ? ch.options[i] : null;
      if (!o) return { n: r.n, cond: true, line: r.line || 0, label: r.end || r.full === 'иначе' ? 'Во всех других случаях' : 'Если ' + condWords(condOf(p.from, r.line), story) + (r.more ? ` – и ещё ${plural(r.more, 'строка', 'строки', 'строк')} «если …»` : ''), desc: r.target && !r.broken ? `Дальше глава ${chapterRef(story, r.target)}` : '', say: null, effects: [], own: [], tip: '' };
      const eff = (o.effects || []).map((e, ei) => { const x = effectOf(e); return x && Object.assign(x, { ei }); }).filter(Boolean);
      return {
        n: r.n, cond: false, line: o.line || 0, label: clean(o.label || o.text) || 'Без названия', effects: eff, own: [],
        say: clean(o.text) ? { who: clean(story.me || 'Ира'), color: colorClass(story, story.me), text: clean(o.text) } : null,
        canon: !!(o.vote && o.vote.canon), vote: !!o.vote, remember: !!o.remember, flags: optFlags(o),
        tip: optFlags(o).map((f) => `запомнит: ${human(f)}`).join('\n'),
        raw: o, item: story.scenes[p.from].items.indexOf(ch), opt: i, // место кнопки для правки на карточке
        lock: o.need ? lockAt(story, p.from, story.scenes[p.from].items.indexOf(ch), o) : null, // замок и подсказка под ним
      };
    });
    list.forEach((o) => options.set(`${p.from}:${o.n}`, o));
    // где ветки сходятся: «если взяла_ключ: Аня: …»
    if (!isChoice || !p.to || !own(story.scenes, p.to)) continue;
    const from = into.get(p.to) || new Set();
    const onlyHere = [...from].every((k) => k === p.from || p.keys.includes(k));
    for (const [at, n] of story.scenes[p.to].items.entries()) {
      if (n.t !== 'cond' || !n.cond || n.cond.type !== 'flag' || !n.node || n.node.t === 'cond') continue;
      const by = setBy.get(n.cond.name);
      if (!by || by.size !== 1 || !by.has(p.from) || (n.cond.neg && !onlyHere)) continue;
      const who = list.filter((o) => o.flags.includes(n.cond.name) !== !!n.cond.neg);
      if (!who.length) continue;
      const e = effectOf(n.node);
      const src = { scene: p.to, item: at }; // где эта строка в сцене – правка там
      if (n.node.t === 'msg') for (const o of who) o.own.push(Object.assign(msgOf(story, n.node), { src, raw: n.node }));
      else if (e) for (const o of who) o.effects.push(Object.assign({}, e, { src }));
      else continue;
      claimed.add(n);
    }
  }

  const scenes = new Map(), ends = new Map();
  for (const [key, c] of model.cards) {
    const items = own(story.scenes, key) ? story.scenes[key].items : [], hasChoice = !!choiceOf(story, key);
    let count = 0, time = '', jumps = 0;
    const msgs = [], other = [], vars = new Map(), foot = [], later = new Map();
    for (const n of items) {
      if (n.t === 'msg') { count++; if (msgs.length < 2) msgs.push(msgOf(story, n)); } else if (n.t === 'time' && !time) time = clean(n.value);
      else if ((n.t === 'author' || n.t === 'system' || n.t === 'voice' || n.t === 'transition' || n.t === 'because') && other.length < 2 && clean(n.text)) other.push({ who: '', color: '', text: clean(n.text) });
      else if (n.t === 'kill') foot.push({ kind: 'dead', text: `${clean(n.who)} погибает` });
      else if (n.t === 'var') {
        if (!vars.has(n.var)) vars.set(n.var, new Map());
        const by = vars.get(n.var), who = n.who || '', old = by.get(who) || { d: 0, set: null };
        if (n.op === 'set') by.set(who, { d: 0, set: n.value }); else if (typeof n.value === 'number') by.set(who, old.set === null ? { d: old.d + n.value, set: null } : { d: 0, set: old.set + n.value });
      } else if (n.t === 'end') ends.set(key, endWords(n));
      else if (claimed.has(n)) { if (n.node.t === 'msg') count++; }
      else if (n.t === 'cond') {
        const x = inner(n), w = condWords(n.cond, story);
        if (!later.has(w)) later.set(w, { n: 0, eff: [] });
        const l = later.get(w), e = effectOf(x);
        if (x && x.t === 'msg') { count++; l.n++; } else if (e) l.eff.push(e.tone === 'dead' ? e.text : `${clean(x.var)} ${effectOf(x, true).text}`);
        else if (x && x.t === 'jump') l.eff.push(`сразу в «${chapterFull(story, x.target)}»`);
      }
      // «если … -> сцена» перед кнопками: своей карточки у такой стрелки нет
      if (n.t === 'jump' && n.cond && hasChoice && !(brief && ++jumps > SHOW)) foot.push({ kind: 'mem', text: `сразу в «${chapterFull(story, n.target)}» – если ${condWords(n.cond, story)}` });
    }
    for (const [v, by] of vars) {
      const t = [...by].map(([who, x]) => (x.set !== null ? `${clean(who)} = ${x.set}`.trim() : x.d ? `${clean(who)} ${signed(x.d)}`.trim() : '')).filter(Boolean).join(', ');
      if (t) foot.push({ kind: 'var', text: `${clean(v)}: ${t}` });
    }
    const L = [...later].filter(([, l]) => l.n || l.eff.length);
    L.slice(0, L.length > 3 ? 2 : 3).forEach(([w, l]) => foot.push({ kind: 'mem', text: `${[l.n ? msgCount(l.n) : '', ...l.eff].filter(Boolean).join(', ')} – если ${w}` }));
    if (L.length > 3) foot.push({ kind: 'mem', text: `и ещё строки «если …»: ${L.length - 2}` });
    const skip = new Set(items.map((n, i) => (claimed.has(n) ? i : -1)).filter((i) => i >= 0)), hide = new Set(skip);
    let more = '';
    if (brief) { let n = 0; items.forEach((x, i) => { if (isIf(x) && !hide.has(i) && ++n > SHOW) hide.add(i); }); if (n > SHOW) more = `ещё ${plural(n - SHOW, 'строка', 'строки', 'строк')} «если …» – здесь не показаны`; }
    const rows = sceneRows(story, key, hide, flow);
    // конец сцены (выше кнопок и переходов), куда ставит полоса «+»: вне ли общего чата главный герой и закрыт ли сам чат
    let last = items.length - 1;
    while (last >= 0 && ['choice', 'jump', 'end'].includes(items[last].t)) last--;
    const out = outAt(flow, key, last), gone = out.out ? { out: out.out, shut: out.out === 'all' && chatAt(flow, key, last)[0] === '' } : null;
    const tip = [chapterFull(story, key), ...msgs.map((m) => `${m.who}: ${m.text}`), c.vars, c.deaths.map((d) => d.who + ' погибает').join(', ')].filter(Boolean).join('\n');
    scenes.set(key, {
      key, name: chapterFull(story, key), chapter: chapterAt(story, key), meta: [count ? msgCount(count) : '', time].filter(Boolean).join(', '), count, time,
      msgs: msgs.length ? msgs : other.length ? other : [{ who: '', color: '', text: 'без сообщений' }], quiet: !msgs.length, foot, errors: c.errors, tip,
      ...(more ? { more } : {}),
      rows, // R13: все строки сцены по порядку
      gone,
      onOption: [...skip], // пункты «если …», показанные на карточке кнопки
    });
  }

  const votes = new Map();
  // voteAfter – своё голосование у сцены, куда ведёт другое голосование (mapmodel.js)
  for (const v of [...model.votes.values(), ...(model.voteAfter ? model.voteAfter.values() : [])]) {
    const ch = choiceOf(story, v.scene);
    votes.set(v.scene, {
      scene: v.scene, question: clean(v.question), single: !!v.target,
      options: v.options.map((o, i) => ({ n: o.n, line: o.line, label: clean(o.full || o.label), desc: clean(o.desc), target: ch && ch.options[i] ? ch.options[i].target : null })),
    });
  }
  return { scenes, options, votes, ends };
}

// Конец серии: { title, text }; open – своя история здесь ещё не дописана (название такого конца знает editor/device.js)
function endWords(n) {
  const t = clean(n.title).replace(/^[-–]$/, ''), name = t && t.toLowerCase() !== 'конец серии' ? `«${t}»` : '', open = !n.kind && named('конец ' + t);
  if (open) return { title: open, text: 'Допиши или поставь «Конец»', open: true };
  if (n.kind === 'good' || n.kind === 'bad') return { title: our('Конец серии'), text: `${n.kind === 'good' ? 'Хорошая' : 'Плохая'} концовка ${name}`.trim() };
  return { title: our('Конец серии'), text: name };
}
