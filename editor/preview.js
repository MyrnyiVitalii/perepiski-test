// Живая переписка в редакторе (J2a): настоящий экран чата (js/chat.js) в рамке, мост – window.preview.
// Память страницы – своя (useMemory): прогресс и голоса зрителей не читаются и не пишутся.
//
//   await preview.load({ text, files, sounds, carry, votes, settings })  – первый показ и каждая правка; место остаётся.
//     files, sounds – Map или объект «имя → адрес»; адрес – blob:, data: или от страницы редактора. Чего нет – как в прошлый раз.
//     coming – имена файлов, которые ещё едут: вместо них спокойная серая рамка, а не имя файла.
//     quiet – своя история читателя: звук, которого нет в sounds, молчит (как при чтении, author/read.js),
//     а конец «Дальше ещё не написано» – тихой серой плашкой: её пишут прямо сейчас.
//     → { ok: true, line } (line – последнее сообщение на экране) или { ok: false, error, line? } – прежняя переписка на месте.
//   await preview.goTo(line, { quiet })  – показать сообщение этой строки. → { ok, line, exact }; exact: false – условие не пускает,
//     рядом; quiet – место для начала: не выбрано, без рамки и вспышки
//   preview.place()  – строка сообщения посередине экрана (после goTo и нажатия на сообщение – их строка) или null
//   preview.marked()  – строка выбранного (обведённого) сообщения, если его сейчас видно, иначе null
//   preview.on('pick' | 'place', fn)  – fn({ line, scene }): нажали на сообщение | человек перелистал. → функция «отписаться»
//   preview.on('head', fn)  – нажали на шапку чата; fn вернула true – свой список участников не открываем
//   preview.pause()  – чат спрятали: звонок и голосовое молчат. preview.close() – убрать переписку (перед другой серией)
import { useMemory } from '../js/storage.js';

useMemory(); // до загрузки остального: ни один модуль не успеет открыть базу
const mods = Promise.all([import('../js/chat.js'), import('../js/settings.js'), import('../js/parser.js'), import('../js/narrative/format.js'),
  import('../js/narrative/votes.js'), import('../js/storysounds.js'), import('../js/i18n.js'), import('../js/ui.js'), import('./previewrun.js'), import('./shared/testrun.js')])
  .then(([chat, settings, parser, format, votes, sounds, i18n, ui, run, test]) => ({ chat, settings, parser, format, votes, sounds, i18n, ui, run, test }));

// Окошки чата (меню, просмотр фото) закрываются «шагом назад» браузера. В рамке история общая со страницей редактора –
// шаг делаем сами, редактор остаётся на месте
history.pushState = () => {};
history.back = () => { setTimeout(() => window.dispatchEvent(new PopStateEvent('popstate')), 0); };

const root = document.getElementById('app');
const LOAD_MS = 2000, GOTO_MS = 900; // дольше – похоже на круг в тексте
const PLACE_MS = 150;                // лента остановилась – сообщаем место
let cur = null;    // { text, lines, story, run, rec, given } – что на экране
let chat = null;   // ручки чата (openChat)
let asked = null;  // { line, id } – место, о котором спросили (goTo) или которое выбрали нажатием, – пока человек не перелистал
let spot = null;   // { id, top } – сообщение у середины экрана: рамку сузили или картинка загрузилась – оно остаётся на месте
let lastLine = null;
let themed = false; // тема оформления уже поставлена
let mark = null;   // { line, id } – выбранное сообщение: обведено, пока не выберут другое
const subs = { pick: new Set(), place: new Set(), head: new Set() };

// Действия – по очереди: правка, пока открывается чат, ждёт
let queue = Promise.resolve();
function inTurn(fn) {
  const job = queue.then(fn).catch((e) => ({ ok: false, error: e && e.name === 'TestTimeout' ? 'История ходит по кругу: проверьте стрелки «->»' : (e && e.message) || String(e) }));
  queue = job;
  return job;
}

