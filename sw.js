// Работа без интернета (service worker).
// При первом запуске с интернетом сохраняет в память телефона всё приложение и все истории с картинками.
// Дальше (08.12.2026, Виталик: «очень долго скачивается новая версия каждый раз»):
//   код приложения и тексты историй (html, js, css, json, txt) – сразу из памяти, сеть проверяет свежесть в фоне;
//     если файл изменился – новая версия ложится в память, а приложение само перезапускается (если открыт список
//     историй) или показывает «Есть новая версия – нажмите, чтобы обновить» (если открыт чат);
//   картинки, звуки, шрифты – сразу из памяти, сеть обновляет в фоне.
// Новая версия самого помощника (sw.js) качает только изменённые тексты кода; звуки, шрифты и иконки,
// которые уже есть в памяти, заново не качает. Всё качается по 6 файлов сразу, а не по одному.
// Приложение при каждом запуске просит «sync»: докачать картинки новых историй, которых ещё нет в памяти.

// Чья это копия сайта (20.12.2026, после проверки безопасности – «белый список»). Все копии лежат на одном адресе
// myrnyivitalii.github.io: у каждой своя память, каждый помощник стирает только свои старые памяти и пишет только
// своим страницам. Прежнее имя 'perepiski-v2' – только у основного сайта (первая непустая часть пути папки ровно
// 'perepiski') и у запуска на компьютере (127.0.0.1, localhost) из корня. Другие копии – по своей первой части пути:
// /perepiski-test/ → 'perepiski-test-v2', /foo/ → 'foo-v2'. Пустые части пропускаем (GitHub Pages отдаёт и
// //perepiski-test/). Та же проверка – в js/storage.js (siteName).
const SITE = (() => {
  const p = self.location.pathname;
  const seg = (p.slice(0, p.lastIndexOf('/') + 1).split('/').filter(Boolean)[0] || '').toLowerCase();
  if (seg === 'perepiski') return 'perepiski';
  if (!seg && ['127.0.0.1', 'localhost', '[::1]'].includes(self.location.hostname)) return 'perepiski';
  return seg || 'root';
})();
const CACHE = SITE + '-v2'; // у основного – 'perepiski-v2' (23.11.2026): старая память со старыми картинками стирается при обновлении
// Своя ли это память: ровно «<имя сайта>-v<число>» (у основного была 'perepiski-v1'). Чужие 'perepiski-test-v2', 'foo-v2'
// под правило основного не подходят, и наоборот
const ownCache = (k) => k.startsWith(SITE + '-v') && /^\d+$/.test(k.slice(SITE.length + 2));
// Окна только этого сайта: includeUncontrolled отдаёт все окна адреса, а с ним и окна второго сайта
async function siteClients() {
  const scope = self.registration.scope;
  return (await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })).filter((c) => c.url.startsWith(scope));
}
// Свои истории читателя: «Создать» и «Мои истории» работают без интернета (author/ и чистые правки из editor/shared).
// Качаем только там, где они включены (js/own.js → testMode: тестовый сайт и компьютер). Включаются на основном – поменять и OWN
const OWN = SITE === 'perepiski-test' || ['127.0.0.1', 'localhost', '[::1]'].includes(self.location.hostname);
const AUTHOR = [
  'author/author.css',
  'author/backs.js', 'author/begins.js', 'author/check.js', 'author/copyfile.js', 'author/download.js', 'author/edit.js', 'author/feedview.js', 'author/file.js', 'author/heroops.js', 'author/holes.js', 'author/home.js', 'author/icons.js',
  'author/info.js', 'author/insert.js', 'author/keepicon.js', 'author/media.js', 'author/model.js', 'author/new.js', 'author/oldvoice.js', 'author/pathmap.js', 'author/paths.js', 'author/photo.js', 'author/player.js', 'author/read.js', 'author/readrun.js', 'author/record.js', 'author/rooms.js', 'author/send.js', 'author/shelf.js', 'author/soundlen.js', 'author/soundlist.js', 'author/store.js',
  'author/tabs.js', 'author/texts.js', 'author/trust.js', 'author/ui.js', 'author/wait.js', 'author/wav.js', 'author/write.js',
  'editor/shared/bgflow.js', 'editor/shared/bidi.js', 'editor/shared/chatflow.js', 'editor/shared/msgtime.js', 'editor/shared/chapterpaths.js', 'editor/shared/chapters.js', 'editor/shared/chapterwords.js', 'editor/shared/chatops.js', 'editor/shared/chatview.js', 'editor/shared/condwords.js', 'editor/shared/diff.js', 'editor/shared/history.js', 'editor/shared/handplace.js', 'editor/shared/kinds.js', 'editor/shared/lines.js', 'editor/shared/mapmodel.js', 'editor/shared/markup.js',
  'editor/shared/mediause.js', 'editor/shared/newstory.js', 'editor/shared/optionops.js', 'editor/shared/patch.js', 'editor/shared/pathops.js', 'editor/shared/peopleops.js', 'editor/shared/scales.js', 'editor/shared/tree-intents.js', 'editor/shared/treeops.js',
  'editor/shared/verify.js',
  // дерево на компьютере (editor/index.html#own/…): тот же выключатель
  'editor/index.html', 'editor/preview.html',
  'editor/card.css', 'editor/look.css', 'editor/media.css', 'editor/newstory.css', 'editor/optcard.css', 'editor/page.css', 'editor/style.css', 'editor/tree.css', 'editor/ways.css', 'editor/device.css',
  'editor/api.js', 'editor/bgtrack.js', 'editor/card-texts.js', 'editor/cardedit.js', 'editor/cardmove.js', 'editor/cards.js', 'editor/chatcard.js', 'editor/check-worker.js', 'editor/device-words.js', 'editor/keepdock.js', 'editor/device.js',
  'editor/dom.js', 'editor/edit.js', 'editor/form.js', 'editor/heroedit.js', 'editor/keep.js', 'editor/livechat.js', 'editor/main.js', 'editor/map.js', 'editor/media-texts.js', 'editor/mediascreen.js',
  'editor/menu.js', 'editor/new-texts.js', 'editor/newstory.js', 'editor/opt-texts.js', 'editor/optcard.js', 'editor/outline.js', 'editor/owncheck.js', 'editor/page.js', 'editor/people.js',
  'editor/pop.js', 'editor/preview.js', 'editor/previewrun.js', 'editor/problems.js', 'editor/scene.js', 'editor/series.js', 'editor/session.js', 'editor/split.js', 'editor/start.js', 'editor/store-device.js',
  'editor/store-helper.js', 'editor/svg.js', 'editor/test-mode.js', 'editor/texts.js', 'editor/tree-acts.js', 'editor/tree-edit.js', 'editor/tree-texts.js', 'editor/tree.js', 'editor/treeio.js',
  'editor/ways.js',
  'editor/shared/addkinds.js', 'editor/shared/backops.js', 'editor/shared/cardsize.js', 'editor/shared/layout-tree.js', 'editor/shared/layout.js', 'editor/shared/locks.js', 'editor/shared/problems.js', 'editor/shared/problemwords.js', 'editor/shared/released.js',
  'editor/shared/route.js', 'editor/shared/rowacts.js', 'editor/shared/seriesmodel.js', 'editor/shared/testrun.js', 'editor/shared/textwidth.js', 'editor/shared/tidy.js', 'editor/shared/treecards.js', 'editor/shared/words.js',
];
const SHELL = [
  './', 'index.html', 'manifest.json', 'css/app.css',
  'js/app.js', 'js/chat.js', 'js/engine.js', 'js/fx.js', 'js/i18n.js', 'js/images.js', 'js/intro.js', 'js/library.js', 'js/notes.js',
  'js/parser.js', 'js/settings.js', 'js/sounds.js', 'js/storage.js', 'js/themes.js', 'js/ui.js', 'js/updates.js',
  // ядро сюжета, формат 2 (этап 1 сюжетного движка, 20.12.2026)
  'js/narrative/rules.js', 'js/narrative/state.js', 'js/narrative/format.js', 'js/narrative/runner.js', 'js/narrative/saves.js', 'js/narrative/analyzer.js', 'js/testpanel.js',
  'js/narrative/votes.js', // голосования зрителей: значки, stories/votes.json, проценты (этап 2, C12)
  'js/storysounds.js', // свои звуки истории «звук:<имя>» в assets.json («движок 2»)
  'js/heroes.js', // плашка изменений и экран «Герои» (формат 2, C8b)
  'js/own.js', ...AUTHOR,
  'lang/ru.js', 'vendor/powerglitch/powerglitch.esm.js',
  'fonts/playfair-cyrillic.woff2', 'fonts/playfair-latin.woff2', 'fonts/oswald-cyrillic.woff2', 'fonts/oswald-latin.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'sounds/notify.mp3', 'sounds/send.mp3', 'sounds/push.mp3', 'sounds/typing.mp3', 'sounds/reaction.mp3', 'sounds/vibration.mp3', 'sounds/domofon.mp3', 'sounds/heart.mp3',
  'sounds/knock.mp3', 'sounds/creak.mp3', 'sounds/steps.mp3', 'sounds/static.mp3', 'sounds/drone.mp3', 'sounds/hit.mp3', 'sounds/final.mp3', 'sounds/bell.mp3',
  'sounds/steps-quiet.mp3', 'sounds/steps-street.mp3', 'sounds/steps-slow.mp3', 'sounds/heart-fast.mp3', 'sounds/heart-slow.mp3', 'sounds/knock-window.mp3', 'sounds/knock-slow.mp3', 'sounds/creak-floor.mp3', 'sounds/creak-window.mp3', 'sounds/creak-branches.mp3', 'sounds/crash.mp3', 'sounds/horn.mp3', 'sounds/camera.mp3', 'sounds/laugh.mp3', 'sounds/whisper.mp3', 'sounds/bus.mp3', 'sounds/wind.mp3', 'sounds/switch.mp3', 'sounds/scrape.mp3', 'sounds/knock-two.mp3', 'sounds/knock-two-slow.mp3', 'sounds/dishes.mp3', 'sounds/chain.mp3', 'sounds/steps-stairs.mp3', 'sounds/key.mp3', 'sounds/match.mp3', 'sounds/pour.mp3', 'sounds/fire.mp3', 'sounds/knock-crowd.mp3', 'sounds/crowd-run.mp3', 'sounds/cheer.mp3', 'sounds/siren.mp3', 'sounds/birds.mp3',
  'sounds-phone/heart.mp3', 'sounds-phone/heart-fast.mp3', 'sounds-phone/heart-slow.mp3', 'sounds-phone/knock.mp3', 'sounds-phone/knock-slow.mp3', 'sounds-phone/knock-two.mp3', 'sounds-phone/knock-two-slow.mp3', 'sounds-phone/knock-window.mp3', 'sounds-phone/steps.mp3', 'sounds-phone/steps-quiet.mp3', 'sounds-phone/steps-slow.mp3', 'sounds-phone/drone.mp3', 'sounds-phone/bus.mp3', 'sounds-phone/vibration.mp3', 'sounds-phone/whisper.mp3',
  // свой набор звуков «Платы в новогоднюю ночь» – чтобы и он работал без интернета (08.12.2026)
  'sounds-plata/blizzard.mp3', 'sounds-plata/burning-paper.mp3', 'sounds-plata/clock.mp3', 'sounds-plata/cold-drone.mp3', 'sounds-plata/dog-growl.mp3', 'sounds-plata/doorbell.mp3', 'sounds-plata/final.mp3', 'sounds-plata/fireworks.mp3', 'sounds-plata/frozen-door.mp3', 'sounds-plata/heart.mp3', 'sounds-plata/hit.mp3', 'sounds-plata/ice.mp3', 'sounds-plata/kids-laugh.mp3', 'sounds-plata/knock-glass.mp3', 'sounds-plata/music-box.mp3', 'sounds-plata/sleigh-bells.mp3', 'sounds-plata/snow-steps.mp3', 'sounds-plata/static.mp3', 'sounds-plata/whisper.mp3', 'sounds-plata/phone/cold-drone.mp3', 'sounds-plata/phone/frozen-door.mp3', 'sounds-plata/phone/heart.mp3', 'sounds-plata/phone/hit.mp3', 'sounds-plata/phone/knock-glass.mp3', 'sounds-plata/phone/snow-steps.mp3',
];
// Что нужно этой копии сайта: где своих историй нет – без них. Не скачался файл author/ – установка всё равно идёт
// дальше (зрителю он не нужен), докачает «sync»
const NEED = OWN ? SHELL : SHELL.filter((u) => !AUTHOR.includes(u));

