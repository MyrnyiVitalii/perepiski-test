// Меню «+» между сообщениями (K4, макет 02B) и «Заменить на другое»: какие строки окно добавляет само, поля их формы
// и узел движка из заполненной формы. Картинки, видео, голосовые и звуки – из уже имеющихся у серии, вместе со своими
// (K8: помощник добавляет их в те же списки; загрузка – экран «Звуки и картинки»). Проверка полей – здесь, простыми словами; саму правку проверяет ядро (insertItem, setItem).
// Чистый модуль: без страницы и без node:*.
import { innerNode } from './kinds.js';
import { w as our } from './words.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const PIC = /\.(jpe?g|png|webp)$/i, VID = /\.mp4$/i;

// Эффекты экрана, которые можно поставить из окна («темнота-выбор» – только у голосования, его ставит Claude)
export const EFFECTS = [
  ['тряска', 'экран трясётся'], ['помехи', 'помехи на экране'], ['сбой', 'экран сбоит'],
  ['вспышка', 'вспышка на экране'], ['темнота', 'экран гаснет'], ['стук-в-экран', 'стук в экран'],
];

// Строки меню «+»: группа, вид, подпись и пояснение (как в макете 02B)
export const ADD = [
  { id: 'text', group: '', label: 'Сообщение', sub: 'кто-то из героев пишет' },
  { id: 'media', group: '', label: 'Фото или видео', sub: 'открытое или скрытое' },
  { id: 'audio', group: '', label: 'Голосовое', sub: 'запись с кнопкой «слушать»' },
  { id: 'author', group: '', label: 'Текст от автора', sub: 'слова посередине, не в чате' },
  { id: 'sound', group: 'Звук и экран', label: 'Звук', sub: 'стук, шаги, гудок' },
  { id: 'effect', group: 'Звук и экран', label: 'Эффект', sub: 'тряска, помехи, темнота' },
  { id: 'voice', group: 'Звук и экран', label: 'Голос рядом', sub: 'из-за двери, не в чате' },
  { id: 'bg', group: 'Звук и экран', label: 'Фон чата', sub: 'картинка за перепиской' },
  { id: 'time', group: 'Время и ход истории', label: 'Время', sub: 'например, 00:14' },
  { id: 'var', group: 'Время и ход истории', label: 'Страх или доверие', sub: 'у любого героя' },
  // только у общей переписки (план 16): главный герой вне чата, дальше – только лички
  { id: 'removed', group: 'Герои и чат', label: 'Удалили из чата', sub: 'дальше только лички' },
  { id: 'returned', group: 'Герои и чат', label: 'Вернули в чат', sub: 'общий чат снова виден' },
];
// Кто может удалить и вернуть: те, кто сам в общем чате (и в личку потом можно написать – хотя бы тому, кто удалил)
export const removers = (story) => heroes(story).filter((n) => n !== story.me && story.characters[n].declared && !story.characters[n].outside);
export const addById = (id) => ADD.find((a) => a.id === id) || null;

// Виды меню «+», которые есть в этой серии (страх и доверие – только если они объявлены в серии)
export function addKinds(story) {
  const event = (id) => id === 'removed' || id === 'returned';
  return ADD.filter((a) => (a.id !== 'var' || Object.keys(story.vars || {}).length > 0) && (!event(a.id) || (story.isGroup && story.format === 2 && removers(story).length > 0)));
}

// Какой строкой меню «+» показан узел (для «Заменить на другое» – текущий вид отмечен) или ''
export function addIdOf(node) {
  const n = innerNode(node);
  if (!n) return '';
  if (n.t === 'msg') return n.kind === 'text' ? 'text' : n.kind === 'photo' || n.kind === 'video' ? 'media' : n.kind === 'audio' ? 'audio' : '';
  return ['author', 'sound', 'effect', 'voice', 'time', 'bg', 'removed', 'returned'].includes(n.t) ? n.t : n.t === 'var' && n.op === 'add' ? 'var' : '';
}

const heroes = (story) => Object.keys(story.characters || {});
const opts = (list) => list.map((x) => (Array.isArray(x) ? x : [x, x]));
// значение есть в серии, но его нет в списке – добавляем, чтобы «Заменить» не теряло его молча
const withValue = (list, v) => (v && !list.some((x) => x[0] === v) ? [[v, v]].concat(list) : list);