// ---------- Что пришло от редактора ----------
const toMap = (x) => (x instanceof Map || Object.prototype.toString.call(x) === '[object Map]' ? new Map(x) : new Map(Object.entries(x || {})));
// Адреса даёт страница редактора – от неё и считаем (у рамки свой <base>)
const parentBase = (() => { try { return window.parent !== window ? window.parent.document.baseURI : document.baseURI; } catch (e) { return document.baseURI; } })();
const address = (u) => { if (/^synth:/.test(u)) return u; try { return u ? new URL(u, parentBase).href : ''; } catch (e) { return ''; } };

// адреса, которые не открылись: их таблички рисуем сразу, без мигания; список файлов сменился – пробуем снова
const bad = new Set();
let filesKey = '';

function recordOf(m, story, format, given) {
  const files = new Map([...toMap(given.files)].map(([k, v]) => [k, address(v)]));
  const key = JSON.stringify([...files]);
  if (key !== filesKey) { filesKey = key; bad.clear(); }
  const sounds = Object.create(null);
  let n = 0;
  for (const [k, v] of toMap(given.sounds)) { const name = m.sounds.soundName(k), url = address(v); if (name && url && !m.sounds.isUiSound(name)) { sounds[name] = url; n++; } }
  return { id: 'preview', story, format, errors: [], sig: '', date: '', next: null, files: [],
    resolve: (f) => { const u = (f && files.get(f)) || ''; return bad.has(u) ? '' : u; }, sounds: n ? sounds : null };
}

function setSettings(m, given) {
  const s = m.settings.settings;
  for (const k of Object.keys(given || {})) if (Object.prototype.hasOwnProperty.call(s, k) && typeof s[k] === typeof given[k]) s[k] = given[k];
  m.settings.applySettings();
}

// Файл ещё едет – серая рамка на его месте; имя файла – только когда файла правда нет. Экран чата общий со зрителем,
// поэтому табличку «Фото: имя» меняем здесь, до показа кадра
let coming = new Set(), openEnd = '';
const waitSheet = new CSSStyleSheet();
waitSheet.replaceSync('.photo-missing.pv-wait { color: transparent !important; background: rgba(128, 128, 128, .22) !important; border-color: transparent !important; user-select: none; } .bubble.photo .photo-missing.pv-wait { height: min(85vw, 373px); }');
document.adoptedStyleSheets = [...document.adoptedStyleSheets, waitSheet];
waitSheet.insertRule('.endcard.pv-open, .chat.fx-dark .endcard.pv-open { padding: 4px 11px; border: 0; border-radius: 13px; background: rgba(128, 128, 128, .22); cursor: default; }');
waitSheet.insertRule('.endcard.pv-open .end-big, .chat.fx-dark .endcard.pv-open .end-big { font-size: 13px; font-weight: 500; letter-spacing: 0; color: var(--meta); text-shadow: none; animation: none; }');
function markWait() {
  for (const el of root.querySelectorAll('.endcard')) el.classList.toggle('pv-open', !!openEnd && el.textContent.trim() === openEnd);
  for (const el of root.querySelectorAll('.photo-missing')) {
    const wait = coming.has(el.textContent.replace(/^[^:]*:\s*/, ''));
    el.classList.toggle('pv-wait', wait);
    if (wait) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden');
  }
}
new MutationObserver(markWait).observe(root, { childList: true, subtree: true });

