// Звук → файл wav. Чистый модуль: без страницы.
export const RATE = 16000; // точек в секунду у всего, что записывают и берут из телефона: минута – 1,9 МБ
// Звук в памяти → файл wav: один голос, 16 бит. max – секунд; тихое делаем громче
export function toWav(buf, rate, max = 60) {
  const n = Math.min(Math.floor(buf.duration * rate), Math.floor(max * rate)), ch = [];
  for (let c = 0; c < buf.numberOfChannels; c++) ch.push(buf.getChannelData(c));
  const out = new Float32Array(n), k = buf.sampleRate / rate;
  let top = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * k), b = Math.max(a + 1, Math.min(ch[0].length, Math.floor((i + 1) * k)));
    let s = 0;
    for (const d of ch) for (let j = a; j < b; j++) s += d[j] || 0;
    out[i] = s / ((b - a) * ch.length);
    top = Math.max(top, Math.abs(out[i]));
  }
  const gain = top > 0.0005 ? Math.min(8, 0.89 / top) : 1, cutAt = buf.duration > max ? n - rate * 0.3 : n; // обрезали – последние 0,3 с затихают
  const file = new ArrayBuffer(44 + n * 2), v = new DataView(file), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const g = gain * (i > cutAt ? Math.max(0, (n - i) / (n - cutAt)) : 1); v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, out[i] * g)) * 32767, true); }
  return file;
}
// Слышно ли хоть что-нибудь: самый громкий кусочек в 50 мс – тише шороха микрофона
export function quiet(buf) {
  const n = Math.max(1, Math.round(buf.sampleRate / 20));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i += n) { let s = 0; const e = Math.min(d.length, i + n); for (let j = i; j < e; j++) s += d[j] * d[j]; if (s / (e - i) > 4e-6) return false; }
  }
  return true;
}
// Полоска без звука: 3 секунды тишины – для тех, у кого нет микрофона
export const silence = (sec = 3) => toWav({ duration: sec, numberOfChannels: 1, sampleRate: RATE, getChannelData: () => new Float32Array(sec * RATE) }, RATE);
