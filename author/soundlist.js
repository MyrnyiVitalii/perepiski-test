// Звуки, которые можно вставить в свою историю, – один простой список. Убрать или добавить звук – только здесь.
// Правило: сюда попадает лишь то, что отмечено «yes» в 21_Звуки_лицензии.md (Freesound CC0 и звуки, которые приложение
// делает само – synth:имя из js/sounds.js). Pixabay, Mixkit и записи голоса читателям не отдаём (проверка – t34).
// Имя – как в файле истории: [звук стук]. Имён интерфейса («финал», «гул», «удар») своя история не заменяет
// (js/storysounds.js), поэтому у таких звуков здесь имя длиннее. sec – сколько звучит.
// Чистый модуль: без страницы.
import { soundName, isUiSound } from '../js/storysounds.js';

const S = 'sounds/', P = 'sounds-plata/', PP = 'sounds-plata/phone/'; // phone/ – громче на динамике телефона
export const MOODS = [
  { id: 'door', title: 'Стук и двери', list: [
    { name: 'стук', title: 'Стук в окно', file: PP + 'knock-glass.mp3', sec: 1 },
    { name: 'стук-толпа', title: 'Стучат все сразу', file: S + 'knock-crowd.mp3', sec: 4 },
    { name: 'дверь', title: 'Дверь открывается', file: PP + 'frozen-door.mp3', sec: 4 },
    { name: 'скрип-дверь', title: 'Скрип', file: 'synth:скрип', sec: 2 },
    { name: 'ключ', title: 'Ключ в замке', file: S + 'key.mp3', sec: 1 },
    { name: 'звонок', title: 'Звонок в дверь', file: P + 'doorbell.mp3', sec: 4 },
    { name: 'домофон', title: 'Домофон', file: S + 'domofon.mp3', sec: 3 },
  ] },
  { id: 'steps', title: 'Шаги', list: [
    { name: 'шаги-лестница', title: 'Шаги на лестнице', file: S + 'steps-stairs.mp3', sec: 4 },
    { name: 'шаги', title: 'Шаги по снегу', file: PP + 'snow-steps.mp3', sec: 5 },
    { name: 'толпа', title: 'Бежит толпа', file: S + 'crowd-run.mp3', sec: 4 },
  ] },
  { id: 'fear', title: 'Тревога', list: [
    { name: 'сердце', title: 'Сердце стучит', file: PP + 'heart.mp3', sec: 1 },
    { name: 'гул-холод', title: 'Низкий гул', file: PP + 'cold-drone.mp3', sec: 8 },
    { name: 'удар-резкий', title: 'Резкий удар', file: 'synth:удар', sec: 2 },
    { name: 'помехи', title: 'Помехи', file: P + 'static.mp3', sec: 2 },
    { name: 'сирена', title: 'Сирена', file: S + 'siren.mp3', sec: 7 },
    { name: 'часы', title: 'Часы тикают', file: P + 'clock.mp3', sec: 6 },
    { name: 'финал-тихий', title: 'Тревожный конец', file: P + 'final.mp3', sec: 6 },
  ] },
  { id: 'near', title: 'Кто-то рядом', list: [
    { name: 'шёпот', title: 'Шёпот', file: P + 'whisper.mp3', sec: 5 },
    { name: 'скрежет', title: 'Скрежет', file: S + 'scrape.mp3', sec: 3 },
    { name: 'цепь', title: 'Цепь', file: S + 'chain.mp3', sec: 4 },
    { name: 'спичка', title: 'Чиркнула спичка', file: S + 'match.mp3', sec: 5 },
    { name: 'лёд', title: 'Трещит лёд', file: P + 'ice.mp3', sec: 4 },
    { name: 'шкатулка', title: 'Играет шкатулка', file: P + 'music-box.mp3', sec: 8 },
  ] },
  { id: 'around', title: 'Вокруг', list: [
    { name: 'огонь', title: 'Огонь', file: S + 'fire.mp3', sec: 4 },
    { name: 'бензин', title: 'Что-то льют', file: S + 'pour.mp3', sec: 4 },
    { name: 'птицы', title: 'Птицы', file: S + 'birds.mp3', sec: 5 },
    { name: 'бубенцы', title: 'Бубенцы', file: P + 'sleigh-bells.mp3', sec: 1 },
    { name: 'салют', title: 'Салют', file: P + 'fireworks.mp3', sec: 6 },
    { name: 'радость', title: 'Все радуются', file: S + 'cheer.mp3', sec: 4 },
  ] },
];
const ALL = new Map(MOODS.flatMap((m) => m.list).map((x) => [x.name, x]));
export const SOUNDS = [...ALL.values()];

// Звук из списка по имени в файле: точно или по первой части («стук-окно» → «стук»); нет такого – null
export function safeSound(name) {
  const n = soundName(name);
  if (isUiSound(n)) return null;
  return ALL.get(n) || ALL.get(n.split('-')[0]) || null;
}
export const soundTitle = (name) => { const s = safeSound(name); return s ? s.title : ''; };

// Чем играть звуки этой истории: { имя: адрес }. mine – свои звуки { имя: адрес }, они главнее; остальное – из списка.
// Редактор, чтение и присланная история берут адреса только здесь – значит, звук у всех один и тот же
export function soundUrls(names, mine = {}, base = '') {
  const out = Object.create(null);
  for (const raw of names) { const n = soundName(raw), s = safeSound(n); if (s) out[n] = /^synth:/.test(s.file) ? s.file : base + s.file; }
  for (const k of Object.keys(mine)) out[soundName(k)] = mine[k];
  return out;
}