// ---------- Лента ----------
const feedEl = () => root.querySelector('.feed');
const listEl = () => root.querySelector('.feed-list');
const logOf = () => (cur ? cur.run.runner.state.log : []);
const infoOf = (id) => { const it = logOf().find((x) => x.id === id); return (it && cur.run.info.get(it)) || null; };
const rowOf = (id) => root.querySelector(`.feed-list > [data-item="${id}"]`);
const rowsNow = () => [...root.querySelectorAll('.feed-list > [data-item]')].filter((el) => el.offsetHeight);
// где строка на экране: верх и низ от верха ленты
function boxOf(row) {
  const f = feedEl().getBoundingClientRect(), r = row.getBoundingClientRect();
  return { top: r.top - f.top, bottom: r.bottom - f.top, height: r.height, view: f.height };
}
const seenRows = () => rowsNow().filter((el) => { const b = boxOf(el); return b.bottom > 0 && b.top < b.view; });
function middleRow() {
  let best = null, dist = Infinity;
  for (const el of seenRows()) {
    const b = boxOf(el), d = Math.max(b.top - b.view / 2, b.view / 2 - b.bottom, 0);
    if (d < dist) { best = el; dist = d; }
  }
  return best;
}
// выбранное сообщение, если его видно
function askedRow() { const row = asked && asked.id ? rowOf(asked.id) : null; return row && seenRows().includes(row) ? row : null; }
const putAt = (row, top) => chat.scroll(feedEl().scrollTop + boxOf(row).top - top);
// рамку спрятали (display: none) – размеров нет: место помним в spot и ставим, когда её покажут
const laidOut = () => !!feedEl() && feedEl().clientHeight > 0;
// размеры, при которых записано место: изменились – прокрутку этого кадра не запоминаем, место вернёт watchSize
let known = '';
const sizeNow = () => `${feedEl().clientWidth}x${feedEl().clientHeight}x${listEl().offsetHeight}`;
function noteSpot() {
  if (!laidOut()) return;
  const row = chat && !chat.atEnd() && (askedRow() || middleRow());
  spot = row ? { id: +row.dataset.item, top: boxOf(row).top } : null;
  known = sizeNow();
}
// сообщение и какое оно по счёту с этой строкой (сцена могла повториться): номера сообщений после правки другие
function keysOf(run) {
  const n = new Map(), out = new Map();
  for (const it of run.runner.state.log) {
    const f = run.info.get(it);
    if (!f) continue;
    n.set(f.line, (n.get(f.line) || 0) + 1);
    out.set(it.id, { line: f.line, nth: n.get(f.line) });
  }
  return out;
}

// Что держать на месте при правке: изменённое сообщение, если оно на экране, иначе выбранное, иначе верхнее видимое; null – низ ленты
function anchorOf(map, changed) {
  if (!chat || chat.atEnd()) return null;
  const keys = keysOf(cur.run), hidden = !laidOut();
  const rows = (hidden ? (spot ? [spot] : []) : seenRows().map((el) => ({ id: +el.dataset.item, top: boxOf(el).top })))
    .map((x) => ({ key: keys.get(x.id), top: x.top })).filter((r) => r.key);
  const is = (r) => (asked && r.key.line === asked.line ? 1 : 0);
  rows.sort((a, b) => (changed(b.key.line) - changed(a.key.line)) || (is(b) - is(a)) || a.top - b.top);
  return () => {
    const now = new Map([...keysOf(cur.run)].map(([id, k]) => [k.line + '|' + k.nth, id]));
    for (const r of rows) {
      const line = map(r.key.line), id = line && now.get(line + '|' + r.key.nth), row = id && rowOf(id);
      if (row && hidden) { chat.scroll(0); spot = { id, top: r.top }; return; }
      if (row) { putAt(row, r.top); return; }
    }
    chat.scroll(null);
  };
}

async function drawChat(m, run, rec, given, text, place) {
  const same = chat && cur && cur.rec.format === rec.format;
  if (chat && !same) { chat.close(); chat = null; }
  cur = { text, lines: m.run.splitLines(text), story: rec.story, run, rec, given };
  if (same) chat.show(rec, run.runner, place);
  else {
    chat = await m.chat.openChat(root, rec, { onExit() {}, onNext() {}, preview: { runner: run.runner, lineOf: (it) => { const f = cur && cur.run.info.get(it); return f ? f.line : 0; } } });
    watchSize();
  }
}

// После перерисовки: место уже известно редактору – о нём не сообщаем
function settled() { noteSpot(); lastLine = placeLine(); drawMark(); }

