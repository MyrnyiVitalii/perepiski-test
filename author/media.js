// Фото и звуки своей истории: какие нужны тексту, как назвать новый файл, сколько всего поместится, нет ли в фото места
// съёмки. Чистый модуль: без страницы и базы.
import { usesOf } from '../editor/shared/mediause.js';
import { soundName } from '../js/storysounds.js';
import { safeSound } from './soundlist.js';

export const PHOTO_SIDE = 1600;                    // длинная сторона фото
export const FACE_SIDE = 640;                      // и картинки героя или чата: она всегда маленькая
export const MAX_FILES = 200, MAX_BYTES = 40 * 1024 * 1024; // на одну историю: иначе она не поместится в файл для друга
export const VOICE_SEC = 60, SOUND_SEC = 65;       // голосовое – до минуты; в чужом файле – чуть с запасом

const base = (name) => String(name).replace(/\.[^.]+$/, '');
export const isSound = (m) => /^audio\//.test(m.type);
// Имена файлов, которые стоят в тексте истории (и картинки героев и чата из шапки), и имена её звуков
export function namesIn(story) {
  const files = new Set(), sounds = new Set();
  for (const k of usesOf(story).keys()) { if (k.startsWith('звук:')) sounds.add(soundName(k.slice(5))); else files.add(k); }
  const c = story.characters || {};
  for (const f of [story.chatAvatar, ...Object.keys(c).map((n) => c[n].avatar)]) if (typeof f === 'string' && f) files.add(f);
  return { files, sounds };
}
// Из всего, что лежит у истории, – только то, что в ней сейчас стоит. Остальное (убранные фото) в файл не попадает
export function usedMedia(story, list) {
  const n = namesIn(story);
  return list.filter((m) => n.files.has(m.name) || (isSound(m) && n.sounds.has(soundName(base(m.name)))));
}
// Свои звуки истории: имя в тексте → файл. Имя из общего списка занято списком
export const ownSounds = (list) => list.filter((m) => isSound(m) && /^мой /i.test(m.name) && !safeSound(base(m.name)));

// Новое имя: «фото-3.jpg», «мой звук 2.wav»; taken – все занятые имена
export function freshName(kind, ext, taken) {
  const has = new Set([...taken].map((x) => soundName(base(x))));
  for (let i = 1; ; i++) { const n = kind + (kind.includes(' ') ? ' ' : '-') + i; if (!has.has(soundName(n))) return n + '.' + ext; }
}
// Поместится ли ещё size байт: '' или код
export const fits = (list, size) => (list.length >= MAX_FILES || list.reduce((a, m) => a + (m.size || 0), 0) + size > MAX_BYTES ? 'full' : '');

// Картинка скачалась не вся: телефон покажет её с серым низом. У целой в конце стоит пометка конца
export function cutOff(b) {
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 4 < b.length && b[i] === 0xff && b[i + 1] !== 0xda) i += b[i + 1] === 0xff ? 1 : 2 + ((b[i + 2] << 8) | b[i + 3]);
    if (i + 4 >= b.length) return true;
    for (let k = b.length - 2; k > i; k--) if (b[k] === 0xff && b[k + 1] === 0xd9) return false;
    return true;
  }
  if (b[0] === 0x89 && b[1] === 0x50) {
    for (let i = 8; i + 12 <= b.length;) { if (b[i + 4] === 0x49 && b[i + 5] === 0x45 && b[i + 6] === 0x4e && b[i + 7] === 0x44) return false; i += 12 + ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]; }
    return true;
  }
  return false;
}

// Есть ли в картинке то, чего не видно: место и время съёмки, телефон, правки. По кускам файла
export function hasHidden(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), s = (i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 4 < b.length && b[i] === 0xff) {
      const m = b[i + 1];
      if (m === 0xda) break;
      if (m === 0xff) { i++; continue; }
      if (m === 0xfe || (m >= 0xe1 && m <= 0xef && m !== 0xee && !(m === 0xe2 && s(i + 4) === 'ICC_'))) return true; // APP2 ICC_ – цвет, APP14 – Adobe
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    // за концом картинки телефоны прячут видео «живого фото» и вторую картинку
    for (let k = b.length - 2; k > Math.max(i, b.length - 70000); k--) if (b[k] === 0xff && b[k + 1] === 0xd9) return b.length - k > 66;
    return true;
  }
  if (s(0) === '\u0089PNG') {
    for (let i = 8; i + 8 <= b.length;) { const n = ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3], t = s(i + 4); if (/^(eXIf|tEXt|zTXt|iTXt|tIME|acTL)$/.test(t)) return true; if (t === 'IEND') return i + 12 < b.length; i += 12 + n; }
    return true;
  }
  if (s(0) === 'RIFF') {
    for (let i = 12; i + 8 <= b.length;) { const n = b[i + 4] + (b[i + 5] << 8) + (b[i + 6] << 16) + ((b[i + 7] << 24) >>> 0), t = s(i); if (/^(EXIF|XMP |ANIM|ANMF)$/.test(t)) return true; i += 8 + n + (n & 1); }
    return false;
  }
  return true;
}
