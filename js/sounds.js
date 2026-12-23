// Звуки и вибрация.
// Основные звуки – файлы в sounds\ (FILE_SOUNDS ниже). Встроенные синтезированные звуки (SYNTH)
// остались запасными: играют, если файла нет или он не загрузился.
// Свои звуки (mp3, ogg, wav, m4a) можно загрузить в настройках, тогда [звук имя] играет их.
import { settings } from './settings.js';
import { db } from './storage.js';
import { isUiSound, SOUND_LIMITS, SOUND_MAX_BYTES } from './storysounds.js';

let ac = null, master = null, noiseBuf = null;
// Страница редактора лежит в папке editor/ – общие звуки на уровень выше; у остальных страниц адрес как был
const UP = typeof document !== 'undefined' && /\/editor\/[^/?#]*([?#]|$)/.test(document.baseURI || '') ? '../' : '';
// Поле объекта по имени звука – только своё: [звук constructor], «Звуки: __proto__» – как неизвестный звук (тишина)
const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const customBuffers = new Map();

function ctx() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.connect(ac.destination);
  }
  // 'suspended' – ещё не разбудили; 'interrupted' – iPhone прервал звук (звонок, свернули приложение)
  if (ac.state !== 'running' && ac.state !== 'closed') ac.resume().catch(() => {});
  master.gain.value = (settings.volume ?? 80) / 100;
  return ac;
}

// iPhone: без этого звуки сайта молчат, когда сбоку включён беззвучный режим (iOS 17+)
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* старый iOS */ }

// iPhone с беззвучным режимом (переключатель сбоку) глушит звуки сайта. navigator.audioSession помогает не везде
// (на экране «Домой» и на старых iOS – нет). Надёжный способ: в момент нажатия запустить по кругу тихий <audio> –
// iPhone переводит сайт в режим «проигрыватель», и звуки приложения слышно и в беззвучном режиме (08.12.2026, «звука нет»).
let silentEl = null;
function silentUrl() {
  const n = 4000, b = new ArrayBuffer(44 + n), v = new DataView(b);
  const w = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128); // 8 бит: 128 = тишина
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
const isIOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
function startSilent() {
  if (!isIOS || document.hidden) return;
  try {
    if (!silentEl) {
      silentEl = document.createElement('audio');
      silentEl.setAttribute('x-webkit-airplay', 'deny');
      silentEl.preload = 'auto';
      silentEl.loop = true;
      silentEl.src = silentUrl();
    }
    if (silentEl.paused) silentEl.play().catch(() => {});
  } catch (e) { /* ничего */ }
}

// Разбудить звук после первого нажатия (так требует браузер)
let preloaded = false;
export function unlockAudio() {
  startSilent();
  const a = ctx();
  if (!a) return;
  // iPhone после звонка или сворачивания иногда оставляет звук «прерванным» навсегда – тогда создаём звук заново
  if (a.state === 'interrupted' || a.state === 'closed') {
    try { a.close(); } catch (e) { /* уже закрыт */ }
    ac = null; master = null; noiseBuf = null;
    fileBuffers.clear(); voiceBuffers.clear(); customBuffers.clear(); fewVoices.clear();
    preloaded = false;
    return unlockAudio();
  }
  // iPhone будит звук только если в момент нажатия что-то проиграть – проигрываем пустой кусочек
  if (a.state !== 'running') {
    try { const b = a.createBuffer(1, 1, 22050); const s = a.createBufferSource(); s.buffer = b; s.connect(a.destination); s.start(0); } catch (e) { /* ничего */ }
  }
  if (!preloaded) { preloaded = true; preloadSounds(); }
}
// Будим звук на любом нажатии по экрану (на iPhone pointerdown не всегда считается нажатием – ловим и touchend, и click)
if (typeof document !== 'undefined') {
  for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) {
    document.addEventListener(ev, () => { if (!ac || ac.state !== 'running' || (isIOS && (!silentEl || silentEl.paused))) unlockAudio(); }, { capture: true, passive: true });
  }
  // вернулись в приложение – звук снова включаем; свернули – тихий проигрыватель ставим на паузу (не висит на экране блокировки)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (silentEl) silentEl.pause(); return; }
    if (ac && ac.state !== 'running') ac.resume().catch(() => {});
  });
}