// Рамка вокруг выбранного сообщения – правилом стиля по номеру: строки ленты перерисовываются, рамка остаётся
const markSheet = new CSSStyleSheet();
document.adoptedStyleSheets = [...document.adoptedStyleSheets, markSheet];
function drawMark() {
  while (markSheet.cssRules.length) markSheet.deleteRule(0);
  if (!mark || !cur) return;
  const is = (it) => { const f = it && cur.run.info.get(it); return !!f && f.line === mark.line; };
  // после правки номера сообщений другие: ищем по строке
  if (!is(logOf().find((x) => x.id === mark.id))) { const it = logOf().filter(is).pop(); mark.id = it ? it.id : 0; }
  if (!mark.id) return;
  const row = `.feed-list > [data-item="${+mark.id}"]`;
  markSheet.insertRule(`${row} :is(.bubble, .sticker), ${row}:not(:has(.bubble, .sticker)) { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 12px; }`);
}
function markedLine() {
  const row = mark && mark.id ? rowOf(mark.id) : null;
  return row && seenRows().includes(row) ? mark.line : null;
}

const load = (given = {}) => inTurn(async () => {
  const m = await mods;
  if (given.settings || !themed) { setSettings(m, given.settings); themed = true; } // и без настроек – тема зрителя: цвета имён и пузырей
  const g = {};
  for (const k of ['files', 'sounds', 'carry', 'votes', 'quiet']) g[k] = k in given ? given[k] : cur ? cur.given[k] : undefined;
  if (typeof (g.votes || {}) === 'string') g.votes = m.votes.parseVotesFile(g.votes, { test: true });
  if (given.coming) coming = new Set(given.coming);
  const text = typeof given.text === 'string' ? given.text : cur ? cur.text : '';
  const format = m.format.detectFormat(text);
  let { story, errors } = format === 2 ? m.format.parseStory2(text) : m.parser.parseStory(text);
  if (g.quiet && !errors.length) {
    openEnd = (await import('../author/info.js')).OPEN_END;
    const own = await import('../author/readrun.js'), has = new Set([...toMap(g.sounds).keys()].map(m.sounds.soundName));
    story = own.hush(own.calm(story), (n) => has.has(m.sounds.soundName(n)));
  }
  if (errors.length || !story.sceneOrder.length) {
    const e = errors[0] || { line: 0, msg: 'В истории нет ни одной главы' };
    return { ok: false, error: (e.line ? `Строка ${e.line}: ` : '') + e.msg, line: e.line || 0 };
  }
  const opts = { carry: g.carry, votes: g.votes }, limit = m.test.deadline(LOAD_MS);
  const rec = recordOf(m, story, format, g);
  let run, place = null, live = 0;
  if (!cur) run = m.run.firstRun(story, opts, limit);
  else {
    const map = m.run.lineMap(cur.text, text), was = cur.lines, now = m.run.splitLines(text);
    const changed = (line) => (now[map(line) - 1] !== was[line - 1] ? 1 : 0);
    run = m.run.sameRun(cur.run, story, opts, map, limit);
    place = anchorOf(map, changed);
    if (mark) { const line = map(mark.line); mark = line ? { line, id: 0 } : null; }
    if (asked) { const line = map(asked.line); asked = line ? { line } : null; }
    // правят текст последнего сообщения с [удалит] – показываем его, а не «Сообщение удалено»
    const log = run.runner.state.log, last = log[log.length - 1], f = last && run.info.get(last);
    if (last && last.vanish && f && was.indexOf(now[f.line - 1]) < 0) live = last.id;
  }
  await drawChat(m, run, rec, g, text, place);
  if (live) chat.live(live);
  markWait();
  settled();
  const log = logOf(), f = log.length ? cur.run.info.get(log[log.length - 1]) : null;
  return { ok: true, line: f ? f.line : 0 };
});

// Показать строку ленты: последняя – внизу, видна целиком – лента стоит, иначе – посередине (высокая – с начала).
// Ответ – сдвинулась ли лента
function showRow(row) {
  if (!laidOut()) {
    if (!row.nextElementSibling) chat.scroll(null); else { chat.scroll(0); spot = { id: +row.dataset.item, top: null }; }
    return true;
  }
  const b = boxOf(row), was = feedEl().scrollTop;
  if (!row.nextElementSibling && b.height < b.view - 16) chat.scroll(null);
  else if (b.top < 0 || b.bottom > b.view) putAt(row, b.height < b.view - 16 ? (b.view - b.height) / 2 : 8);
  return Math.abs(feedEl().scrollTop - was) > 1;
}
// Вспышка – как у сообщения, к которому ведёт цитата, и для плашек тоже
function flash(row) {
  const el = row && (row.querySelector('.bubble, .sticker') || row);
  if (el && el.animate) el.animate([{ boxShadow: '0 0 0 3px var(--accent)' }, { boxShadow: '0 0 0 3px var(--accent)', offset: 0.4 }, { boxShadow: '0 0 0 0 transparent' }], { duration: 1200, easing: 'ease-out' });
}

