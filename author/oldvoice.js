// Голосовые прежних версий приложения: до 23.12.2026 запись с микрофона лежала в mp4 как есть. Теперь всё своё – wav
// (author/wav.js), а старую запись переводим в него, когда делаем копию или открываем свою прежнюю.
// Словам mp4 о длине не верим: достаём кадры AAC, складываем их в простой поток (ADTS) и сначала раскрываем кусочками.
// В одном куске файла может лежать сотня кадров, и минута оказалась бы часом: кусочек, который звучит дольше, чем в нём
// кадров, – отказ. Чистый модуль: без страницы, decode(байты, частота) дают снаружи.
import { boxes, s4, u32, soundSeconds, ADTS } from './soundlen.js';
import { toWav, RATE } from './wav.js';

const SLICE = 64, SLICE_BYTES = 16 * 1024; // кусочек: в 16 КБ и нарочно не спрятать больше 30 МБ звука

// Описание звука: один AAC-LC, один или два голоса → { idx, ch } или null
function aacOf(b, i, e) {
  if (i + 44 > e || u32(b, i + 4) !== 1 || s4(b, i + 12) !== 'mp4a') return null;
  let out = null;
  boxes(b, i + 44 + (b[i + 25] === 1 ? 16 : 0), Math.min(e, i + 8 + u32(b, i + 8)), (t, k, end) => {
    if (t !== 'esds' || out) return;
    k += 4;
    const tag = (want) => { if (k >= end || b[k++] !== want) return false; for (let n = 0; n < 4 && k < end; n++) if (!(b[k++] & 128)) return true; return false; };
    if (!tag(3)) return;
    k += 2;
    const f = b[k++];
    k += (f & 128 ? 2 : 0) + (f & 32 ? 2 : 0);
    if (f & 64 || !tag(4) || b[k] !== 0x40) return;
    k += 13;
    if (!tag(5) || k + 2 > end || b[k] >> 3 !== 2) return;
    const idx = ((b[k] & 7) << 1) | (b[k + 1] >> 7), ch = (b[k + 1] >> 3) & 15;
    if (ADTS[idx] && (ch === 1 || ch === 2)) out = { idx, ch };
  });
  return out;
}

// Кадры записи по порядку → { idx, ch, rate, frames: [Uint8Array] } или null – устроена не так, как пишет телефон
export function voiceFrames(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 16 || s4(b, 4) !== 'ftyp') return null;
  const sizes = [], sound = [];
  let about = null, traks = 0, usual = 0, bad = false;
  const add = (n) => { if (!(n > 0 && n < 8180) || sizes.length > 4000) bad = true; else sizes.push(n); };
  boxes(b, 0, b.length, (t, i, e) => {
    if (t === 'mdat') sound.push([i, e]);
    if (t === 'moov') boxes(b, i, e, (t1, i1, e1) => {
      if (t1 === 'mvex') boxes(b, i1, e1, (t2, i2, e2) => { if (t2 === 'trex' && i2 + 24 <= e2) usual = u32(b, i2 + 16); });
      if (t1 !== 'trak') return;
      traks++;
      boxes(b, i1, e1, (t2, i2, e2) => { if (t2 === 'mdia') boxes(b, i2, e2, (t3, i3, e3) => { if (t3 === 'minf') boxes(b, i3, e3, (t4, i4, e4) => { if (t4 === 'stbl') boxes(b, i4, e4, (t5, i5, e5) => {
        if (t5 === 'stsd') about = aacOf(b, i5, e5);
        if (t5 !== 'stsz' || i5 + 12 > e5) return;
        const one = u32(b, i5 + 4), n = u32(b, i5 + 8);
        for (let k = 0; k < n && !bad; k++) { if (!one && i5 + 16 + k * 4 > e5) bad = true; else add(one || u32(b, i5 + 12 + k * 4)); }
      }); }); }); });
    });
    if (t === 'moof') boxes(b, i, e, (t1, i1, e1) => {
      let same = usual;
      if (t1 === 'traf') boxes(b, i1, e1, (t2, i2, e2) => {
        const f = i2 + 4 <= e2 ? u32(b, i2) & 0xffffff : 0;
        if (t2 === 'tfhd') { const k = i2 + 8 + (f & 1 ? 8 : 0) + (f & 2 ? 4 : 0) + (f & 8 ? 4 : 0); if (f & 16 && k + 4 <= e2) same = u32(b, k); }
        if (t2 !== 'trun' || i2 + 8 > e2) return;
        const n = u32(b, i2 + 4), row = (f & 0x100 ? 4 : 0) + (f & 0x200 ? 4 : 0) + (f & 0x400 ? 4 : 0) + (f & 0x800 ? 4 : 0);
        let k = i2 + 8 + (f & 1 ? 4 : 0) + (f & 4 ? 4 : 0) + (f & 0x100 ? 4 : 0);
        for (let j = 0; j < n && !bad; j++, k += row) { if (!(f & 0x200)) add(same); else if (k + 4 > e2) bad = true; else add(u32(b, k)); }
      });
    });
  });
  if (bad || traks !== 1 || !about || !sizes.length) return null;
  // дорожка одна – кадры лежат подряд; кадр на границе двух кусков не бывает
  const frames = [];
  let m = 0, at = sound.length ? sound[0][0] : 0;
  for (const n of sizes) {
    while (m < sound.length && at >= sound[m][1]) { m++; if (m < sound.length) at = sound[m][0]; }
    if (m >= sound.length || at + n > sound[m][1]) return null;
    frames.push(b.subarray(at, at + n));
    at += n;
  }
  return Object.assign({ rate: ADTS[about.idx], frames }, about);
}

