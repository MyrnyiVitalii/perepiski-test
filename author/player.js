// Послушать один звук: из списка, свою запись, голосовое. Новый звук останавливает прежний. Кнопки ▶ сами узнают, что
// играет: у каждой data-play с именем звука. Играем тем же способом, что и чтение (js/sounds.js), – на айфоне он уже
// разбужен нажатием.
import { unlockAudio, voiceBuffer, playVoice, play, useStorySounds } from '../js/sounds.js';
import { h, ic } from './ui.js';
import { T } from './texts.js';

const OAC = () => window.OfflineAudioContext || window.webkitOfflineAudioContext;
// Байты звукового файла → звук в памяти; rate – сколько точек в секунду
export async function decode(bytes, rate = 44100) {
  const run = (r) => new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('долго')), 20000), end = (f) => (x) => { clearTimeout(t); f(x); };
    try { const c = new (OAC())(1, 1, r), p = c.decodeAudioData(bytes.slice(0), end(ok), end(no)); if (p && p.catch) p.catch(end(no)); } catch (e) { end(no)(e); }
  });
  try { return await run(rate); } catch (e) { if (rate === 44100) throw e; return run(44100); }
}

let now = null, turn = 0; // now – { key, ctl, timer }
export const playing = () => (now ? now.key : '');
function paint() {
  document.querySelectorAll('[data-play]').forEach((b) => {
    const on = b.dataset.play === playing();
    if ((b.dataset.on === '1') === on) return;
    b.dataset.on = on ? '1' : '';
    b.replaceChildren(ic(on ? 'stop' : 'play', +b.dataset.size || 20));
  });
}
export function stopSound() { turn++; if (!now) return; clearTimeout(now.timer); if (now.ctl) now.ctl.stop(); now = null; paint(); }
// url – адрес файла или «synth:имя» (звук делает приложение; sec – сколько он звучит). → false – не сыграть
export async function playSound(key, url, sec = 0) {
  unlockAudio();
  if (playing() === key) { stopSound(); return true; }
  stopSound();
  const me = ++turn, mine = () => turn === me;
  now = { key };
  paint();
  try {
    if (/^synth:/.test(url)) { useStorySounds({ проба: url }); await play('проба'); if (mine()) now.timer = setTimeout(() => { if (mine()) stopSound(); }, sec * 1000); return true; }
    // своё раскрываем каждый раз заново: минута голоса в памяти – 11 МБ, держать все нельзя
    const buf = /^blob:/.test(url) ? await decode(await (await fetch(url)).arrayBuffer()) : await voiceBuffer(url);
    if (!mine()) return true;
    if (!buf) throw new Error('нет звука');
    const ctl = await playVoice(buf, 0, () => { if (mine()) stopSound(); });
    if (!mine()) { if (ctl) ctl.stop(); return true; }
    now.ctl = ctl;
    return true;
  } catch (e) { console.warn(e); if (mine()) stopSound(); return false; }
}
// Круглая кнопка ▶ для звука key
export function playBtn(key, label, onclick, { cls = 'o-play', size = 20 } = {}) {
  const on = playing() === key;
  return h('button', { type: 'button', class: cls, 'aria-label': `${T.listen}: ${label}`, 'data-play': key, 'data-on': on ? '1' : '', 'data-size': String(size), onclick }, ic(on ? 'stop' : 'play', size));
}
