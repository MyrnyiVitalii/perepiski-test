// Сколько секунд в звуковом файле и что в нём внутри – по байтам, не раскрывая. Нужно до раскрытия: файл на 4 МБ может
// оказаться записью на час и съесть всю память телефона. Чистый модуль: без страницы.
export const s4 = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
export const u32 = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const le32 = (b, i) => b[i] + (b[i + 1] << 8) + (b[i + 2] << 16) + ((b[i + 3] << 24) >>> 0);
const le16 = (b, i) => b[i] | (b[i + 1] << 8);

// ---- mp4: коробки ----
export function boxes(b, from, to, fn) {
  for (let i = from, n = 0; i + 8 <= to && n < 20000; n++) {
    let size = u32(b, i), head = 8;
    if (size === 1) { if (i + 16 > to) return; size = u32(b, i + 8) * 4294967296 + u32(b, i + 12); head = 16; }
    if (size === 0) size = to - i;
    if (size < head) return;
    fn(s4(b, i + 4), i + head, Math.min(to, i + size));
    i += size;
  }
}
// { kinds: ['soun', …], sec } – какие дорожки и сколько звучит; не mp4 – null. Своё приложение mp4 больше не пишет:
// это для файлов из телефона и записей прежних версий (author/oldvoice.js)
export function mp4Info(b) {
  if (!b || b.length < 16 || s4(b, 4) !== 'ftyp') return null;
  const out = { kinds: [], sec: 0 };
  let scale = 0, count = 0;
  boxes(b, 0, b.length, (t, i, e) => {
    if (t === 'moov') boxes(b, i, e, (t1, i1, e1) => {
      if (t1 === 'trak') boxes(b, i1, e1, (t2, i2, e2) => {
        if (t2 === 'mdia') boxes(b, i2, e2, (t3, i3, e3) => {
          if (t3 === 'hdlr' && i3 + 12 <= e3) out.kinds.push(s4(b, i3 + 8));
          if (t3 === 'mdhd' && i3 + 24 <= e3) { const v1 = b[i3] === 1; scale = u32(b, i3 + (v1 ? 20 : 12)); const d = v1 ? (i3 + 32 <= e3 ? u32(b, i3 + 28) : 0) : u32(b, i3 + 16); if (scale && d !== 0xffffffff) out.sec = Math.max(out.sec, d / scale); }
          if (t3 === 'minf') boxes(b, i3, e3, (t4, i4, e4) => { if (t4 === 'stbl') boxes(b, i4, e4, (t5, i5, e5) => { if (t5 === 'stsz' && i5 + 12 <= e5) count += u32(b, i5 + 8); }); });
        });
      });
    });
    // запись с микрофона приходит кусками: moof
    if (t === 'moof') boxes(b, i, e, (t1, i1, e1) => { if (t1 === 'traf') boxes(b, i1, e1, (t2, i2, e2) => { if (t2 === 'trun' && i2 + 8 <= e2) count += u32(b, i2 + 4); }); });
  });
  // в куске AAC – не меньше 1024 точек, точек в секунду – не больше 48 тысяч: короче этого запись быть не может
  out.sec = Math.max(out.sec, count * 1024 / Math.min(48000, scale >= 8000 ? scale : 48000));
  return out;
}
export const mp4Sound = (b) => { const m = mp4Info(b); return !!m && m.kinds.length > 0 && m.kinds.every((k) => k === 'soun'); };

