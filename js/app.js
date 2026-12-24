// Главный файл: запуск приложения и переходы между экранами.
import { parseStory } from './parser.js';
import { detectFormat, parseStory2 } from './narrative/format.js';
import { saveKey, prevKey } from './narrative/saves.js';
import { parseVotesFile } from './narrative/votes.js';
import { storySounds } from './storysounds.js';
import { testMode, testOnly } from './testpanel.js';
import { askPersistent, db } from './storage.js';
import { loadSettings } from './settings.js';
import { renderLibrary, renderFolder } from './library.js';
import { openChat } from './chat.js';
import { openNotes } from './notes.js';
import { h, clearOverlays } from './ui.js';
import { t } from './i18n.js';
import { startUpdateBar } from './updates.js';
import { OWN_STORIES, isOwnHash, openOwn, ownHome } from './own.js';

const root = document.getElementById('app');
let records = [];
let openedFromList = false;
// Папки историй (20.12.2026): «Назад» ведёт чат → папка → список
let chatFrom = '#';          // экран, из которого открыли чат: список «#» или папка «#folder/…»
let folderFromList = false;  // папку открыли из списка – «Назад» = шаг назад по истории браузера
const folderHash = (name) => '#folder/' + encodeURIComponent(name);

// Встроенная история: папка с story.txt и assets.json (картинки рядом).
// Демо лежит в папке demo, остальные истории – в stories/<папка>, список в stories/index.json
async function loadBundled(id, folder, isDemo, v = 1) {
  const [text, map] = await Promise.all([
    fetch(folder + '/story.txt', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error('Не загрузилась история ' + id + ': ' + r.status); return r.text(); }),
    fetch(folder + '/assets.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]);
  // формат 2 («Формат: 2» в шапке, сюжетный движок) – разбор с расширением; формат 1 – как всегда
  const format = detectFormat(text);
  const { story, errors } = format === 2 ? parseStory2(text) : parseStory(text);
  if (errors.length) console.warn('Ошибки в истории ' + id, errors);
  return {
    id, isDemo, story, errors, sig: textSig(text), v, format,
    resolve: (file) => (file && map[file] ? folder + '/' + map[file] : ''),
    files: Object.values(map).map((v) => folder + '/' + v), // все картинки истории – чтобы заранее загрузить, пока читают
    sounds: ownSoundUrls(map, folder), // свои звуки «звук:<имя>» → адрес (sounds.js → useStorySounds)
  };
}

// Свои звуки серии из assets.json: { имя: адрес } или null (нет ни одного годного – как раньше)
function ownSoundUrls(map, folder) {
  const { sounds, problems } = storySounds(map);
  if (problems.length) console.warn('Свои звуки: ' + folder, problems);
  const names = Object.keys(sounds);
  if (!names.length) return null;
  const out = Object.create(null);
  for (const n of names) out[n] = folder + '/' + sounds[n];
  return out;
}

const loadDemo = () => loadBundled('demo', 'demo', true);

// Истории с "test" в stories/index.json (кроме "test": false) – только на тестовом сайте и на компьютере (testMode, testOnly).
// На основном сайте их нет в списке, и телефон их не качает (askSync)
let hiddenTest = [];

async function loadStoryList() {
  try {
    const list = await fetch('stories/index.json', { cache: 'no-cache' }).then((r) => r.json());
    const test = testMode();
    hiddenTest = list.filter((s) => testOnly(s) && !test).map((s) => s.id);
    // все истории грузим одновременно (без интернета так быстрее открывается)
    const loaded = await Promise.all(list.filter((s) => !isDeleted(s.id, s.v || 1) && !(testOnly(s) && !test)).map((s) =>
      loadBundled(s.id, 'stories/' + s.folder, false, s.v || 1)
        .then((r) => { r.date = s.date || ''; r.order = list.indexOf(s); r.group = s.group || ''; return r; })
        .catch((e) => { console.error(e); return null; })));
    // Сначала новые: по дате изменения из index.json («date», ставит обновить_даты_историй.py), без даты – в конце;
    // одна дата – выше та, что ниже в index.json (следующая серия над прошлой)
    return loaded.filter(Boolean).sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : b.order - a.order));
  } catch (e) {
    return [];
  }
}

