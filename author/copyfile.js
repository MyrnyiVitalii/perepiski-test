// Копия истории одним файлом .txt – она же история для друга (дизайн 19, раздел 4.9; техзадание 20, «File»).
// Сверху слова для человека, ниже строка версии, история как есть и фото со звуками буквами (base64).
// Чужому файлу не верим: сначала размер и число частей, потом разбор; что за файл – по первым байтам, а не по имени;
// имена – только слова для показа. Здесь ничего не сохраняется: разобрали – отдали, решает человек.
// Чистый модуль: без страницы.
import { kindOfBytes, imageHead } from '../editor/shared/mediause.js';
import { MAX_IF, MAX_IF_ALL, isIf } from '../editor/shared/mapmodel.js';
import { innerNode } from '../editor/shared/kinds.js';
import { parseStory2, detectFormat } from '../js/narrative/format.js';
import { mp4Sound, ownSoundSec } from './soundlen.js';
import { SOUND_SEC } from './media.js';

export const FILE_VERSION = 1;
export const MARK = 'Вымышленная история из приложения «Переписки с Ирой».';
const how = (url) => `Открой приложение${url ? ' ' + url : ''}, нажми «Читать», потом «Открыть историю друга» и выбери этот файл.`;
const VER = 'Файл истории, версия ';
const LIMIT = 'дальше ничего не меняй, иначе файл не откроется';
// Пределы чужого файла. То, что делает само приложение, в них помещается всегда (тест T37)
export const MAX_FILE = 60 * 1024 * 1024, WARN_FILE = 15 * 1024 * 1024;
export const MAX_STORIES = 60, MAX_STORY = 500000, MAX_MEDIA = 200, MAX_ONE = 16 * 1024 * 1024, MAX_MEDIA_NAME = 80, MAX_PIXELS = 20e6;
export const MAX_LINES = 1500000, MAX_ALL_PIXELS = 520e6, MAX_SOUND = 4 * 1024 * 1024;
export const MAX_LINE = 6000; // длиннее строка бывает только в нарочно испорченном файле: такая вешает разбор
const OWN_ITEMS = 20000; // своя копия: такие длинные истории раньше писать было можно – открываем, но предупреждаем
const MAX_SCENES = 400, MAX_ITEMS = 6000, MAX_HEROES = 40, MAX_DEEP = 8;
const MAX_VARS = 100, MAX_FLAGS = 1000, MAX_PARTS = 300, MAX_SAID = 2500; // числа, флаги; у одной кнопки – условия с переменами и её сообщения
// Форма истории: в самой большой из серий канала строк «если …» на сцену – 8, на историю – меньше ста, личных чатов – 5
const MAX_HERO = 80, MAX_WORDS = 200, MAX_WAYS = 100, MAX_WAYS_ALL = 1500, MAX_OPTS_ALL = 3000, MAX_ROOMS = 200, MAX_BACKS = 400, MAX_EVENTS = 500;
const GAP = /[^\S\n]{100}/; // сто пробелов подряд человек не пишет, а разбор на них медленный
const ICONS = ['cam', 'key', 'spk', 'mine'];

const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
// Короткий отпечаток: sha-256 (первые 32 знака); нет crypto.subtle (страница без https) – простой, с пометкой «x»
export async function hashOf(data) {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  if (typeof crypto !== 'undefined' && crypto.subtle) return hex(await crypto.subtle.digest('SHA-256', buf)).slice(0, 32);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of new Uint8Array(buf)) { a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return 'x' + (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
const sameHash = async (want, data) => /^x/.test(want) !== /^x/.test(await hashOf(data)) || want === await hashOf(data);

function toBase64(buf) {
  const b = new Uint8Array(buf), out = [];
  for (let i = 0; i < b.length; i += 57 * 512) {
    const part = btoa(String.fromCharCode(...b.subarray(i, i + 57 * 512)));
    for (let k = 0; k < part.length; k += 76) out.push(part.slice(k, k + 76));
  }
  return out;
}
function fromBase64(lines, size) {
  const s = lines.join('');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 || Math.abs(s.length * 3 / 4 - size) > 3) return null;
  const out = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i < s.length; i += 65536) {
    const t = atob(s.slice(i, i + 65536));
    if (at + t.length > size) return null;
    for (let k = 0; k < t.length; k++) out[at++] = t.charCodeAt(k);
  }
  return at === size ? out.buffer : null;
}

