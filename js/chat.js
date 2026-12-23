// Экран чата: лента сообщений, тапы, «печатает…», выборы, меню, настройки чата.
import { h, ICONS, iconBtn, avatar, flashMsg, sheet, viewer, pushOverlay, popOverlay, askYesNo } from './ui.js';
import { t, plural } from './i18n.js';
import { Engine, snippet } from './engine.js';
import { db } from './storage.js';
import { settings, saveSettings, paintChatBg, themeSection, backgroundSection, togglesSection, soundSection, emo, hiddenBySettings } from './settings.js';
import { pickImage, cropAvatar, saveAsset, assetUrl, removeAsset, LIMITS } from './images.js';
import { play, vibrate, vibrateForEffect, unlockAudio, hapticNow, voiceBuffer, fewVoice, freeVoices, playVoice, useSoundSet, useStorySounds } from './sounds.js';
import { signalGlitch, tvNoise } from './fx.js';
import { showIntro, showTransition } from './intro.js';
import { loadV2, packSave, saveKey, prevKey, carryKey2, mayOverwrite, voteKey, migrateVote, mayOverwriteVote, VOTE_SCHEMA } from './narrative/saves.js';
import { LETTERS, cleanLabel } from './narrative/votes.js';
import { heroChanges, heroCards } from './narrative/state.js';
import { heroBanner, openHeroes } from './heroes.js';
import { testMode, openTestPanel } from './testpanel.js';

const TAP_MAX_MOVE = 10;     // пикселей: если палец сдвинулся больше – это прокрутка, а не тап
const TAP_MAX_TIME = 350;    // миллисекунд: дольше – это долгое нажатие (выделение текста)
const LONG_PRESS = 450;      // миллисекунд: долгое нажатие на сообщение – реакции
const TYPING_MS = 800;       // сколько висит «печатает…» перед сообщением (только где в истории [печатает N])
const CHAT_KEY = '__chat__'; // ключ для фото самого чата
const REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '😱', '🔥', '👎'];

export const carryKey = (series, episode) => `carry|${series.toLowerCase()}|${episode}`;

// Запись формата 2 (ключи v2|…): по одной, по очереди, каждая ждёт базу не дольше 3 с – зависшая база не держит
// следующие записи (порядок самих записей держит IndexedDB: транзакции идут в порядке создания). Не записалось –
// следующий тап запишет всё состояние заново. Можно ли писать поверх – chat.js знает заранее (writable), здесь не читаем
const V2_WAIT = 3000;
// обещание p, но не дольше 3 с: { ok, value }; ok false – база не ответила или ошиблась; late – не ответила за 3 с
// (запись ещё может лечь в базу позже)
const v2Timed = (p) => new Promise((resolve) => {
  const t = setTimeout(() => resolve({ ok: false, late: true }), V2_WAIT);
  p.then((value) => { clearTimeout(t); resolve({ ok: true, value }); }, () => { clearTimeout(t); resolve({ ok: false }); });
});
let v2Queue = Promise.resolve();
function putV2(key, value) {
  const job = v2Queue.then(() => v2Timed(db.set('progress', key, value))).then((r) => r.ok);
  v2Queue = job;
  return job;
}
// Можно ли писать поверх записи под key (saves.mayOverwrite): true / false; null – база не ответила (узнаем позже)
async function v2May(key) {
  const r = await v2Timed(db.get('progress', key));
  return r.ok ? mayOverwrite(r.value) : null;
}

// Свой выбор зрителя у голосования (этап 2, C16a; ключ v2|vote|… – saves.voteKey). Запись в той же очереди;
// перед каждой записью и стиранием – mayOverwriteVote по сырой записи из базы (не по migrateVote: та запись новее
// приложения отдаёт null, и её бы затёрли). value null – стереть. Ответ: true – записано; false – нет; null – запись
// не успела за 3 с (может лечь в базу позже)
function putVote(key, value) {
  const job = v2Queue.then(async () => {
    const r = await v2Timed(db.get('progress', key));
    if (!r.ok || !mayOverwriteVote(r.value)) return false;
    const w = await v2Timed(value ? db.set('progress', key, value) : db.del('progress', key));
    return w.late ? null : w.ok;
  });
  v2Queue = job;
  return job;
}
// Голосования серии: своё (кнопки с [голосование vN]) и прошлые ([итог vN], и под «если …:») – их выборы нужны
// карточке и кнопкам
function voteIds(story) {
  const ids = [];
  for (const key of story.sceneOrder) for (let n of story.scenes[key].items) {
    while (n && n.t === 'cond') n = n.node; // «если а: если б: [итог v1]»
    if (!n) continue;
    const id = n.t === 'result' ? n.id : n.t === 'choice' && n.vote ? n.vote.id : '';
    if (id && ids.indexOf(id) < 0) ids.push(id);
  }
  return ids;
}
// Свой выбор из базы { letter, label } или null – записи нет; undefined – база не ответила (что в ней, не знаем). Только
// через migrateVote, не дольше 3 с; ключа нет (voteKey → null) – не читаем
async function readPick(story, id) {
  const key = voteKey(story.series, id);
  if (!key) return null;
  const r = await v2Timed(db.get('progress', key));
  if (!r.ok) return undefined;
  const p = migrateVote(r.value);
  return p ? { letter: p.letter, label: p.label } : null;
}
// Свои выборы { v1: { letter, label } }, все сразу
async function readPicks(story) {
  const picks = {};
  await Promise.all(voteIds(story).map(async (id) => {
    const p = await readPick(story, id);
    if (p) picks[id] = p;
  }));
  return picks;
}

// Открыть серию формата 2: сохранение v2|<id> и перенос v2|carry|… (серия 2, 3…). Сохранение до повтора решений
// (текст серии правили) – в v2|<id>|prev, до первой записи. Ответ saves.loadV2: { runner, readOnly, backup, replayed }
async function openV2(story, rec) {
  let saved, carry, savedOk = true;
  try { saved = await db.get('progress', saveKey(rec.id)); } catch (e) { savedOk = false; /* нет сохранения */ }
  if (story.series && story.episode > 1) {
    try { carry = await db.get('progress', carryKey2(story.series, story.episode)); } catch (e) { /* нет */ }
  }
  // итоги голосований (app.js → rec.votes) и свои выборы – только карточке [итог vN]; в сохранение не попадают
  const picks = await readPicks(story);
  const r = loadV2(story, rec, saved, carry, { votes: rec.votes, picks });
  r.picks = Object.assign({}, picks); // своя копия для кнопок голосования: выбор на экране не меняет карточку этой серии
  // запись под v2|<id> уже прочитана: можно ли писать поверх, ясно сразу (null – база не ответила)
  r.mayWrite = savedOk ? mayOverwrite(saved) : null;
  if (r.backup && (await v2May(prevKey(rec.id))) === true) await putV2(prevKey(rec.id), r.backup);
  return r;
}

// Картинки открытой истории грузим заранее, по 3 сразу, в порядке из assets.json (= порядок в истории):
// пока Ира читает первые сообщения, следующие фото уже в памяти телефона и показываются сразу (08.12.2026)
function preloadImages(urls) {
  const list = urls.filter((u) => /\.(jpe?g|png|webp|gif)$/i.test(u));
  let i = 0;
  const next = () => {
    if (i >= list.length) return;
    const img = new Image();
    img.decoding = 'async';
    img.onload = img.onerror = next;
    img.src = list[i++];
  };
  for (let k = 0; k < 3; k++) next();
}