// ---- mp3 и голый AAC: по кадрам ----
const RATE = [[11025, 12000, 8000], null, [22050, 24000, 16000], [44100, 48000, 32000]];
export const ADTS = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
const V1 = { 1: [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 2: [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], 3: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] };
const V2 = { 1: [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 2: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
function framesSec(b) {
  let i = 0, sec = 0;
  if (String.fromCharCode(b[0], b[1], b[2]) === 'ID3') i = 10 + ((b[6] & 127) << 21) + ((b[7] & 127) << 14) + ((b[8] & 127) << 7) + (b[9] & 127);
  while (i + 7 < b.length) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) { i++; continue; }
    const ver = (b[i + 1] >> 3) & 3, lay = 4 - ((b[i + 1] >> 1) & 3);
    if (lay === 4) { // AAC
      const r = ADTS[(b[i + 2] >> 2) & 15], len = ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5);
      if (!r || len < 7) { i++; continue; }
      sec += 1024 * ((b[i + 6] & 3) + 1) / r; i += len; continue;
    }
    const rate = RATE[ver] && RATE[ver][(b[i + 2] >> 2) & 3], n = b[i + 2] >> 4, pad = (b[i + 2] >> 1) & 1;
    const kbps = n > 0 && n < 15 ? (ver === 3 ? V1[lay] : V2[lay === 1 ? 1 : 2])[n - 1] : 0;
    if (!rate || !kbps) { i++; continue; }
    const count = lay === 1 ? 384 : lay === 2 || ver === 3 ? 1152 : 576;
    sec += count / rate;
    i += Math.max(4, lay === 1 ? (Math.floor(12000 * kbps / rate) + pad) * 4 : Math.floor(count / 8 * 1000 * kbps / rate) + pad);
  }
  return sec;
}
function wavSec(b) {
  let bytes = 0;
  for (let i = 12; i + 8 <= b.length;) {
    const t = s4(b, i), n = le32(b, i + 4);
    if (t === 'fmt ' && i + 24 <= b.length) bytes = le16(b, i + 10) * le32(b, i + 12) * le16(b, i + 22) / 8;
    if (t === 'data') return bytes ? Math.min(n, b.length - i - 8) / bytes : 0;
    i += 8 + n + (n & 1);
  }
  return 0;
}
function oggSec(b) {
  let rate = 0, last = 0;
  for (let i = 0; i + 27 < b.length;) {
    if (s4(b, i) !== 'OggS') { i++; continue; }
    const n = b[i + 26], body = i + 27 + n;
    let len = 0;
    for (let k = 0; k < n; k++) len += b[i + 27 + k] || 0;
    if (!rate) rate = s4(b, body) === 'Opus' ? 48000 : b[body] === 1 && s4(b, body + 1) === 'vorb' ? le32(b, body + 12) : 0;
    const g = le32(b, i + 6) + le32(b, i + 10) * 4294967296;
    if (g < 1e15) last = Math.max(last, g);
    i = body + len;
  }
  return rate ? last / rate : 0;
}

// Секунд в файле; 0 – не понял, что это за звук
export function soundSeconds(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 16) return 0;
  const m = mp4Info(b);
  if (m) return m.kinds.every((k) => k === 'soun') ? m.sec : 0;
  if (s4(b, 0) === 'RIFF') return s4(b, 8) === 'WAVE' ? wavSec(b) : 0;
  if (s4(b, 0) === 'OggS') return oggSec(b);
  return framesSec(b);
}

// Звук, какой пишет само приложение: wav – один голос, 16 бит (author/wav.js) → сколько секунд, по размеру файла; 0 – не
// такой. Чужому файлу верим только в этом виде: у остальных заголовок может соврать о длине, и минута окажется часом
export function ownSoundSec(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 46 || s4(b, 0) !== 'RIFF') return 0;
  const rate = le32(b, 24), n = b.length - 44;
  const ours = s4(b, 8) === 'WAVE' && s4(b, 12) === 'fmt ' && le32(b, 16) === 16 && le16(b, 20) === 1 && le16(b, 22) === 1 && le16(b, 32) === 2 && le16(b, 34) === 16
    && rate >= 8000 && rate <= 48000 && le32(b, 28) === rate * 2 && s4(b, 36) === 'data' && le32(b, 40) === n && n % 2 === 0 && le32(b, 4) === n + 36;
  return ours ? n / 2 / rate : 0;
}