function noise() {
  if (noiseBuf) return noiseBuf;
  const len = ac.sampleRate * 2;
  noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

// --- Маленькие строительные кирпичики ---
function env(t0, attack, peak, decay, dest) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  g.connect(dest || master);
  return g;
}
function tone(type, f0, f1, t0, attack, peak, decay, dest) {
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + attack + decay);
  o.connect(env(t0, attack, peak, decay, dest));
  o.start(t0);
  o.stop(t0 + attack + decay + 0.05);
  return o;
}
function burst(t0, dur, peak, filterType, freq, q = 1, f1, dest) {
  const s = ac.createBufferSource();
  s.buffer = noise();
  const f = ac.createBiquadFilter();
  f.type = filterType;
  f.frequency.setValueAtTime(freq, t0);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  f.Q.value = q;
  s.connect(f);
  f.connect(env(t0, Math.min(0.01, dur / 4), peak, dur, dest));
  s.start(t0, Math.random());
  s.stop(t0 + dur + 0.05);
}

// --- Встроенные звуки ---
const SYNTH = {
  // входящее сообщение: мягкий «дзинь» в два тона
  'уведомление'(t) {
    tone('sine', 880, 880, t, 0.005, 0.25, 0.18);
    tone('sine', 1320, 1320, t + 0.09, 0.005, 0.22, 0.3);
  },
  // отправка: короткий «вжух»
  'отправка'(t) { burst(t, 0.2, 0.35, 'bandpass', 500, 1.2, 3500); },
  // одно нажатие клавиши
  'клавиша'(t) { burst(t, 0.03, 0.18, 'highpass', 2500 + Math.random() * 1500, 0.7); },
  // набор на клавиатуре
  'клавиатура'(t) { for (let i = 0; i < 8; i++) SYNTH['клавиша'](t + i * 0.09 + Math.random() * 0.04); },
  // реакция на сообщение
  'реакция'(t) { tone('sine', 600, 1100, t, 0.005, 0.25, 0.12); },
  // телефон вибрирует на столе
  'вибрация'(t) {
    for (let i = 0; i < 2; i++) {
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; lp.connect(master);
      tone('square', 150, 150, t + i * 0.55, 0.02, 0.18, 0.4, lp);
    }
  },
  // сердцебиение: тук-тук ×3
  'сердце'(t) {
    for (let i = 0; i < 3; i++) {
      const b = t + i * 0.95;
      tone('sine', 70, 40, b, 0.01, 0.9, 0.18);
      tone('sine', 62, 38, b + 0.22, 0.01, 0.65, 0.2);
    }
  },
  // стук в дверь ×3
  'стук'(t) {
    for (let i = 0; i < 3; i++) {
      const k = t + i * 0.28;
      burst(k, 0.08, 0.9, 'bandpass', 320, 3);
      tone('sine', 190, 120, k, 0.003, 0.6, 0.1);
    }
  },
  // скрип двери
  'скрип'(t) {
    const o = ac.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t);
    for (let i = 1; i <= 12; i++) o.frequency.linearRampToValueAtTime(60 + Math.random() * 60, t + i * 0.12);
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 9;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.9, t + 0.15);
    for (let i = 1; i <= 12; i++) g.gain.linearRampToValueAtTime(0.3 + Math.random() * 0.7, t + 0.15 + i * 0.1);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.5);
    o.connect(bp); bp.connect(g); g.connect(master);
    o.start(t); o.stop(t + 1.6);
  },
  // шаги ×4
  'шаги'(t) {
    for (let i = 0; i < 4; i++) {
      const s = t + i * 0.55;
      burst(s, 0.12, 0.7, 'lowpass', 500);
      tone('sine', 80, 50, s, 0.005, 0.5, 0.12);
    }
  },
  // помехи, «сломанная» связь
  'помехи'(t) {
    for (let i = 0; i < 9; i++) {
      const s = t + i * 0.09 + Math.random() * 0.03;
      burst(s, 0.04 + Math.random() * 0.08, 0.35 + Math.random() * 0.4, 'bandpass', 800 + Math.random() * 4000, 0.6);
    }
    tone('square', 60, 60, t, 0.01, 0.06, 0.8);
  },
  // жуткий низкий гул
  'гул'(t) {
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; lp.connect(master);
    const g = ac.createGain(); g.connect(lp);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 1.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    for (const f of [55, 55.8, 82.4]) {
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      o.connect(g); o.start(t); o.stop(t + 3.3);
    }
  },
  // резкий удар (скример)
  'удар'(t) {
    tone('sine', 90, 30, t, 0.005, 1, 0.6);
    burst(t, 0.25, 0.8, 'lowpass', 2000);
    for (const f of [1190, 1265, 1410, 1680]) tone('sawtooth', f, f * 0.97, t + 0.01, 0.01, 0.07, 1.4);
  },
  // «конец серии»: низкий тревожный аккорд
  'финал'(t) {
    for (const f of [65.4, 77.8, 98]) tone('triangle', f, f, t, 0.3, 0.3, 2.6);
  },
};

