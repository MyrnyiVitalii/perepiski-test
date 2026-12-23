// Свои истории на телефоне: одно место, где их берут и кладут (техзадание 20, «Device store»).
// База та же, что у приложения (js/storage.js), ключи только свои:
//   stories  own|<id>            – история { id, text, rev, by, at, made, … }
//   stories  own|<id>|v|<время>  – прошлые сохранения: без срока, раньше суток – одно за день. Кончилось место – уходят
//                                  самые старые из них (последние за три дня остаются); саму историю, её фото и звуки здесь никто не стирает
// Файл стираем, только когда он точно никому не нужен: ни истории, ни оставшимся сохранениям, ни другой вкладке, ни словам,
// которые ждут записи, ни «Шагу назад» (tidyUp). Сомневаемся – не стираем: лучше честно сказать «нет места».
//   assets   own|<id>|<хеш>      – фото и звуки { name, type, size, hash, bytes }
//   progress own|<id>            – где остановились, когда читали
//   settings own|copy|<id>, own|draft|<id>, own|misc – копии, недописанные слова, напоминания
// Чужие ключи не пишем и не стираем. Сохранилось – это когда база закончила запись, не раньше.
import { storyInfo } from './info.js';
import { packCopy, unpackCopy, checkText, hashOf, MAX_FILE, MAX_STORY, MAX_STORIES, MAX_MEDIA } from './copyfile.js';
import { usedMedia, isSound } from './media.js';
import { holdStory, openElsewhere, waitTexts } from './wait.js';
import { ownSoundSec } from './soundlen.js';
import { parseStory2 } from '../js/narrative/format.js';
import { soundName } from '../js/storysounds.js';

export const PRE = 'own|';
const ID_RE = /^o[a-z0-9]{12,24}$/;
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const STEP = 10 * MIN;   // одно прошлое сохранение на 10 минут работы
export const TRASH = 30 * MIN;  // удалённую можно вернуть, потом она стирается насовсем
export const MAX_TEXT = 2000000;
const SPARE = 250000; // запас, когда освобождаем место: вдвое больше записи, но не больше этого
const LATE = Symbol('поздно'); // ушла более новая запись – эту не пишем

export const keyOf = (id) => PRE + id;
export const okId = (id) => typeof id === 'string' && ID_RE.test(id);
// Слова, которые ждут записи вне базы (write.js, send.js): стёрли историю – стираем и их
function forget(id) {
  try {
    const wait = 'own-wait|' + id; // у каждой вкладки своя строка: wait.js
    localStorage.removeItem(wait);
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(wait + '|')) localStorage.removeItem(k); }
    localStorage.removeItem('own-places|' + id); // как стояли карточки дерева (editor/store-device.js)
    for (const k of ['own-title', 'own-draft']) if ((JSON.parse(localStorage.getItem(k) || 'null') || {}).id === id) localStorage.removeItem(k);
  } catch (e) { /* нет памяти */ }
}
const isOwnKey = (k) => typeof k === 'string' && k.startsWith(PRE) && okId(k.slice(PRE.length));

// Что пошло не так: место кончилось или база не ответила
const codeOf = (e) => (e && /quota|space/i.test(String(e.name) + ' ' + String(e.message)) ? 'space' : 'db');