// Строка ленты для сообщения it, если её сейчас видно по-настоящему: не до [очистить], не в другом чате, не в темноте,
// и текст – этой строки, а не поздней правки [изменить …]
function rowFor(it, target) {
  if (!it) return null;
  const own = it.t !== 'react' && it.t !== 'edit';
  const row = rowOf(own ? it.id : it.target);
  if (!row || (row.closest('.fx-dark') && !row.classList.contains('fx-keep'))) return null;
  if (own && it.t === 'msg' && target.kind === 'node' && target.node.t === 'msg' && logOf().some((x) => x.t === 'edit' && x.target === it.id)) return null;
  return row;
}

const goTo = (line, { quiet = false } = {}) => inTurn(async () => {
  const m = await mods;
  if (!cur || !chat) return { ok: false, error: 'Переписка ещё не открыта' };
  line = Math.floor(+line);
  if (!(line > 0) || line > cur.lines.length) return { ok: false, error: 'Нет такой строки' };
  const target = m.run.targetOf(cur.story, cur.lines, line);
  const again = asked && asked.line === line; // та же строка ещё раз (после правки) – без вспышки
  let run = cur.run, it = m.run.itemOf(run, target), atBtn = m.run.atChoice(run, target), row = rowFor(it, target), moved = false, exact = true;
  if (!row && !atBtn) {
    run = m.run.runTo(cur.run, target, m.test.deadline(GOTO_MS));
    if (!run) return { ok: false, error: 'До этого места не дойти: к главе нет стрелок или её закрывает условие «если …»' };
    cur.run = run;
    exact = run.exact;
    chat.show(null, run.runner, null);
    moved = true;
    it = m.run.itemOf(run, target); atBtn = m.run.atChoice(run, target);
    row = rowFor(it, target) || (atBtn ? null : rowsNow().pop());
  }
  if (row) {
    const id = +row.dataset.item;
    chat.live(id);
    row = rowOf(id) || row;
    if (showRow(row)) moved = true;
    if (!quiet && (moved || !again)) flash(row);
  } else chat.scroll(null);
  const f = row ? infoOf(+row.dataset.item) : null;
  asked = quiet ? null : { line, id: row ? +row.dataset.item : 0 };
  mark = asked && row && f && exact ? { line: f.line, id: asked.id } : null;
  settled();
  return { ok: true, line: f ? f.line : line, exact };
});

function placeLine() {
  if (!cur || !chat) return null;
  if (asked) return asked.line;
  const row = middleRow();
  return row ? +row.dataset.line || null : null;
}
const sceneAt = (line) => {
  let best = null;
  for (const k of cur.story.sceneOrder) { const s = cur.story.scenes[k]; if (s.line <= line && (!best || s.line >= best.line)) best = s; }
  return best ? best.key : cur.story.sceneOrder[0];
};
const emit = (name, line) => { for (const fn of [...subs[name]]) { try { fn({ line, scene: sceneAt(line) }); } catch (e) { console.error(e); } } };

// ---------- Человек листает и нажимает ----------
let placeTimer = 0;
function placeSoon() {
  clearTimeout(placeTimer);
  placeTimer = setTimeout(() => {
    const line = placeLine();
    if (line === null || line === lastLine) return;
    lastLine = line;
    emit('place', line);
  }, PLACE_MS);
}
const moved = (e) => { if (e.target.closest && e.target.closest('.chat')) asked = null; };
for (const ev of ['pointerdown', 'wheel', 'touchmove', 'keydown']) root.addEventListener(ev, moved, { capture: true, passive: true });
root.addEventListener('scroll', (e) => { if (e.target === feedEl()) { if (!laidOut() || known === sizeNow()) noteSpot(); placeSoon(); } }, { capture: true, passive: true });

