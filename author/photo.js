// Фото для истории: выбрать на телефоне, уменьшить до 1600 точек и сохранить заново как jpg. Новый файл рисует сам
// телефон, поэтому места, даты съёмки и названия телефона в нём нет. Ничего никуда не отправляется.
import { imageHead, kindOfBytes } from '../editor/shared/mediause.js';
import { PHOTO_SIDE, cutOff } from './media.js';
import { h } from './ui.js';

const MAX_RAW = 60 * 1024 * 1024, MAX_DOTS = 110e6; // больше телефон не раскроет – приложение закроется
const QUALITY = 0.82;

// Окно выбора; accept image/* – айфон сам отдаёт HEIC как jpg
export function pickOne(accept, then) {
  const i = h('input', { type: 'file', accept, hidden: true });
  i.addEventListener('change', () => { const f = i.files && i.files[0]; i.remove(); if (f) then(f); });
  document.body.append(i);
  i.click();
}
const load = (url) => new Promise((ok, no) => { const im = new Image(), t = setTimeout(() => no(new Error('долго')), 20000); im.onload = () => { clearTimeout(t); ok(im); }; im.onerror = () => { clearTimeout(t); no(new Error('не картинка')); }; im.decoding = 'async'; im.src = url; });
export const toJpeg = (c, q = QUALITY) => new Promise((ok, no) => c.toBlob((b) => (b && b.size ? ok(b) : no(new Error('не сохранилась'))), 'image/jpeg', q));

// Картинка (blob) → { bytes, w, h } – заново нарисованный jpg
export async function redraw(blob, side = PHOTO_SIDE) {
  const url = URL.createObjectURL(blob);
  try {
    const im = await load(url), w0 = im.naturalWidth, h0 = im.naturalHeight;
    if (!w0 || !h0) throw new Error('пустая');
    const k = Math.min(1, side / Math.max(w0, h0)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
    const x = c.getContext('2d');
    x.fillStyle = '#17212b'; x.fillRect(0, 0, c.width, c.height); // прозрачное – тёмным, как чат
    x.imageSmoothingQuality = 'high';
    x.drawImage(im, 0, 0, c.width, c.height);
    const out = await toJpeg(c), r = { bytes: await out.arrayBuffer(), w: c.width, h: c.height };
    c.width = c.height = 0; // айфон отдаёт память холста сразу
    return r;
  } finally { URL.revokeObjectURL(url); }
}
// Файл с телефона → { ok, bytes, w, h, moving } или { ok: false, code }: big, heic, video, other, broken
export async function readPhoto(file, side = PHOTO_SIDE) {
  if (file.size > MAX_RAW) return { ok: false, code: 'big' };
  let b;
  try { b = new Uint8Array(await file.arrayBuffer()); } catch (e) { return { ok: false, code: 'broken' }; } // файл в облаке, а сети нет
  const head = imageHead(b), kind = kindOfBytes(b), s = String.fromCharCode(...b.subarray(0, 4));
  if (kind === 'video' || kind === 'audio') return { ok: false, code: kind === 'video' ? 'video' : 'other' };
  if (head.w * head.h > MAX_DOTS) return { ok: false, code: 'big' };
  const gif = s === 'GIF8';
  if (gif) { if ((b[6] | (b[7] << 8)) * (b[8] | (b[9] << 8)) > MAX_DOTS) return { ok: false, code: 'big' }; } else if (!head.fmt) return { ok: false, code: 'other' };
  if (cutOff(b)) return { ok: false, code: 'broken' }; // скачалась не вся: браузер показал бы её с серым низом
  const moving = gif || (head.fmt === 'webp' && String.fromCharCode(...b.subarray(12, 16)) === 'VP8X' && (b[20] & 2) > 0);
  try { return Object.assign({ ok: true, moving }, await redraw(new Blob([b], { type: { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic' }[head.fmt] || 'image/gif' }), side)); } catch (e) { return { ok: false, code: head.fmt === 'heic' ? 'heic' : 'broken' }; }
}
