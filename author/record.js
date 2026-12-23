// Запись с микрофона. Нажал – пишем, нажал ещё раз – остановили. Звонок, другая программа, конец минуты – останавливаем
// сами и оставляем то, что записалось. Пишем mp4 (его играет любой телефон); где его нет – переводим в wav.
import { decode } from './player.js';
import { ownSoundSec, soundSeconds } from './soundlen.js';
import { toWav, quiet } from './wav.js';

const session = (type) => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) { /* старый iOS */ } };
export const canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
const KINDS = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', ''];
const kind = () => KINDS.find((k) => !k || MediaRecorder.isTypeSupported(k));

// Начать. wav – сразу в wav с такой частотой (свой звук истории). onLevel(громкость 0–1), onStop() – запись встала.
// → { stop(), done: обещание { ok, bytes, type, ext, sec, cut, quiet } | { ok: false, code } }; quiet – ничего не слышно; не началась – { code }: 'none' – нет
// микрофона, 'denied' – не дали, 'away' – приложение свернули, пока телефон спрашивал: микрофон сразу отпущен
export async function record({ max, wav = 0, raw = false, onLevel = null, onStop = null }) {
  if (!canRecord()) return { code: 'none' };
  session('play-and-record'); // пока тип «проигрыватель», айфон микрофон не даёт
  // следим за уходом со страницы ещё до вопроса: ответить на него можно и тогда, когда приложение уже свёрнуто
  let halt = () => {}, gone = false, stream;
  const hid = () => { if (document.hidden) halt(); }, out = () => { gone = true; halt(); }, back = () => { gone = false; };
  document.addEventListener('visibilitychange', hid); window.addEventListener('pagehide', out); window.addEventListener('pageshow', back);
  const unhook = () => { document.removeEventListener('visibilitychange', hid); window.removeEventListener('pagehide', out); window.removeEventListener('pageshow', back); };
  const away = () => document.hidden || gone;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !raw, noiseSuppression: !raw, autoGainControl: true, channelCount: 1 } }); } catch (e) {
    unhook(); session('playback');
    if (away()) return { code: 'away' };
    return { code: e && /NotFound|DevicesNotFound/.test(e.name) ? 'none' : 'denied' };
  }
  const off = () => { stream.getTracks().forEach((t) => t.stop()); session('playback'); };
  if (away()) { unhook(); off(); return { code: 'away' }; }
  let rec;
  try { const k = kind(); rec = new MediaRecorder(stream, Object.assign({ audioBitsPerSecond: 96000 }, k ? { mimeType: k } : {})); } catch (e) { try { rec = new MediaRecorder(stream); } catch (e2) { unhook(); off(); return { code: 'none' }; } }
  const parts = [], t0 = Date.now();
  let over = false, timer = 0, meter = 0, ac = null, end;
  const done = new Promise((r) => { end = r; });
  const stop = () => { if (over) return; over = true; clearTimeout(timer); cancelAnimationFrame(meter); unhook(); if (onStop) onStop(); try { if (rec.state !== 'inactive') rec.stop(); else finish(); } catch (e) { finish(); } setTimeout(finish, 3000); };
  let sealed = false;
  async function finish() {
    if (sealed) return;
    sealed = true;
    const sec = (Date.now() - t0) / 1000;
    off();
    if (ac) ac.close().catch(() => {});
    try {
      const bytes = await new Blob(parts).arrayBuffer(), len = wav ? 0 : ownSoundSec(bytes);
      if (bytes.byteLength < 200 || sec < 0.4) { end({ ok: false, code: 'short' }); return; }
      // такую запись откроет и телефон друга; любую другую переводим в wav
      if (len > 0.3) { let q = false; try { q = quiet(await decode(bytes, 8000)); } catch (e) { /* не проверили – не спрашиваем */ } end({ ok: true, bytes, type: 'audio/mp4', ext: 'm4a', sec: len, quiet: q }); return; }
      const buf = await decode(bytes, wav || 16000);
      end({ ok: true, bytes: toWav(buf, wav || 16000, max), type: 'audio/wav', ext: 'wav', sec: Math.min(max, buf.duration), quiet: quiet(buf) });
    } catch (e) { console.warn(e); end({ ok: false, code: 'fail' }); }
  }
  rec.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
  rec.onstop = () => { over || stop(); finish(); };
  rec.onerror = stop;
  // позвонили или микрофон забрала другая программа
  for (const t of stream.getAudioTracks()) { t.addEventListener('ended', stop); t.addEventListener('mute', () => setTimeout(() => { if (t.muted) stop(); }, 400)); }
  halt = stop;
  try { rec.start(1000); } catch (e) { unhook(); off(); return { code: 'none' }; }
  timer = setTimeout(stop, max * 1000);
  if (onLevel) { // полоски двигаются от голоса: видно, что телефон слышит
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const an = ac.createAnalyser(), d = new Uint8Array(512);
      an.fftSize = 512;
      ac.createMediaStreamSource(stream).connect(an);
      const tick = () => { if (over) return; an.getByteTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x - 128)); onLevel(Math.min(1, m / 60)); meter = requestAnimationFrame(tick); };
      tick();
    } catch (e) { /* без полосок */ }
  }
  return { stop, done };
}
// Звук с телефона → { ok, bytes, type, ext, sec, cut } | { ok: false, code }. Всегда заново в wav: в названии и пометках
// файла бывает место записи, оно в историю не попадёт. Длиннее max секунд – берём начало
export async function readSound(file, max, rate = 22050) {
  if (file.size > 30 * 1024 * 1024) return { ok: false, code: 'big' };
  try {
    const bytes = await file.arrayBuffer(), len = soundSeconds(bytes);
    if (len > 900) return { ok: false, code: 'big' };
    const buf = await decode(bytes, rate);
    if (!(buf.duration > 0.05)) return { ok: false, code: 'other' };
    return { ok: true, bytes: toWav(buf, rate, max), type: 'audio/wav', ext: 'wav', sec: Math.min(max, buf.duration), cut: buf.duration > max + 0.5, quiet: quiet(buf) };
  } catch (e) { return { ok: false, code: 'other' }; }
}