// preview – живой просмотр в редакторе (editor/preview.js): { runner – готовый ход, lineOf(строка ленты) → строка текста }.
// Чат открывается сразу на месте хода: без «Старт», заставки, стрелки «назад», вопроса «Начать заново» и замка голосования.
// Ответ – ручки { show, scroll, live, atEnd, pause, close } (в конце функции); без preview всё как раньше, ответа нет
// Свои истории (author/read.js) – тот же показ с готового места: save() – своё сохранение вместо v2|…, mark – слова под названием
// чата («вымышленная история»), own – плашки не выбирают строку, а листают, как при чтении, start – открыто из «Читать», introMark – слова под названием в заставке:
// непрочитанная начинается, как серия, – «Старт» и заставка
export async function openChat(root, rec, { onExit, onNext, preview = null }) {
  // при выходе из чата убрать звонок и остановить голоса
  document.querySelectorAll('.call-banner').forEach((el) => el.remove());
  { const ex = onExit, nx = onNext;
    onExit = (...a) => { hideCall(); stopVoice(); return ex && ex(...a); };
    onNext = nx && ((...a) => { hideCall(); stopVoice(); return nx(...a); }); }
  let { story, resolve } = rec; // меняет только живой просмотр (show)
  preloadImages(rec.files || []);
  // Формат 2 (сюжетный движок, техзадание 5.5): свои ключи v2|…, ход – StoryRunner; старые ключи не читаем и не пишем
  const v2 = rec.format === 2;
  const opened = preview ? { runner: preview.runner, readOnly: false, mayWrite: true, picks: {} } : v2 ? await openV2(story, rec) : null;
  let readOnly = !!(opened && opened.readOnly); // запись новой версии приложения: ничего не пишем, предлагаем «Начать заново»
  let saved = null;
  if (!v2 && !preview) try { saved = await db.get('progress', rec.id); } catch (e) { /* нет сохранения */ }
  if (saved && rec.sig && saved.sig !== rec.sig) saved = null; // историю изменили – начинаем с начала
  // Серия 2, 3…: доверие и «запомненное» приходят из конца прошлой серии
  let carry = null;
  if (!v2 && !preview && story.series && story.episode > 1) {
    try { carry = await db.get('progress', carryKey(story.series, story.episode)); } catch (e) { /* нет */ }
  }
  let engine = opened ? opened.runner : new Engine(story, saved, carry); // меняет только живой просмотр (show)
  // Формат 2: можно ли писать поверх своих ключей (saves.mayOverwrite) – узнаём при открытии и когда вкладка снова
  // видна (другая вкладка или новая версия приложения могли записать своё). false – не пишем ничего, кроме
  // «Начать заново»; null – база не ответила, узнаем перед следующей записью (ревью C8: без чтения перед каждой записью)
  const writable = new Map();
  const carryOutKey = v2 && story.series ? carryKey2(story.series, story.episode + 1) : '';
  if (v2) {
    writable.set(saveKey(rec.id), opened.mayWrite);
    if (carryOutKey) writable.set(carryOutKey, await v2May(carryOutKey));
  }
  // «Печатать самой» убрано 23.11.2026: если в старом сохранении реплика ждала набора – она уже в чате
  engine.state.composing = null;
  if (!engine.state.myReact) engine.state.myReact = {};

  // Фото, которые пользователь поставил сам, важнее фото из истории
  const avKey = (name) => `av|${rec.id}|${name}`;
  const custom = new Map();
  for (const name of [...story.charOrder, CHAT_KEY]) {
    const u = await assetUrl(avKey(name));
    if (u) custom.set(name, u);
  }
  const char = (name) => story.characters[name] || { name, color: '#90a4ae', avatar: '', about: '' };
  // Цвет имени – один из 7 цветов Telegram (красный, оранжевый, фиолетовый, зелёный, голубой, синий, розовый).
  // В шапке истории можно написать «цвет: голубой»; если там HEX-цвет – цвет из Telegram выдаётся по порядку героев.
  const PEER_NAMES = { 'красный': 0, red: 0, 'оранжевый': 1, orange: 1, 'фиолетовый': 2, violet: 2, purple: 2, 'зелёный': 3, 'зеленый': 3, green: 3,
    'голубой': 4, cyan: 4, 'бирюзовый': 4, 'синий': 5, blue: 5, 'розовый': 6, pink: 6 };
  const AUTO_ORDER = [5, 3, 6, 1, 2, 4, 0];
  const nameColor = (name) => {
    const c = char(name);
    const key = String(c.color || '').trim().toLowerCase();
    if (key in PEER_NAMES) return `var(--peer-${PEER_NAMES[key]})`;
    const i = Math.max(0, story.charOrder.indexOf(name));
    return `var(--peer-${AUTO_ORDER[i % 7]})`;
  };
  const avaUrl = (name) => custom.get(name) || resolve(char(name).avatar);
  // Формат 2: аватарка знает, чья она (data-who), у погибшего – серая (.dead)
  const v2Ava = (a, name) => { if (v2) { a.dataset.who = name; a.classList.toggle('dead', engine.isDead(name)); } return a; };
  const avaOf = (name) => { const c = char(name); return v2Ava(avatar(avaUrl(name), c.name, nameColor(name)), name); };
  // Аватарка у сообщения: нажатие открывает профиль героя (фото, имя, «О себе»; фото в профиле – на весь экран). Виталик 08.12.2026
  const msgAva = (name) => {
    const a = avaOf(name);
    a.classList.add('msg-ava');
    a.addEventListener('click', (e) => { e.stopPropagation(); openProfile(name); });
    return a;
  };
  const chatAvaUrl = () => custom.get(CHAT_KEY) || resolve(story.chatAvatar);
  // Личный чат внутри истории ([чат Имя · подпись]): своя шапка и своя лента
  const roomNow = () => engine.state.room || null;
  const headAvatar = () => (roomNow() ? avaOf(roomNow().title) : story.isGroup
    ? avatar(chatAvaUrl(), story.chatTitle, '#5c6bc0')
    : avaOf(story.others[0] || story.chatTitle));

  // ---------- Каркас экрана ----------
  const titleEl = h('div', { class: 'top-title' }, story.chatTitle);
  const subEl = h('div', { class: 'top-sub' });
  let headAva = headAvatar();
  // Нажатие на аватарку или название чата – информация о чате (как в Telegram)
  const titles = h('div', { class: 'top-titles', onclick: () => openChatInfo() }, titleEl, subEl);
  // формат 2: значок «герои» в шапке – чтобы зритель знал, что шапка открывает экран «Герои» (техзадание 11.11 п. 3)
  const heroesBtn = v2 ? iconBtn('people', () => openChatInfo(), 'heroes-btn') : null;
  if (heroesBtn) heroesBtn.setAttribute('aria-label', t('heroesOpen'));
  const top = h('header', { class: 'top' },
    preview && !preview.back ? null : iconBtn('back', () => (preview ? preview.back() : onExit())), headAva, titles,
    heroesBtn,
    iconBtn('dots', openMenu),
  );
  headAva.addEventListener('click', () => openChatInfo());
  // Закреплённое сообщение под шапкой
  const pinBar = h('div', { class: 'pin-bar' });
  const list = h('div', { class: 'feed-list' });
  const feed = h('div', { class: 'feed' }, list);
  // Кнопка «вниз» с числом новых сообщений
  const downCount = h('span', { class: 'down-count' });
  const downBtn = h('button', { type: 'button', class: 'down-btn', onclick: () => { scrollDown(true); } },
    h('span', { html: ICONS.down }), downCount);
  const replyBar = h('div', { class: 'reply-bar' });
  const bottom = h('div', { class: 'bottom' });
  const bgLayer = h('div', { class: 'chat-bg' });
  // Фоны сцен ([фон ...]): два слоя, чтобы новый фон плавно проявлялся поверх старого
  const sceneA = h('div', { class: 'scene-bg' });
  const sceneB = h('div', { class: 'scene-bg' });
  const sceneShade = h('div', { class: 'scene-shade' });
  const chat = h('div', { class: 'chat' },
    bgLayer, h('div', { class: 'chat-shade' }), sceneA, sceneB, sceneShade, top, pinBar, feed, downBtn, replyBar, bottom);
  root.replaceChildren(chat);
  paintChatBg(bgLayer);
  // формат 2: плашка «Вики · страх ↑» под шапкой (heroes.js)
  const heroBan = v2 ? heroBanner(chat, (name) => avatar(avaUrl(name), name, nameColor(name))) : null;
  // «Снег: да» в шапке истории – за сообщениями падает снег (новогодние серии, Виталик 08.12.2026)
  // «Снег: обычный» – ровный спокойный снег без метели, не зависит от часов (Виталик 19.12.2026, «Новогодний дом»: «слишком сильный, как метель»)
  let snowMode = '';
  function putSnow() {
    const mode = String(story.snow || '').trim().toLowerCase();
    if (mode === snowMode) return;
    snowMode = mode;
    chat.querySelectorAll(':scope > .snow-layer').forEach((el) => el.remove());
    if (/^(да|yes|1)$/.test(snowMode)) chat.insertBefore(snowLayer(() => engine.state.time), top);
    else if (/^(обычный|спокойный|тихий)$/.test(snowMode)) chat.insertBefore(snowLayer(null), top); // snowLevel без времени = 0.3
  }
  putSnow();
  useSoundSet(story.soundSet); // «Звуки: плата» – свой набор звуков сериала; без строки – общие звуки
  const own = !!(preview && preview.own); // своя история читателя или история друга
  useStorySounds(rec.sounds || null, own); // свои звуки серии «звук:<имя>» из assets.json – раньше набора и общих

  let sceneFront = sceneA, sceneCur = null;
  function applySceneBg(instant) {
    const file = settings.sceneBgs ? engine.state.bg : '';
    const url = file ? resolve(file) : '';
    if (url === sceneCur) return;
    sceneCur = url;
    const back = sceneFront === sceneA ? sceneB : sceneA;
    if (!url) {
      sceneA.classList.remove('on'); sceneB.classList.remove('on'); sceneShade.classList.remove('on');
      return;
    }
    back.style.transition = instant ? 'none' : '';
    back.style.backgroundImage = `url("${url}")`;
    void back.offsetWidth;
    back.classList.add('on');
    sceneFront.classList.remove('on');
    sceneShade.classList.add('on');
    sceneFront = back;
  }

  // Кто сейчас в чате. Герой, которого добавляют позже («[система Ира добавила Соню]», «[система «Житель» вступил(а) в чат]»),
  // считается участником только после этой плашки; «покинул(а) чат» – вычитается (просьба Виталика 28.11.2026: в начале 5, Соня – шестая)
  const sysTextsOf = () => {
    const out = [];
    for (const k of story.sceneOrder) for (const it of story.scenes[k].items) {
      const n = it.t === 'cond' ? it.node : it;
      if (n && n.t === 'system') out.push(n.text);
    }
    return out;
  };
  // Имя ищем по основе слов (без последней буквы): «Ольгу Николаевну» = «Ольга Николаевна», «Тёму» = «Тёма».
  // Кого добавили или удалили – после глагола, кто вступил или покинул – до глагола
  // («Тёма добавил(а) Ольгу Николаевну» – вступила Ольга Николаевна, а не Тёма; серия 3, 01.12.2026)
  const stem = (s) => s.replace(/[«»"()]/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => (w.length > 3 ? w.slice(0, -1) : w)).join(' ');
  const nameIn = (text, name) => text.includes(name) || ` ${stem(text)} `.includes(` ${stem(name)} `);
  const side = (text, re, after) => {
    const m = text.match(re);
    if (!m) return null;
    return after ? text.slice(m.index + m[0].length) : text.slice(0, m.index);
  };
  const isJoin = (text, name) => {
    const a = side(text, /добавил\S*/i, true); if (a !== null) return nameIn(a, name);
    const b = side(text, /вступил\S*/i, false); return b !== null && nameIn(b, name);
  };
  const isLeave = (text, name) => {
    const a = side(text, /удалил\S*/i, true); if (a !== null) return nameIn(a, name);
    const b = side(text, /покинул\S*/i, false); return b !== null && nameIn(b, name);
  };
  // Поздний участник – тот, у кого первая плашка в истории – «вступил / добавил(а)». Если сначала «удалил(а)»
  // (Тёму удаляют, потом он возвращается по ссылке – серия 3), он в чате с самого начала.
  const lateOf = (sysTexts) => new Set(story.charOrder.filter((n) => {
    if (n === story.me) return false;
    const first = sysTexts.find((t) => isJoin(t, n) || isLeave(t, n));
    return !!first && isJoin(first, n);
  }));
  let lateJoiners = lateOf(sysTextsOf());
  // Герой, который пишет только в личных чатах ([чат Имя]), в общем чате не состоит (например, «Неизвестный»)
  const outsidersOf = () => {
    if (own) return new Set(); // в своей истории в общем чате все, кроме незнакомцев, – как в редакторе
    const inGroup = new Set(), inRoom = new Set();
    let room = '';
    for (const key of story.sceneOrder) for (const raw of story.scenes[key].items) {
      const n = raw.t === 'cond' && raw.node ? raw.node : raw;
      if (n.t === 'room') room = n.title;
      else if (n.t === 'removed' || n.t === 'returned') room = ''; // формат 2: на экране снова группа
      else if (n.t === 'msg') (room ? inRoom : inGroup).add(n.who);
    }
    return new Set([...inRoom].filter((n) => !inGroup.has(n) && n !== story.me));
  };
  let outsiders = outsidersOf();
  function membersNow() {
    // строки-пометки формата 2 (notice: «запомнится», [итог], [потому что …]) – не про участников: «Потому что Вики
    // покинула чат» не должна убирать Вики (C14b)
    const sys = engine.state.log.filter((x) => x.t === 'system' && !x.notice).map((x) => x.text);
    return story.charOrder.filter((n) => {
      if (outsiders.has(n)) return false;
      if (v2 && (engine.isDead(n) || char(n).outside)) return false; // формат 2: погибшие и «не в чате» – не участники
      let inChat = !lateJoiners.has(n);
      for (const t of sys) { if (isJoin(t, n)) inChat = true; else if (isLeave(t, n)) inChat = false; }
      return inChat;
    });
  }
  // Формат 2: главного героя удалили из группы, и на экране – она
  const groupClosed = () => v2 && engine.groupClosed();
  // история друга: на узком экране в строку входит только пометка, остальное – в окне «Герои»
  const idleSub = () => preview && preview.back && preview.mark ? preview.mark : [(preview && preview.mark) || '', roomNow() ? (roomNow().sub || '') : groupClosed() ? t('outOfGroupSub') : story.isGroup ? plural('members', membersNow().length) : ''].filter(Boolean).join(', ');
  const setSub = (text, typing = false) => { subEl.textContent = text; subEl.classList.toggle('typing', typing); };
  setSub(idleSub());

  // формат 2: запись по writable (выше); force – «Начать заново» поверх записи новой версии приложения
  async function writeV2(key, value, force = false) {
    if (!force) {
      if (writable.get(key) == null) writable.set(key, await v2May(key));
      if (writable.get(key) !== true) return false;
    }
    const ok = await putV2(key, value);
    if (ok && force) writable.set(key, true);
    return ok;
  }
  // вкладка снова видна – проверяем заново; своё сохранение стало чужим (новая версия) – «только чтение» и предложение
  async function checkWritable() {
    for (const k of [saveKey(rec.id), carryOutKey].filter(Boolean)) {
      const was = writable.get(k);
      const now = await v2May(k);
      if (now === null) continue;
      writable.set(k, now);
      if (k === saveKey(rec.id) && was === true && now === false && !readOnly && !gone) { readOnly = true; offerRestart(); }
    }
  }
  const onVisible = () => { if (document.visibilityState === 'visible' && !gone) { checkWritable(); refreshPick(); } };
  if (v2 && !preview) document.addEventListener('visibilitychange', onVisible);
  // формат 2: «только чтение» – не пишем (кроме «Начать заново»)
  const saveV2 = (force = false) => (readOnly && !force ? Promise.resolve(false) : writeV2(saveKey(rec.id), packSave(engine, rec), force));
  const save = () => (preview && preview.save ? preview.save() : v2 ? saveV2() : db.set('progress', rec.id, { ...engine.serialize(), sig: rec.sig }).catch(() => {}));

  // ---------- Рисование сообщений ----------
  const rows = new Map();
  // Сообщения с [удалит], которые ещё видны (идут их секунды); потом они превращаются в «Сообщение удалено»
  const vanishing = new Set();
  let justVanished = null;
  const vanishTimers = new Set();
  // Пока сообщение с [удалит] ещё не удалилось, нажатия на чат не работают (следующее сообщение не появляется)
  let vanishWait = null;
  function vanishDone() {
    if (vanishing.size || !vanishWait) return;
    const r = vanishWait.resolve;
    vanishWait = null;
    r();
  }

  function metaEl(item, read) {
    const m = h('span', { class: 'meta' },
      isEdited(item) ? h('span', { class: 'edited' }, t('edited')) : null,
      h('span', { class: 'tm' }, item.time));
    if (item.me) m.insertAdjacentHTML('beforeend', `<span class="tick">${read ? ICONS.tick2 : ICONS.tick1}</span>`);
    return m;
  }

  // Исправления сообщений ([изменить Аня: …]): берём самый свежий текст
  function editOf(id) {
    let last = null;
    for (const it of engine.state.log) if (it.t === 'edit' && it.target === id) last = it;
    return last;
  }
  const isEdited = (item) => item.edited || !!editOf(item.id);
  const textOf = (item) => { const e = editOf(item.id); return e ? e.text : item.text; };

  // Оформление текста как в Telegram: **жирный**, __курсив__, ~~зачёркнутый~~, ||спойлер||
  // ||текст|| – обычный спойлер, ||!текст|| – «страшный»: при открытии удар, тряска, вспышка, вибрация.
  // Открытые спойлеры запоминаются (key = номер сообщения + номер спойлера в нём).
  function rich(str, itemId = 0) {
    const frag = document.createDocumentFragment();
    const re = /(\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\|\|([^|]+)\|\|)/g;
    let last = 0, m, n = 0;
    str = emo(str || '');
    while ((m = re.exec(str))) {
      if (m.index > last) frag.append(str.slice(last, m.index));
      if (m[2]) frag.append(h('b', {}, m[2]));
      else if (m[3]) frag.append(h('i', {}, m[3]));
      else if (m[4]) frag.append(h('s', {}, m[4]));
      else if (m[5]) {
        const scary = m[5].startsWith('!');
        const key = `${itemId}:${n++}`;
        const sp = h('span', { class: 'spoiler' + (isOpen(key) ? ' open' : '') }, scary ? m[5].slice(1) : m[5]);
        sp.addEventListener('click', (e) => {
          e.stopPropagation();
          if (sp.classList.contains('open')) return;
          sp.classList.add('open', 'opening');
          setOpen(key);
          reveal(scary);
        });
        frag.append(sp);
      }
      last = m.index + m[0].length;
    }
    if (last < str.length) frag.append(str.slice(last));
    return frag;
  }

  // Что открыто: спойлеры и скрытые фото
  const isOpen = (key) => !!(engine.state.opened && engine.state.opened[key]);
  function setOpen(key) {
    if (!engine.state.opened) engine.state.opened = {};
    engine.state.opened[key] = true;
    save();
  }
  // Что происходит при открытии скрытого
  function reveal(scary) {
    if (scary) {
      play('удар');
      runEffects(['тряска', 'вспышка']);
    } else {
      play('реакция', { auto: true });
      vibrate([20]);
    }
  }

  // Цитата сверху сообщения (ответ на сообщение), нажатие – прокрутить к нему
  function quoteEl(id) {
    const it = engine.state.log.find((x) => x.id === id);
    if (!it) return null;
    const c = char(it.who);
    return h('div', { class: 'quote', style: { borderColor: nameColor(it.who) }, onclick: (e) => { e.stopPropagation(); jumpTo(id); } },
      h('div', { class: 'q-name', style: { color: nameColor(it.who) } }, it.who),
      h('div', { class: 'q-text' }, emo(snippet({ ...it, text: textOf(it) }))));
  }

  function jumpTo(id) {
    const row = rows.get(id);
    if (!row) return;
    stick = false;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash');
  }

  // Живой просмотр: лента рисуется заново на каждую букву – уже загруженные картинки и видео переезжают в неё, без мигания
  let mediaPool = null; // ключ → [элементы] – только пока идёт show()
  const mediaKey = (el) => (el.tagName === 'IMG' ? `${el.src}|${el.dataset.file || ''}|${el.closest('.photo-spoiler') ? 1 : 0}` : 'v|' + el.querySelector('video').src);
  const oldMedia = (key) => { const a = mediaPool && mediaPool.get(key); return a && a.length ? a.shift() : null; };
  const absUrl = (url) => new URL(url, document.baseURI).href;
  // картинка или видео загрузились – держим низ ленты
  const atFoot = () => (preview ? stick : nearBottom());

  function imgEl(file, item) {
    const url = resolve(file);
    if (!url) return h('div', { class: 'photo-missing' }, `${t('photo')}: ${file}`);
    const kept = mediaPool && oldMedia(`${absUrl(url)}|${file}|${item && item.hidden ? 1 : 0}`);
    const img = kept || h('img', { src: url, alt: '', draggable: 'false' });
    img.dataset.file = file;
    if (!kept) img.addEventListener('load', () => { if (atFoot()) scrollDown(false); });
    // Скрытое фото (как в Telegram): размыто и в «шуме», первое нажатие открывает, второе – на весь экран
    if (item && item.hidden) {
      const key = `${item.id}:photo`;
      const box = h('div', { class: 'photo-spoiler' + (isOpen(key) ? ' open' : '') }, img,
        h('div', { class: 'ps-noise' }), h('div', { class: 'ps-label' }, t('tapToOpen')));
      box.addEventListener('click', (e) => {
        e.stopPropagation();
        if (box.classList.contains('open')) { viewer(url); return; }
        box.classList.add('open', 'opening');
        setOpen(key);
        reveal(item.hidden === 'scary');
      });
      return box;
    }
    if (!kept) img.addEventListener('click', () => viewer(url));
    return img;
  }

  // Видео – кружочком, как видеосообщение в Telegram: само играет без звука по кругу, пока видно на экране,
  // белое кольцо – сколько прошло, внизу – сколько осталось; тап – кружок больше и с начала, второй тап – обратно
  let vnoteSeen = null;
  function vnoteWatch(box) {
    if (!('IntersectionObserver' in window)) { box._play(); return; }
    vnoteSeen = vnoteSeen || new IntersectionObserver((list) => {
      for (const e of list) e.isIntersecting ? e.target._play() : e.target._pause();
    }, { threshold: 0.4 });
    vnoteSeen.observe(box);
  }
  function videoEl(file) {
    const url = resolve(file);
    if (!url) return h('div', { class: 'photo-missing' }, `${t('video')}: ${file}`);
    const kept = mediaPool && oldMedia('v|' + absUrl(url));
    if (kept) { vnoteWatch(kept); return kept; }
    const v = h('video', { src: url, muted: true, playsinline: true, 'webkit-playsinline': true, loop: true, preload: 'metadata' });
    v.muted = true; v.defaultMuted = true;
    const ring = h('div', { class: 'vnote-ring', html:
      '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="48.5" pathLength="100"/></svg>' });
    const left = h('span', { class: 'vnote-time' }, '0:00');
    const box = h('div', { class: 'video-box vnote' }, v, ring, left);
    const arc = ring.querySelector('circle');
    const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    let raf = 0;
    const tick = () => {
      const d = v.duration || 0;
      if (d) { arc.style.strokeDashoffset = 100 - (v.currentTime / d) * 100; left.textContent = fmt(Math.max(0, d - v.currentTime)); }
      raf = v.paused ? 0 : requestAnimationFrame(tick);
    };
    box._play = () => { const p = v.play(); if (p && p.catch) p.catch(() => {}); };
    box._pause = () => v.pause();
    v.addEventListener('play', () => { if (!raf) raf = requestAnimationFrame(tick); });
    v.addEventListener('loadedmetadata', () => { left.textContent = fmt(v.duration || 0); if (atFoot()) scrollDown(false); });
    box.addEventListener('click', () => {
      box.classList.toggle('big');
      v.currentTime = 0;
      box._play();
      if (nearBottom()) setTimeout(() => scrollDown(true), 260);
    });
    vnoteWatch(box);
    return box;
  }

  // ---------- Голосовое сообщение ----------
  // Кнопка ▶/❚❚, полоски-«волна» (одинаковые для одного файла), время. Играет одно голосовое за раз,
  // громкость – из настроек звука; если звук в приложении выключен, голосовое всё равно можно послушать нажатием.
  let voicePlaying = null;
  function stopVoice() { if (voicePlaying) { voicePlaying.stop(); voicePlaying = null; } }
  // Значки как в Telegram: рисуем сами (символ «▶» на части телефонов превращается в цветной смайлик)
  const VM_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8.5 5.3v13.4a1 1 0 0 0 1.52.86l10.7-6.7a1 1 0 0 0 0-1.72L10.02 4.44A1 1 0 0 0 8.5 5.3z"/></svg>';
  const VM_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4.2" height="14" rx="1.3" fill="currentColor"/><rect x="13.3" y="5" width="4.2" height="14" rx="1.3" fill="currentColor"/></svg>';
  // Настоящая «волна» по громкости записи (как в Telegram). Пока запись не загрузилась – случайные полоски.
  function voiceWave(ab, n) {
    const d = ab.getChannelData(0), step = Math.max(1, Math.floor(d.length / n)), out = [];
    for (let i = 0; i < n; i++) {
      let sum = 0, c = 0;
      for (let j = i * step, end = Math.min(d.length, (i + 1) * step); j < end; j += 16) { sum += d[j] * d[j]; c++; }
      out.push(Math.sqrt(sum / (c || 1)));
    }
    const mx = Math.max(...out) || 1;
    return out.map((v) => Math.max(0.14, Math.sqrt(v / mx)));
  }
  const voiceLook = new Map(); // своя история: длина и полоски уже раскрытых голосовых – сам звук здесь не держим
  const voiceHeard = new Set(); // прослушанные голосовые: у них пропадает синяя точка
  // Играем через общий звук приложения (sounds.js → playVoice), а не через <audio>: так звук есть на iPhone
  function audioEl(file) {
    const url = resolve(file);
    if (!url) return h('div', { class: 'photo-missing' }, `${t('voiceMsg')}: ${file}`);
    let seed = 0; for (const ch of file) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const bars = [];
    for (let i = 0; i < 40; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      const v = 0.25 + ((seed >>> 16) % 1000) / 1000 * 0.75;
      bars.push(h('i', { style: { height: Math.round(v * 100) + '%' } }));
    }
    const wave = h('div', { class: 'vm-wave' }, ...bars);
    const time = h('span', { class: 'vm-time' }, '0:00');
    const dot = h('span', { class: 'vm-dot' });
    const btn = h('button', { type: 'button', class: 'vm-play', 'aria-label': t('voiceMsg') });
    btn.innerHTML = VM_PLAY;
    const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    let buf = null, player = null, offset = 0, raf = 0, busy = false, len = 0;
    const look = (sec, w) => { len = sec; time.textContent = fmt(sec); bars.forEach((el, i) => { el.style.height = Math.round(w[i] * 100) + '%'; }); };
    const ready = (b) => {
      if (!b || buf) return;
      buf = b;
      if (own && len) return;
      const w = voiceWave(b, bars.length);
      look(b.duration, w);
      if (own) voiceLook.set(url, [b.duration, w]);
    };
    if (!own) voiceBuffer(url).then(ready);
    else if (voiceLook.has(url)) look(...voiceLook.get(url));
    else fewVoice(url).then((b) => { ready(b); if (!player && !busy) buf = null; });
    const paint = () => {
      const pos = player ? player.pos() : offset, dur = buf ? buf.duration : len;
      const p = dur ? pos / dur : 0;
      bars.forEach((b, i) => b.classList.toggle('on', i / bars.length < p));
      time.textContent = fmt(pos > 0 ? pos : dur);
    };
    const tick = () => { paint(); if (player) raf = requestAnimationFrame(tick); };
    const box = h('div', { class: 'voice-msg' + (voiceHeard.has(url) ? ' heard' : '') }, btn,
      h('div', { class: 'vm-body' }, wave, h('div', { class: 'vm-meta' }, time, dot)));
    // остановить (пауза): запоминаем место, с него продолжим
    const ctl = { stop: () => {
      if (player) { offset = player.pos(); player.stop(); player = null; }
      if (own) buf = null;
      cancelAnimationFrame(raf);
      btn.innerHTML = VM_PLAY; box.classList.remove('playing'); paint();
    } };
    box.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (busy) return;
      if (player) { stopVoice(); return; }
      stopVoice();
      unlockAudio(); // будим звук прямо в момент нажатия (iPhone)
      busy = true;
      try {
        if (!buf) ready(await (own ? fewVoice(url, true) : voiceBuffer(url)));
        if (!buf) { flashMsg(t('voiceMsg') + ': не загрузилось, проверьте интернет'); return; }
        if (offset >= buf.duration - 0.05) offset = 0;
        const pl = await playVoice(buf, offset, () => {
          player = null; offset = 0; cancelAnimationFrame(raf);
          if (own) buf = null;
          btn.innerHTML = VM_PLAY; box.classList.remove('playing'); paint();
          if (voicePlaying === ctl) voicePlaying = null;
        });
        if (!pl) return;
        player = pl; voicePlaying = ctl;
        btn.innerHTML = VM_PAUSE; box.classList.add('playing', 'heard'); voiceHeard.add(url);
        tick();
      } finally { busy = false; }
    });
    return box;
  }

  // ---------- Голос снаружи ----------
  // То, что герои слышат (за дверью, за окном, в трубке) – не сообщение, а облако, как в комиксах ужасов
  // (выбор Виталика 01.12.2026): чёрное облако с дрожащей красной каймой, замкнутое, без хвоста, посередине.
  // Над облаком мелко: откуда и чей голос. Текст проявляется по буквам.
  // Звука нет: голоса Ира озвучивает сама при чтении.
  function ensureWobbleFilter() {
    if (document.getElementById('ov-wobble')) return;
    const box = document.createElement('div');
    box.innerHTML = '<svg width="0" height="0" aria-hidden="true"><filter id="ov-wobble">'
      + '<feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7"/>'
      + '<feDisplacementMap in="SourceGraphic" scale="9"/></filter></svg>';
    box.firstChild.style.position = 'absolute'; // не в разметке: строгие заголовки редактора (CSP) её style не пускают
    document.body.append(box.firstChild);
  }
  function outVoiceEl(item, animate) {
    ensureWobbleFilter();
    const label = String(item.label || '').replace(/^[^\p{L}\p{N}]+/u, '');
    const full = String(item.text || '');
    const textEl = h('div', { class: 'ov-text' });
    const box = h('div', { class: 'outvoice' + (animate ? ' new' : '') },
      label ? h('div', { class: 'ov-who' }, emo(label)) : null,
      h('div', { class: 'ov-ball' }, h('div', { class: 'ov-bg' }), textEl));
    const chars = [...emo(full)];
    if (!animate || !chars.length) { textEl.textContent = chars.join(''); return box; }
    // Размер облака задаётся сразу полным текстом (невидимым), а буквы проявляются поверх.
    // Так облако не растёт на каждой букве: нет перерисовки «дрожащей» рамки и прыжков ленты (исправлено 05.12.2026).
    const ghost = h('span', { class: 'ov-ghost' }, chars.join(''));
    const live = h('span', { class: 'ov-live' });
    textEl.replaceChildren(ghost, live);
    // Вся фраза проявляется примерно за секунду, даже длинная; нажатие – сразу целиком
    const step = Math.max(12, Math.min(40, Math.round(1100 / chars.length)));
    let i = 0, timer = 0;
    const finish = () => {
      clearInterval(timer);
      if (voiceAnim && voiceAnim.finish === finish) voiceAnim = null;
      textEl.textContent = chars.join('');
    };
    timer = setInterval(() => {
      i += 1;
      live.textContent = chars.slice(0, i).join('');
      if (i >= chars.length) finish();
    }, step);
    if (voiceAnim) voiceAnim.finish();
    voiceAnim = { finish };
    return box;
  }
  let voiceAnim = null; // облако голоса, которое ещё проявляется

  function renderItem(item, ...rest) {
    const el = drawItem(item, ...rest);
    if (preview && el) { el.dataset.item = item.id; el.dataset.line = preview.lineOf(item) || ''; }
    return el;
  }
  function drawItem(item, prev, next, read, animate) {
    if (hiddenBySettings(item)) return null;
    // Фото или видео выключены, но есть подпись – показываем только подпись
    if (item.t === 'msg' && ((item.kind === 'photo' && !settings.showPhotos) || (item.kind === 'video' && !settings.showVideos))) {
      item = { ...item, kind: 'text' };
    }
    // карточка [итог vN] (формат 2, C16a): «Зрители выбрали: … · NN %» и второй строкой «Твой выбор: …». Подписи – из
    // votes.json и своего выбора, поэтому только текстом, без rich: «**», «||» в подписи – не разметка
    if (item.t === 'system' && item.notice === 'result') {
      return h('div', { class: 'sys notice notice-result' + (animate ? ' new' : '') },
        h('span', {}, emo(String(item.text || ''))),
        item.sub ? h('span', { class: 'notice-sub' }, emo(String(item.sub))) : null);
    }
    if (item.t === 'date' || item.t === 'system') {
      // «Рома удалил вас из группы», «Инга добавила вас в группу» – обычная строка мессенджера, не пометка приложения
      const plain = item.notice === 'removed' || item.notice === 'returned';
      return h('div', { class: 'sys' + (item.notice && !plain ? ' notice' : '') + (animate ? ' new' : '') }, rich(item.text));
    }
    // «слова автора» ([автор …]): одно большое сообщение без отправителя, во всю ширину ленты
    if (item.t === 'author') {
      // первая строка целиком в **звёздочках** – подпись по центру («История хозяина»), остальное – текст
      const m = /^\*\*([^*\n]+)\*\*\n+/.exec(item.text);
      return h('div', { class: 'sys author' + (animate ? ' new' : ''), 'data-author': String(item.id) },
        m ? h('div', { class: 'author-title' }, m[1]) : null, rich(m ? item.text.slice(m[0].length) : item.text));
    }
    if (item.t === 'voice') return outVoiceEl(item, animate);
    if (item.t === 'end') {
      // Конец серии – одна надпись, без кнопок «Начать заново» и «К историям» (просьба Виталика 02.12.2026).
      // Название конца из истории ([конец …]) – если есть, иначе «Конец N-й серии». Кнопка «Следующая серия» – только когда она уже вышла.
      const isEpisode = !!story.series;
      const text = item.title ? emo(item.title) : (isEpisode ? t('episodeEnd', { n: story.episode }) : t('endTitle'));
      // Надпись конца – красная, пульсирует в темноте и сама кнопка: нажатие выводит из тёмного режима
      // в обычный чат, где видна кнопка «Назад» (просьба Виталика 03.12.2026)
      const exitDark = (e) => {
        if (e.target.closest('button')) return;
        if (!engine.state.dark) return;
        engine.state.dark = false; save();
        chat.classList.remove('fx-dark');
      };
      // [конец -] – конец без надписи: в темноте виден только последний ответ, нажатие по экрану выводит в чат
      // (финал «Светлого»: последним остаётся «Нет в сети», без слова «Конец», Виталик 18.12.2026)
      if (item.title === '-') {
        return h('div', { class: 'endcard end-exit end-silent fx-keep' + (animate ? ' new' : '') },
          rec.next ? h('div', { class: 'end-btns col' },
            h('button', { type: 'button', class: 'primary', onclick: () => onNext && onNext(rec.next) }, t('nextEpisode'))) : null);
      }
      return h('div', { class: 'endcard end-exit fx-keep' + (animate ? ' new' : ''), role: 'button', tabindex: '0', onclick: exitDark },
        h('div', { class: 'end-big' }, text),
        rec.next ? h('div', { class: 'end-btns col' },
          h('button', { type: 'button', class: 'primary', onclick: () => onNext && onNext(rec.next) }, t('nextEpisode'))) : null,
      );
    }
    const runStart = !(prev && prev.t === 'msg' && prev.who === item.who);
    const runEnd = !(next && next.t === 'msg' && next.who === item.who);
    const row = h('div', { class: `row ${item.me ? 'out' : 'in'}${runStart ? ' run-start' : ''}${runEnd ? ' run-end' : ''}${animate ? ' new' : ''}` });
    if (!item.me && story.isGroup && !item.room) row.append(runEnd ? msgAva(item.who) : h('div', { class: 'ava spacer' }));

    const c = char(item.who);
    const nameEl = (!item.me && story.isGroup && !item.room && runStart) ? h('div', { class: 'name', style: { color: nameColor(item.who) } }, item.who) : null;
    // «Переслано от …» и цитата ответа – над текстом, как в Telegram
    const fwdEl = item.forwarded ? h('div', { class: 'fwd' }, t('forwardedFrom'), h('b', {}, item.forwarded)) : null;
    const replyId = item.reply ?? engine.state.myReply?.[item.id];
    const qEl = replyId ? quoteEl(replyId) : null;
    const text = textOf(item);

    if (item.kind === 'sticker') {
      row.append(h('div', { class: 'sticker' }, nameEl, imgEl(item.file), metaEl(item, read)));
    } else if (item.kind === 'video') {
      // кружочек без пузыря; подпись (если есть) – отдельным пузырём под ним
      const s = h('div', { class: 'sticker vnote-msg' }, nameEl, fwdEl, qEl, videoEl(item.file));
      if (text) s.append(h('div', { class: 'bubble vnote-cap' }, h('div', { class: 'text' }, rich(text, item.id), metaEl(item, read))));
      else s.append(metaEl(item, read));
      row.append(s);
    } else if (item.kind === 'photo') {
      const media = imgEl(item.file, item);
      const b = h('div', { class: 'bubble photo' + (text ? '' : ' no-caption') }, nameEl, fwdEl, qEl, media);
      if (text) b.append(h('div', { class: 'caption text' }, rich(text, item.id), metaEl(item, read)));
      else b.append(metaEl(item, read));
      row.append(b);
    } else if (item.kind === 'audio') {
      const b = h('div', { class: 'bubble voice' }, nameEl, fwdEl, qEl, audioEl(item.file));
      if (text) b.append(h('div', { class: 'text' }, rich(text, item.id), metaEl(item, read)));
      else b.append(metaEl(item, read));
      row.append(b);
    } else if (item.kind === 'deleted' || (item.vanish && !vanishing.has(item.id))) {
      // [удалит] – пока идут секунды, видно сам текст; потом (и при любой перерисовке) – «Сообщение удалено»
      const cls = 'text deleted' + (justVanished === item.id ? ' vanish-in' : '');
      row.append(h('div', { class: 'bubble' }, nameEl, h('div', { class: cls }, emo('🚫 ' + t('deleted')), metaEl(item, read))));
    } else {
      row.append(h('div', { class: 'bubble' }, nameEl, fwdEl, qEl, h('div', { class: 'text' }, rich(text, item.id), metaEl(item, read))));
    }
    const holder = row.querySelector('.bubble, .sticker');
    holder.dataset.id = item.id;
    holder.append(h('div', { class: 'reacts' }));
    rows.set(item.id, row);
    drawReacts(item.id, false);
    return row;
  }

  // ---------- Реакции ----------
  // Реакции героев приходят из истории ([реакция Аня 😱]), моя – долгим нажатием или двойным тапом
  function reactsFor(id) {
    const out = [];
    for (const it of engine.state.log) if (it.t === 'react' && it.target === id) out.push({ who: it.who, emoji: it.emoji });
    const mine = engine.state.myReact[id];
    if (mine) out.push({ who: story.me, emoji: mine, me: true });
    return out;
  }

  function drawReacts(id, animate) {
    const row = rows.get(id);
    const box = row && row.querySelector('.reacts');
    if (!box) return;
    box.replaceChildren();
    if (!settings.showEmoji) return;
    // одинаковые эмодзи складываем в одну «таблетку»
    const groups = new Map();
    for (const r of reactsFor(id)) {
      if (!groups.has(r.emoji)) groups.set(r.emoji, []);
      groups.get(r.emoji).push(r);
    }
    for (const [emoji, list_] of groups) {
      const chip = h('span', { class: 'react' + (list_.some((r) => r.me) ? ' mine' : '') + (animate ? ' pop' : '') }, h('span', { class: 'r-emoji' }, emoji));
      if (story.isGroup && list_.length <= 2) list_.forEach((r) => { const a = avaOf(r.who); a.classList.add('r-ava'); chip.append(a); });
      else if (list_.length > 1) chip.append(h('span', { class: 'r-count' }, String(list_.length)));
      box.append(chip);
    }
  }

  function setMyReaction(id, emoji) {
    const cur = engine.state.myReact[id];
    if (cur === emoji) delete engine.state.myReact[id];
    else engine.state.myReact[id] = emoji;
    save();
    drawReacts(id, true);
    play('реакция', { auto: true });
  }

  // ---------- Фото: сохранить, поделиться, скопировать (долгое нажатие на фото, как в Telegram) ----------
  const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // Файл готовим сразу, как открылось меню: iPhone разрешает «Поделиться» и буфер обмена только прямо в момент нажатия
  function preparePhoto(img) {
    let name = String(img.dataset.file || 'photo.jpg').split(/[\\/]/).pop();
    const ph = { file: null };
    ph.ready = fetch(img.currentSrc || img.src).then((r) => r.blob()).then((b) => {
      const type = /^image\//.test(b.type) ? b.type : 'image/jpeg';
      if (!/\.(jpe?g|png|webp|gif)$/i.test(name)) name += '.' + type.split('/')[1].replace('jpeg', 'jpg');
      ph.file = new File([b], name, { type });
    }).catch(() => {});
    return ph;
  }
  const canSharePhoto = (ph) => !!(ph.file && navigator.canShare && navigator.canShare({ files: [ph.file] }));
  function sharePhoto(ph, hint) {
    if (!ph.file) { ph.ready.then(() => flashMsg(t(ph.file ? 'photoWait' : 'photoFail'), 3500)); return; }
    if (!canSharePhoto(ph)) { downloadPhoto(ph); return; }
    if (hint) flashMsg(t('photoShareHint'), 3500);
    navigator.share({ files: [ph.file] }).catch((e) => { if (e && e.name !== 'AbortError') downloadPhoto(ph); });
  }
  function downloadPhoto(ph) {
    const u = URL.createObjectURL(ph.file);
    const a = h('a', { href: u, download: ph.file.name, style: { display: 'none' } });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 30000);
    flashMsg(t('photoSaved'));
  }
  // iPhone кладёт фото в «Фото» только через окно «Поделиться» → «Сохранить изображение»; на остальных – обычная загрузка
  function savePhoto(ph) {
    if (!ph.file) { ph.ready.then(() => flashMsg(t(ph.file ? 'photoWait' : 'photoFail'), 3500)); return; }
    if (IS_IOS && canSharePhoto(ph)) sharePhoto(ph, true); else downloadPhoto(ph);
  }
  function copyPhoto(ph) {
    if (!navigator.clipboard || !navigator.clipboard.write || !window.ClipboardItem) { flashMsg(t('photoFail'), 3500); return; }
    // буфер обмена принимает картинки только в PNG
    const png = ph.ready.then(() => createImageBitmap(ph.file)).then((bmp) => new Promise((res, rej) => {
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d').drawImage(bmp, 0, 0);
      c.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png');
    }));
    navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      .then(() => flashMsg(t('photoCopied'))).catch(() => flashMsg(t('photoFail'), 3500));
  }

  function openReactPicker(holder, photoImg) {
    const id = +holder.dataset.id;
    const ph = photoImg ? preparePhoto(photoImg) : null;
    const r = holder.getBoundingClientRect();
    const item = engine.state.log.find((x) => x.id === id);
    const bar = h('div', { class: 'react-bar' },
      ...REACTIONS.map((e) => h('button', { type: 'button', class: 'rb-emoji', onclick: () => { close(); setMyReaction(id, e); } }, e)));
    const pinnedNow = currentPin() === id;
    const act = (icon, label, fn) => h('button', { type: 'button', onclick: () => { close(); fn(); } }, h('span', { html: ICONS[icon] }), label);
    const actions = h('div', { class: 'react-actions' },
      ph ? act('download', t('photoSave'), () => savePhoto(ph)) : null,
      ph && !IS_IOS && navigator.canShare ? act('share', t('photoShare'), () => sharePhoto(ph)) : null,
      ph ? act('copy', t('photoCopy'), () => copyPhoto(ph)) : null,
      item && !item.me ? act('reply', t('replyAction'), () => setReply(id)) : null,
      act('pin', pinnedNow ? t('unpinAction') : t('pinAction'), () => togglePin(id)),
      item && item.text ? act('copy', t('reactCopy'), () => {
        navigator.clipboard?.writeText(textOf(item).replace(/\*\*|__|~~|\|\|/g, '')).then(() => flashMsg(t('copied'))).catch(() => {});
      }) : null);
    const pop = h('div', { class: 'react-pop' }, bar, actions);
    const back = h('div', { class: 'menu-back react-back', onclick: (e) => { if (e.target === back) close(); } }, pop);
    let closed = false;
    function close(fromBack) {
      if (closed) return;
      closed = true;
      back.remove(); holder.classList.remove('lifted');
      if (fromBack !== true) popOverlay(close);
    }
    document.body.append(back);
    pushOverlay(close);
    holder.classList.add('lifted');
    // меню не уходит за нижний край экрана (у фото в нём до пяти кнопок)
    const top_ = Math.max(70, Math.min(r.top - 62, window.innerHeight - pop.offsetHeight - 12));
    pop.style.top = top_ + 'px';
    const w = pop.offsetWidth;
    pop.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2)) + 'px';
    vibrate([15]);
  }

  // ---------- Жесты, как в Telegram ----------
  // Долгое нажатие – реакции и меню; двойной тап – ❤️;
  // свайп сообщения влево – ответить на него; свайп всего чата вправо – назад к списку историй.
  function attachGestures() {
    let g = null, lastTap = { id: null, t: 0 };
    const W = () => chat.clientWidth;
    chat.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button > 0) return;
      if (e.target.closest('.sheet-back, .menu-back, .choices button, .start-zone, input, textarea, .input-wrap, .send-btn')) return;
      const holder = e.target.closest('.bubble[data-id], .sticker[data-id]');
      // зажали открытое фото – в меню добавятся «Сохранить фото» и «Копировать фото» (скрытое фото сначала надо открыть)
      const pimg = holder && e.target.closest('img');
      const photo = pimg && pimg.dataset.file && !pimg.closest('.photo-spoiler:not(.open)') ? pimg : null;
      g = { x: e.clientX, y: e.clientY, t: performance.now(), holder, mode: null, dx: 0 };
      if (holder) g.timer = setTimeout(() => { if (g && !g.mode) { const h_ = g.holder; g = null; openReactPicker(h_, photo); } }, LONG_PRESS);
    });
    chat.addEventListener('pointermove', (e) => {
      if (!g) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.mode) {
        if (Math.hypot(dx, dy) < TAP_MAX_MOVE) return;
        clearTimeout(g.timer);
        if (Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (dx > 0) g.mode = preview ? 'none' : 'back';
          else if (dx < 0 && g.holder && !engine.state.ended && g.holder.closest('.row.in')) g.mode = 'reply';
          else g.mode = 'none';
        } else g.mode = 'none';
      }
      g.dx = dx;
      if (g.mode === 'back') {
        chat.style.transition = 'none';
        chat.style.transform = `translateX(${Math.max(0, dx)}px)`;
      } else if (g.mode === 'reply') {
        const d = Math.max(-80, Math.min(0, dx));
        const row = g.holder.closest('.row');
        row.style.transition = 'none';
        row.style.transform = `translateX(${d}px)`;
        row.classList.toggle('reply-ready', d < -55);
      }
    });
    const end = (e) => {
      if (!g) return;
      clearTimeout(g.timer);
      const { mode, dx, holder } = g;
      const quick = performance.now() - g.t < 250;
      if (mode === 'back') {
        chat.style.transition = 'transform .22s ease-out';
        if (dx > W() * 0.33 || (quick && dx > 60)) {
          chat.style.transform = `translateX(${W()}px)`;
          setTimeout(() => onExit(), 200);
        } else chat.style.transform = '';
      } else if (mode === 'reply') {
        const row = holder.closest('.row');
        row.style.transition = 'transform .2s';
        row.style.transform = '';
        row.classList.remove('reply-ready');
        if (dx < -55) setReply(+holder.dataset.id);
      } else if (!mode && holder && e && e.type === 'pointerup' && !e.target.closest('img, video, .video-box, .voice-msg, .spoiler, .quote')) {
        // двойной тап по сообщению – ❤️
        const id = +holder.dataset.id, now = performance.now();
        if (lastTap.id === id && now - lastTap.t < 320) { lastTap = { id: null, t: 0 }; setMyReaction(id, '❤️'); }
        else lastTap = { id, t: now };
      }
      g = null;
    };
    chat.addEventListener('pointerup', end);
    chat.addEventListener('pointercancel', (e) => {
      // браузер забрал жест себе (началась прокрутка) – возвращаем всё на место
      if (g && g.mode === 'back') { chat.style.transition = 'transform .2s'; chat.style.transform = ''; }
      if (g && g.mode === 'reply') { const r = g.holder.closest('.row'); r.style.transform = ''; r.classList.remove('reply-ready'); }
      if (g) clearTimeout(g.timer);
      g = null;
    });
    feed.addEventListener('contextmenu', (e) => { if (e.target.closest('.bubble, .sticker')) e.preventDefault(); });
  }

  // ---------- Ответ на сообщение (свайп влево или «Ответить» в меню) ----------
  let replyTo = null;
  function setReply(id) {
    const it = engine.state.log.find((x) => x.id === id);
    if (!it) return;
    replyTo = id;
    vibrate([12]);
    drawReplyBar();
  }
  function drawReplyBar() {
    const it = replyTo && engine.state.log.find((x) => x.id === replyTo);
    if (!it) { replyTo = null; replyBar.replaceChildren(); replyBar.classList.remove('on'); return; }
    const c = char(it.who);
    replyBar.replaceChildren(
      h('span', { class: 'rb-icon', html: ICONS.reply }),
      h('div', { class: 'rb-body', style: { borderColor: nameColor(it.who) } },
        h('div', { class: 'q-name', style: { color: nameColor(it.who) } }, t('replyTo', { name: it.who })),
        h('div', { class: 'q-text' }, emo(snippet({ ...it, text: textOf(it) })))),
      h('button', { type: 'button', class: 'rb-close', onclick: () => { replyTo = null; drawReplyBar(); } }, '✕'));
    replyBar.classList.add('on');
  }

  // ---------- Закреплённое сообщение ----------
  // Закреп из истории ([закрепить]) или свой (долгое нажатие → «Закрепить»)
  function currentPin() {
    const s = engine.state;
    if (s.room) return null; // закреп общего чата в личном не показываем
    if (s.myPin === 0) return null; // своё «открепить»
    return s.myPin ?? s.pinned ?? null;
  }
  function togglePin(id) {
    engine.state.myPin = currentPin() === id ? 0 : id;
    save();
    drawPinBar();
    flashMsg(engine.state.myPin ? t('pinned') : t('unpinned'));
  }
  function drawPinBar() {
    const id = currentPin();
    const it = id && engine.state.log.find((x) => x.id === id);
    if (!it) { pinBar.replaceChildren(); pinBar.classList.remove('on'); return; }
    pinBar.replaceChildren(
      h('div', { class: 'pb-line' }),
      h('div', { class: 'pb-body', onclick: () => jumpTo(id) },
        h('div', { class: 'pb-title' }, t('pinnedTitle')),
        h('div', { class: 'pb-text' }, emo(snippet({ ...it, text: textOf(it) })))),
      h('span', { class: 'pb-icon', html: ICONS.pin }));
    pinBar.classList.add('on');
  }

  // ---------- Кнопка «вниз» ----------
  let unseen = 0;
  function updateDownBtn() {
    const far = feed.scrollHeight - feed.scrollTop - feed.clientHeight > 250;
    if (!far) unseen = 0;
    downBtn.classList.toggle('on', far);
    downCount.textContent = unseen ? String(unseen) : '';
    downCount.classList.toggle('on', unseen > 0);
  }
  feed.addEventListener('scroll', updateDownBtn, { passive: true });

  // ---------- Информация о чате (нажатие на шапку) ----------
  function openChatInfo() {
    if (v2) { openHeroList(); return; }
    if (roomNow()) { openProfile(roomNow().title); return; }
    if (!story.isGroup) { openProfile(story.others[0]); return; }
    const big = avatar(chatAvaUrl(), story.chatTitle, '#5c6bc0');
    const box = h('div', { class: 'profile' },
      big,
      h('div', { class: 'p-name' }, emo(story.chatTitle)),
      h('div', { class: 'p-sub' }, plural('members', membersNow().length)),
      story.description ? h('div', { class: 'p-section' }, h('div', { class: 'p-label' }, t('chatAbout')), emo(story.description)) : null,
      h('div', { class: 'p-section members' }, h('div', { class: 'p-label' }, t('membersTitle')),
        ...membersNow().map((name) => {
          const c = char(name);
          return h('button', { type: 'button', class: 'member', onclick: () => { s.close(); openProfile(name); } },
            avaOf(name),
            h('div', { class: 'm-body' },
              h('div', { class: 'm-name', style: { color: nameColor(name) } }, name + (name === story.me ? ` (${t('you')})` : '')),
              h('div', { class: 'm-about' }, emo(c.about || ''))));
        })),
    );
    big.addEventListener('click', () => { const u = chatAvaUrl(); if (u) viewer(u); });
    const s = sheet(box);
  }

  // Формат 2: шапка открывает экран «Герои» вместо сведений о чате (техзадание 11.11 п. 3); в личном чате – с этого героя
  function openHeroList() {
    const cards = heroCards(story, engine.state).map((c) => {
      const it = c.last;
      return { ...c, url: avaUrl(c.name), color: nameColor(c.name),
        lastText: it ? emo(snippet({ ...it, text: textOf(it) })) : '', lastTime: it ? it.time || '' : '' };
    });
    openHeroes(cards, { title: story.chatTitle, start: roomNow() ? roomNow().title : '', fmt: emo });
  }

  async function saveCarry() {
    if (!story.series) return;
    // формат 2: свой ключ и всё состояние сюжета (кто жив, числа, флаги, решения); «только чтение» – не пишем
    if (v2) { if (!readOnly) await writeV2(carryOutKey, engine.carryOut(rec.id)); return; }
    const s = engine.state;
    try { await db.set('progress', carryKey(story.series, story.episode + 1), { trust: { ...s.trust }, flags: { ...s.flags } }); } catch (e) { /* нет */ }
  }

  function computeRead(log) {
    const read = new Set();
    let seenIncoming = false;
    for (let i = log.length - 1; i >= 0; i--) {
      const it = log[i];
      if (it.t !== 'msg') continue;
      if (!it.me) seenIncoming = true;
      else if (seenIncoming) read.add(it.id);
    }
    return read;
  }

  let gen = 0; // меняется при полной перерисовке, чтобы отменить незаконченную анимацию
  let gone = false; // из чата ушли (см. onLeave в конце) – больше ничего не показываем и не играем
  // still – живой просмотр (show): тихо – без звонка и прокрутки, место ленты ставит show
  function renderAll(still = false) {
    gen += 1;
    if (heroBan) heroBan.clear(); // открытие, откат, начать заново – без плашки
    cancelTyping();
    if (voiceAnim) voiceAnim.finish();
    vanishTimers.forEach(clearTimeout); // секунды прежней ленты: номера сообщений после отката выдаются заново
    vanishTimers.clear();
    vanishing.clear();
    vanishDone();
    rows.clear();
    list.replaceChildren();
    titleEl.textContent = emo(roomNow() ? roomNow().title : story.chatTitle);
    refreshHeader();
    const log = rowItems();
    const read = computeRead(log);
    log.forEach((it, i) => { const el = renderItem(it, log[i - 1], log[i + 1], read.has(it.id), false); if (el) list.append(el); });
    applySceneBg(true);
    // «темнота» в конце серии держится и после перерисовки или перезагрузки страницы
    chat.classList.toggle('fx-dark', !!engine.state.dark);
    chat.classList.toggle('fx-dark-choices', engine.state.dark === 'choices');
    if (engine.state.dark) {
      const rowsEls = list.querySelectorAll('.row, .endcard');
      const tail = [...rowsEls].slice(-2);
      tail.forEach((el) => el.classList.add('fx-keep'));
    }
    if (engine.state.ended !== null || engine.state.dark === 'choices' || engine.state.voteAt) saveCarry();
    drawPinBar();
    drawReplyBar();
    renderBottom(still);
    setSub(idleSub());
    if (!still) requestAnimationFrame(() => { scrollDown(false); updateDownBtn(); });
  }

  function refreshHeader() {
    const a = headAvatar();
    headAva.replaceWith(a);
    headAva = a;
  }

  // Формат 2: герой погиб – все его аватарки серые, в шапке на участника меньше (техзадание 5.5 п. 8)
  function markDead(names) {
    const dead = new Set(names);
    document.querySelectorAll('.ava[data-who]').forEach((el) => { if (dead.has(el.dataset.who)) el.classList.add('dead'); });
    refreshHeader();
    setSub(idleSub());
  }

  // Формат 2, после живого шага (тап, кнопка): погибшие, перенос у голосования, изменения чисел героев.
  // before – state.vars до шага. При открытии, повторе решений после правки текста и откате сюда не заходим
  function afterV2(before, ctx) {
    if (ctx.voteReached) saveCarry();
    if (ctx.deaths && ctx.deaths.length) markDead(ctx.deaths);
    const changes = heroChanges(story, before, engine.state.vars, engine.state.chars);
    if (changes.length) showHeroChanges(changes);
  }
  // Плашка «Вики · страх ↑» (техзадание 11.10–11.11, макет 11 вариант Б): 3 секунды, новые изменения – в ту же плашку
  function showHeroChanges(changes) { if (heroBan && !gone) heroBan.show(changes); }

  // То, что рисуется отдельной строкой в ленте (реакции рисуются на сообщениях)
  // После метки «очистить чат» рисуется только то, что было после неё
  const visibleLog = () => {
    const log = engine.state.log;
    const key = roomNow() ? roomNow().title : '';
    const mine = (arr) => arr.filter((it) => (it.room || '') === key);
    for (let i = log.length - 1; i >= 0; i--) if (log[i].t === 'clear') return mine(log.slice(i + 1));
    return mine(log);
  };
  // Смена чата ([чат Имя] / [чат группа]): новая шапка и лента этого чата, без только что пришедшего сообщения (его добавит appendItem)
  function switchRoom(skipId) {
    rows.clear();
    list.replaceChildren();
    titleEl.textContent = emo(roomNow() ? roomNow().title : story.chatTitle);
    refreshHeader();
    setSub(idleSub());
    drawInput();
    const log = rowItems().filter((it) => it.id !== skipId);
    const read = computeRead(log);
    log.forEach((it, i) => { const el = renderItem(it, log[i - 1], log[i + 1], read.has(it.id), false); if (el) list.append(el); });
    drawPinBar();
    requestAnimationFrame(() => { scrollDown(false); updateDownBtn(); });
  }
  const rowItems = () => visibleLog().filter((it) => it.t !== 'react' && it.t !== 'edit' && it.t !== 'clear' && !hiddenBySettings(it));

  // Перерисовать одно сообщение на месте (после исправления текста)
  function redrawRow(id, flash) {
    const old = rows.get(id);
    if (!old) return;
    const log = rowItems();
    const i = log.findIndex((x) => x.id === id);
    if (i < 0) return;
    const read = computeRead(log);
    const el = renderItem(log[i], log[i - 1], log[i + 1], read.has(id), false);
    old.replaceWith(el);
    if (flash) { el.classList.add('flash'); }
  }

  function vanishLater(item) {
    vanishing.add(item.id);
    if (!vanishWait) { let r; const p = new Promise((res) => { r = res; }); vanishWait = { promise: p, resolve: r }; }
    const timer = setTimeout(() => {
      vanishTimers.delete(timer);
      if (!vanishing.delete(item.id)) return;
      justVanished = item.id;
      redrawRow(item.id, false);
      justVanished = null;
      vanishDone();
    }, item.vanish * 1000);
    vanishTimers.add(timer);
  }

  function appendItem(item) {
    if (hiddenBySettings(item)) return;
    if (item.t === 'react') {
      drawReacts(item.target, true);
      play('реакция', { auto: true });
      return;
    }
    if (item.t === 'edit') {
      redrawRow(item.target, true);
      play('реакция', { auto: true });
      return;
    }
    const log = rowItems();
    // сообщение перед этим: ищем по месту в ленте (кнопка выбора может отправить сразу несколько сообщений –
    // тогда «предпоследнее в ленте» – не то, и первое из них вставало вплотную к чужому; исправлено 06.12.2026)
    const at = log.findIndex((x) => x.id === item.id);
    const prev = at >= 0 ? log[at - 1] : log[log.length - 2];
    if (prev && prev.t === 'msg' && item.t === 'msg' && prev.who === item.who) {
      const pr = rows.get(prev.id);
      if (pr) {
        pr.classList.remove('run-end');
        const a = pr.querySelector(':scope > .ava');
        if (a) a.replaceWith(h('div', { class: 'ava spacer' }));
      }
    }
    if (item.t === 'msg' && !item.me) {
      list.querySelectorAll('.row.out .tick').forEach((el) => { el.innerHTML = ICONS.tick2; });
    }
    if (item.t === 'msg' && item.vanish) {
      // через N секунд сообщение само меняется на «Сообщение удалено» (как будто герой его удалил)
      vanishLater(item);
    }
    const el = renderItem(item, prev, null, false, true);
    if (el) list.append(el);
    if (item.t === 'msg') play(item.me ? 'отправка' : 'уведомление', { auto: true });
    if (item.t === 'end') { saveCarry(); play('финал'); }
    if (item.t === 'system') { drawInput(); drawPinBar(); if (!subEl.classList.contains('typing')) setSub(idleSub()); }
    // длинные «слова автора» показываем с начала: лента встаёт на верх сообщения, дальше Ира листает сама
    if (item.t === 'author' && el) {
      stick = false;
      autoUntil = performance.now() + 700;
      // место считаем по offsetTop, а не по getBoundingClientRect: в момент появления сообщение ещё «всплывает»
      // (анимация pop сжимает его на 3%), и у высокого текста верх съезжал на ~34 px – первая строка пряталась
      let top = -8;
      for (let n = el; n && n !== feed; n = n.offsetParent) top += n.offsetTop;
      feed.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      return;
    }
    scrollDown(true);
  }

  const nearBottom = () => feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120;
  // «Прилипание» к низу: если человек не листал вверх, лента всегда держится внизу,
  // даже когда снизу появляются высокие кнопки выбора
  let stick = true, autoUntil = 0;
  function scrollDown(smooth) {
    stick = true;
    autoUntil = performance.now() + 700;
    feed.scrollTo({ top: feed.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }
  feed.addEventListener('scroll', () => {
    if (performance.now() < autoUntil) return;
    stick = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60;
  }, { passive: true });
  new ResizeObserver(() => { fitChoices(); if (stick) feed.scrollTop = feed.scrollHeight; }).observe(feed);
  new ResizeObserver(() => { if (stick) feed.scrollTop = feed.scrollHeight; }).observe(list);

  // ---------- Нижняя панель: Start, поле ввода или кнопки выбора ----------
  const isFresh = () => (!preview || !!preview.start) && engine.state.log.length === 0 && engine.state.ended === null && !engine.state.atChoice;

  function fakeInputBar(extra = []) {
    return h('div', { class: 'inputbar' },
      h('div', { class: 'ib', html: ICONS.smile }),
      h('div', { class: 'fake-input' }, t('inputPlaceholder')),
      h('div', { class: 'ib', html: ICONS.clip }),
      h('div', { class: 'ib', html: ICONS.mic }),
      ...extra);
  }
  // Формат 2: из группы удалили – вместо поля ввода «Вы больше не в группе». Нажатие по ней, как и по полю, листает дальше
  const closedBar = () => h('div', { class: 'closed-bar', role: 'status' }, t('outOfGroup'));
  const inputRow = () => (groupClosed() ? closedBar() : fakeInputBar());
  // Сменился чат или удалили / вернули: поле ввода ↔ строка. Кнопки выбора, «Start» и звонок не трогаем
  function drawInput() {
    const el = bottom.firstElementChild;
    if (v2 && el && el.matches('.inputbar, .closed-bar') && el.matches('.closed-bar') !== groupClosed()) bottom.replaceChildren(inputRow());
  }


  // ---------- Входящий звонок ([звонок Мама ❤️ · 1986]) ----------
  // Плашка сверху, как на iPhone: кружок с буквой, имя, номер, красная и зелёная трубки.
  // Пока висит – телефон вибрирует. Кнопки = выбор: 1-й вариант – взять, 2-й – отклонить.
  let callEl = null, callTimer = null;
  const PHONE_SVG = '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z"/></svg>';
  function hideCall() {
    clearInterval(callTimer); callTimer = null;
    if (callEl) { const el = callEl; callEl = null; el.classList.add('out'); setTimeout(() => el.remove(), 350); }
  }
  function showCall(call, choice, still) {
    if (callEl) return;
    const icon = (cls) => { const s = h('span', { class: 'cb-ico ' + cls }); s.innerHTML = PHONE_SVG; return s; };
    const first = [...String(call.name || '?').replace(/[^\p{L}\p{N}]/gu, '')][0] || '?';
    const btn = (i, cls, label) => h('button', { type: 'button', class: 'cb-btn ' + cls, 'aria-label': label,
      onclick: (e) => { e.stopPropagation(); choose(i); } }, icon(cls));
    callEl = h('div', { class: 'call-banner' },
      h('div', { class: 'cb-ava' }, first.toUpperCase()),
      h('div', { class: 'cb-info' },
        h('div', { class: 'cb-name' }, emo(call.name || '')),
        h('div', { class: 'cb-num' }, call.number ? call.number : t('incomingCall')),
        h('div', { class: 'cb-sub' }, t('incomingCall'))),
      choice.options[1] ? btn(1, 'decline', choice.options[1].label) : null,
      btn(0, 'accept', choice.options[0].label));
    document.body.append(callEl);
    const ring = () => { vibrate([500, 250, 500]); play('вибрация'); callEl && callEl.classList.remove('buzz'); void callEl?.offsetWidth; callEl && callEl.classList.add('buzz'); };
    if (still) return;
    ring();
    callTimer = setInterval(ring, 2200);
  }

  function renderBottom(still = false) {
    const choice = engine.currentChoice();
    if (!(choice && engine.state.call && !isFresh())) hideCall();
    if (choice && engine.state.call && !isFresh()) {
      showCall(engine.state.call, choice, still);
      bottom.replaceChildren(h('div', { class: 'choices choice-zone call-wait' }, h('div', { class: 'call-hint' }, '📞 ' + t('incomingCall') + '…')));
      return;
    }
    if (isFresh()) {
      bottom.replaceChildren(h('div', { class: 'start-zone' },
        h('button', { class: 'start-btn', type: 'button', onclick: startStory }, t('start'))));
    } else if (choice) {
      // Выбор – всегда кнопками: нажатие сразу отправляет ответ (печатать ничего не нужно)
      // Голосование зрителей в конце серии (формат 2): у кнопок цифры 1, 2 – Ира просит писать в комментариях «1 или 2»
      // (Виталик 20.12.2026: «если у нас есть выбор 1 или 2, значит и в приложении… должны быть эти цифры»)
      const marks = v2 && !!choice.vote;
      const box = h('div', { class: 'choices choice-zone' + (choice.options.length > 1 ? ' many' : '') + (marks ? ' vote-marks' : '') });
      const locks = v2 ? engine.locks(choice) : [];
      choice.options.forEach((o, i) => box.append(locks[i] ? lockedButton(o, locks[i]) : h('button', { class: 'choice', type: 'button', onclick: () => choose(i) },
        marks ? choiceMark(i + 1) : null,
        h('span', { class: 'choice-label' }, emo(o.label)),
        o.desc ? h('span', { class: 'choice-desc' }, `(${emo(o.desc)})`) : null)));
      // Голосование в конце серии: где голосовать – словами (Виталик 22.12.2026: «да, 1 и 2 добавляем»)
      if (voteChoice() && choice.options.length > 1) box.append(h('div', { class: 'vote-hint' }, t('voteHint', { list: numbersOr(choice.options.length) })));
      if (groupClosed() && !voteChoice()) box.prepend(h('div', { class: 'closed-note' }, t('outOfGroup')));
      bottom.replaceChildren(box);
    } else {
      bottom.replaceChildren(inputRow());
    }
    if (still) { /* место ленты ставит show */ } else if (choice && !isFresh()) {
      // Появились кнопки выбора: панель снизу стала выше – прокручиваем чат до конца,
      // чтобы последнее сообщение было видно над кнопками (и ещё раз после анимации кнопок)
      requestAnimationFrame(() => scrollDown(false));
      setTimeout(() => scrollDown(true), 380);
    } else {
      requestAnimationFrame(() => { if (nearBottom()) scrollDown(false); });
    }
    voteLock(); // голосование в конце серии (формат 2): замок 3 с и свой выбор под кнопками
  }

  // Длинные кнопки на маленьком экране или крупном шрифте: ленте не осталось места – кнопки листаются внутри своей полосы,
  // над ними видно хотя бы последнее сообщение. Голосование не трогаем: у него своё (vote-tight)
  const FEED_MIN = 96, FEED_KEEP = 120;
  function fitChoices() {
    const box = bottom.querySelector('.choices.many:not(.tall)');
    if (!box || voteChoice() || feed.clientHeight >= FEED_MIN) return;
    box.style.maxHeight = Math.max(140, chat.clientHeight - feed.offsetTop - FEED_KEEP) + 'px';
    box.classList.add('tall');
  }

  // Кнопка с замком (формат 2, «нужно: …»): серая, с причиной вместо пояснения. Нажать можно – она вздрагивает и 2,5 с
  // отвечает: «Пока закрыто» и причина; выбор не делается. Вслух: подпись, причина и «недоступна» (aria-disabled)
  const LOCK_SAY_MS = 2500;
  let lockTimer = 0, lockBack = null;
  const lockIcon = () => h('i', { class: 'lock-ico', 'aria-hidden': 'true', html: ICONS.lock });
  function lockedButton(o, why) {
    const text = emo(why), label = h('span', { class: 'choice-label' }, lockIcon(), emo(o.label));
    const b = h('button', { class: 'choice locked', type: 'button', 'aria-disabled': 'true', 'aria-label': `${emo(o.label)}. ${t('locked')}: ${text}`,
      onclick: () => sayLocked(b, label, emo(o.label), text) }, label, h('span', { class: 'choice-why' }, text));
    return b;
  }
  function sayLocked(b, label, name, text) {
    if (gone) return;
    clearTimeout(lockTimer);
    if (lockBack) lockBack();
    pulse(b);
    vibrate([15]);
    b.style.minHeight = b.offsetHeight + 'px'; // подпись в одну строку короче – кнопка не сжимается
    b.classList.add('said');
    label.replaceChildren(lockIcon(), t('locked'));
    const say = h('div', { class: 'sr-only', role: 'status' });
    b.after(say);
    say.textContent = `${t('locked')}: ${text}`;
    lockBack = () => { lockBack = null; b.classList.remove('said'); b.style.minHeight = ''; label.replaceChildren(lockIcon(), name); say.remove(); };
    lockTimer = setTimeout(() => { if (lockBack) lockBack(); }, LOCK_SAY_MS);
  }

  // «Start»: сначала заставка серии (чёрный экран, «Серия N», название), потом первое сообщение
  let introOn = false;
  function startStory() {
    if (introOn) return;
    if (!settings.intro) { onTap(true); return; }
    introOn = true;
    // Кнопку «Старт» убираем сразу: иначе она видна, пока заставка тает, и кажется, что нужно нажать ещё раз
    bottom.replaceChildren(inputRow());
    // Если серия начинается с затемнения ([переход …] до первого сообщения) – после заставки экран остаётся чёрным
    const first = story.scenes[story.sceneOrder[0]];
    const opening = first ? first.items.slice(0, first.items.findIndex((n) => ['msg', 'choice', 'jump'].includes(n.t)) >>> 0) : [];
    if (opening.some((n) => n.t === 'transition')) document.body.append(h('div', { class: 'scene-cover' }));
    showIntro(story, async () => {
      introOn = false;
      if (gone) return;
      // после заставки сами показываем только первое сообщение, дальше всё по нажатию – во всех сериях
      // (Виталик 08.12.2026: автопоказ хука в 1-й серии убран)
      await onTap(true);
    }, (preview && preview.introMark) || '');
  }

  // ---------- «печатает…» ----------
  let typing = null;
  function showTyping(who) {
    return new Promise((resolveP) => {
      const row = h('div', { class: 'row in run-start run-end new typing-row' });
      if (story.isGroup && !roomNow()) row.append(avaOf(who));
      row.append(h('div', { class: 'bubble' }, h('span', { class: 'dots' }, h('i'), h('i'), h('i'))));
      list.append(row);
      scrollDown(true);
      setSub((story.isGroup && !roomNow()) ? t('typing', { name: who }) + '…' : t('typing', { name: '' }).trim() + '…', true);
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        row.remove();
        setSub(idleSub());
        typing = null;
        resolveP();
      };
      // «печатает…» коротко (0,8 с), потом сообщение появляется само; нажатие – сразу
      const timer = setTimeout(done, TYPING_MS);
      typing = { done };
    });
  }
  function cancelTyping() { if (typing) typing.done(); }

  // ---------- Эффекты и надписи ----------
  // Эффекты. Возвращает обещание: долгие эффекты («стук в экран», «темнота») держат экран, пока не закончатся
  let darkAt = 0; // когда включилась темнота (для выхода по нажатию после [конец -])
  function runEffects(names) {
    const waits = [];
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const shake = () => { chat.classList.remove('fx-shake'); void chat.offsetWidth; chat.classList.add('fx-shake'); setTimeout(() => chat.classList.remove('fx-shake'), 600); };
    for (const n of names) {
      vibrateForEffect(n);
      if (n.startsWith('стук-в-экран')) {
        // концовка: три медленных удара, при каждом чат вздрагивает, потом тишина (просьба Виталика 28.11.2026)
        waits.push((async () => {
          for (let i = 0; i < 3; i++) { await sleep(i ? 1500 : 400); play('стук-медленно'); shake(); vibrate([140]); }
          await sleep(1800);
        })());
      } else if (n.startsWith('темнота-выбор')) {
        // концовка мини-сериала с голосованием («Новогодний дом», Виталик 19.12.2026): экран темнеет,
        // видны только последнее сообщение и две кнопки выбора – Ира показывает их зрителям и не нажимает
        const last = list.lastElementChild;
        if (last) last.classList.add('fx-keep');
        chat.classList.add('fx-dark', 'fx-dark-choices');
        darkAt = performance.now();
        engine.state.dark = 'choices'; save();
        // голосование – это конец серии: [конец] за кнопками не наступает, поэтому выборы серии
        // сохраняем для следующей здесь (баг до 20.12.2026: серия 2 «Новогоднего дома» не помнила серию 1)
        saveCarry();
        waits.push(sleep(3000));
      } else if (n.startsWith('темнот')) {
        // экран медленно темнеет, виден только последний пузырь
        chat.classList.remove('fx-dark-choices');
        const last = list.lastElementChild;
        if (last) last.classList.add('fx-keep');
        // [эффект темнота] прямо перед [конец …]: последней уже стоит табличка конца – светлым оставляем
        // и сообщение перед ней (последний ответ Иры «Нет в сети» в финале «Светлого», Виталик 18.12.2026)
        if (last && last.classList.contains('endcard') && last.previousElementSibling) last.previousElementSibling.classList.add('fx-keep');
        chat.classList.add('fx-dark');
        darkAt = performance.now();
        // запоминаем: после перезагрузки страницы конец серии остаётся тёмным
        engine.state.dark = true; save();
        waits.push(sleep(3000));
      } else if (n.startsWith('тряс')) {
        chat.classList.remove('fx-shake'); void chat.offsetWidth; chat.classList.add('fx-shake');
        setTimeout(() => chat.classList.remove('fx-shake'), 600);
      } else if (n.startsWith('помех')) {
        // телевизионный шум, полосы развёртки и два пропадания сигнала
        setTimeout(() => tvNoise(chat), 120);
      } else if (n.startsWith('сбой')) {
        // то же + экран режется на полосы (PowerGlitch); пауза, чтобы новое сообщение успело появиться
        setTimeout(() => signalGlitch(chat), 120);
      } else if (n.startsWith('вспыш')) {
        const layer = h('div', { class: 'fx-layer fx-flash' });
        chat.append(layer);
        setTimeout(() => layer.remove(), 750);
      }
    }
    return Promise.all(waits);
  }


  // ---------- Тап по свободному месту ----------
  let busy = false;
  async function onTap(fromStart = false) {
    if (gone) return;
    if (typing) { typing.done(); return; }
    // облако голоса ещё проявляется – первое нажатие показывает текст целиком
    if (voiceAnim) { voiceAnim.finish(); return; }
    if (busy) return;
    // сообщение с [удалит] ещё не удалилось – нажатия не работают (просьба Виталика 26.11.2026)
    if (vanishWait) return;
    const s = engine.state;
    if (s.ended !== null) return;
    if (isFresh() && !fromStart) { pulse(bottom.querySelector('.start-btn')); return; }
    { const hid = closedHidden(); if (hid) { nudgeHidden(hid); return; } }
    if (s.atChoice) { pulse(bottom.querySelector('.choice-zone')); return; }
    const before = v2 ? { ...s.vars } : null;
    let ctx;
    try {
      ctx = engine.step();
      // Сообщение скрыто настройками (например, выключены фото) – сразу берём следующее
      while (ctx && ctx.item && hiddenBySettings(ctx.item) && !ctx.choice && s.ended === null) {
        const more = engine.step();
        if (!more) break;
        for (const k of ['effects', 'toasts', 'sounds', 'vibro']) more[k] = [...ctx[k], ...more[k]];
        if (v2) { more.deaths = [...(ctx.deaths || []), ...(more.deaths || [])]; more.voteReached = more.voteReached || ctx.voteReached; }
        more.bgChanged = more.bgChanged || ctx.bgChanged;
        more.transition = more.transition || ctx.transition;
        more.cleared = more.cleared || ctx.cleared;
        more.roomChanged = more.roomChanged || ctx.roomChanged;
        ctx = more;
      }
    } catch (e) { flashMsg(e.message, 4000); return; }
    if (!ctx) return;
    hapticNow(ctx);
    save();
    if (v2) afterV2(before, ctx);
    if (fromStart) renderBottom();
    busy = true;
    const myGen = gen;
    try {
      // Переход между сценами: затемнение с местом и временем, фон меняется, пока экран чёрный.
      // Показывается всегда (правило Иры 23.11.2026), даже если заставка серии выключена в настройках.
      const clearFeed = () => { if (ctx.cleared) { rows.clear(); list.replaceChildren(); drawPinBar(); } if (ctx.roomChanged) switchRoom(ctx.item ? ctx.item.id : 0); };
      if (ctx.transition) {
        await showTransition(ctx.transition, () => {
          if (myGen === gen) { // лента за это время не перерисована (правка в редакторе)
            clearFeed();
            if (ctx.bgChanged) applySceneBg(true);
          }
          document.querySelectorAll('.scene-cover').forEach((el) => el.remove());
        });
        if (myGen !== gen) return;
      } else {
        clearFeed();
        if (ctx.bgChanged) applySceneBg(false);
      }
      if (ctx.item) {
        const it = ctx.item;
        // «печатает…» – только где оно стоит в истории, и до следующего нажатия
        if (it.t === 'msg' && !it.me && settings.typing && ctx.typing) {
          await showTyping(ctx.typingWho);
          if (myGen !== gen) return;
        }
        appendItem(it);
      }
      ctx.sounds.forEach((n) => play(n));
      ctx.vibro.forEach((p) => vibrate(p));
      await runEffects(ctx.effects);
      if (myGen !== gen) return;
      if (ctx.choice || s.ended !== null) renderBottom();
    } finally { busy = false; }
  }

  // Скрытое (спойлер ||…|| или скрытое фото) не открыто – дальше листать нельзя, сначала открыть
  // (просьба Виталика 01.12.2026). Скрытое подсвечивается и прокручивается в вид.
  function closedHidden() {
    const all = list.querySelectorAll('.spoiler:not(.open), .photo-spoiler:not(.open)');
    return all.length ? all[all.length - 1] : null;
  }
  function nudgeHidden(el) {
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.remove('must-open'); void el.offsetWidth; el.classList.add('must-open');
    vibrate([15]);
  }

  function pulse(el) {
    if (!el) return;
    el.classList.remove('nudge'); void el.offsetWidth; el.classList.add('nudge');
  }

  // ---------- Свой выбор у голосования в конце серии (формат 2, этап 2, C16a, C16b) ----------
  // Кнопки голосования появляются через 3 с после «темнота-выбор» и ещё 3 с не нажимаются (случайное нажатие на
  // съёмке – техзадание этапа 2, 16.2 п. 8), потом у .chat класс vote-tap: css пускает нажатия только с ним. Нажатие
  // ход не двигает – запоминает свой выбор, только на этом телефоне (v2|vote|…); выбор можно сменить или сбросить.
  // Замок – всегда, и когда приложение закрыли и открыли на этом экране (C16b). Формат 1 и «темнота-выбор» без
  // [голосование] – кнопки мёртвые, как раньше
  const VOTE_LOCK = 3000;
  let voteTimer = 0;
  const picks = opened ? opened.picks : {};
  let pickBusy = false, pickSeq = 0; // pickSeq – номер нажатия: чтение, начатое до него, уже не показываем
  const PICK_AGAIN = 10000;
  let pickTimer = 0;
  const voteChoice = () => {
    const ch = v2 && engine.state.dark === 'choices' ? engine.currentChoice() : null;
    return ch && ch.vote ? ch : null;
  };
  // зовёт renderBottom: кнопки нарисованы заново – замок заново
  function voteLock() {
    clearTimeout(voteTimer);
    chat.classList.remove('vote-tap');
    drawPick();
    if (!voteChoice()) return;
    voteTimer = setTimeout(() => {
      if (gone || !voteChoice()) return;
      chat.classList.add('vote-tap');
      drawPick();
      refreshPick(); // при открытии серии база могла не ответить
    }, preview ? 0 : VOTE_LOCK);
  }
  // Строка под кнопками: «Твой выбор: …» и «Сбросить мой выбор» – только после замка и только если выбор есть.
  // Место под неё (.vote-space) занято сразу, как появились кнопки, – иначе они прыгали бы вверх (C16b): в нём невидимые
  // строки для каждого варианта, высота – по самой высокой (длинная подпись на узком экране переносится). Подпись – текстом
  // Нажатая кнопка голосования сереет и остаётся вдавленной – на видео видно, что выбор сделан (Виталик 22.12.2026)
  function pressPick(i) {
    if (!voteChoice()) return;
    bottom.querySelectorAll('.choices button.choice').forEach((b, j) => { b.classList.toggle('picked', j === i); b.setAttribute('aria-pressed', String(j === i)); });
  }
  function drawPick() {
    bottom.classList.remove('vote-tight');
    const box = bottom.querySelector('.choices');
    if (!box) return;
    const old = box.querySelector('.vote-pick');
    if (old) old.remove();
    const ch = voteChoice();
    if (!ch) return;
    let space = box.querySelector('.vote-space');
    if (!space) {
      space = h('div', { class: 'vote-space' }, ch.options.map((o) => h('div', { class: 'vote-ghost', 'aria-hidden': 'true' },
        h('span', {}, t('votePick', { label: pickText(o) })), h('span', { class: 'vote-reset' }, t('voteReset')))));
      box.append(space);
    }
    // вопросу (последнее сообщение) над кнопками не хватает места – 4 варианта на узком экране: место под строку отдаём
    // ему, а строка встаёт наверх экрана, где была шапка (в темноте там пусто). Кнопки не прыгают и тогда
    const ask = [...list.querySelectorAll('.fx-keep')].pop();
    if (ask && feed.clientHeight < ask.offsetHeight + 16) bottom.classList.add('vote-tight'); // 16 – поля ленты
    const id = chat.classList.contains('vote-tap') ? ch.vote.id : '';
    const p = id && picks[id], i = p ? LETTERS.findIndex((l) => l.letter === p.letter) : -1;
    pressPick(i);
    if (!p) return;
    const label = p.label || (ch.options[i] ? pickText(ch.options[i]) : '');
    space.append(h('div', { class: 'vote-pick' },
      h('span', {}, t('votePick', { label })),
      h('button', { class: 'vote-reset', type: 'button', onclick: () => resetPick(id) }, t('voteReset'))));
  }
  // «1 или 2», «1, 2 или 3»
  // Цифра в кружке у варианта голосования: рисунок (стоит ровно по центру) и само число для чтения вслух
  const choiceMark = (n) => {
    const art = ICONS['digit' + n];
    return h('span', { class: 'choice-mark' + (art ? ' drawn' : '') }, art ? h('i', { 'aria-hidden': 'true', html: art }) : null, String(n));
  };
  const numbersOr = (n) => Array.from({ length: n - 1 }, (_, i) => i + 1).join(', ') + ' ' + t('or') + ' ' + n;
  // Как вариант называется в «Твой выбор: …»
  const pickText = (o) => cleanLabel(o.label) || cleanLabel(o.text);
  // Записать не вышло: показываем то, что правда лежит в базе (не прочиталось – ничего), а не то, что нажали. База не
  // ответила или запись не успела (late) – читаем ещё раз через 10 с: запись могла лечь позже
  async function rereadPick(id, late) {
    const p = await readPick(story, id);
    if (p) picks[id] = p; else delete picks[id];
    if (late || p === undefined) laterPick();
  }
  function laterPick() {
    clearTimeout(pickTimer);
    if (!gone) pickTimer = setTimeout(() => refreshPick(false), PICK_AGAIN);
  }
  // Перечитать свой выбор из базы (другая вкладка, запись легла позже): на экране – то, что в базе. Не прочиталось –
  // оставляем как есть и (again) пробуем ещё раз через 10 с
  async function refreshPick(again = true) {
    const ch = voteChoice();
    if (!ch || pickBusy || gone) return;
    const id = ch.vote.id, n = pickSeq;
    const p = await readPick(story, id);
    if (gone || pickBusy || n !== pickSeq) return;
    if (p === undefined) { if (again) laterPick(); return; }
    if (p) picks[id] = p; else delete picks[id];
    if (voteChoice()) drawPick();
  }
  // Нажатие на кнопку голосования после замка: запись { schema, letter, label, at } под voteKey (нет ключа – не пишем).
  // Тот же вариант ещё раз – тоже пишем: на экране мог быть старый выбор (другая вкладка); «только чтение» – не пишем
  async function pickVote(i) {
    const ch = voteChoice();
    if (!ch || readOnly || pickBusy || !chat.classList.contains('vote-tap')) return;
    const o = ch.options[i], id = ch.vote.id, key = voteKey(story.series, id);
    if (!o || i >= LETTERS.length || !key) return;
    const letter = LETTERS[i].letter;
    const value = { schema: VOTE_SCHEMA, letter, label: pickText(o), at: new Date().toISOString() };
    pressPick(i); // сразу под пальцем; не записалось – drawPick покажет то, что в базе
    await writePick(id, key, value, { letter, label: value.label });
  }
  // «Сбросить мой выбор»: стереть запись (то же правило mayOverwriteVote – запись новее приложения не трогаем)
  async function resetPick(id) {
    const key = voteKey(story.series, id);
    if (!key || readOnly || pickBusy) return;
    await writePick(id, key, null, null);
  }
  async function writePick(id, key, value, shown) {
    pickBusy = true;
    pickSeq += 1;
    clearTimeout(pickTimer);
    try {
      const done = await putVote(key, value);
      if (!done) await rereadPick(id, done === null);
      else if (shown) picks[id] = shown;
      else delete picks[id];
    } finally { pickBusy = false; }
    if (!gone) drawPick();
  }

  function choose(i, typed) {
    // «темнота-выбор»: последние две кнопки – только показать зрителям, нажать нельзя, чтобы не пропали (Виталик 19.12.2026).
    // Формат 2 с [голосование] (C16a): после замка 3 с нажатие запоминает свой выбор, ход не двигается
    if (engine.state.dark === 'choices') { if (v2) pickVote(i); return; }
    if (gone || typing || busy || vanishWait) return;
    { const hid = closedHidden(); if (hid) { nudgeHidden(hid); return; } }
    const before = v2 ? { ...engine.state.vars } : null;
    const ctx = engine.choose(i, typed);
    if (!ctx) return;
    hapticNow(ctx);
    // если перед этим смахнули сообщение – мой ответ будет с цитатой
    if (ctx.item && replyTo) ctx.item.reply = replyTo;
    replyTo = null;
    drawReplyBar();
    save();
    if (v2) afterV2(before, ctx);
    renderBottom();
    (ctx.items && ctx.items.length ? ctx.items : [ctx.item]).filter(Boolean).forEach((it) => appendItem(it));
    ctx.sounds.forEach((n) => play(n));
    ctx.vibro.forEach((p) => vibrate(p));
    runEffects(ctx.effects);
  }

  // Защита от случайных нажатий: только короткий тап без сдвига пальца и без прокрутки
  function attachTap(el) {
    let down = null;
    el.addEventListener('pointerdown', (e) => {
      unlockAudio();
      if (!e.isPrimary || e.button > 0) { down = null; return; }
      const sel = window.getSelection();
      down = { x: e.clientX, y: e.clientY, t: performance.now(), scroll: feed.scrollTop, hadSel: !!(sel && sel.toString()) };
    });
    el.addEventListener('pointermove', (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_MAX_MOVE) down.moved = true;
    });
    el.addEventListener('pointercancel', () => { down = null; });
    el.addEventListener('pointerup', (e) => {
      const d = down; down = null;
      if (!d || d.moved || d.hadSel) return;
      if (performance.now() - d.t > TAP_MAX_TIME) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_MAX_MOVE) return;
      if (Math.abs(feed.scrollTop - d.scroll) > 2) return;
      if (e.target.closest('.bubble:not(.typing-row .bubble), .sticker, button, a, input, .endcard, .choice-zone, .start-zone, .msg-ava')) return;
      if (preview && !preview.own && !voiceAnim && e.target.closest('.sys, .outvoice')) return; // в редакторе по ним выбирают строку
      const sel = window.getSelection();
      if (sel && sel.toString()) return;
      onTap();
    });
  }
  attachTap(feed);
  attachTap(bottom);
  // Тёмный экран после [конец -]: нажатие в любом месте выводит в обычный чат.
  // Нажатие, которое само включило темноту (его click приходит следом), не считаем: первые 1,5 с не выходим
  chat.addEventListener('click', (e) => {
    if (!engine.state.dark || e.target.closest('button')) return;
    if (performance.now() - darkAt < 1500) return;
    if (!list.querySelector('.endcard.end-silent')) return;
    engine.state.dark = false; save();
    chat.classList.remove('fx-dark');
  });
  attachGestures();
  top.addEventListener('pointerdown', unlockAudio);

  // ---------- Меню ----------
  function openMenu() {
    let closed = false;
    const close = (fromBack) => { if (closed) return; closed = true; back.remove(); if (fromBack !== true) popOverlay(close); };
    const item = (icon, label, fn) => h('button', { type: 'button', onclick: () => { close(); fn(); } },
      h('span', { html: ICONS[icon] }), label);
    const menu = h('div', { class: 'menu' },
      item(settings.sound ? 'volume' : 'mute', settings.sound ? t('soundIsOn') : t('soundIsOff'), () => {
        settings.sound = !settings.sound;
        saveSettings();
        flashMsg(settings.sound ? t('soundIsOn') : t('soundIsOff'));
        if (settings.sound) play('уведомление');
      }),
      item('palette', t('chatSettings'), openChatSettings),
      // в редакторе (preview) стирать нечего: «Начать заново» только опустошило бы просмотр
      preview ? null : item('restart', t('menuRestart'), async () => {
        if (await askYesNo(t('menuRestart'), t('confirmRestart'), { yes: t('yes'), no: t('no'), danger: true })) restart();
      }),
      item('undo', t('menuBackOne'), backOne),
      item('undoChoice', t('menuBackChoice'), backChoice),
      ...((preview && preview.menu) || []).map((x) => item(x.icon, x.label, x.act)), // история друга: одна шапка и одно меню (author/read.js)
      // формат 2, тестовый сайт и компьютер: точные числа героев, флаги, решения (C9). На основном сайте пункта нет
      v2 && !preview && testMode() ? item('gear', t('testPanel'), () => openTestPanel(engine, story, rec.sig)) : null,
    );
    const back = h('div', { class: 'menu-back', onclick: (e) => { if (e.target === back) close(); } }, menu);
    document.body.append(back);
    pushOverlay(close);
  }

  function restart() {
    engine.reset();
    // формат 2: зритель сам попросил начать заново (с вопросом) – пишем и поверх записи новой версии приложения
    if (v2) { readOnly = false; saveV2(true); } else save();
    renderAll();
  }
  // Формат 2, «только чтение» (сохранение записала более новая версия приложения): не тупик – предлагаем начать
  // заново, с обычным вопросом «Начать историю заново?» (ревью безопасности C3b–C6, п. 3)
  async function offerRestart() {
    const go = await askYesNo(t('readOnlyTitle'), t('readOnlyText'), { yes: t('menuRestart'), no: t('readOnlyLater') });
    if (!go || gone) return;
    if (await askYesNo(t('menuRestart'), t('confirmRestart'), { yes: t('yes'), no: t('no'), danger: true })) restart();
  }
  function backOne() {
    if (!engine.backOne()) { flashMsg(t('nothingToUndo')); return; }
    // Скрытые настройками сообщения пропускаем и при откате
    const lastHidden = () => { const l = engine.state.log; return l.length && hiddenBySettings(l[l.length - 1]); };
    while (lastHidden() && engine.snapshots.length) engine.backOne();
    save(); renderAll();
  }
  function backChoice() {
    if (!engine.backChoice()) { flashMsg(t('noPrevChoice')); return; }
    save(); renderAll();
  }

  // ---------- Смена фото героя или чата ----------
  async function changePhoto(name) {
    const file = await pickImage();
    if (!file) return false;
    try {
      // окно предпросмотра: сдвинуть, приблизить, «Готово» или «Отмена»
      const blob = await cropAvatar(file);
      if (!blob) return false;
      custom.set(name, await saveAsset(avKey(name), blob));
      refreshHeader();
      renderAll();
      flashMsg(t('photoUpdated'));
      return true;
    } catch (e) { flashMsg(e.message, 4000); return false; }
  }
  async function resetPhoto(name) {
    await removeAsset(avKey(name));
    custom.delete(name);
    refreshHeader();
    renderAll();
  }

  function heroRow(name, label, color, url) {
    const a = avatar(url, label, color);
    const row = h('div', { class: 'hero-row' },
      a,
      h('div', { class: 'hero-name', style: { color } }, label),
      h('button', { type: 'button', class: 'btn-small', onclick: async () => {
        if (await changePhoto(name)) row.replaceWith(heroRow(name, label, color, name === CHAT_KEY ? chatAvaUrl() : avaUrl(name)));
      } }, t('changePhoto')),
      custom.has(name) ? h('button', { type: 'button', class: 'btn-small ghost', onclick: async () => {
        await resetPhoto(name);
        row.replaceWith(heroRow(name, label, color, name === CHAT_KEY ? chatAvaUrl() : avaUrl(name)));
      } }, t('photoReset')) : null,
    );
    return row;
  }

  // ---------- Настройки чата: тема, фон, фото героев ----------
  function openChatSettings() {
    const onChange = () => paintChatBg(bgLayer);
    const heroes = h('div', { class: 'set-block' }, h('div', { class: 'set-title' }, t('heroes')));
    if (preview && preview.own) heroes.replaceChildren(); // своя история: герои живут в ней, фото им здесь не меняют
    else if (story.isGroup) heroes.append(heroRow(CHAT_KEY, t('chatPhoto'), '#5c6bc0', chatAvaUrl()));
    if (!(preview && preview.own)) for (const name of story.charOrder) {
      const c = char(name);
      heroes.append(heroRow(name, name, nameColor(name), avaUrl(name)));
    }
    if (!(preview && preview.own)) heroes.append(h('div', { class: 'set-hint small' }, LIMITS.avatar.hint));
    const content = h('div', {},
      h('h2', {}, t('chatSettings')),
      themeSection(onChange),
      backgroundSection(onChange),
      heroes,
      togglesSection(renderAll),
    );
    const s = sheet(content);
    const closeBtn = h('button', { class: 'btn-wide', type: 'button', onclick: () => s.close() }, t('close'));
    content.append(closeBtn);
    soundSection().then((sec) => content.insertBefore(sec, closeBtn));
  }

  // ---------- Профиль персонажа ----------
  // Доверие убрано из приложения целиком (Виталик 08.12.2026: «мне не нужно, я этим не пользуюсь»)
  function openProfile(name) {
    const c = char(name);
    const big = avaOf(name);
    big.addEventListener('click', () => { const u = avaUrl(name); if (u) viewer(u); });
    const s = sheet(h('div', { class: 'profile' },
      big,
      h('div', { class: 'p-name', style: { color: nameColor(name) } }, name),
      // формат 2: погибший – «был(а) в сети в 00:03» (время смерти из [время]; погиб до серии – «давно»)
      v2 && engine.isDead(name) ? h('div', { class: 'p-sub' }, engine.deadAt(name) ? t('lastSeenAt', { time: engine.deadAt(name) }) : t('lastSeenLong')) : null,
      preview && preview.own ? null : h('button', { type: 'button', class: 'btn-small', onclick: async () => {
        if (await changePhoto(name)) { s.close(); openProfile(name); }
      } }, t('changePhoto')),
      h('div', { class: 'p-section' }, h('div', { class: 'p-label' }, t('about')), c.about || t('noAbout')),
    ));
  }

  // Ушли из чата кнопкой «Назад» телефона или жестом браузера (не нашей стрелкой): останавливаем всё,
  // что иначе продолжало бы играть в списке историй – звонок с вибрацией, голосовое, заставку и хук серии (06.12.2026)
  const stillHere = () => { const m = location.hash.match(/^#chat\/(.+)$/); return !!m && decodeURIComponent(m[1]) === rec.id; };
  const onLeave = () => {
    if (stillHere()) return;
    leave();
  };
  const leave = () => {
    window.removeEventListener('hashchange', onLeave);
    document.removeEventListener('visibilitychange', onVisible);
    gone = true;
    gen += 1;
    if (heroBan) heroBan.clear();
    document.querySelectorAll('.heroes-page').forEach((p) => p.remove());
    hideCall(); stopVoice(); cancelTyping();
    clearTimeout(voteTimer); // замок кнопок голосования (C16a)
    clearTimeout(pickTimer);
    clearTimeout(lockTimer);
    if (voiceAnim) voiceAnim.finish();
    vanishTimers.forEach(clearTimeout);
    useSoundSet(null); // свой набор звуков сериала – только пока открыт его чат (иначе в настройках списка играли бы звуки «Платы»)
    useStorySounds(null); // и свои звуки серии
    if (own) freeVoices();
  };
  if (preview) { show(null, engine); return { show, scroll: scrollFeed, live: liveVanish, atEnd: () => stick, pause, close: leave }; }
  window.addEventListener('hashchange', onLeave);

  renderAll();
  if (readOnly) offerRestart();

  // ---------- Ручки живого просмотра (editor/preview.js) ----------
  // Та же переписка по новому тексту (r – запись, как в app.js; null – текст прежний) или до другого места: ход – runner.
  // Тихо: без звуков, без появления сообщений. place() ставит ленту на место сразу, до показа кадра; без него – низ
  function show(r, runner, place) {
    if (r) {
      const was = rec;
      rec = r; story = r.story; resolve = r.resolve;
      lateJoiners = lateOf(sysTextsOf());
      outsiders = outsidersOf();
      putSnow();
      if (was.story.soundSet !== story.soundSet) useSoundSet(story.soundSet);
      if (JSON.stringify(was.sounds || null) !== JSON.stringify(rec.sounds || null)) useStorySounds(rec.sounds || null, own);
    }
    engine = runner;
    engine.state.composing = null;
    if (!engine.state.myReact) engine.state.myReact = {};
    stopVoice();
    clearInterval(callTimer); callTimer = null;
    if (callEl) { callEl.remove(); callEl = null; }
    document.querySelectorAll('.scene-cut, .scene-cover').forEach((el) => el.remove());
    chat.querySelectorAll('.fx-layer, .glitch-host').forEach((el) => el.remove());
    replyTo = null;
    mediaPool = new Map();
    chat.querySelectorAll('img, .video-box').forEach((el) => { const k = mediaKey(el); if (!mediaPool.has(k)) mediaPool.set(k, []); mediaPool.get(k).push(el); });
    try {
      renderAll(true);
      busy = false;
      // аватарки рисует ui.js – загруженные ставим на место новых
      chat.querySelectorAll('.ava img').forEach((el) => { const old = oldMedia(mediaKey(el)); if (old) el.replaceWith(old); });
    } finally { mediaPool = null; }
    if (place) place(); else scrollFeed(null);
    // кнопки не выезжают, темнота не наползает заново – сразу конец; бесконечные анимации идут дальше
    for (const box of [chat, callEl]) if (box && box.getAnimations) for (const a of box.getAnimations({ subtree: true })) { try { a.finish(); } catch (e) { /* бесконечная */ } }
  }
  // Поставить ленту: top – сколько прокручено, null – низ (и держаться низа)
  function scrollFeed(top) {
    if (top === null) scrollDown(false);
    else { stick = false; autoUntil = 0; feed.scrollTop = top; }
    updateDownBtn();
  }
  // Сообщение с [удалит]: показать текст, через его секунды – «Сообщение удалено», как при чтении
  function liveVanish(id) {
    const item = engine.state.log.find((x) => x.id === id);
    if (!item || !item.vanish || vanishing.has(id)) return;
    vanishLater(item);
    redrawRow(id, false);
  }
  // Чат не видно (открыт редактор): звонок и голосовое молчат
  function pause() { stopVoice(); clearInterval(callTimer); callTimer = null; }
}

// Падающий снег за сообщениями: мягкие хлопья разного размера, медленно и чуть вбок, как в окне.
// Снег густеет по часам истории (Виталик 08.12.2026): в 14:40 редкие снежинки, к вечеру густо,
// к полуночи метель с ветром. Время берётся из [время ЧЧ:ММ]; меняется плавно, за несколько секунд.
// Слой ниже ленты (сообщения поверх), нажатия не ловит, сам останавливается, когда чат закрыт.
function snowLevel(time) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(time || ''));
  if (!m) return 0.3;
  let t = +m[1] * 60 + +m[2];
  if (t < 6 * 60) t += 24 * 60; // после полуночи – всё ещё метель
  const k = Math.max(0, Math.min(1, (t - 14 * 60) / (23.5 * 60 - 14 * 60)));
  return 0.05 + 0.95 * Math.pow(k, 1.3); // 14:40 ≈ 0.08, 18:47 ≈ 0.44, 23:30 = 1
}
function snowLayer(getTime) {
  const cv = document.createElement('canvas');
  cv.className = 'snow-layer';
  const ctx = cv.getContext('2d');
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0, hgt = 0, dpr = 1, flakes = [], last = 0;
  let level = snowLevel(getTime && getTime());
  const make = (f, anyY) => {
    const r = 0.8 + Math.random() * Math.random() * 3.2; // больше мелких хлопьев, чем крупных
    return Object.assign(f || {}, { x: Math.random() * (w + 80) - 40, y: anyY ? Math.random() * hgt : -10 - Math.random() * 30, r,
      vy: 14 + r * 9 + Math.random() * 8, sway: 8 + Math.random() * 18, ph: Math.random() * 6.28,
      a: 0.25 + Math.min(0.55, r / 6) });
  };
  const fit = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = cv.clientWidth; hgt = cv.clientHeight;
    cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr);
    const n = Math.round((w * hgt) / (calm ? 2600 : 700)); // столько снежинок в метель
    flakes = Array.from({ length: Math.max(40, Math.min(calm ? 120 : 420, n)) }, () => make(null, true));
    const on = Math.round(level * flakes.length);
    flakes.forEach((f, i) => { f.on = i < on; });
  };
  const frame = (ts) => {
    if (!cv.isConnected) return; // чат закрыли – снег больше не нужен
    if (!w || cv.clientWidth !== w || cv.clientHeight !== hgt) fit();
    const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016); last = ts;
    const target = snowLevel(getTime && getTime());
    level += Math.max(-dt * 0.12, Math.min(dt * 0.12, target - level)); // плавно, ~5 с на большой шаг
    const on = Math.round(level * flakes.length);
    const wind = level * level * 70;            // ветер вбок – только ближе к метели
    const fast = (1 + level * 0.9) * (calm ? 0.4 : 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      if (!f.on) { if (i < on) { make(f, false); f.on = true; } else continue; } // новая снежинка – сверху
      f.ph += dt * 0.9;
      f.y += f.vy * dt * fast;
      f.x += wind * dt * (0.6 + f.r / 4);
      if (f.x > w + 40) f.x -= w + 80; // ветер унёс вправо – снежинка заходит слева на той же высоте
      const x = f.x + Math.sin(f.ph) * f.sway;
      if (f.y > hgt + 6) { if (i < on) make(f, false); else f.on = false; continue; } // лишняя снежинка падает до низа и исчезает
      ctx.globalAlpha = f.a;
      ctx.beginPath(); ctx.arc(x, f.y, f.r, 0, 6.2832); ctx.fill();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return cv;
}