// Поля формы вида id. assets – { pictures, videos, audio, sounds: [{ name, file }] } с помощника; was – прежние значения
// titles – { звук: как его назвать } (своя история)
// → [{ name, label, type: 'pick' | 'text' | 'line' | 'toggle' | 'number', options?, value, sound? }]
export const formOf = (...a) => fieldsOf(...a).map((f) => Object.assign(f, { label: our(f.label) }, f.empty ? { empty: our(f.empty) } : {}));
function fieldsOf(id, story, assets, was) {
  const a = assets || {}, v = Object.assign({}, was || {});
  const who = { name: 'who', label: 'Кто пишет', type: 'pick', options: withValue(opts(heroes(story)), v.who), value: v.who || '' };
  const words = (label, required) => ({ name: 'text', label, type: 'text', value: v.text || '', required });
  switch (id) {
    case 'text': return [who, words('Слова', true)];
    case 'media': {
      const files = opts([].concat(a.pictures || [], a.videos || []));
      return [who, { name: 'file', label: 'Картинка или видео серии', type: 'pick', options: withValue(files, v.file), value: v.file || '', empty: 'У серии пока нет картинок и видео' },
        words('Подпись, можно без неё', false), { name: 'hidden', label: 'Спрятать под нажатие', type: 'toggle', value: !!v.hidden, only: 'picture' }];
    }
    case 'audio': return [who, { name: 'file', label: 'Запись серии', type: 'pick', options: withValue(opts(a.audio || []), v.file), value: v.file || '', empty: 'У серии пока нет записей голоса', play: 'media' },
      words('Подпись, можно без неё', false)];
    case 'author': return [words('Слова автора', true)];
    case 'sound': {
      // звуки приложения и те, что уже звучат в серии (свой набор сериала)
      const names = (a.sounds || []).map((s) => s.name);
      for (const k of story.sceneOrder || []) for (const n of story.scenes[k].items) { const x = innerNode(n); if (x && x.t === 'sound' && x.name && !names.includes(x.name)) names.push(x.name); }
      // свой звук серии (K8): честно – на телефоне заиграет после обновления приложения
      const mine = new Set((a.sounds || []).filter((s) => s.own).map((s) => s.name));
      const list = names.sort((x, y) => x.localeCompare(y, 'ru')).map((x) => [x, a.titles ? a.titles[x] || x : mine.has(x) ? x + ' – свой, на телефоне после обновления приложения' : x.replace(/-/g, ', ')]);
      return [{ name: 'name', label: 'Звук', type: 'pick', options: withValue(list, v.name), value: v.name || '', play: 'sound' }];
    }
    case 'effect': return [{ name: 'name', label: 'Эффект', type: 'pick', options: withValue(EFFECTS.slice(), v.name), value: v.name || '' }];
    case 'voice': return [{ name: 'label', label: 'Откуда и чей голос', type: 'line', value: v.label || '', required: true },
      words('Что говорит', true),
      { name: 'file', label: 'Запись (можно без неё)', type: 'pick', options: [['', 'без записи']].concat(withValue(opts(a.audio || []), v.file)), value: v.file || '', play: 'media' }];
    case 'time': return [{ name: 'value', label: 'Время', type: 'line', value: v.value || '', hint: '00:13', required: true }];
    // R13: фон за перепиской держится до следующего «фон» или «без фона» – и в следующих сценах
    case 'bg': return [{ name: 'file', label: 'Картинка серии', type: 'pick', options: [['', 'без фона']].concat(withValue(opts((a.pictures || []).concat((a.backs || []).filter((n) => !(a.pictures || []).includes(n)))).map(([n, t]) => [n, (a.titles || {})[n] || t]), v.file)), value: v.file || '' }];
    case 'var': {
      const vars = Object.keys(story.vars || {}), name = own(story.vars, v.var) ? v.var : vars[0] || '';
      const list = name && story.vars[name].per === 'char' ? story.vars[name].heroes || heroes(story) : [];
      return [{ name: 'var', label: 'Что меняется', type: 'pick', options: opts(vars), value: name, reform: true },
        { name: 'who', label: 'У кого', type: 'pick', options: withValue(opts(list), v.who), value: v.who && list.includes(v.who) ? v.who : list[0] || '', hidden: !list.length },
        { name: 'value', label: 'На сколько (+1, −2)', type: 'number', value: typeof v.value === 'number' && v.value ? v.value : 1, required: true }];
    }
    case 'removed': return [{ name: 'who', label: 'Кто удалил', type: 'pick', options: withValue(opts(removers(story)), v.who), value: removers(story).includes(v.who) ? v.who : '' }];
    case 'returned': return [{ name: 'who', label: 'Кто вернул', type: 'pick', options: withValue(opts(removers(story)), v.who), value: removers(story).includes(v.who) ? v.who : '' }];
    default: return [];
  }
}