// Имя для показа и для строки «фото: имя»: одна строка, без знаков пути и служебных
export const cleanName = (s) => String(s).normalize('NFC').replace(/[\u0000-\u001f\u007f\\/:*?"<>|[\]\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').replace(/^\.+/, '').trim().slice(0, MAX_MEDIA_NAME);
export const fileName = (title, at) => {
  const t = cleanName(title).replace(/\s+/g, '_') || 'История', d = new Date(at), p = (n) => String(n).padStart(2, '0');
  return `${t}_${p(d.getDate())}.${p(d.getMonth() + 1)}.txt`;
};

// Что за файл на самом деле
export function typeOf(buf) {
  const b = new Uint8Array(buf), k = kindOfBytes(b);
  if (k === 'video' && mp4Sound(b)) return 'audio/mp4'; // запись с микрофона: mp4 без картинки
  if (k === 'picture') { const f = imageHead(b); return f.w * f.h > MAX_PIXELS || !f.w || !f.h ? '' : { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[f.fmt] || ''; }
  if (k !== 'audio') return '';
  const s = String.fromCharCode(...b.subarray(0, 4));
  return s === 'RIFF' ? 'audio/wav' : s === 'OggS' ? 'audio/ogg' : String.fromCharCode(...b.subarray(4, 8)) === 'ftyp' ? 'audio/mp4' : 'audio/mpeg';
}

// stories: [{ title, icon, text, media: [{ name, bytes, hash }] }] → { name, text }; url – адрес приложения для того, кому шлют
export async function packCopy(stories, at, url = '') {
  const L = [MARK, how(url), '', VER + FILE_VERSION + '; ' + LIMIT, 'Историй: ' + stories.length];
  for (const [i, s] of stories.entries()) {
    const rows = s.text.split('\n');
    L.push('', `##### История ${i + 1}`, 'Строк: ' + rows.length, 'Значок: ' + (ICONS.includes(s.icon) ? s.icon : 'mine'), 'Отпечаток: ' + await hashOf(s.text), 'Файлов: ' + s.media.length, '#####', ...rows, `##### Конец истории ${i + 1}`);
    for (const m of s.media) {
      const b = toBase64(m.bytes);
      L.push('', '##### Файл', 'Имя: ' + cleanName(m.name), 'Тип: ' + (typeOf(m.bytes) || 'неизвестно'), 'Размер: ' + m.bytes.byteLength, 'Строк: ' + b.length, 'Отпечаток: ' + await hashOf(m.bytes), '#####', ...b, '##### Конец файла');
    }
  }
  L.push('', '##### Конец', '');
  return { name: fileName(stories.length === 1 ? stories[0].title : 'Мои истории', at), text: L.join('\n') };
}

const fail = (code) => ({ ok: false, code });
class Bad extends Error {}
// Разобрать файл → { ok, stories: [{ title: '', icon, text, media: [{ name, type, bytes, hash }] }] } или { ok: false, code }:
// 'big' – слишком большой, 'other' – не наш файл, 'newer' – версия новее, 'broken' – испорчен в дороге, 'voice' – голосовые
// прежнего вида (mp4). mine – своя копия: такие голосовые отдаём с пометкой old, раскрывать их – только author/oldvoice.js
export async function unpackCopy(src, { mine = false } = {}) {
  if (typeof src !== 'string') return fail('other');
  if (src.length > MAX_FILE) return fail('big');
  // строк – до того, как резать на строки: из 60 миллионов пустых телефон не выберется
  for (let i = 0, n = 0; i < src.length; i++) { const c = src.charCodeAt(i); if ((c === 10 || c === 13) && ++n > MAX_LINES * 2) return fail('big'); }
  const L = src.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  // шапка – в первых строках: дальше не ищем
  const v = L.slice(0, 12).findIndex((x) => x.startsWith(VER));
  if (v < 0 || !L.slice(0, v).some((x) => x.trim() === MARK)) return fail('other');
  const ver = /^Файл истории, версия (\d{1,4})(?:;|$)/.exec(L[v]);
  if (!ver) return fail('other');
  if (+ver[1] > FILE_VERSION) return fail('newer');
  let i = v + 1;
  const next = () => { if (i >= L.length) throw new Bad(); return L[i++]; };
  const line = () => { let x = next(); while (!x.trim()) x = next(); return x.trim(); };
  const field = (name) => { const x = line(); if (!x.startsWith(name + ': ')) throw new Bad(); return x.slice(name.length + 2); };
  const num = (name, max) => { const x = field(name); if (!/^\d{1,9}$/.test(x)) throw new Bad(); if (+x > max) { const e = new Bad(); e.code = 'big'; throw e; } return +x; };
  const is = (x) => { if (line() !== x) throw new Bad(); };
  const block = (n) => { if (i + n > L.length) throw new Bad(); const r = L.slice(i, i + n); i += n; return r; };
  try {
    const count = num('Историй', MAX_STORIES), stories = [];
    if (!count) throw new Bad();
    let mediaLeft = MAX_MEDIA, dots = 0;
    for (let s = 1; s <= count; s++) {
      is('##### История ' + s);
      const n = num('Строк', 100000), icon = field('Значок'), hash = field('Отпечаток'), files = num('Файлов', mediaLeft);
      mediaLeft -= files;
      is('#####');
      const text = block(n).join('\n');
      if (text.length > MAX_STORY) return fail('big');
      is('##### Конец истории ' + s);
      if (!(await sameHash(hash, text))) throw new Bad();
      const media = [], names = new Set();
      for (let f = 0; f < files; f++) {
        is('##### Файл');
        const name = cleanName(field('Имя'));
        field('Тип'); // что написано – не важно, смотрим на байты
        const size = num('Размер', MAX_ONE), rows = num('Строк', 400000), h = field('Отпечаток');
        is('#####');
        const bytes = fromBase64(block(rows), size);
        is('##### Конец файла');
        const type = bytes && typeOf(bytes);
        if (!bytes || !type || !name || names.has(name) || !(await sameHash(h, bytes))) throw new Bad();
        names.add(name);
        if (/^audio/.test(type)) {
          const old = type === 'audio/mp4', sec = ownSoundSec(bytes); // только такой звук, какой пишет само приложение
          if (old && !mine) return fail('voice');
          if (!sec && !old) throw new Bad();
          if (size > MAX_SOUND || sec > SOUND_SEC) return fail('big');
          if (old) { media.push({ name, type, bytes, hash: '', old }); continue; }
        } else { const p = imageHead(new Uint8Array(bytes)); dots += p.w * p.h; if (dots > MAX_ALL_PIXELS) return fail('big'); }
        media.push({ name, type, bytes, hash: await hashOf(bytes) });
      }
      stories.push({ icon: ICONS.includes(icon) ? icon : 'mine', text, media });
    }
    is('##### Конец');
    return { ok: true, stories };
  } catch (e) {
    if (e instanceof Bad) return fail(e.code || 'broken');
    throw e;
  }
}

// Разобралась, но такой её никто не писал: на тысячах «если …» и стрелок встали бы и дерево, и телефон
function tooMany(st) {
  if (st.charOrder.some((n) => n.length > MAX_HERO) || st.chatTitle && st.chatTitle.length > MAX_WORDS) return true;
  const rooms = new Set(), backs = new Set();
  let ifs = 0, ways = 0, opts = 0, events = 0;
  for (const k of st.sceneOrder) {
    if (k.length > MAX_WORDS) return true;
    let one = 0, out = 0;
    for (const n of st.scenes[k].items) {
      const x = innerNode(n) || n;
      if (isIf(n)) { one++; if (x.t === 'jump') out++; }
      if (x.t === 'room') { const t = (x.title || '') + '·' + (x.sub || ''); if (t.length > 2 * MAX_WORDS) return true; rooms.add(t); }
      if (x.t === 'bg' && x.file) backs.add(x.file);
      if (x.t === 'removed' || x.t === 'returned') events++;
      if (x.t === 'choice') opts += x.options.length;
    }
    ifs += one; ways += out;
    if (one > MAX_IF || out > MAX_WAYS) return true;
  }
  return ifs > MAX_IF_ALL || ways > MAX_WAYS_ALL || opts > MAX_OPTS_ALL || rooms.size > MAX_ROOMS || backs.size > MAX_BACKS || events > MAX_EVENTS;
}

// Текст чужой истории: можно ли её открыть → { ok, parsed } или { ok: false, code }: 'long' – строка-чудовище (её даже
// не разбираем), 'gaps' – сотни пробелов подряд, 'many' – имена, условия или стрелки, каких у живой истории не бывает,
// 'broken' – не разобралась или нарочно огромная внутри. mine – своя копия: строк до OWN_ITEMS, big – больше обычного.
// Остальные пределы те же: «свою» копию человек выбирает сам, и прислать её мог кто угодно
export function checkText(text, { mine = false } = {}) {
  if (text.split('\n').some((l) => l.length > MAX_LINE)) return fail('long');
  if (GAP.test(text)) return fail('gaps');
  if (/[\r\u2028\u2029]/.test(text)) return fail('broken'); // переносы, которых приложение не пишет
  try {
    if (detectFormat(text) !== 2) return fail('broken');
    const p = parseStory2(text), st = p.story;
    if (p.errors.length || !st.sceneOrder.length) return fail('broken');
    if (st.sceneOrder.length > MAX_SCENES || st.charOrder.length > MAX_HEROES || itemsIn(st) > (mine ? OWN_ITEMS : MAX_ITEMS)) return fail('many');
    if (Object.keys(st.vars || {}).length > MAX_VARS || (st.flagList || []).length > MAX_FLAGS || (st.before || []).length > MAX_PARTS) return fail('long');
    const parts = (c) => (c && c.parts ? c.parts.length : 1);
    for (const k of st.sceneOrder) for (const n of st.scenes[k].items) if (n.t === 'choice') for (const o of n.options) if (o.flags.length + o.effects.length + (o.sounds || []).length + parts(o.need) > MAX_PARTS || (o.msgs || []).length > MAX_SAID) return fail('long');
    // «если: если: если: …» тысячу раз подряд
    for (const k of st.sceneOrder) for (const n of st.scenes[k].items) { let x = n, d = 0; while (x && x.t === 'cond') { if (++d > MAX_DEEP) return fail('broken'); x = x.node; } }
    return tooMany(st) ? fail('many') : { ok: true, parsed: p, big: itemsIn(st) > MAX_ITEMS };
  } catch (e) { return fail('broken'); }
}
const itemsIn = (st) => st.sceneOrder.reduce((n, k) => n + st.scenes[k].items.length, 0);

// Правка своей истории: останется ли файл с ней таким, что откроется, → '' или код отказа. История уже за пределом –
// слова править и сокращать можно, растить дальше нельзя
export function pastLimit(was, now) {
  const c = checkText(now);
  if (c.ok) return '';
  if (checkText(was).ok) return c.code;
  if (c.code !== 'many') return '';
  const size = (t) => { const st = parseStory2(t).story, all = st.sceneOrder.flatMap((k) => st.scenes[k].items); return [all.length, st.sceneOrder.length, st.charOrder.length, all.reduce((n, x) => n + (x.t === 'choice' ? x.options.length : 0), 0)]; };
  const a = size(was);
  return size(now).some((n, i) => n > a[i]) ? c.code : '';
}
// Название из шапки – и у текста, который не открылся
export const titleIn = (text) => { const m = /^[ \t]*Название[ \t]*:[ \t]*(\S.{0,79})/im.exec(text.slice(0, 4000)); return m ? cleanName(m[1]) : ''; };
