// Свои звуки истории (план 10, «движок 2»): ключ «звук:<имя>» в assets.json серии → файл звука.
// [звук кот] в истории играет этот файл раньше набора («Звуки: …») и общих звуков (sounds.js → useStorySounds).
// Чистый модуль: без страницы и DOM – его берут app.js, sounds.js и проверки в Node.
import { badName } from './narrative/rules.js';

export const SOUND_KEY = 'звук:';
// Звуки интерфейса – их приложение играет само, не по [звук …] (chat.js, intro.js, sounds.js → soundTest).
// Свой звук истории их не заменяет; редактор не даёт так назвать свой звук. Новый play('…') в коде – дописать сюда (T26)
export const UI_SOUNDS = ['уведомление', 'отправка', 'реакция', 'финал', 'вибрация', 'удар', 'стук-медленно', 'гул'];
export const isUiSound = (name) => UI_SOUNDS.indexOf(name) >= 0;
export const SOUND_EXT = /\.(mp3|m4a|wav|ogg)$/i;
export const MAX_SOUND_PATH = 300;
// Предел звука для [звук …] – своих с телефона (настройки) и своих звуков истории: МБ и секунды. Одно место для всех:
// sounds.js (addCustomSound, fileBuffer), проверки (больше – ошибка Z2), редактор
export const SOUND_LIMITS = { maxMB: 3, maxSec: 30 };
export const SOUND_MAX_BYTES = SOUND_LIMITS.maxMB * 1024 * 1024;

// Имя звука – как в sounds.js → play (без пробелов по краям, строчными; «ё» остаётся «ё»), плюс NFC:
// «й» двумя знаками и одним – одно имя
export const soundName = (s) => String(s == null ? '' : s).normalize('NFC').trim().toLowerCase();

// Расширения по виду файла: собраны по нынешним assets.json (jpg, mp4, mp3) и списку «что принимаем» плана 10, раздел 5
export const KIND_EXT = {
  picture: { re: /\.(jpe?g|png|webp)$/i, text: '.jpg, .png или .webp' },
  video: { re: /\.mp4$/i, text: '.mp4' },
  voice: { re: SOUND_EXT, text: '.mp3, .m4a, .wav или .ogg' },
  sound: { re: SOUND_EXT, text: '.mp3, .m4a, .wav или .ogg' },
};

// Путь файла от папки серии – только свои папки истории: файл в папке серии (можно в подпапке)
// или в общей папке сериала «../<имя>-common/…»; kind – 'picture' | 'video' | 'voice' | 'sound' (KIND_EXT).
// Ответ: '' – можно, иначе – почему нельзя. Звук: приложение не играет файл с плохим путём; картинки, видео,
// голосовые – пока только предупреждение в проверках, приложение их показывает как раньше
export function assetPathError(p, kind) {
  if (typeof p !== 'string' || !p) return 'пустой путь';
  if (p.length > MAX_SOUND_PATH) return `путь длиннее ${MAX_SOUND_PATH} знаков`;
  // «:» – http:, data:, C:; «%» – %2e%2e = «..»; «\» – тот же «/» в адресе; «?», «#» – хвост адреса
  if (/[\u0000-\u001f\u007f\\:%?#]/.test(p) || p.trim() !== p) return 'в пути недопустимые знаки';
  const parts = p.split('/');
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (!s || s === '.') return 'пустая часть пути';
    if (s === '..' && !(i === 0 && parts.length > 2 && /.-common$/.test(parts[1]))) return '«..» – только «../<сериал>-common/…»';
  }
  const ext = Object.prototype.hasOwnProperty.call(KIND_EXT, kind) ? KIND_EXT[kind] : null;
  if (ext && !ext.re.test(p)) return 'нужен файл ' + ext.text;
  return '';
}
export const soundPathError = (p) => assetPathError(p, 'sound');

// assets.json серии → { sounds: { имя: путь от папки серии }, problems: [{ key, path, why }] }.
// Ключи без «звук:» не трогаем (картинки, видео, голосовые – как раньше). Плохой путь, пустое имя, звук интерфейса,
// служебное слово JS – в problems,
// в sounds не попадают; два ключа с одним именем – берётся первый
export function storySounds(map) {
  const sounds = Object.create(null);
  const problems = [];
  if (!map || typeof map !== 'object' || Array.isArray(map)) return { sounds, problems };
  for (const key of Object.keys(map)) {
    if (key.slice(0, SOUND_KEY.length).toLowerCase() !== SOUND_KEY) continue;
    const name = soundName(key.slice(SOUND_KEY.length));
    const path = map[key];
    let why = !name ? 'нет имени звука после «звук:»'
      : isUiSound(name) ? `«${name}» – звук интерфейса (приложение играет его само), свой звук его не заменяет`
        : badName(name) ? `«${name}» – служебное слово программы, так звук назвать нельзя`
          : soundPathError(path);
    if (!why && Object.prototype.hasOwnProperty.call(sounds, name)) why = `звук «${name}» уже есть в assets.json`;
    if (why) problems.push({ key, path: typeof path === 'string' ? path : '', why });
    else sounds[name] = path;
  }
  return { sounds, problems };
}