// Звуки-файлы (выбор Виталика 24.11.2026, все с Pixabay, лицензия без указания автора – см. Звуки_на_выбор\ОТКУДА_ЗВУКИ.txt).
// Варианты одного звука пишутся через дефис: [звук шаги-улица]. Если такого варианта нет – играет основной звук («шаги»).
// Если файла нет совсем – играет встроенный синтезированный звук из SYNTH.
const FILE_SOUNDS = {
  'уведомление': 'sounds/notify.mp3',   // пришло сообщение (чат открыт)
  'отправка': 'sounds/send.mp3',        // Ира отправила
  'пуш': 'sounds/push.mp3',             // уведомление, как на телефоне
  'клавиатура': 'sounds/typing.mp3',
  'реакция': 'sounds/reaction.mp3',
  'вибрация': 'sounds/vibration.mp3',
  'домофон': 'sounds/domofon.mp3',
  'сердце': 'sounds/heart.mp3',
  'стук': 'sounds/knock.mp3',
  'скрип': 'sounds/creak.mp3',
  'шаги': 'sounds/steps.mp3',
  'помехи': 'sounds/static.mp3',
  'гул': 'sounds/drone.mp3',
  'удар': 'sounds/hit.mp3',
  'финал': 'sounds/final.mp3',
  'колокол': 'sounds/bell.mp3',
  // варианты под сцену и новые звуки (выбор Виталика 24.11.2026, раунд 2)
  'шаги-тихо': 'sounds/steps-quiet.mp3',
  'шаги-улица': 'sounds/steps-street.mp3',
  'шаги-медленно': 'sounds/steps-slow.mp3',
  'сердце-быстро': 'sounds/heart-fast.mp3',
  'сердце-медленно': 'sounds/heart-slow.mp3',
  'стук-окно': 'sounds/knock-window.mp3',
  'стук-медленно': 'sounds/knock-slow.mp3',
  'скрип-пол': 'sounds/creak-floor.mp3',
  'скрип-окно': 'sounds/creak-window.mp3',
  'скрип-ветки': 'sounds/creak-branches.mp3',
  'удар-авария': 'sounds/crash.mp3',
  'гудок': 'sounds/horn.mp3',
  'камера': 'sounds/camera.mp3',
  'смех': 'sounds/laugh.mp3',
  'шёпот': 'sounds/whisper.mp3',
  'автобус': 'sounds/bus.mp3',
  'ветер': 'sounds/wind.mp3',
  'выключатель': 'sounds/switch.mp3',
  'скрежет': 'sounds/scrape.mp3',
  'стук-два': 'sounds/knock-two.mp3',
  'стук-два-медленно': 'sounds/knock-two-slow.mp3',
  'посуда': 'sounds/dishes.mp3',
  // серия 5 (выбор Виталика 06.12.2026), Freesound CC0
  'цепь': 'sounds/chain.mp3',
  'шаги-лестница': 'sounds/steps-stairs.mp3',
  'ключ': 'sounds/key.mp3',
  'спичка': 'sounds/match.mp3',
  'бензин': 'sounds/pour.mp3',
  // серия 6 «Светлого» (выбор Виталика 18.12.2026), Freesound CC0
  'огонь': 'sounds/fire.mp3',
  'стук-толпа': 'sounds/knock-crowd.mp3',
  'толпа': 'sounds/crowd-run.mp3',
  'радость': 'sounds/cheer.mp3',
  'сирена': 'sounds/siren.mp3',
  'птицы': 'sounds/birds.mp3',
};
// Громкие «телефонные» версии низких звуков (сердце, стук, шаги, гул): динамик телефона почти не играет
// частоты ниже 400 Гц, и оригиналы на телефоне не слышно. В sounds-phone\ к ним добавлены верхние призвуки.
// Оригиналы в sounds\ не трогаем – их берёт монтаж (проверка 04.12.2026).
const PHONE_VERSIONS = new Set(['heart', 'heart-fast', 'heart-slow', 'knock', 'knock-slow', 'knock-two', 'knock-two-slow',
  'knock-window', 'steps', 'steps-quiet', 'steps-slow', 'drone', 'bus', 'vibration', 'whisper']);