const isText = (url) => url.pathname.endsWith('/') || /\.(html|js|mjs|css|json|txt)$/i.test(url.pathname);
const PARALLEL = 6;
const FRESH = SITE + '-new'; // новый код до того, как он весь скачался и поместился (checkCode); между проверками её нет

// Предел на один запрос: зависший не держит проверку и сигнал. AbortSignal.timeout есть не на всех айфонах
function limited(fn, ms = 60000) {
  const c = new AbortController();
  let t = 0;
  const late = new Promise((_, no) => { t = setTimeout(() => { c.abort(); no(new Error('Слишком долго')); }, ms); });
  return Promise.race([fn(c.signal), late]).finally(() => clearTimeout(t));
}

// Выполнить fn для каждого элемента, не больше n одновременно
async function pool(items, n, fn) {
  const list = [...items];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const x = list[i++]; try { await fn(x); } catch (err) { /* дальше */ } }
  }));
}

// Новая версия кода найдена – сказать открытому приложению (оно покажет «Есть новая версия»)
// Говорим не сразу, а когда закончились все идущие проверки файлов: один раз на обновление
let updateReady = false, updateTimer = 0, inflight = 0;
function notifyUpdate() {
  clearTimeout(updateTimer);
  updateTimer = setTimeout(async () => {
    if (inflight > 0) { notifyUpdate(); return; }
    updateReady = true;
    try {
      for (const c of await siteClients()) c.postMessage({ type: 'update-ready' });
    } catch (err) { /* нет окон */ }
  }, 400);
}