// Прежние значения формы из узла (для «Заменить на другое» и правки): слова и герой переходят в новый вид
export function valuesOf(node) {
  const n = innerNode(node) || {}, out = {};
  const take = (...keys) => { for (const k of keys) if (n[k] !== undefined && n[k] !== null) out[k] = n[k]; };
  if (n.t === 'msg') { take('who', 'text', 'file'); out.hidden = !!n.hidden; }
  else if (n.t === 'author') take('text');
  else if (n.t === 'voice') take('label', 'text', 'file');
  else if (n.t === 'sound' || n.t === 'effect') take('name');
  else if (n.t === 'time') take('value');
  else if (n.t === 'bg') take('file');
  else if (n.t === 'removed' || n.t === 'returned') take('who');
  else if (n.t === 'var') take('var', 'who', 'value');
  return out;
}

// Узел из формы → { node } | { error } (простыми словами); old – прежний узел (его пометки остаются)
export function nodeFrom(...a) { const r = nodeOf(...a); return r.error ? { error: our(r.error) } : r; }
function nodeOf(id, values, story, old) {
  const v = values || {}, str = (x) => (typeof x === 'string' ? x : '');
  const text = str(v.text).replace(/\r\n?/g, '\n');
  const keep = (n) => {
    // у сообщения остаются пометки: ответ, переслано, изменено, исчезнет
    const o = innerNode(old);
    if (n.t === 'msg' && o && o.t === 'msg') for (const k of ['replyTo', 'forwarded', 'edited', 'vanish']) if (o[k] !== undefined && o[k] !== '' && o[k] !== null && o[k] !== false) n[k] = o[k];
    return { node: n };
  };
  const hero = () => (heroes(story).includes(v.who) ? '' : 'Выберите, кто пишет');
  switch (id) {
    case 'text': {
      if (hero()) return { error: hero() };
      if (!text.trim()) return { error: 'Напишите слова сообщения' };
      return keep({ t: 'msg', who: v.who, kind: 'text', text, file: '' });
    }
    case 'media': {
      if (hero()) return { error: hero() };
      const file = str(v.file);
      if (!PIC.test(file) && !VID.test(file)) return { error: 'Выберите картинку или видео серии' };
      const n = { t: 'msg', who: v.who, kind: VID.test(file) ? 'video' : 'photo', text, file };
      if (n.kind === 'photo' && v.hidden) n.hidden = 'soft';
      return keep(n);
    }
    case 'audio': {
      if (hero()) return { error: hero() };
      if (!str(v.file)) return { error: 'Выберите запись голоса' };
      return keep({ t: 'msg', who: v.who, kind: 'audio', text, file: str(v.file) });
    }
    case 'author': return text.trim() ? { node: { t: 'author', text } } : { error: 'Напишите слова автора' };
    case 'sound': return str(v.name) ? { node: { t: 'sound', name: str(v.name) } } : { error: 'Выберите звук' };
    case 'effect': return str(v.name) ? { node: { t: 'effect', name: str(v.name) } } : { error: 'Выберите эффект' };
    case 'voice': {
      const label = str(v.label).trim();
      if (!label) return { error: 'Напишите, откуда и чей голос' };
      if (/[|\]\n]/.test(label)) return { error: 'В подписи голоса не ставьте «|» и «]»' };
      if (!text.trim()) return { error: 'Напишите, что говорит голос' };
      if (/\n/.test(text)) return { error: 'Слова голоса – одной строкой' };
      return { node: { t: 'voice', label, file: str(v.file), text } };
    }
    case 'time': {
      const s = str(v.value).trim();
      if (!/^\d{1,2}:\d{2}$/.test(s)) return { error: 'Время пишется так: 00:13' };
      const [hh, mm] = s.split(':').map(Number);
      if (hh > 23 || mm > 59) return { error: 'Такого времени нет – часы до 23, минуты до 59' };
      return { node: { t: 'time', value: s } };
    }
    case 'bg': {
      const file = str(v.file);
      if (file && !PIC.test(file)) return { error: 'Фон – картинка серии' };
      return { node: { t: 'bg', file } };
    }
    case 'var': {
      const d = own(story.vars, v.var) ? story.vars[v.var] : null;
      if (!d) return { error: 'Выберите, что меняется' };
      const who = d.per === 'char' ? str(v.who) : '';
      if (d.per === 'char' && !(d.heroes || heroes(story)).includes(who)) return { error: 'Выберите героя' };
      const value = Number(String(v.value).replace('−', '-').replace('+', ''));
      if (!Number.isInteger(value) || !value || Math.abs(value) > 10) return { error: 'На сколько – целое число от −10 до +10, не ноль' };
      return { node: { t: 'var', op: 'add', var: v.var, who, value } };
    }
    case 'removed': case 'returned': return removers(story).includes(v.who) ? { node: { t: id, op: id, who: v.who } } : { error: id === 'removed' ? 'Выберите, кто удалил' : 'Выберите, кто вернул' };
    default: return { error: 'Такую строку окно пока не добавляет' };
  }
}