// ---- Свой набор звуков у сериала (заголовок истории «Звуки: плата», решено 08.12.2026) ----
// Звуки из набора заменяют общие с тем же именем только в этой истории; чего в наборе нет – берётся общий.
// Варианты «сердце-быстро», «стук-два» в наборе берут его основной звук («сердце», «стук»).
// Звуки интерфейса (уведомление, отправка, вибрация, клавиатура, реакция, камера) – всегда общие.
const SOUND_SETS = {
  'плата': { dir: 'sounds-plata/', // «Плата в новогоднюю ночь», выбор Виталика 08.12.2026
    phone: new Set(['snow-steps', 'knock-glass', 'frozen-door', 'heart', 'hit', 'cold-drone']), // есть громкие версии в phone/
    map: { 'лёд': 'ice', 'иней': 'ice', 'шаги': 'snow-steps', 'метель': 'blizzard', 'ветер': 'blizzard', 'часы': 'clock',
      'бубенцы': 'sleigh-bells', 'шкатулка': 'music-box', 'рычание': 'dog-growl', 'собака': 'dog-growl',
      'стук': 'knock-glass', 'стук-окно': 'knock-glass', 'дверь': 'frozen-door', 'смех': 'kids-laugh', 'дети': 'kids-laugh',
      'сердце': 'heart', 'удар': 'hit', 'гул': 'cold-drone', 'помехи': 'static', 'финал': 'final',
      'бумага': 'burning-paper', 'огонь': 'burning-paper', 'салют': 'fireworks', 'звонок': 'doorbell', 'шёпот': 'whisper', 'шепот': 'whisper' } },
};
let soundSet = null;
export function useSoundSet(id) {
  soundSet = own(SOUND_SETS, String(id || '').trim().toLowerCase()) || null;
  if (soundSet && ac) Object.keys(soundSet.map).forEach((n) => fileBuffer(n)); // заранее, чтобы первый звук не опаздывал
}
export const SOUND_SET_NAMES = Object.keys(SOUND_SETS);
// ---- Свои звуки истории (ключи «звук:<имя>» в assets.json серии, «движок 2») ----
// chat.js даёт готовые адреса { имя: адрес } (app.js → storysounds.js проверил путь); про истории sounds.js не знает.
// Ищутся первыми – раньше набора и общих; звуки интерфейса (UI_SOUNDS) они не заменяют; null – своих звуков нет
let ownSounds = null;
let fewOwn = false; // своя история или история друга: в памяти – только последние звуки (их могут прислать сотню)
const FEW_SOUNDS = 6;
const ownLoaded = new Set(); // адреса своих звуков в fileBuffers (и провалы) – до выхода из чата
export function useStorySounds(urls, few = false) {
  ownSounds = null;
  fewOwn = few;
  for (const u of ownLoaded) fileBuffers.delete(u);
  ownLoaded.clear();
  if (urls && typeof urls === 'object') {
    const m = Object.create(null);
    for (const k of Object.keys(urls)) if (typeof urls[k] === 'string' && urls[k] && !isUiSound(k)) m[k] = urls[k];
    if (Object.keys(m).length) ownSounds = m;
  }
  if (ownSounds && ac) earlySounds(); // заранее, чтобы первый звук не опаздывал
}
const earlySounds = () => { const n = Object.keys(ownSounds); (fewOwn ? n.slice(0, FEW_SOUNDS) : n).forEach((x) => fileBuffer(x)); };
// Адрес своего звука истории по имени или undefined (звуки интерфейса – никогда)
const ownUrl = (name) => (ownSounds && !isUiSound(name) ? ownSounds[name.normalize('NFC')] : undefined);
// «synth:удар» вместо адреса – звук, который приложение делает само (свои истории читателя, author/soundlist.js)
const synthOf = (url) => (/^synth:/.test(url || '') ? own(SYNTH, url.slice(6)) : undefined);
// [основной адрес, запасной адрес] звука или null
function soundUrls(name) {
  const mine = ownUrl(name);
  if (mine) return synthOf(mine) ? null : [mine, mine];
  if (soundSet) {
    const file = own(soundSet.map, name) || own(soundSet.map, name.split('-')[0]);
    if (file) {
      const main = soundSet.dir + file + '.mp3';
      return [soundSet.phone.has(file) ? soundSet.dir + 'phone/' + file + '.mp3' : main, main];
    }
  }
  const url = own(FILE_SOUNDS, name);
  if (!url) return null;
  const base = url.replace(/^sounds\//, '').replace(/\.mp3$/, '');
  return [PHONE_VERSIONS.has(base) ? 'sounds-phone/' + base + '.mp3' : url, url];
}
const fileBuffers = new Map(); // по адресу файла: у разных наборов одно имя – разные файлы
async function fileBuffer(name) {
  const urls = soundUrls(name);
  if (!urls) return null;
  const [url, fallback] = urls;
  if (fileBuffers.has(url)) return fileBuffers.get(url);
  if (ownUrl(name) === url) {
    // свой звук истории: свои пределы, провал запоминается (общие звуки – как раньше, ниже)
    const own = ownBuffer(url);
    fileBuffers.set(url, own);
    ownLoaded.add(url);
    if (fewOwn) while (ownLoaded.size > FEW_SOUNDS) { const u = ownLoaded.values().next().value; ownLoaded.delete(u); fileBuffers.delete(u); }
    return own;
  }
  const load = (u) => fetch(UP + u).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then((b) => new Promise((res, rej) => ac.decodeAudioData(b, res, rej)));
  // не загрузился телефонный вариант – берём оригинал; не загрузился и он – не запоминаем провал, попробуем в следующий раз
  const p = load(url).catch(() => (url !== fallback ? load(fallback) : Promise.reject()))
    .catch(() => { fileBuffers.delete(url); return null; });
  fileBuffers.set(url, p);
  return p;
}

// Свой звук истории (файл из assets.json): больше SOUND_LIMITS.maxMB – не раскладываем (по Content-Length, без него –
// по полученным данным, чтение обрывается на пределе), раскладка – не дольше 10 с, длиннее maxSec – не играем.
// Ответ – звук или null; null остаётся в fileBuffers до выхода из чата (битый файл не качается на каждый [звук])
async function ownBuffer(url) {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const len = parseInt(r.headers.get('Content-Length') || '', 10);
    if (len > SOUND_MAX_BYTES) return null;
    const bytes = await readLimited(r, SOUND_MAX_BYTES);
    if (!bytes) return null;
    const decode = new Promise((res, rej) => { const pr = ac.decodeAudioData(bytes, res, rej); if (pr && pr.catch) pr.catch(rej); });
    let timer = 0;
    const buf = await Promise.race([decode, new Promise((res) => { timer = setTimeout(() => res(null), 10000); })]);
    clearTimeout(timer);
    return buf && buf.duration <= SOUND_LIMITS.maxSec ? buf : null;
  } catch (e) { return null; }
}
// Тело ответа не больше max байт (больше – null, чтение обрывается); без потока – целиком и сверка размера
async function readLimited(r, max) {
  if (!r.body || !r.body.getReader) { const b = await r.arrayBuffer(); return b.byteLength > max ? null : b; }
  const reader = r.body.getReader();
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { reader.cancel().catch(() => {}); } catch (e) { /* уже закрыт */ } return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return out.buffer;
}