// Отличается ли свежий файл из сети от того, что в памяти (сравниваем сам текст: заголовки у GitHub Pages бывают разные у одного файла)
async function differs(oldRes, newRes) {
  try { return (await oldRes.clone().text()) !== (await newRes.clone().text()); } catch (err) { return false; }
}
// «sync» тоже замечает изменённые тексты историй (приложение могло ещё не запросить их само)
async function putText(cache, href, res) {
  const old = await cache.match(href, { ignoreVary: true });
  const changed = old && await differs(old, res);
  await cache.put(href, res.clone());
  if (changed) notifyUpdate();
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Только то, что нужно: тексты кода – проверить свежесть, звуки/шрифты/иконки – только если их ещё нет в памяти.
    // По 6 файлов сразу; полоска загрузки в приложении показывает «N из M».
    let done = 0, failed = null, had = false, twice = true;
    report('shell', 0, NEED.length);
    await pool(NEED, PARALLEL, async (u) => {
      if (failed) return; // установка уже сорвалась: что скачалось – в памяти, остальное возьмёт следующая
      try {
        const url = new URL(u, self.registration.scope);
        const old = await cache.match(url.href, { ignoreVary: true });
        if (old) { had = true; return; } // код, который уже есть, меняет checkCode – весь разом
        const load = () => limited(async (signal) => {
          const r = await fetch(url.href, { cache: 'no-cache', signal });
          if (!r.ok) throw new Error('Ответ ' + r.status);
          await cache.put(url.href, r);
        }, 90000);
        // один сбой не срывает установку: через полторы секунды – ещё раз. Не вышло и так – дальше без вторых попыток
        try { await load(); } catch (err) {
          if (!twice) throw err;
          await new Promise((ok) => setTimeout(ok, 1500));
          try { await load(); } catch (e) { twice = false; throw e; }
        }
      } catch (err) {
        if (!AUTHOR.includes(u) && !(await cache.match(new URL(u, self.registration.scope).href, { ignoreVary: true }))) failed = u;
      } finally { report('shell', ++done, NEED.length); }
    });
    if (failed) throw new Error('Не скачался ' + failed);
    if (had) await checkOnce(true);
    // истории и картинки докачает «sync», о котором приложение просит при каждом запуске – установку им не задерживаем
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && ownCache(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  const type = e.data && e.data.type;
  if (type === 'sync') e.waitUntil(syncStories(e.data.skip || []).catch(() => {}));
  // приложение вернулось на экран (телефон держал его в памяти) – тихо проверить, нет ли новой версии кода
  if (type === 'check') e.waitUntil(checkOnce());
  // приложение только открылось и спрашивает, не нашлась ли уже новая версия
  if (type === 'ask-update' && updateReady && e.source) e.source.postMessage({ type: 'update-ready' });
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Видео перематывается кусками (Range): такие запросы – в сеть, без сети – целиком из памяти
  if (req.headers.has('range')) {
    e.respondWith(fetch(req).catch(() => fromCache(req)));
    return;
  }
  // Картинки, звуки, шрифты – сразу из памяти, а сеть тихо обновляет память в фоне (Виталик 08.12.2026: «фото долго грузятся»:
  // раньше каждое фото сначала ждало сеть до 3 секунд).
  if (req.mode !== 'navigate' && !isText(url)) { e.respondWith(cacheFirst(e, req)); return; }
  // код приложения, страницы и тексты историй – сразу из памяти, свежесть проверяем в фоне
  if (req.mode === 'navigate') updateReady = false; // страница открывается заново – она возьмёт из памяти уже новое
  e.respondWith(staleRevalidate(e, req));
});