function randomId(rnd) {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = 'o';
  for (const b of rnd(16)) s += abc[b % abc.length];
  return s;
}
// Текст своих историй – всегда с \n: так копия файлом возвращается байт в байт, что бы мессенджер ни сделал со строками
const lf = (s) => (typeof s === 'string' ? s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') : s);
const cryptoBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

// Какие прошлые сохранения оставить: за сутки – все (они и так не чаще 10 минут), раньше – последнее за каждый день, без срока
export function keepVersions(times, now) {
  const keep = new Set(), days = new Map();
  for (const t of [...times].sort((a, b) => b - a)) {
    if (now - t <= DAY) { keep.add(t); continue; }
    const d = new Date(t), k = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
    if (!days.has(k)) { days.set(k, t); keep.add(t); }
  }
  return keep;
}

// db – { get, set, del, all, keys, update } из js/storage.js; tab – имя этой вкладки
// voice(байты) → наш wav или null: чем перевести голосовое прежней версии (author/oldvoice.js)
export function makeStore(db, { now = () => Date.now(), rnd = cryptoBytes, persist = null, voice = null } = {}) {
  const tab = randomId(rnd);
  const read = async (id) => { const r = await db.get('stories', keyOf(id)); return r && typeof r === 'object' && typeof r.text === 'string' ? r : null; };
  const versionKey = (id, t) => `${keyOf(id)}|v|${t}`;
  const keysOf = async (kind, pre) => (db.keys ? db.keys(kind, pre) : (await db.all(kind, pre)).map((x) => x.key));
  // Сами истории, без прошлых сохранений: за год их сотни, читать все ради списка незачем
  const heads = async () => { const out = []; for (const key of await keysOf('stories', PRE)) if (isOwnKey(key)) out.push(await db.get('stories', key)); return out.filter((v) => v && typeof v.text === 'string'); };

  async function putVersion(id, text, info, at) {
    await roomy(text.length * 2, () => db.set('stories', versionKey(id, at), { text, at, title: info.title, msgs: info.msgs, choices: info.choices }));
    const all = await times(id), keep = keepVersions(all, now());
    for (const t of all) if (!keep.has(t) && !kept(id, t)) await db.del('stories', versionKey(id, t));
  }

  // Кончилось место: убираем самые старые прошлые сохранения и пробуем ещё раз. Освобождает один на всю вкладку, остальные
  // записи ждут его: иначе каждая стирала бы своё. Убираем, сколько нужно, с запасом (Chrome пускает записи и сверх предела,
  // замерили – на пару мегабайт: уберём меньше – не запишется). Другие замечают освобождённое не сразу: после уборки пробуем сразу и через 0,3, 1 и 3 секунды и
  // только потом убираем ещё, в восемь раз больше прошлого. Убрали три мегабайта, а места всё нет – дело не в них: остальные бережём
  // и десять минут ничего не убираем. Слова всё это время лежат в own-wait (wait.js)
  let line = Promise.resolve(), vain = 0, freed = 0, last = 0, marks = [], since = 0, queue = 0; // since – с какого времени освобождаем, queue – сколько записей ждёт
  async function roomy(need, fn) {
    try { return await fn(); } catch (e) { if (codeOf(e) !== 'space') throw e; }
    if (!queue++) since = performance.now();
    const mine = line.then(() => makeRoom(need, fn)).finally(() => { queue--; });
    line = mine.catch(() => {});
    return mine;
  }
  async function makeRoom(need, fn) {
    for (;;) {
      let err;
      try {
        const r = await fn();
        if (r !== LATE) { freed = 0; last = 0; }
        return r;
      } catch (e) { if (codeOf(e) !== 'space') throw e; err = e; }
      if (marks.length) { const ms = marks.shift() - performance.now(); if (ms > 0) await new Promise((r) => setTimeout(r, ms)); continue; } // что убрали раньше, браузер ещё мог не заметить
      if (now() - vain < STEP) throw err;
      const left = Math.max(2 * need, 3e6) - freed, f = left > 0 ? await squeeze(Math.min(left, last ? last * 8 : need + Math.min(2 * need, SPARE))).catch(() => 0) : 0;
      if (!f) { if (left <= 0) vain = now(); freed = 0; last = 0; throw err; }
      freed += f; last = f;
      const t = performance.now();
      marks = [300, 1300, 4300].map((ms) => t + ms);
    }
  }
  // id → что на экране и в «Шаге назад» (media.tidy). Не знаем этого – файлы открытой истории не трогаем: экран, забыв
  // свои тексты, отвечает на вопрос ошибкой, и tidyUp останавливается до первого удаления
  const opened = new Map();
  const held = new Set(); // истории, которые открывали в этой вкладке: пусть другие вкладки знают
  function hold(id) { if (okId(id) && !held.has(id)) { held.add(id); holdStory(id, tab); } }
  // Не умеет браузер ответить, открыта ли она ещё где-то, – не трогаем ту, что правили за последние сутки
  const elsewhere = async (id, r) => { const x = await openElsewhere(id, tab); return x === null ? now() - (r.at || 0) < DAY : x; };
  // Сохранения, которые прямо сейчас возвращают ({ id, at, text }): ни их, ни их файлы не убираем
  const back = new Set(), kept = (id, at) => [...back].some((x) => x.id === id && x.at === at);
  // Убрать самые старые прошлые сохранения – столько, чтобы набралось bytes → сколько набралось. У каждой истории остаются
  // последние за три разных дня
  async function squeeze(bytes) {
    const by = new Map(), old = [];
    for (const key of await keysOf('stories', PRE)) { const m = /^own\|([a-z0-9]+)\|v\|(\d+)$/.exec(key); if (m) by.set(m[1], [...(by.get(m[1]) || []), +m[2]]); }
    for (const [id, l] of by) {
      const days = new Set();
      for (const t of l.sort((a, b) => b - a)) { const d = new Date(t).toDateString(); if (days.size < 3 && !days.has(d)) days.add(d); else if (!kept(id, t)) old.push({ id, t }); }
    }
    let sum = 0;
    const ids = new Set();
    for (const { id, t } of old.sort((a, b) => a.t - b.t)) {
      if (sum >= bytes) break;
      const v = await db.get('stories', versionKey(id, t));
      await db.del('stories', versionKey(id, t));
      sum += v && typeof v.text === 'string' ? v.text.length * 2 : 1;
      ids.add(id);
    }
    for (const id of ids) if (opened.has(id) || !held.has(id)) sum += (await tidyUp(id, [], opened.get(id)).catch(() => ({}))).bytes || 0; // и файлы, которые были нужны только им
    return sum;
  }

  // Все свои истории (и присланные друзьями – kind: 'friend'), новые сверху; удалённые старше получаса стираются
  async function list() {
    const out = [];
    for (const value of await heads()) {
      if (value.gone) { if (now() - value.gone > TRASH && !(await elsewhere(value.id, value))) await wipe(value.id).catch(() => {}); continue; }
      out.push({ id: value.id, kind: value.kind || 'own', title: value.title, about: value.about || '', msgs: value.msgs, choices: value.choices, at: value.at, made: value.made, icon: value.icon || '', ready: !!value.ready, face: value.face, faceKey: value.faceKey, faceNo: value.faceNo });
    }
    return out.sort((a, b) => b.at - a.at);
  }
  // Удалённые, которые ещё можно вернуть: { id, title, left – сколько мс осталось }, последние сверху
  async function gone(kind = 'own') {
    return (await heads()).filter((v) => v.gone && (v.kind || 'own') === kind && now() - v.gone <= TRASH)
      .map((v) => ({ id: v.id, title: v.title, left: v.gone + TRASH - now() })).sort((a, b) => b.left - a.left);
  }

  async function open(id) { hold(id); return peek(id); }
  // то же, но история остаётся закрытой: копия всех, отметки
  async function peek(id) {
    if (!okId(id)) return null;
    const r = await read(id);
    return r && !r.gone ? Object.assign({}, r, { base: r.rev }) : null;
  }

  // Новая история → { ok, id, rev }
  async function create(text, { kind = 'own', icon = '', info = null, hint = null } = {}) {
    text = lf(text);
    if (typeof text !== 'string' || text.length > MAX_TEXT) return { ok: false, code: 'big' };
    const i = info || storyInfo(text), t = now();
    let id;
    try {
      do id = randomId(rnd); while (await db.get('stories', keyOf(id)));
      await roomy(text.length * 2, () => db.set('stories', keyOf(id), { id, kind, icon, hint, text, rev: 1, by: tab, at: t, made: t, vAt: t, edits: 0, title: i.title, about: i.about, face: i.face, msgs: i.msgs, choices: i.choices }));
    } catch (e) { return { ok: false, code: codeOf(e) }; }
    if (persist) Promise.resolve().then(persist).catch(() => {});
    return { ok: true, id, rev: 1, at: t };
  }

  // Записать текст. base – номер записи, с которого правили. Другая вкладка успела раньше – не пишем: code 'other'.
  // Свои же записи идут подряд и друг друга не ждут: каждая уходит в базу сразу
  // Места не было, освобождаем – а тут ушла более новая запись: старую вслед за ней не пишем, ответ даёт новая.
  const writes = new Map(); // id → последняя запись { p }
  function save(id, text, base, info = null) {
    const w = { p: null };
    hold(id);
    writes.set(id, w);
    w.p = saveOne(id, text, base, info, () => (writes.get(id) === w ? null : writes.get(id).p));
    return w.p;
  }
  async function saveOne(id, text, base, info, newer) {
    text = lf(text);
    if (!okId(id)) return { ok: false, code: 'gone' };
    if (typeof text !== 'string' || text.length > MAX_TEXT) return { ok: false, code: 'big' };
    const i = info || storyInfo(text), t = now();
    let res = { ok: false, code: 'gone' }, old = null, tries = 0, later = null;
    try {
      await roomy(text.length * 2, () => (tries++ && (later = newer()) ? LATE : db.update('stories', keyOf(id), (r) => {
        if (!r || r.gone) return undefined;
        if (r.by !== tab && r.rev !== base) { res = { ok: false, code: 'other', rev: r.rev }; return undefined; }
        old = null;
        if (r.text === text) { res = { ok: true, rev: r.rev, at: r.at, same: true }; return undefined; }
        const due = t - (r.vAt || 0) >= STEP;
        if (due) old = { text: r.text, title: r.title, msgs: r.msgs, choices: r.choices, at: r.at };
        res = { ok: true, rev: r.rev + 1, at: t };
        return Object.assign({}, r, { text, rev: r.rev + 1, by: tab, at: t, vAt: due ? t : r.vAt, edits: (r.edits || 0) + 1, title: i.title, about: i.about, face: i.face, faceKey: r.face === i.face ? r.faceKey : '', msgs: i.msgs, choices: i.choices });
      })));
    } catch (e) { return { ok: false, code: codeOf(e) }; }
    if (later) return later;
    // прошлое сохранение – отдельно: не вышло – сама история всё равно записана
    if (old) { try { await putVersion(id, old.text, old, old.at); } catch (e) { /* нет места на прошлые – не беда */ } }
    return res;
  }

  // Когда были прошлые сохранения – новые сверху; само сохранение – version: за годы их много, читаем по одному
  const times = async (id) => (okId(id) ? (await keysOf('stories', keyOf(id) + '|v|')).map((k) => +k.slice(k.lastIndexOf('|') + 1)).filter((t) => t > 0).sort((a, b) => b - a) : []);
  async function version(id, at) {
    const v = okId(id) ? await db.get('stories', versionKey(id, at)) : null;
    return v && typeof v.text === 'string' && typeof v.at === 'number' ? v : null;
  }
  async function versions(id) {
    const out = [];
    for (const t of await times(id)) { const v = await version(id, t); if (v) out.push(v); }
    return out;
  }
  // Вернуть прошлое сохранение; то, что есть сейчас, сначала само становится прошлым → { ok, text, rev }
  async function restore(id, at, base) {
    const r = await open(id), v = await version(id, at);
    if (!r || !v) return { ok: false, code: 'gone' };
    const t = r.at === at ? now() : r.at, mine = [{ id, at, text: v.text }, { id, at: t, text: r.text }];
    mine.forEach((x) => back.add(x)); // места может не хватить: освобождать его за счёт того, что возвращаем, нельзя
    try {
      try { await putVersion(id, r.text, r, t); } catch (e) { return { ok: false, code: codeOf(e) }; }
      const s = await save(id, v.text, base === undefined ? r.rev : base);
      return s.ok ? Object.assign(s, { text: v.text }) : s;
    } finally { mine.forEach((x) => back.delete(x)); }
  }

  // Удалить: полчаса можно вернуть (undo). Стереть насовсем – wipe
  async function remove(id) {
    if (!okId(id)) return { ok: false, code: 'gone' };
    let ok = false;
    try { await roomy(0, () => db.update('stories', keyOf(id), (r) => { if (!r) return undefined; ok = true; return Object.assign({}, r, { gone: now() }); })); } catch (e) { return { ok: false, code: codeOf(e) }; }
    return ok ? { ok: true, undo: () => unremove(id) } : { ok: false, code: 'gone' };
  }
  async function unremove(id) {
    let ok = false;
    try { await db.update('stories', keyOf(id), (r) => { if (!r || !r.gone) return undefined; ok = true; const x = Object.assign({}, r); delete x.gone; return x; }); } catch (e) { return { ok: false, code: codeOf(e) }; }
    return { ok };
  }
  async function wipe(id) {
    if (!okId(id)) return;
    for (const store of ['assets', 'stories']) for (const key of await keysOf(store, keyOf(id) + '|')) await db.del(store, key);
    for (const key of await keysOf('assets', `av|${keyOf(id)}|`)) await db.del('assets', key); // фото героев, поставленные при чтении
    await db.del('progress', keyOf(id));
    await db.del('settings', 'own|copy|' + id);
    await db.del('settings', 'own|draft|' + id);
    await db.del('stories', keyOf(id));
    forget(id);
  }

  // Убрать то, чего нет ни в истории, ни в прошлых сохранениях, ни в черновике, ни в словах, которые ждут записи (wait.js):
  // старше суток и только если история не открыта в другой вкладке. keep – имена, которые нужны;
  // open() → { names, texts } – то, чего в базе ещё нет: текст на экране и всё, к чему вернёт «Шаг назад».
  // Спрашиваем обо всём перед каждым удалением: пока база думала, человек мог вставить старый звук снова
  async function tidyUp(id, keep = [], open = () => ({ names: [], texts: [] })) {
    if (!okId(id)) return { n: 0, bytes: 0 };
    const all = await db.all('assets', keyOf(id) + '|'), old = all.filter(({ value: m }) => m && now() - (m.at || 0) > DAY && !keep.includes(m.name));
    const r = old.length ? await read(id) : null;
    if (!r || await elsewhere(id, r)) return { n: 0, bytes: 0 };
    const need = new Set(), seen = new Set(), look = (t) => { if (typeof t !== 'string' || seen.has(t)) return; seen.add(t); for (const m of usedMedia(parseStory2(t).story, old.map((x) => x.value))) need.add(m); };
    const d = await db.get('settings', 'own|draft|' + id), drafts = [d && d.rec && d.rec.name, ...keep]; // запись, которую ещё не вставили
    look(r.text);
    // разбираем только те сохранения, где имя файла есть в словах
    const free = () => old.map((x) => x.value).filter((m) => !need.has(m)), said = (t, l) => { const s = String(t).normalize('NFC').toLowerCase(); return l.some((m) => s.includes(soundName(isSound(m) ? m.name.replace(/\.[^.]+$/, '') : m.name))); };
    for (const at of await times(id)) {
      const l = free();
      if (!l.length) break;
      const v = await version(id, at);
      if (v && said(v.text, l)) for (const m of usedMedia(parseStory2(v.text).story, l)) need.add(m);
    }
    let n = 0, bytes = 0;
    for (const { key, value } of old) {
      if (need.has(value)) continue;
      const r = await read(id);
      if (!r || await elsewhere(id, r)) break;
      const o = open();
      [r.text, ...o.texts, ...waitTexts(id), ...[...back].filter((x) => x.id === id).map((x) => x.text)].forEach(look);
      if (need.has(value) || now() - (fresh.get(key) || 0) < DAY || drafts.includes(value.name) || o.names.includes(value.name)) continue;
      await db.del('assets', key); n++; bytes += value.size || 0;
    }
    return { n, bytes };
  }
  const fresh = new Map(); // ключ → когда эта вкладка его положила: уборка могла прочитать список раньше
  // Фото и звуки истории
  const media = {
    // exact – имя менять нельзя (из файла). Иначе такое же фото второй раз не кладём: ответ name – под каким именем оно уже есть
    async put(id, bytes, { name, type, exact = false }) {
      if (!okId(id)) return { ok: false, code: 'gone' };
      const buf = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const hash = await hashOf(buf);
      let key = `${keyOf(id)}|${hash}`;
      try {
        const old = await db.get('assets', key);
        if (old && old.name !== String(name)) {
          if (exact) key += '|' + String(name);
          else { fresh.set(key, now()); await db.set('assets', key, Object.assign({}, old, { at: now() })); return { ok: true, hash, name: old.name }; } // снова нужно: сутки – заново
        }
        fresh.set(key, now());
        await roomy(buf.byteLength, () => db.set('assets', key, { name: String(name), type: String(type), size: buf.byteLength, hash, at: now(), bytes: buf }));
      } catch (e) { return { ok: false, code: codeOf(e) }; }
      return { ok: true, hash, name: String(name) };
    },
    get: async (id, hash) => (okId(id) ? (await db.get('assets', `${keyOf(id)}|${hash}`)) || null : null),
    list: async (id) => (okId(id) ? (await db.all('assets', keyOf(id) + '|')).map(({ value }) => value).filter(Boolean) : []),
    async tidy(id, keep, open) { hold(id); if (open) opened.set(id, open); return (await tidyUp(id, keep, open)).n; },
  };
  // В файл идёт только то, что в истории сейчас стоит: убранное фото не должно уйти вместе с ней
  const mediaOf = async (id, text) => usedMedia(parseStory2(text).story, await media.list(id));
  // Голосовые в файл – только наш wav: другого вида файл друга не примет. Имя прежнее – оно стоит в тексте. Не перевелось –
  // в файл не кладём (lost), у истории в телефоне запись остаётся
  async function ours(list) {
    const out = [];
    let lost = 0;
    for (const m of list) {
      if (!isSound(m) || ownSoundSec(m.bytes)) { out.push(m); continue; }
      const b = voice ? await Promise.resolve(voice(m.bytes)).catch(() => null) : null;
      if (b) out.push(Object.assign({}, m, { bytes: b, size: b.byteLength, type: 'audio/wav' })); else lost++;
    }
    return { media: out, lost };
  }
  // { name, text, lost, shut, count } или { heavy: 'one' | 'all' } – такой файл само же приложение и не откроет.
  // shut – истории, которые из этой копии потом не откроются: [{ id, title, code }]; говорим до скачивания (download.js)
  async function pack(list, lost, all, url) {
    return heavy(list) ? { heavy: all ? 'all' : 'one' } : Object.assign(await packCopy(list, now(), url), { lost, shut: list.map((s) => ({ id: s.id, title: s.title, code: checkText(s.text, { mine: true }).code })).filter((s) => s.code), count: list.length });
  }
  const heavy = (list) => list.length > MAX_STORIES || list.some((s) => s.text.length > MAX_STORY) || list.reduce((n, s) => n + s.media.length, 0) > MAX_MEDIA
    || list.reduce((n, s) => n + s.text.length + s.media.reduce((a, m) => a + (m.size || m.bytes.byteLength) * 1.36 + 400, 0), 0) > MAX_FILE * 0.98;

  // Копия файлом: вся история с фото и звуками → { name, text }; url – адрес приложения, когда файл шлют другу; отметка «копия была» – после того, как файл отдали (copied)
  async function copyOut(id, url = '') {
    const r = await peek(id);
    if (!r) return null;
    const m = await ours(await mediaOf(id, r.text));
    return pack([{ id, title: r.title, icon: r.icon || '', text: r.text, media: m.media }], m.lost, false, url);
  }
  // Копия того, что на экране (в базу не записалось): текст – свой, фото – какие есть
  async function packOne(s, id) {
    let m = { media: [], lost: 0 };
    try { m = await ours(await mediaOf(id, s.text)); } catch (e) { /* базы нет – хотя бы слова */ }
    return pack([{ id, title: s.title, icon: s.icon || '', text: s.text, media: m.media }], m.lost);
  }
  async function copyAll() {
    const all = [];
    let lost = 0;
    for (const s of (await list()).filter((x) => x.kind === 'own')) {
      const r = await peek(s.id), m = await ours(await mediaOf(s.id, r.text));
      lost += m.lost;
      all.push({ id: s.id, title: r.title, icon: r.icon || '', text: r.text, media: m.media });
      if (heavy(all)) return { heavy: 'all' }; // дальше не читаем: память
    }
    return all.length ? pack(all, lost, true) : null;
  }
  async function copied(id) {
    const r = await peek(id);
    if (r) await db.set('settings', 'own|copy|' + id, { at: now(), edits: r.edits || 0, msgs: r.msgs });
  }
  const copyMark = async (id) => { const m = okId(id) ? await db.get('settings', 'own|copy|' + id) : null; return m && typeof m.at === 'number' ? m : null; };
  // Пора ли напомнить про копию: 20 правок и 3 дня без неё; не чаще раза в день (с иконки – раза в неделю)
  async function copyDue(id, icon) {
    const r = await peek(id);
    if (!r) return null;
    const m = await copyMark(id), misc = (await db.get('settings', 'own|misc')) || {};
    if ((r.edits || 0) - (m ? m.edits : 0) < 20 || now() - (m ? m.at : r.made) < 3 * DAY) return null;
    if (now() - (misc.asked || 0) < (icon ? 7 : 1) * DAY) return null;
    await db.set('settings', 'own|misc', Object.assign({}, misc, { asked: now() }));
    return { at: m ? m.at : 0, more: Math.max(0, r.msgs - (m ? m.msgs : 0)) };
  }

  // Открыть файл: разобранные истории кладём в базу → { ok, ids }. Не вышло хоть одну – убираем и остальные
  async function copyIn(stories, { kind = 'own' } = {}) {
    const ids = [];
    for (const s of stories) {
      const c = await create(s.text, { kind, icon: s.icon });
      if (!c.ok) { for (const id of ids) await wipe(id).catch(() => {}); return c; }
      ids.push(c.id);
      for (const m of s.media) {
        const p = await media.put(c.id, m.bytes, { name: m.name, type: m.type, exact: true });
        if (!p.ok) { for (const id of ids) await wipe(id).catch(() => {}); return p; }
      }
    }
    // только что из файла – значит, копия уже есть
    if (kind === 'own') for (const id of ids) await copied(id).catch(() => {});
    return { ok: true, ids };
  }

  // Недописанные слова из поля и кто пишет
  const draft = {
    get: async (id) => { try { return (await db.get('settings', 'own|draft|' + id)) || null; } catch (e) { return null; } },
    set: (id, d) => (okId(id) ? (d ? db.set('settings', 'own|draft|' + id, d) : db.del('settings', 'own|draft|' + id)) : Promise.resolve()),
  };
  // Где остановились при чтении. lib – своя история из «Читать»: там место своё, просмотр из редактора его не двигает
  const place = {
    get: async (id, lib = false) => { try { const p = await db.get('progress', keyOf(id)); return (lib ? p && p.lib : p) || null; } catch (e) { return null; } },
    set: (id, p, lib = false) => (okId(id) ? db.update('progress', keyOf(id), (old) => (lib ? Object.assign({}, old, { lib: p }) : Object.assign({}, p, old && old.lib ? { lib: old.lib } : null))) : Promise.resolve()),
  };
  const patch = (id, x) => (okId(id) ? db.update('stories', keyOf(id), (r) => (r ? Object.assign({}, r, x) : undefined)) : Promise.resolve());
  const setKind = (id, kind) => patch(id, { kind });
  // «Готово»: ready – когда нажали; такая история видна в «Читать» (js/own.js). Без отметки – черновик. В файлы не пишем → удалось ли
  async function setReady(id, on) {
    let ok = false;
    if (okId(id)) await db.update('stories', keyOf(id), (r) => { ok = !!r && !r.gone; return ok ? Object.assign({}, r, { ready: on ? now() : 0 }) : undefined; });
    return ok;
  }
  // «Герои выдуманы, фото можно показывать» – помним по одной истории
  const setFriendOk = (id, on) => patch(id, { friendOk: !!on });

  return { freeing: () => (queue ? performance.now() - since : 0), tab, list, gone, open, create, save, times, version, versions, restore, remove, unremove, wipe, media, copyOut, packOne, copyAll, copied, copyMark, copyDue, copyIn, unpack: unpackCopy, draft, place, setKind, setReady, setFriendOk };
}