// Вибрация к звукам (на «страшных» звуках – обязательно)
// Импульсы не короче ~100 мс: на многих телефонах (Xiaomi и др.) мотор не успевает раскрутиться за 40–70 мс
const VIBRO = {
  'вибрация': [400, 150, 400],
  'сердце': [120, 140, 150, 600, 120, 140, 150, 600, 120, 140, 150],
  'сердце-быстро': [110, 110, 140, 300, 110, 110, 140, 300, 110, 110, 140, 300, 110, 110, 140],
  'стук': [110, 200, 110, 200, 110],
  'стук-два': [120, 180, 120],
  'стук-два-медленно': [160, 700, 160],
  'стук-медленно': [160, 600, 160, 600, 160],
  'шаги': [90, 460, 90, 460, 90, 460, 90],
  'помехи': [60, 40, 80, 30, 120, 40, 60],
  'гул': [800],
  'удар': [500],
  'финал': [200, 100, 600],
  'скрежет': [300, 80, 400, 80, 300],
  'скрип': [250, 100, 350],
  'колокол': [600, 300, 600],
  'шёпот': [80, 120, 80, 120, 80],
  'выключатель': [120],
  'лёд': [70, 60, 90, 60, 140],
  'рычание': [300, 100, 400],
  'дверь': [200, 80, 250, 80, 200],
  'часы': [160, 600, 160],
  'звонок': [250, 120, 250],
  'стук-толпа': [110, 90, 110, 90, 140, 90, 110, 90, 140],
  'толпа': [90, 300, 90, 300, 90, 300, 90],
};
const FX_VIBRO = { 'тряска': [250, 60, 250, 60, 300], 'помехи': [30, 40, 60, 30, 90], 'сбой': [40, 30, 80, 30, 120], 'вспышка': [350] };