// Итоги голосований зрителей (этап 2, C16a): stories/votes.json – своим запросом, не через SHELL (нет файла –
// помощник не встал бы); память телефона держит его как другие тексты (sw.js → staleRevalidate). Только текст,
// не больше 1 МБ, разбор – votes.js по белому списку (черновики – только в тестовом режиме). Любой сбой или ожидание
// дольше 3 с – {}: приложение работает без процентов
const VOTES_MAX = 1024 * 1024;
const VOTES_WAIT = 3000;
function loadVotes() {
  const load = (async () => {
    const r = await fetch('stories/votes.json', { cache: 'no-cache' });
    if (!r.ok || +(r.headers.get('content-length') || 0) > VOTES_MAX) return {};
    const text = await r.text();
    return text.length > VOTES_MAX ? {} : parseVotesFile(text, { test: testMode() });
  })().catch(() => ({}));
  return Promise.race([load, new Promise((resolve) => setTimeout(() => resolve({}), VOTES_WAIT))]);
}

// «Отпечаток» текста истории: если историю поменяли, старый прогресс не подойдёт
function textSig(text) {
  let x = 0;
  for (let i = 0; i < text.length; i++) x = (x * 31 + text.charCodeAt(i)) | 0;
  return text.length + ':' + x;
}

function showErrors(rec) {
  root.replaceChildren(h('div', { class: 'library' },
    h('div', { class: 'lib-head' }, h('h1', {}, t('storyError'))),
    h('ul', { class: 'errors' }, rec.errors.map((e) => h('li', {}, (e.line ? `Строка ${e.line}: ` : '') + e.msg))),
  ));
}

async function route() {
  // При переходе между экранами закрываем открытые шторки, меню и просмотр фото
  document.querySelectorAll('.sheet-back, .menu-back, .viewer, .scene-cover, .intro, .scene-cut, .call-banner, .dlg-back').forEach((el) => el.remove());
  clearOverlays();
  if (isOwnHash()) { await openOwn(root); return; } // свои истории читателя (author/)
  if (location.hash === '#notes') {
    await openNotes(root, {
      onExit: () => { if (openedFromList) { openedFromList = false; history.back(); } else location.replace('#'); },
    });
    return;
  }
  const m = location.hash.match(/^#chat\/(.+)$/);
  if (m) {
    let id = '';
    try { id = decodeURIComponent(m[1]); } catch (e) { /* битый адрес (#chat/%) – откроется список, а не вечная «Загрузка…» */ }
    const rec = id && records.find((r) => r.id === id);
    if (rec) {
      if (rec.errors.length && !rec.isDemo) { showErrors(rec); return; }
      await openChat(root, rec, {
        // Назад – в папку своей истории (без папки – в список). Если пришли именно оттуда – шаг назад по истории
        // (тогда кнопка «Назад» телефона работает правильно), иначе (прямая ссылка на чат) – заменить адрес
        onExit: () => {
          const back = rec.group ? folderHash(rec.group) : '#';
          if (openedFromList && chatFrom === back) { openedFromList = false; history.back(); } else { openedFromList = false; location.replace(back); }
        },
        // следующая серия встаёт на место этой: «Назад» из неё ведёт туда же, откуда открыли эту (папка та же)
        onNext: (id) => { location.replace('#chat/' + encodeURIComponent(id)); },
      });
      return;
    }
  }
  const f = location.hash.match(/^#folder\/(.+)$/);
  if (f) {
    let name = '';
    try { name = decodeURIComponent(f[1]); } catch (e) { /* битый адрес – откроется список */ }
    if (name && records.some((r) => r.group === name)) { // пустое имя – не папка: у историй без папки group = ''
      openedFromList = false;
      await renderFolder(root, name, records, {
        onOpen: (rec) => { openedFromList = true; chatFrom = folderHash(name); location.hash = '#chat/' + encodeURIComponent(rec.id); },
        onDelete: deleteStory,
        // Назад в список: если пришли из списка – шаг назад по истории, иначе (прямая ссылка, перезапуск) – заменить адрес
        onBack: () => { if (folderFromList) { folderFromList = false; history.back(); } else location.replace('#'); },
      });
      return;
    }
  }
  openedFromList = false;
  folderFromList = false;
  const list = renderLibrary(root, records, {
    onOpen: (rec) => { openedFromList = true; chatFrom = '#'; location.hash = '#chat/' + encodeURIComponent(rec.id); },
    onDelete: deleteStory,
    onOpenNotes: () => { openedFromList = true; location.hash = '#notes'; },
    onOpenFolder: (name) => { folderFromList = true; location.hash = folderHash(name); },
  });
  if (OWN_STORIES) await ownHome(root, list); // вкладки и «От друзей»
  await list;
}

// ---------- Удалённые переписки ----------
// Удаление – только на этом телефоне и навсегда: история не вернётся, даже когда на сайте выйдут обновления.
// Список удалённых: { id: v } в памяти телефона. Вернуть историю можно только с компьютера:
// в stories/index.json у неё поднимают номер "v" (было 1 – ставим 2), тогда она снова появится.
let deleted = {};
const isDeleted = (id, v) => deleted[id] != null && deleted[id] >= v;

async function deleteStory(rec) {
  deleted[rec.id] = rec.v || 1;
  try { await db.set('settings', 'deleted', { ...deleted }); } catch (e) { /* нет */ }
  // Стираем прогресс и свои фото героев/чата этой истории (у формата 2 – ещё его сохранение и копия до повтора)
  try { await db.del('progress', rec.id); } catch (e) { /* нет */ }
  try { await db.del('progress', saveKey(rec.id)); } catch (e) { /* нет */ }
  try { await db.del('progress', prevKey(rec.id)); } catch (e) { /* нет */ }
  try {
    for (const { key } of await db.all('assets')) if (typeof key === 'string' && key.startsWith(`av|${rec.id}|`)) await db.del('assets', key);
  } catch (e) { /* нет */ }
  const i = records.indexOf(rec);
  if (i >= 0) records.splice(i, 1);
  linkSeries(records);
}

// ---------- Работа без интернета ----------
function startOffline() {
  const swc = navigator.serviceWorker;
  if (!swc || typeof swc.register !== 'function') return;
  // Просим помощника докачать картинки новых историй (удалённые и скрытые тестовые – пропустить)
  let asking = null; // помощника ещё нет – ждём его один раз, а не по разу на каждую просьбу
  const askSync = () => asking || (asking = swc.ready
    .then((reg) => reg.active && reg.active.postMessage({ type: 'sync', skip: Object.keys(deleted).concat(hiddenTest) }))
    .catch(() => {}).then(() => { asking = null; }));
  const setup = () => swc.register('sw.js').then(askSync).catch((e) => console.warn('Без интернета не заработает:', e));
  setup();
  window.addEventListener('online', askSync);
  // Первая установка сорвалась (сеть пропала) – сам браузер её не повторит. Повторяем, когда сеть вернулась или
  // приложение снова на экране, не чаще раза в 30 секунд; рано – ждём остаток
  let lastSetup = Date.now(), setupTimer = 0;
  const setupAgain = async () => {
    clearTimeout(setupTimer);
    if (document.hidden || navigator.onLine === false) return;
    const reg = await swc.getRegistration().catch(() => null);
    if (reg && reg.active) return;
    clearTimeout(setupTimer);
    const left = lastSetup + 30000 - Date.now();
    if (left > 0) { setupTimer = setTimeout(setupAgain, left); return; }
    lastSetup = Date.now();
    setup();
  };
  window.addEventListener('online', setupAgain);
  document.addEventListener('visibilitychange', setupAgain);
  // iPhone держит приложение в памяти и при возврате не перезапускает его – тогда тихо проверяем новую версию
  // (не чаще раза в минуту); найдётся – внизу списка историй появится «Есть новая версия – нажмите, чтобы обновить»
  let lastCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - lastCheck < 60000 || navigator.onLine === false) return;
    lastCheck = Date.now();
    swc.ready.then((reg) => reg.active && reg.active.postMessage({ type: 'check' })).catch(() => {});
  });
}