// Страница приложения – корень сайта или index.html. Другие страницы (например zvuk.html) хранятся под своим адресом,
// иначе они записались бы в память на место самого приложения и без интернета открывались бы вместо него (06.12.2026)
function isAppPage(req) {
  if (req.mode !== 'navigate') return false;
  const p = new URL(req.url).pathname, base = new URL(self.registration.scope).pathname;
  return p === base || p === base + 'index.html';
}

async function fromCache(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
  if (hit) return hit;
  if (req.mode === 'navigate') {
    const page = await cache.match(new URL('index.html', self.registration.scope).href, { ignoreVary: true });
    if (page) return page;
  }
  return Response.error();
}

// Код и тексты: сразу из памяти, а сеть в фоне проверяет свежесть. Изменился – кладём в память и говорим «есть новая версия»
// (приложение перезапустится само или после нажатия «Обновить»). В памяти нет – из сети.
// Внимание: ответ из памяти можно прочитать только один раз – для сравнения берём его копию ДО того, как отдать странице.
async function staleRevalidate(e, req) {
  const key = isAppPage(req) ? new URL('index.html', self.registration.scope).href : req.url;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(key, { ignoreSearch: true, ignoreVary: true });
  const old = hit ? hit.clone() : null;
  if (hit) inflight++;
  const ask = (signal) => fetch(req.url, { cache: 'no-cache', credentials: 'same-origin', signal }).then(async (res) => {
    if (res.ok && res.status === 200) {
      const changed = old && await differs(old, res);
      if (changed && NEED.some((u) => new URL(u, self.registration.scope).href === key.split(/[?#]/)[0])) { e.waitUntil(checkOnce()); return res; }
      await cache.put(key, res.clone());
      if (changed) notifyUpdate();
    }
    return res;
  });
  const net = hit ? limited(ask).finally(() => { inflight--; }) : ask(); // в памяти нет – страница ждёт сеть сколько нужно
  if (hit) {
    e.waitUntil(net.then(() => {}, () => {}));
    return hit;
  }
  return net.catch(() => fromCache(req));
}

// Проверить все файлы кода (по 6 сразу): изменился хоть один – «есть новая версия». Кладём в память разом и только когда
// скачались все: оборвалось – остаётся прежняя версия целиком, а не смесь старых и новых файлов. Сначала изменённое
// целиком ложится во временную память FRESH: не поместилось – рабочую не трогаем. Поместилось – стираем её (вот и место)
// и кладём в рабочую; отказ и тут – возвращаем прежние файлы
let checking = null;
const checkOnce = (setup) => checking || (inflight++, checking = checkCode(setup).catch(() => {}).finally(() => { inflight--; checking = null; }));
async function checkCode(setup = false) {
  // вышел новый помощник – обновит он: старый не знает новых файлов из его списка. setup – это он и есть
  if (!setup) { try { await limited(() => self.registration.update()); } catch (err) { /* нет сети */ } if (self.registration.installing || self.registration.waiting) return; }
  const cache = await caches.open(CACHE);
  const base = self.registration.scope;
  const texts = NEED.filter((u) => isText(new URL(u, base))), fresh = [], done = [];
  let whole = true;
  await caches.delete(FRESH); // осталась после обрыва
  await pool(texts, PARALLEL, async (u) => {
    if (!whole) return; // один уже не скачался – остальные ни к чему
    whole = await limited(async (signal) => {
      const href = new URL(u, base).href, r = await fetch(href, { cache: 'no-cache', signal });
      if (r.status !== 200) return false;
      await r.clone().text(); // оборвался посередине – ошибка
      const old = await cache.match(href, { ignoreVary: true });
      if (!old || await differs(old, r)) fresh.push({ href, r, old: old && new Response(await old.arrayBuffer(), { headers: old.headers }) });
      return true;
    }).catch(() => false) && whole;
  });
  if (!whole || !fresh.length) return;
  try {
    const temp = await caches.open(FRESH);
    for (const x of fresh) await temp.put(x.href, x.r.clone());
    await caches.delete(FRESH);
    for (const x of fresh) { done.push(x); await cache.put(x.href, x.r); }
  } catch (err) {
    await caches.delete(FRESH);
    for (const x of done) try { await (x.old ? cache.put(x.href, x.old) : cache.delete(x.href)); } catch (e) { /* остальные всё равно вернуть */ }
    return;
  }
  if (fresh.some((x) => x.old)) notifyUpdate();
}

// Сначала память, в фоне обновляем из сети; если в памяти нет – из сети и сохраняем
async function cacheFirst(e, req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
  const net = fetch(req).then(async (res) => {
    if (res.ok && res.status === 200) await cache.put(req, res.clone());
    return res;
  });
  if (hit) {
    e.waitUntil(net.then(() => {}, () => {}));
    return hit;
  }
  return net.catch(() => Response.error());
}

// Докачать всё для историй: stories/index.json → каждая папка → story.txt, assets.json и все картинки из assets.json.
// Уже сохранённые картинки не качаем заново (их обновляет cacheFirst, когда они видны). skip – удалённые истории.
// Сообщить открытому приложению, сколько уже загружено (полоска внизу списка историй)
async function report(stage, done, total, offline = false) {
  try {
    for (const c of await siteClients()) c.postMessage({ type: 'progress', stage, done, total, offline });
  } catch (err) { /* нет окон */ }
}

// Адрес файла из assets.json для докачки: только строка, тот же сайт и путь внутри <scope>stories/ (серии и общие
// папки «../dom-common/…») или <scope>demo/ (демо лежит там). Иначе null – файл пропускается молча (безопасность 22.12.2026)
function assetHref(v, dir, base) {
  if (typeof v !== 'string') return null;
  let u;
  try { u = new URL(v, dir); } catch (err) { return null; }
  if (u.origin !== new URL(base).origin) return null;
  const p = u.pathname;
  return p.startsWith(new URL('stories/', base).pathname) || p.startsWith(new URL('demo/', base).pathname) ? u.href : null;
}

async function syncStories(skip) {
  const cache = await caches.open(CACHE);
  const base = self.registration.scope;
  const skipSet = new Set(skip);
  const folders = ['demo'];
  try {
    const res = await fetch(new URL('stories/index.json', base).href, { cache: 'no-cache' });
    if (res.ok) {
      await putText(cache, new URL('stories/index.json', base).href, res);
      for (const s of await res.json()) if (!skipSet.has(s.id)) folders.push('stories/' + s.folder);
    }
  } catch (err) { report('done', 0, 0, true); return; }
  if (skipSet.has('demo')) folders.shift();

  // всего: тексты историй (по 2 файла на папку) + картинки + файлы приложения, которых ещё нет в памяти
  // по 6 файлов сразу (раньше – по одному, 08.12.2026)
  let done = 0, total = folders.length * 2;
  report('sync', 0, total);
  const files = new Set();
  const texts = [];
  for (const f of folders) for (const name of ['story.txt', 'assets.json']) texts.push([new URL(f + '/', base), name]);
  await pool(texts, PARALLEL, async ([dir, name]) => {
    try {
      const u = new URL(name, dir).href;
      const r = await fetch(u, { cache: 'no-cache' });
      if (r.ok) {
        await putText(cache, u, r);
        if (name === 'assets.json') {
          const map = await r.json();
          if (map && typeof map === 'object') for (const v of Object.values(map)) { const u = assetHref(v, dir, base); if (u) files.add(u); }
        }
      }
    } finally { report('sync', ++done, total); }
  });
  for (const u of NEED) files.add(new URL(u, base).href);
  total += files.size;
  let failed = 0;
  await pool(files, PARALLEL, async (u) => {
    try {
      if (!(await cache.match(u, { ignoreVary: true }))) {
        try {
          const r = await fetch(u);
          if (r.ok && r.status === 200) await cache.put(u, r); else failed++;
        } catch (err) { failed++; /* без сети – в другой раз */ }
      }
    } finally {
      done++;
      if (done % 4 === 0 || done === total) report('sync', done, total);
    }
  });
  report('done', done, total, failed > 0 && failed === files.size);
}