export function vibrate(pattern) {
  if (!settings.vibration || !pattern) return;
  if (navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch (e) { /* нет вибрации */ }
    return;
  }
  iosHaptics(pattern);
}

// iPhone: отдача только в момент нажатия – поэтому сразу по тапу, ещё до «печатает…», берём рисунок
// вибрации следующего шага (звук, [вибрация], эффект) и отбиваем его тиками (Виталик, iPhone 11 Pro, 04.12.2026)
export function hapticNow(step) {
  if (navigator.vibrate || !settings.vibration || !step) return;
  let pattern = null;
  for (const n of step.sounds || []) { const k = (n || '').trim().toLowerCase(); pattern = pattern || own(VIBRO, k) || own(VIBRO, k.split('-')[0]); }
  for (const v of step.vibro || []) pattern = pattern || v;
  for (const e of step.effects || []) { const key = Object.keys(FX_VIBRO).find((k) => e.startsWith(k.slice(0, 4))); pattern = pattern || (key && FX_VIBRO[key]); }
  if (pattern) iosHaptics(pattern);
}

// Кнопка «Проверить вибрацию» в настройках: вибрирует прямо по нажатию и говорит, умеет ли телефон
export function vibrationTest() {
  if (navigator.vibrate) {
    let ok = false;
    try { ok = navigator.vibrate([400, 150, 400]); } catch (e) { ok = false; }
    return ok === false ? 'blocked' : 'android';
  }
  iosHaptics([100, 150, 100, 150, 100]);
  return 'ios';
}