async function start() {
  await loadSettings();
  askPersistent();
  try { deleted = (await db.get('settings', 'deleted')) || {}; } catch (e) { deleted = {}; }
  const [stories, demo, votes] = await Promise.all([
    loadStoryList(),
    isDeleted('demo', 1) ? null : loadDemo().catch((e) => { console.error(e); return null; }),
    loadVotes(),
  ]);
  records.push(...stories);
  if (demo) records.push(demo);
  for (const r of records) r.votes = votes; // итоги голосований – карточке [итог vN] (chat.js, формат 2)
  linkSeries(records);
  window.addEventListener('hashchange', route);
  await route();
  try { startUpdateBar(); } catch (e) { console.warn(e); }
  try { startOffline(); } catch (e) { console.warn(e); }
}

// Серии одного сериала: у каждой серии запоминаем следующую (для кнопки «Следующая серия»).
// Формат тот же: у старого «Новогоднего дома» (dom-*) и нового (ndom-*, формат 2) одно имя сериала
function linkSeries(list) {
  for (const r of list) {
    const s = r.story;
    if (!s.series) { r.next = null; continue; }
    const next = list.find((x) => x.story.series && x.story.series.toLowerCase() === s.series.toLowerCase() && x.story.episode === s.episode + 1 && (x.format || 1) === (r.format || 1));
    r.next = next ? next.id : null;
  }
}

// Экран не приближается: ни двумя пальцами (жест iPhone), ни двойным тапом (просьба Виталика 28.11.2026)
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });

start();