// Нажатие на сообщение – его строка. Спойлер, ▶, фото и двойной тап работают, как в чате; аватарка – профиль, не выбор
let downAt = 0;
root.addEventListener('pointerdown', () => { downAt = performance.now(); }, { capture: true, passive: true });
root.addEventListener('click', (e) => {
  if (e.target.closest('.top-titles') && [...subs.head].some((fn) => fn())) { e.stopPropagation(); return; }
  placeSoon();
  const row = e.target.closest('.feed-list > [data-item]');
  if (!cur || !row || !e.target.closest('.bubble, .sticker, .sys, .outvoice, .endcard') || e.target.closest('.ava, .end-btns')) return;
  if (performance.now() - downAt > 450 || String(window.getSelection() || '')) return; // долгое нажатие – меню; выделяют текст
  const line = +row.dataset.line;
  if (!line) return;
  asked = { line, id: +row.dataset.item };
  mark = { line, id: asked.id };
  drawMark();
  // дальше держим выбранное, а не низ: догрузятся картинки – оно не уедет с экрана
  chat.scroll(feedEl().scrollTop); noteSpot();
  lastLine = line;
  emit('pick', line);
}, { capture: true });

// Рамку сузили, картинка загрузилась: чат сам держит только низ, середину держим здесь
let sizes = null;
function watchSize() {
  if (sizes) sizes.disconnect();
  sizes = new ResizeObserver(() => {
    if (!chat || !laidOut()) return;
    known = sizeNow();
    const row = !chat.atEnd() && spot && rowOf(spot.id);
    if (!row) return;
    if (spot.top === null) { showRow(row); noteSpot(); } else if (Math.abs(boxOf(row).top - spot.top) > 1) putAt(row, spot.top);
  });
  feedEl().style.overflowAnchor = 'none'; // место держим сами, иначе браузер поправляет его ещё раз
  sizes.observe(feedEl()); sizes.observe(listEl());
}

// Адрес есть, а файл не открылся – табличка с именем вместо дырки
root.addEventListener('error', async (e) => {
  const el = e.target;
  if (!el || !/^(IMG|VIDEO)$/.test(el.tagName)) return;
  bad.add(el.src);
  const { t } = (await mods).i18n;
  if (el.closest('.ava')) {
    const a = el.closest('.ava');
    a.textContent = (String(a.dataset.who || '').trim()[0] || '?').toUpperCase();
    a.style.background = '#607d8b';
    return;
  }
  const box = el.closest('.photo-spoiler, .video-box') || el;
  if (!box.isConnected) return;
  const row = box.closest('[data-item]'), it = row && logOf().find((x) => x.id === +row.dataset.item);
  const miss = document.createElement('div');
  miss.className = 'photo-missing';
  miss.textContent = `${t(el.tagName === 'VIDEO' ? 'video' : 'photo')}: ${(it && it.file) || el.dataset.file || ''}`;
  box.replaceWith(miss);
}, { capture: true });

function close() {
  return inTurn(async () => {
    const m = await mods;
    clearTimeout(placeTimer);
    if (sizes) { sizes.disconnect(); sizes = null; }
    if (chat) chat.close();
    chat = null; cur = null; asked = null; mark = null; spot = null; lastLine = null; bad.clear();
    drawMark();
    document.querySelectorAll('.sheet-back, .menu-back, .viewer, .scene-cover, .intro, .scene-cut, .call-banner, .dlg-back, .heroes-page').forEach((el) => el.remove());
    m.ui.clearOverlays();
    root.replaceChildren();
    return { ok: true };
  });
}

window.preview = {
  load, goTo, place: placeLine, marked: markedLine, close,
  pause: () => { if (chat) chat.pause(); },
  on: (name, fn) => { if (!subs[name]) throw new Error('Нет такого события: ' + name); subs[name].add(fn); return () => subs[name].delete(fn); },
};
