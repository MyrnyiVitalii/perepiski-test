// Где стоят файлы и звуки серии (K8, экран «Звуки и картинки»): имя файла или «звук:<имя>» → названия сцен.
// Картинка «<Герой>.jpg» без сцен – это фото героя. И размеры картинки по первым байтам – до раскрытия (в окне).
// Чистый модуль: без страницы и без node:*.

const isObj = (x) => !!x && typeof x === 'object';

// Разобранная серия → Map(имя → [названия сцен по порядку]); звуки – «звук:<имя>» (строки [звук] и «звук:» у кнопок)
export function usesOf(story) {
  const out = new Map();
  const put = (name, scene) => {
    if (typeof name !== 'string' || !name) return;
    if (!out.has(name)) out.set(name, []);
    const l = out.get(name);
    if (!l.includes(scene)) l.push(scene);
  };
  const walk = (x, scene, depth) => {
    if (!isObj(x) || depth > 12) return;
    if (Array.isArray(x)) { for (const y of x) walk(y, scene, depth + 1); return; }
    if (x.t === 'sound' && typeof x.name === 'string') put('звук:' + x.name, scene);
    if (typeof x.file === 'string' && x.file) put(x.file, scene);
    if (Array.isArray(x.sounds)) for (const s of x.sounds) put('звук:' + s, scene);
    for (const k of Object.keys(x)) if (k !== 'line' && isObj(x[k])) walk(x[k], scene, depth + 1);
  };
  for (const k of (story && story.sceneOrder) || []) {
    const sc = story.scenes[k];
    if (sc) walk(sc.items, sc.name, 0);
  }
  return out;
}

// Фото героя: «Аня.jpg» при герое «Аня» → 'Аня' или ''
export function heroOf(story, name) {
  const m = /^(.+)\.(jpe?g|png|webp)$/i.exec(String(name || ''));
  return m && story && story.characters && Object.prototype.hasOwnProperty.call(story.characters, m[1]) ? m[1] : '';
}

// Портрет, а не место: фото героя или картинка чата – в списке фонов их нет
export function isFace(story, name) {
  const c = (story && story.characters) || {};
  return !!name && (!!heroOf(story, name) || (story && story.chatAvatar) === name || Object.keys(c).some((k) => c[k].avatar === name));
}

// Первые байты картинки (Uint8Array) → { fmt: 'jpeg' | 'png' | 'webp' | 'heic' | '', w, h }
export function imageHead(b) {
  const out = { fmt: '', w: 0, h: 0 };
  if (!b || b.length < 16) return out;
  const s = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  const u16 = (i) => (b[i] << 8) | b[i + 1], u32 = (i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const le16 = (i) => b[i] | (b[i + 1] << 8), le24 = (i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (s(4, 4) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif)$/.test(s(8, 4))) return Object.assign(out, { fmt: 'heic' });
  if (b[0] === 0xff && b[1] === 0xd8) {
    out.fmt = 'jpeg';
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) break;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd9 || m === 0xda) break;
      const len = u16(i + 2);
      if (len < 2) break;
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { out.h = u16(i + 5); out.w = u16(i + 7); break; }
      i += 2 + len;
    }
    return out;
  }
  if (b[0] === 0x89 && s(1, 3) === 'PNG') return Object.assign(out, { fmt: 'png', w: u32(16), h: u32(20) });
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP' && b.length >= 30) {
    out.fmt = 'webp';
    const c = s(12, 4);
    if (c === 'VP8X') { out.w = le24(24) + 1; out.h = le24(27) + 1; }
    else if (c === 'VP8L') { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); out.w = (v & 0x3fff) + 1; out.h = ((v >> 14) & 0x3fff) + 1; }
    else if (c === 'VP8 ') { out.w = le16(26) & 0x3fff; out.h = le16(28) & 0x3fff; }
    return out;
  }
  return out;
}

// Размер картинки для чата: ширина не больше 1080, высота не больше 1920 (фото, фон 1080×1920)
export function fitSize(w, h) {
  const k = Math.min(1, 1080 / w, 1920 / h);
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

// что за файл по первым байтам: 'picture' | 'heic' | 'video' | 'audio' | ''
export function kindOfBytes(b) {
  const head = imageHead(b);
  if (head.fmt === 'heic') return 'heic';
  if (head.fmt) return 'picture';
  if (!b || b.length < 12) return '';
  const s = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  if (s(4, 4) === 'ftyp') return /^M4[AB] $/.test(s(8, 4)) ? 'audio' : 'video';
  if ((s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE') || s(0, 4) === 'OggS' || s(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio';
  return '';
}