// Кадры → поток ADTS: перед каждым – семь байт о том, что это за звук и какой он длины
export function adts({ idx, ch, frames }, from = 0, to = frames.length) {
  const out = new Uint8Array(frames.slice(from, to).reduce((n, f) => n + f.length + 7, 0));
  let at = 0;
  for (let i = from; i < to; i++) {
    const f = frames[i], n = f.length + 7;
    out.set([0xff, 0xf1, 0x40 | (idx << 2) | (ch >> 2), ((ch & 3) << 6) | (n >> 11), (n >> 3) & 255, ((n & 7) << 5) | 0x1f, 0xfc], at);
    out.set(f, at + 7);
    at += n;
  }
  return out.buffer;
}

// Старая запись → { ok, bytes – наш wav } или { ok: false, code }: 'form' – не разобрали или телефон не раскрыл,
// 'long' – звучит дольше, чем в ней кадров, или дольше max секунд,
// 'room' – по числу кадров видно, что в room байт не поместится: не раскрываем
export async function safeVoice(buf, decode, max, room = Infinity) {
  const v = voiceFrames(buf);
  if (!v) return { ok: false, code: 'form' };
  const sec = (n) => n * 1024 / v.rate, N = v.frames.length;
  if (sec(N) > max) return { ok: false, code: 'long' };
  if (44 + Math.floor(sec(Math.max(0, N - 3)) * RATE) * 2 > room) return { ok: false, code: 'room' };
  try {
    for (let i = 0, j = 0; i < N; i = j) {
      let bytes = 0;
      for (j = i; j < N && j - i < SLICE && (j === i || bytes + v.frames[j].length <= SLICE_BYTES); j++) bytes += v.frames[j].length;
      if ((await decode(adts(v, i, j), 8000)).duration > sec(j - i + 3)) return { ok: false, code: 'long' };
    }
    const all = await decode(adts(v), RATE);
    if (all.duration > sec(N + 3)) return { ok: false, code: 'long' };
    return all.duration > sec(N) * 0.8 - 0.2 ? { ok: true, bytes: toWav(all, RATE, max) } : { ok: false, code: 'form' };
  } catch (e) { return { ok: false, code: 'form' }; }
}

// Старые записи одной истории из своей копии (media, old: true) → наш wav на месте. room – сколько байт ещё можно этой истории
// вместе с фото и остальными звуками: пять мегабайт m4a раскрылись бы в сотни. Не раскрылось или не поместилось – записи нет
// → { media, lost – сколько таких, size – сколько байт вышло всего }
export async function oldVoices(media, decode, max, room) {
  const out = [];
  let size = media.reduce((n, m) => n + (m.old ? 0 : m.bytes.byteLength), 0), lost = 0;
  for (const m of media) {
    if (!m.old) { out.push(m); continue; }
    const v = size < room ? await safeVoice(m.bytes, decode, max, room - size) : null;
    m.bytes = null; // прежние байты больше не нужны
    if (!v || !v.ok || size + v.bytes.byteLength > room) { lost++; continue; }
    size += v.bytes.byteLength;
    out.push(Object.assign(m, { bytes: v.bytes, type: 'audio/wav' }));
  }
  return { media: out, lost, size };
}

// Запись, которая уже лежит у истории в этом телефоне → наш wav или null. Не разобрали по кадрам – раскрываем как есть:
// её этот телефон и так играет
export async function ourVoice(buf, decode, max) {
  const r = await safeVoice(buf, decode, max);
  if (r.ok) return r.bytes;
  if (r.code === 'long') return null;
  try { return soundSeconds(buf) <= max ? toWav(await decode(buf, RATE), RATE, max) : null; } catch (e) { return null; }
}