// iPhone не умеет navigator.vibrate. В Safari iOS 18+ короткий «тик» отдачи даёт нажатие на переключатель
// <input type="checkbox" switch> – им повторяем рисунок вибрации: один тик на каждый импульс (не больше 6)
let hapticLabel = null;
function iosHaptics(pattern) {
  if (!/iP(hone|ad|od)/.test(navigator.userAgent || '') && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return;
  try {
    if (!hapticLabel) {
      hapticLabel = document.createElement('label');
      hapticLabel.setAttribute('aria-hidden', 'true');
      hapticLabel.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      hapticLabel.append(input);
      document.body.append(hapticLabel);
    }
    const p = Array.isArray(pattern) ? pattern : [pattern];
    let at = 0, ticks = 0;
    for (let i = 0; i < p.length && ticks < 6; i += 2) {
      // первый тик – сразу, пока длится нажатие (iPhone даёт отдачу только в момент нажатия)
      if (at === 0) hapticLabel.click(); else setTimeout(() => hapticLabel && hapticLabel.click(), at);
      // длинный импульс – два тика подряд, чтобы «гудело» дольше
      if (p[i] >= 300 && ticks < 5) { setTimeout(() => hapticLabel && hapticLabel.click(), at + 90); ticks++; }
      ticks++;
      at += (p[i] || 0) + (p[i + 1] || 0);
    }
  } catch (e) { /* нет отдачи */ }
}

export function vibrateForEffect(name) {
  const key = Object.keys(FX_VIBRO).find((k) => name.startsWith(k.slice(0, 4)));
  if (key) vibrate(FX_VIBRO[key]);
}

// Сыграть звук по имени: свой загруженный или встроенный
export async function play(name, { auto = false } = {}) {
  name = (name || '').trim().toLowerCase();
  if (!name) return;
  // вариант «шаги-улица»: если такого звука нет, берём основной «шаги»
  const base = name.split('-')[0];
  // вибрация – отдельный переключатель: она работает и тогда, когда звук выключен (исправлено 06.12.2026)
  if (!auto) vibrate(own(VIBRO, name) || own(VIBRO, base));
  if (!settings.sound) return;
  if (auto && !settings.msgSounds) return;
  const a = ctx();
  if (!a) return;
  const made = synthOf(ownUrl(name));
  if (made) { if (a.state !== 'running') await wake(a); made(a.currentTime + 0.02); return; }
  let buf = (await customBuffer(name)) || (await fileBuffer(name));
  if (!buf && base !== name && !own(SYNTH, name)) { buf = (await customBuffer(base)) || (await fileBuffer(base)); name = base; }
  // iPhone мог усыпить звук (звонок, свернули приложение, играло видео) – ждём, пока проснётся, иначе звук пропадёт
  if (a.state !== 'running') await wake(a);
  if (buf) {
    const s = a.createBufferSource();
    s.buffer = buf;
    s.connect(master);
    s.start();
    return;
  }
  const fn = own(SYNTH, name);
  if (fn) fn(a.currentTime + 0.02);
}

function wake(a) {
  return Promise.race([a.resume().catch(() => {}), new Promise((r) => setTimeout(r, 400))]);
}

// ---- Голосовые сообщения ----
// Играют тем же способом, что и все звуки приложения (Web Audio), а не отдельным проигрывателем <audio>:
// на iPhone этот способ уже разбужен нажатием, громкость из настроек на нём работает (у <audio> на iPhone
// громкость менять нельзя), и два проигрывателя не глушат друг друга (решение 06.12.2026: «нет звука на телефоне»).
const voiceBuffers = new Map();
export function voiceBuffer(url) {
  if (voiceBuffers.has(url)) return voiceBuffers.get(url);
  const a = ctx();
  if (!a) return Promise.resolve(null);
  const p = fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then((b) => new Promise((res, rej) => { const pr = a.decodeAudioData(b, res, rej); if (pr && pr.catch) pr.catch(rej); }))
    .catch(() => { voiceBuffers.delete(url); return null; }); // провал не запоминаем – попробуем при нажатии
  voiceBuffers.set(url, p);
  return p;
}
// Голосовые своей истории и истории друга: минута в памяти – 11–23 МБ, а прислать могут две сотни. Раскрываем по
// одному, держим два последних; now – нажали ▶, ждать очереди нельзя. Вышли из чата – freeVoices()
const FEW_VOICES = 2;
const fewVoices = new Map(); // адрес → звук, давние впереди
let voiceTurn = 0, voiceQueue = Promise.resolve();
export function fewVoice(url, now = false) {
  const me = voiceTurn;
  const load = async () => {
    const a = ctx();
    if (me !== voiceTurn || !a) return null;
    let b = fewVoices.get(url);
    if (!b) {
      try { const r = await fetch(url); if (!r.ok) return null; const x = await r.arrayBuffer(); b = await new Promise((res, rej) => { const pr = a.decodeAudioData(x, res, rej); if (pr && pr.catch) pr.catch(rej); }); } catch (e) { return null; }
      if (me !== voiceTurn) return null;
    }
    fewVoices.delete(url); fewVoices.set(url, b);
    while (fewVoices.size > FEW_VOICES) fewVoices.delete(fewVoices.keys().next().value);
    return b;
  };
  if (now) return load();
  const p = voiceQueue.then(load);
  voiceQueue = p.then(() => {});
  return p;
}
export function freeVoices() { voiceTurn++; voiceQueue = Promise.resolve(); fewVoices.clear(); }
// Сыграть голосовое с места offset (секунды). Возвращает { pos(), stop() }; onEnd – когда доиграло само.
export async function playVoice(buf, offset, onEnd) {
  const a = ctx();
  if (!a || !buf) return null;
  if (a.state !== 'running') await wake(a);
  const s = a.createBufferSource();
  s.buffer = buf;
  s.connect(master);
  let stopped = false;
  s.onended = () => { if (!stopped) { stopped = true; if (onEnd) onEnd(); } };
  const t0 = a.currentTime - offset;
  s.start(0, offset);
  return {
    pos: () => Math.max(0, Math.min(buf.duration, a.currentTime - t0)),
    stop: () => { if (stopped) return; stopped = true; try { s.stop(); } catch (e) { /* уже остановлен */ } },
  };
}

// Кнопка «Проверить звук» в настройках: играет сигнал прямо по нажатию и говорит, что мешает звуку
export async function soundTest() {
  const a = ctx();
  if (!a) return { ok: false, why: 'no-audio' };
  unlockAudio();
  await wake(a);
  const buf = await fileBuffer('уведомление');
  const info = { state: a.state, session: (navigator.audioSession && navigator.audioSession.type) || 'нет', volume: settings.volume ?? 80, sound: !!settings.sound, file: !!buf };
  if (a.state !== 'running') return { ok: false, why: 'asleep', ...info };
  if (!buf) return { ok: false, why: 'no-file', ...info };
  const s = a.createBufferSource();
  s.buffer = buf;
  s.connect(master);
  s.start();
  return { ok: true, ...info };
}

// Заранее загрузить звуки-файлы, чтобы первый звук не опаздывал
export function preloadSounds() {
  if (!ctx()) return;
  Object.keys(FILE_SOUNDS).forEach((n) => fileBuffer(n));
  if (soundSet) Object.keys(soundSet.map).forEach((n) => fileBuffer(n));
  if (ownSounds) earlySounds();
}

// ---- Свои звуки ----
export { SOUND_LIMITS }; // числа – в storysounds.js (одно место для приложения, проверок и редактора)

async function customBuffer(name) {
  if (customBuffers.has(name)) return customBuffers.get(name);
  let buf = null;
  try {
    const blob = await db.get('assets', 'snd|' + name);
    if (blob) buf = await ac.decodeAudioData(await blob.arrayBuffer());
  } catch (e) { buf = null; }
  customBuffers.set(name, buf);
  return buf;
}

export async function addCustomSound(name, file) {
  name = name.trim().toLowerCase();
  if (!name) throw new Error('Дайте звуку имя');
  if (!/^audio\//.test(file.type) && !/\.(mp3|ogg|wav|m4a)$/i.test(file.name)) throw new Error('Нужен звук MP3, OGG, WAV или M4A');
  if (file.size > SOUND_LIMITS.maxMB * 1024 * 1024) throw new Error(`Файл больше ${SOUND_LIMITS.maxMB} МБ`);
  const a = ctx();
  const buf = await a.decodeAudioData(await file.arrayBuffer()).catch(() => null);
  if (!buf) throw new Error('Не получилось прочитать этот звук');
  if (buf.duration > SOUND_LIMITS.maxSec) throw new Error(`Звук длиннее ${SOUND_LIMITS.maxSec} секунд`);
  await db.set('assets', 'snd|' + name, file);
  customBuffers.set(name, buf);
  const list = new Set(settings.customSounds || []);
  list.add(name);
  settings.customSounds = [...list];
}

export async function removeCustomSound(name) {
  await db.del('assets', 'snd|' + name);
  customBuffers.delete(name);
  settings.customSounds = (settings.customSounds || []).filter((n) => n !== name);
}

export const BUILTIN_SOUNDS = [...new Set([...Object.keys(FILE_SOUNDS), ...Object.keys(SYNTH)])].filter((n) => n !== 'клавиша');
