// Окно редактора: ключ доступа, список серий формата 2 по сериалам, схема сериала, схема серии,
// панель сцены («как в чате», текст и его правка – E2), весь текст серии. Движок истории – ../js/ (тот же, что у приложения);
// помощник отдаёт и его, и эти файлы из git сайта; схема и раскладка – ./shared/ (те же модули, что в тестах и у помощника).
import * as format from '../js/narrative/format.js';
import * as parser from '../js/parser.js';
import { StoryRunner } from '../js/narrative/runner.js';
import { replay } from '../js/narrative/saves.js';
import { clampVar } from '../js/narrative/state.js';
import { T } from './texts.js';
import { h, clear, srcSpan } from './dom.js';
import { takeToken, get, post, upload } from './api.js';
import { buildEpisodeMap, voteOf } from './shared/mapmodel.js';
import { buildSeries } from './shared/seriesmodel.js';
import { splitDoc } from './shared/lines.js';
import { sceneSpans } from './shared/markup.js';
import { drawMap, mapLegend, viewOf, setView } from './tree.js';
import { drawOutline, outlineAt } from './outline.js';
import { drawSeries } from './series.js';
import { drawScene } from './scene.js';
import { placeProblems, statsLine } from './shared/problems.js';
import { drawProblems } from './problems.js';
import { openTest } from './test-mode.js';
import { openEditor } from './edit.js';
import { defaultCarry, deadline, TestTimeout, ACTION_MS } from './shared/testrun.js';
import { sceneItems, renameBlock } from './shared/patch.js';
import { chatRows, sceneInfo } from './shared/chatview.js';
import { makeSession } from './session.js';
import { drawPage } from './page.js';
import { makeTreeActs } from './tree-acts.js';
import { decisionsChanged, releasedMsg } from './shared/released.js';
import { runOps } from './shared/verify.js';
import { treeOp } from './shared/treeops.js';
import { targetsFor, intent } from './shared/tree-intents.js';
import { drawChoice } from './optcard.js';
import { optionView } from './shared/optionops.js';
import { flagReaders } from './shared/condwords.js';
import { drawMedia } from './mediascreen.js';
import { MT } from './media-texts.js';
import { usesOf, heroOf } from './shared/mediause.js';
import { rowOps, wrapLike, lastWriter, placeOk } from './shared/rowacts.js';
import { innerNode } from './shared/kinds.js';
import { drawNewStory, drawNewEpisode, createStory, uploadPhoto } from './newstory.js';
import { drawPeople } from './people.js';
import { nameLeft } from './shared/peopleops.js';
import { NT } from './new-texts.js';
import { makeWays } from './ways.js';
import { makeLive } from './livechat.js';
import { targetOf } from './previewrun.js';

const $ = (id) => document.getElementById(id);
const token = takeToken();
let groups = [];
let view = null;       // { kind: 'series', name } | { kind: 'episode', id, tab, scene }
let mapApi = null;
let seriesApi = null;   // схема сериала на экране: { counts, width }
const cache = new Map(); // id → { e, text, parsed, model, lines, spans }
const checks = new Map(); // сериал (строчными) → { key, result } – последний ответ проверки (E5)
let checkSeq = 0;
let engineSha = '';
let mediaSha = '';      // для какого нового движка картинки уже взяты заново
const runApi = { StoryRunner, replay, clampVar }; // движок для теста (E6)
let test = null;        // { id, ui } – открытый тест серии
let writable = false;   // помощник умеет записывать (в настройках включено, всё в порядке)
let draft = null;       // { id, key, ed } – открытое поле правки (одно на окно)
let draftSeq = 0;
let sceneApi = null;    // { box, chat } панели сцены
let writing = false, polling = false;
const unlocked = new Map(); // серии, с которых сняли замок, → статус, для которого сняли; до закрытия окна. Статус другой – замок снова закрыт
let ses = null;         // K1: несохранённые правки открытой серии (editor/session.js)
let pageApi = null;     // K1: страница сцены «как в чате»
let inlineApi = null;   // R13: строки сцены поверх карточки дерева (те же правки, что на странице)
let mediaApi = null;    // K8: экран «Звуки и картинки»
let ways = null;        // J2б: переключатель «Переписка | Редактор | Рядом»
let live = null;        // J2б: живая переписка (editor/livechat.js)
let following = false;  // редактор идёт за чатом: выбор строки обратно в чат не посылаем
let newApi = null;      // R14: экраны «Новая история», «Новая серия», «Герои»

start();

async function start() {
  if (!token) { message(T.noToken, 'warn'); return; }
  message(T.loading);
  try {
    const ping = await get('/api/ping?dirty=0', token);
    if (ping.updated || ping.outdated) editorUpdated();
    footer(ping);
    if (ping.engine && /^[0-9a-f]{40}$/.test(ping.engine.sha)) $('foot').append(h('span', { className: 'foot-engine', text: T.engine(ping.engine.ref, ping.engine.sha) })); // окно не широкое – вверху места нет
    if (ping.engine && /^[0-9a-f]{40}$/.test(ping.engine.sha)) {
      $('engine').textContent = T.engine(ping.engine.ref, ping.engine.sha);
      engineSha = ping.engine.sha;
    } else $('engine').textContent = T.engineNone;
    writable = ping.readOnly === false && !!engineSha;
    topBar();
    groups = await get('/api/stories', token);
    list();
  } catch (e) {
    message(e.status === 401 ? T.noToken : T.error(e.message), 'warn');
    return;
  }
  // страница жива – помощник не закрывается (он выходит через 10 минут без запросов)
  // движок помощника сменился – картинки старого движка больше не нужны
  // dirty – есть ли несохранённые правки: с ними ярлык новой версии не закроет это окно
  // связь проверяем каждые 20 с и сразу, когда окно снова видно: пропал помощник – «Нет связи» не позже чем через минуту,
  // без щелчка (QA K4; спрятанную вкладку браузер будит не чаще раза в минуту)
  const pingNow = () => {
    const dirty = !!((draft && draft.ed.dirty()) || (ses && ses.dirty));
    get('/api/ping?dirty=' + (dirty ? 1 : 0), token).then((p) => {
      if (p && (p.updated || p.outdated)) editorUpdated();
      if (p && p.engine && p.engine.sha !== engineSha && p.engine.sha !== mediaSha) { mediaSha = p.engine.sha; dropMedia(''); live.refresh(); }
    }, () => linkLost());
  };
  setInterval(pingNow, 20000);
  window.addEventListener('focus', pingNow);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pingNow(); });
  window.addEventListener('editor-updated', editorUpdated);
  // файл поменяли в VS Code или другой чат – показываем новый текст без перезапуска
  setInterval(poll, 10000);
  window.addEventListener('focus', poll);
  window.addEventListener('pagehide', () => { if (draftTimer) flushDraft(ses, true); });
  window.addEventListener('beforeunload', (e) => { if ((draft && draft.ed.dirty()) || (ses && ses.dirty)) e.preventDefault(); });
  document.addEventListener('keydown', keys);
  // перерисовка – только если поменялась ширина окна (схемы зависят только от неё); лишний resize при загрузке
  // перерисовывал схему прямо под щелчком
  let timer = 0, lastW = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastW) return;
    lastW = window.innerWidth;
    clearTimeout(timer);
    timer = setTimeout(redraw, 200);
  });
  // Esc закрывает панель сцены, фокус – обратно на карточку; панели нет – закрывает тест
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || $('app').dataset.way === 'chat') return; // редактор спрятан – закрывать нечего
    // K8: экран «Звуки и картинки» – Esc назад (поля загрузки и вопрос ловят Esc сами)
    if (view && view.media && !e.defaultPrevented && !$('ask') && !document.querySelector('[data-act="menu"]')) {
      const b = document.querySelector('[data-act="md-back"]');
      if (b) { e.preventDefault(); b.click(); }
      return;
    }
    // страница сцены: Esc – назад к схеме (поле правки и меню ловят Esc сами)
    if (view && view.page && !e.defaultPrevented && !$('ask') && !document.querySelector('[data-act="menu"]') && !(pageApi && pageApi.editing())) {
      const b = document.querySelector('[data-act="pg-back"]');
      if (b) { e.preventDefault(); b.click(); }
      return;
    }
    if (!$('panel')) {
      if (!$('test')) return;
      closeTest();
      const b = document.querySelector('[data-act="test-start"]');
      if (b) b.focus({ preventScroll: true });
      return;
    }
    if (!leaveDraft()) return;
    const key = view && view.scene;
    if (view) view.scene = null;
    closePanel();
    const card = key ? [...document.querySelectorAll('.map .card')].find((g) => g.dataset.key === key) : null;
    if (card) card.focus();
  });
}

function message(text, kind) {
  closePanel();
  clear($('main')).append(h('p', { className: 'msg' + (kind ? ' ' + kind : ''), text }));
}

// Связь с помощником пропала: сразу полоса сверху; старая строка про чужую правку больше не верна – убрать
function linkLost() {
  if (noteNow && noteNow.stale) note(null);
  if (!updated) banner(T.gone);
}

// Ярлык запустил новую версию редактора: это окно – старое; правки остаются в черновике
let updated = false;
function editorUpdated() {
  if (updated) return;
  updated = true;
  banner(T.updated);
}

function banner(text) {
  const old = document.querySelector('.banner');
  if (old) old.remove();
  $('app').prepend(h('div', { className: 'banner', role: 'alert', text }));
}

function footer(ping) {
  const parts = ping.readOnly === false ? [] : [T.viewOnly];
  for (const r of ping.reasons || []) if (r && !parts.includes(r)) parts.push(r);
  const p = ping.published;
  parts.push(p && p.ok ? T.pubInfo(p.ref, p.sha, p.date) : T.pubNone);
  clear($('foot')).append(h('span', { text: parts.join(' · ') }));
}

const shortTitle = (e) => String(e.title).replace(/^.*?серия\s*\d+\s*[:.]\s*/i, '') || e.title;

function list() {
  drawSide();
  message(groups.length ? T.pick2 : writable ? NT.empty : T.noStories);
  // черновики прошлого раза (окно закрылось, компьютер выключился, редактор обновился) – сразу на первом экране
  const left = groups.flatMap((g) => g.episodes.map((e) => ({ g, e }))).filter((x) => x.e.draft);
  if (!left.length) return;
  $('main').prepend(h('section', { className: 'drafts-left', role: 'status' },
    h('h3', { text: T.draftsLeft }),
    h('ul', null, left.map(({ g, e }) => h('li', null,
      h('button', { className: 'tb', type: 'button', 'data-act': 'open-draft', 'data-id': e.id, text: T.draftsOpen(g.series, e.n, shortTitle(e)), onClick: () => { if (leaveDraft()) { note(null); openEpisode(e); } } }),
      h('span', { className: 'drafts-at', text: T.draftsAt(e.draft.savedAt) }))))));
}

function drawSide() {
  const side = clear($('side'));
  side.append(h('h2', { className: 'side-title', text: T.series }));
  if (!groups.length) side.append(h('p', { className: 'empty', text: writable ? NT.empty : T.noStories })); // R14: и кнопка «Новая история» внизу
  for (const g of groups) {
    side.append(h('section', { className: 'series' },
      h('button', { className: 'series-btn', type: 'button', 'data-series': g.series, onClick: () => { if (leaveDraft()) openSeries(g); } },
        h('span', { className: 'sn', text: g.series }), h('span', { className: 'sw', text: T.wholeSeries })),
      h('ul', null, g.episodes.map((e) => h('li', null,
        h('button', { className: 'ep', type: 'button', 'data-id': e.id, onClick: () => { if (leaveDraft()) { note(null); openEpisode(e); } } },
          h('span', { className: 'n', text: e.n ? String(e.n) : '–' }),
          h('span', { className: 't', text: shortTitle(e) }),
          e.published && e.published.state === 'yes' ? h('span', { className: 'pub', text: T.published }) : null,
          e.dirty ? h('span', { className: 'dot', title: T.dirty }) : null,
        )))),
      writable ? h('button', { className: 'side-ep-new', type: 'button', 'data-act': 'new-episode', 'data-series': g.series, text: '+ ' + NT.newEpisode, onClick: () => openNewEpisode(g) }) : null));
  }
  // K8: «Звуки и картинки» – внизу слева, для открытой серии (или первой серии сериала)
  // R14: «Новая история» и «Герои» – там же
  side.append(h('div', { className: 'side-foot' },
    writable ? h('button', { className: 'side-new', type: 'button', 'data-act': 'new-story', onClick: () => openNew() }, h('span', { className: 'side-new-ic', 'aria-hidden': 'true', text: '+' }), NT.newStory) : null,
    groups.length ? h('button', { className: 'side-new side-people', type: 'button', 'data-act': 'open-people', onClick: () => openPeople() }, h('span', { className: 'side-new-ic', 'aria-hidden': 'true', text: '◉' }), NT.people) : null,
    groups.length ? h('button', { className: 'side-media', type: 'button', 'data-act': 'open-media', title: MT.sideTip, onClick: () => openMedia(null) },
      h('span', { className: 'side-media-ic', 'aria-hidden': 'true', text: '♪' }), MT.side) : null));
}

function mark(sel) {
  for (const b of document.querySelectorAll('.ep')) b.classList.toggle('on', sel.id === b.dataset.id);
  for (const b of document.querySelectorAll('.series-btn')) b.classList.toggle('on', sel.series === b.dataset.series);
}

// Серия: текст с помощника, разбор движком, схема (кэш по sha файла)
async function load(e) {
  const c = cache.get(e.id);
  if (c && c.e.sha === e.sha) { c.e = e; return c; }
  const data = await get('/api/file?id=' + encodeURIComponent(e.id), token);
  const lines = data.text.replace(/^\uFEFF/, '').split(/\r?\n/);
  e.sha = data.sha; // файл успели изменить после списка – правим и проверяем то, что показываем
  const item = { e, text: data.text, lines, parsed: null, model: null, spans: [], readOnly: data.readOnly !== false, undo: data.undo === true, undoNo: typeof data.undoNo === 'string' ? data.undoNo : '', vscode: data.vscode || '' };
  if (format && parser && e.bad !== 'parse') {
    try {
      item.parsed = format.parseStory2(data.text);
      item.model = buildEpisodeMap(item.parsed.story, { lines, errors: item.parsed.errors });
      item.spans = sceneSpans(splitDoc(data.text), parser.sceneKey);
    } catch { item.model = null; }
  }
  cache.set(e.id, item);
  return item;
}

// ---- Проверка сериала (E5): ответ помощника (analyzeSeries движка в отдельном потоке, там же кэш) ----
const seriesOf = (e) => groups.find((g) => g.episodes.some((x) => x.id === e.id)) || null;
const shaKey = (g) => g.episodes.map((x) => x.id + ':' + x.sha).join('|');
const cachedCheck = (g) => { const c = checks.get(String(g.series).toLowerCase()); return c && c.key === shaKey(g) ? c.result : null; };
const pending = new Map(); // сериал → { key, promise } – запрос уже ушёл, второй такой же не шлём
async function checkSeries(g) {
  const hit = cachedCheck(g);
  if (hit) return hit;
  const name = String(g.series).toLowerCase(), key = shaKey(g);
  const p = pending.get(name);
  if (p && p.key === key) return p.promise;
  // Помощник проверил ровно те тексты, что на экране? (shas – что он прочитал с диска; другой текст – итог не наш)
  const same = (r) => { const s = r.shas || {}; return g.episodes.every((x) => !(x.id in s) || key.includes(x.id + ':' + s[x.id])); };
  // 409 – проверку заменила новая (текст записали ещё раз, другое окно): спрашиваем снова
  const ask = async () => {
    for (let i = 0; ; i++) {
      try {
        const r = await post('/api/check', token, { series: g.series });
        if (same(r)) return r;
        poll(); // файл на диске уже другой – окно обновит серию и спросит проверку заново
        throw Object.assign(new Error(T.checkStale), { status: 409 });
      } catch (err) {
        if (err.status !== 409 || i >= 3 || !groups.includes(g)) throw err; // список уже новый – спросит другой запрос
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  };
  const promise = ask().then((r) => {
    checks.set(name, { key, result: r });
    return r;
  }).finally(() => { if (pending.get(name) && pending.get(name).promise === promise) pending.delete(name); });
  pending.set(name, { key, promise });
  return promise;
}
// Проверить в фоне и, если пользователь всё ещё здесь, перерисовать
function checkLater(g, still, redrawFn, failFn) {
  const seq = ++checkSeq;
  checkSeries(g).then(() => { if (seq === checkSeq && still()) redrawFn(); }, (err) => {
    if (seq !== checkSeq || !still()) return;
    failFn(err.message);
  });
}
// Почему серия не проверена: { reason, errors } из ответа помощника (или по списку серий, пока ответа нет) или null
function skipOf(e, r) {
  const s = r && Array.isArray(r.skipped) ? r.skipped.find((x) => x && x.id === e.id) : null;
  if (s) return { reason: T.badShort[s.reason] ? s.reason : 'gone', errors: s.errors || 0 };
  return e.bad ? { reason: e.bad, errors: 0 } : null;
}
const skipLine = (e, sk) => T.notChecked(e.n, shortTitle(e), T.bad[sk.reason]);
const countSev = (list) => ({ E: list.filter((p) => p.sev === 'E').length, W: list.filter((p) => p.sev === 'W').length });

async function openSeries(g) {
  closeTest();
  view = { kind: 'series', name: g.series };
  updateTop();
  mark({ series: g.series });
  message(T.loading);
  const eps = [];
  for (const e of g.episodes) {
    // серия не открылась – всё равно блок на схеме, с причиной
    const ep = { id: e.id, n: e.n, title: e.title, model: null, published: e.published, why: T.bad[e.bad] || '' };
    if (e.bad !== 'encoding') {
      try { ep.model = (await load(e)).model; } catch { ep.why = T.bad.gone; }
    }
    if (!ep.model && !ep.why) ep.why = T.noMapShort;
    eps.push(ep);
  }
  if (!view || view.kind !== 'series' || view.name !== g.series) return;
  const ser = buildSeries(eps);
  const host = h('div', { className: 'serieswrap' });
  clear($('main')).append(
    h('div', { className: 'head' }, h('h2', { text: T.seriesHead(g.series) }), h('p', { className: 'meta', text: T.seriesMeta(eps.length) })),
    host);
  const onEpisode = (id) => { const e = g.episodes.find((x) => x.id === id); if (e) openEpisode(e); };
  // значки проверки на блоках серий: ошибок / предупреждений по каждой серии; пропущенная – «не проверена: …»
  const countsOf = (r) => new Map(g.episodes.map((x) => {
    const sk = skipOf(x, r);
    return [x.id, sk ? { E: sk.errors, W: 0, skip: T.badShort[sk.reason] } : countSev(r.problems.filter((p) => p.file === x.id))];
  }));
  const done = cachedCheck(g);
  const map = seriesApi = drawSeries(host, ser, { onEpisode, counts: done ? countsOf(done) : null });
  if (!done) {
    checkLater(g, () => view && view.kind === 'series' && view.name === g.series && host.isConnected,
      () => map.counts(countsOf(cachedCheck(g))), () => map.counts(null));
  }
}

async function openEpisode(e, tab) {
  if (test && test.id !== e.id) closeTest();
  setTimeout(poll, 0); // список мог устареть
  dropMedia(e.id); // картинки другой серии больше не нужны
  view = { kind: 'episode', id: e.id, tab: tab || 'map', scene: null, hl: null, page: null, mark: null };
  updateTop();
  mark({ id: e.id });
  if (e.bad === 'encoding') { message(skipLine(e, { reason: 'encoding' }), 'warn'); live.show({ id: e.id, why: T.liveNo(T.bad.encoding) }); return; }
  message(T.loading);
  let it;
  try { it = await load(e); } catch (err) { message(T.error(err.message), 'warn'); if (view && view.id === e.id) live.show({ id: e.id, why: T.error(err.message) }); return; }
  if (!view || view.id !== e.id) return;
  renderEpisode(it);
}

// keep – не прокручивать наверх (перерисовка после проверки, «Показать»)
// Проблемы этой серии из готовой проверки сериала (или null, пока проверки нет)
function placedOf(it) {
  const g = seriesOf(it.e);
  const checked = g && it.parsed ? cachedCheck(g) : null;
  if (!checked) return null;
  const at = { story: it.parsed.story, spans: it.spans, model: it.model };
  const skip = skipOf(it.e, checked);
  // серию проверка пропустила: вместо её итога – ошибки разбора текста (их страница нашла сама)
  const own = skip ? it.parsed.errors.map((x) => ({ code: x.code || 'S1', sev: 'E', file: it.e.id, line: x.line, msg: x.msg })) : [];
  return { checked, skip, placed: placeProblems(checked.problems.concat(own), it.e.id, at) };
}

function episodeMeta(it, pc) {
  const e = it.e;
  const meta = [T.lines(it.lines.length)];
  if (it.parsed) {
    const p = it.parsed;
    meta.unshift(T.scenes(p.story.sceneOrder.length), p.errors.length ? T.parseErr(p.errors.length) : T.parseOk);
  } else if (e.bad) meta.unshift(T.bad[e.bad] || T.viewOnly);
  if (pc && pc.skip) meta.push(T.notCheckedMeta);
  else if (pc) { const c = countSev(pc.placed.list); meta.push(T.checkMeta(c.E, c.W)); }
  if (it.readOnly || !writable) meta.push(T.viewOnly);
  if (lockOf(e) !== 'yes') meta.push(lockOf(e) === 'no' ? T.notPublished : T.publishedUnknown);
  else meta.push(T.published);
  if (e.dirty) meta.push(T.dirty);
  return meta.join(' · ');
}

function renderEpisode(it, keep) {
  it = shown(it); // K1: несохранённые правки окна – их и показываем
  applyWay();
  liveShow(it);
  if (inlineApi) { inlineApi.close(!!view.inline); inlineApi = null; }
  if (mediaApi) { mediaApi.close(); mediaApi = null; }
  if (newApi) { newApi.close(); newApi = null; }
  const sm = document.querySelector('.side-media');
  if (sm) sm.classList.toggle('on', !!view.media);
  const sp = document.querySelector('.side-people');
  if (sp) sp.classList.toggle('on', !!view.people && !view.media);
  if (view.media) { renderMedia(it); return; }
  if (view.people) { renderPeople(it); return; }
  if (view.page) { renderPage(it, keep); return; }
  const e = it.e;
  const g = seriesOf(e);
  const pc = placedOf(it);
  const placed = pc ? pc.placed : null;
  const tab = it.model ? view.tab : 'text';
  const tabs = it.model ? h('div', { className: 'tabs', role: 'tablist' },
    h('button', { className: 'tab' + (tab === 'map' ? ' on' : ''), type: 'button', role: 'tab', onClick: () => { view.tab = 'map'; renderEpisode(it); }, text: T.tabMap }),
    h('button', { className: 'tab' + (tab === 'text' ? ' on' : ''), type: 'button', role: 'tab', onClick: () => { if (!leaveDraft()) return; view.tab = 'text'; closePanel(); renderEpisode(it); }, text: T.tabText }),
    canTest(it) ? h('button', { className: 'run-btn', type: 'button', 'data-act': 'test-start', onClick: () => startTest(it, null), text: T.testStart }) : null,
    writable && it.undo && !it.draftView ? h('button', { className: 'tb undo', type: 'button', 'data-act': 'undo', onClick: () => undoLast(it), text: T.undo }) : null) : null;
  const prevTop = $('main').scrollTop;
  const main = clear($('main'));
  const metaEl = h('p', { className: 'meta', text: episodeMeta(it, pc) });
  main.append(h('div', { className: 'head' }, h('h2', { text: T.episode(e.n, shortTitle(e)) }), metaEl, tabs));
  if (!it.parsed && e.bad) main.append(h('p', { className: 'msg warn', text: skipLine(e, skipOf(e)) }));
  if (!it.model && e.bad !== 'parse' && format) main.append(h('p', { className: 'msg warn', text: T.noMap }));
  if (tab === 'map') {
    const host = h('div', { className: 'mapwrap' });
    const editable = writable && !it.readOnly && !e.bad;
    main.append(host, mapLegend(() => renderEpisode(it, true), editable));
    mapApi = drawMap(host, it.model, it.parsed.story, { id: e.id, onScene: (key, line, n) => { if (draft && draft.key === key) return; if (!leaveDraft()) return; if (n && !(test && test.id === e.id && test.ui)) { pageFromTree(it, key, line, n); return; } /* идёт тест – сцена панелью поверх него */ view.hl = line || null; openScene(it, key); }, onEmpty: () => { if (!view.scene || !leaveDraft()) return; view.scene = null; view.hl = null; closePanel(); }, selected: view.scene, counts: placed ? placed.byScene : null,
      onRow: editable ? (n, item) => { if (!leaveDraft()) return true; view.inline = { node: n.id, item }; return openInline(it); } : null,
      // R13: картинки и ▶ у строк; «Заменить», «Убрать» – те же действия строки, что на странице сцены
      media: { url: (f) => mediaOf(e.id)(f), play: (name, el) => playTree(name, e.id, el),
        pick: editable ? (n, item, act) => { if (!leaveDraft()) return; view.inline = { node: n.id, item: null, act: { item, act } }; openInline(it); } : null,
        moveRow: editable ? (from, to) => { if (leaveDraft()) moveRowTo(it, from.key, from.item, to); } : null },
      at: atNow(it),
      acts: editable ? makeTreeActs({ released: lockOf(e) !== 'no', onNote: (text, warn) => note({ text, warn }), engine: engineApi, text: () => (ses && ses.id === e.id ? ses.text : null), apply: (op, f) => treeApply(op, f), refuse: (st) => (ses && ses.id === e.id ? releasedNo(e, ses.base, st) : null) }) : null });
    if (test && test.id === e.id && test.ui) test.ui.highlight();
    if (view.scene) openScene(it, view.scene);
    if (view.inline) openInline(it);
  } else {
    mapApi = null;
    main.append(h('ol', { className: 'src' }, it.lines.map((l, i) => {
      const t = l.trim();
      const cls = /^==.*==$/.test(t) ? 'scene' : t.startsWith('//') ? 'comment' : t.startsWith('?') ? 'option' : t.startsWith('[') ? 'cmd' : '';
      return h('li', { className: cls + (view.hl === i + 1 ? ' hl' : '') }, srcSpan(l, T.bidiTip));
    })));
  }
  // список сцен слева: на схеме – перейти к сцене (открыта панель – показать сцену и в ней), в тексте – к строке сцены
  drawOutline(it, (key) => {
    selectAt(it, key);
    if (tab === 'map') { if (view.scene && view.scene !== key) { if (!leaveDraft()) return; view.hl = null; openScene(it, key); } mapApi.show(key); return; }
    const sp = it.spans.find((x) => x.key === key), li = sp ? main.querySelectorAll('.src li')[sp.header] : null;
    if (li) li.scrollIntoView({ block: 'start' });
  });
  // панель проблем: из памяти или «Проверяю…»; ответ пришёл – список, значки на карточках и строка сверху
  // обновляются на месте (схема и выбранная карточка не перерисовываются)
  if (it.parsed && g) {
    const pr = h('section', { className: 'problems', 'aria-live': 'polite' });
    main.append(pr);
    const show = (p) => showProblem(it, p);
    const fill = (x) => {
      const st = (x.checked.stats.episodes || []).find((s) => s && s.file === e.id);
      drawProblems(pr, {
        placed: x.placed, skipped: x.skip ? skipLine(e, x.skip) : '', stopped: !!(st && st.stopped),
        stats: x.skip ? '' : statsLine(x.checked.stats, e.id, e.n, x.checked.ms),
        notes: g.episodes.filter((o) => o.id !== e.id && skipOf(o, x.checked)).map((o) => skipLine(o, skipOf(o, x.checked))),
      }, show);
    };
    if (pc) fill(pc);
    else {
      drawProblems(pr, { loading: true }, show);
      checkLater(g, () => view && view.kind === 'episode' && view.id === e.id && pr.isConnected, () => {
        const x = placedOf(it);
        if (!x) return;
        metaEl.textContent = episodeMeta(it, x);
        if (mapApi && tab === 'map') mapApi.counts(x.placed.byScene);
        fill(x);
      }, (msg) => drawProblems(pr, { error: msg }, show));
    }
  }
  main.scrollTop = keep ? prevTop : 0;
  const hlLine = view.tab === 'text' ? main.querySelector('.src li.hl') : null;
  if (hlLine && keep) hlLine.scrollIntoView({ block: 'center' });
}

// «Показать»: проблема в сцене – карточка выбрана и обведена, панель сцены со строкой; иначе – строка во «Весь текст»
function showProblem(it, p) {
  if (!leaveDraft()) return;
  view.hl = p.line;
  if (!following && p.line) live.go(p.line);
  if ((p.place === 'card' || p.place === 'chip') && it.model) {
    view.tab = 'map';
    view.scene = p.scene;
    renderEpisode(it, true);
    if (mapApi) mapApi.mark(p.scene, { chip: p.place === 'chip', line: p.optLine, rowKey: p.rowKey });
  } else {
    view.tab = 'text';
    view.scene = null;
    closePanel();
    renderEpisode(it, true);
  }
}

function openScene(it, key) {
  view.scene = key;
  if (mapApi) mapApi.select(key);
  if (draft && draft.id === it.e.id && draft.key === key && $('panel')) return; // идёт правка – панель не трогаем
  let panel = $('panel');
  if (!panel) { panel = h('aside', { className: 'panel', role: 'dialog', 'aria-label': T.sceneText }); panel.id = 'panel'; $('app').append(panel); }
  // панель уже показывает эту сцену с той же строкой (перерисовка схемы) – оставляем как есть, с прокруткой
  const lock = lockOf(it.e), locked = lock !== 'no' && !isOpen(it.e);
  const sig = [it.e.id, it.e.sha, key, view.hl || '', lock, locked].join('|');
  if (panel.dataset.sig === sig && panel.childElementCount) return;
  panel.dataset.sig = sig;
  const sp = it.spans.find((x) => x.key === key);
  // карточка голосования: вопрос и варианты 1, 2, ниже – сцена после голосования
  const vote = it.model ? voteOf(it.model, key) : null;
  const again = () => { panel.dataset.sig = ''; openScene(it, key); };
  sceneApi = drawScene(panel, {
    story: it.parsed.story, key, lines: it.lines, span: sp ? { start: sp.header, end: sp.end } : null, vote, hl: view.hl, vscode: it.vscode,
    onClose: () => { if (!leaveDraft()) return; view.scene = null; view.hl = null; closePanel(); },
    onTest: canTest(it) ? () => startTest(it, key) : null,
    onOpen: () => openPage(it, key),
    edit: writable && !it.readOnly && !it.e.bad ? {
      locked: locked ? (lock === 'yes' ? 'yes' : 'unknown') : '', open: lock !== 'no' && !locked ? lock : '',
      onEdit: () => startEdit(it, key, sp, again),
      onUnlock: () => { unlocked.set(it.e.id, lock); again(); const b = panel.querySelector('[data-act="edit"]'); if (b) b.focus(); },
    } : null,
  });
}

// ---- Правка текста сцены (E2): поле – editor/edit.js, запись – помощник (/api/preview, /api/save, /api/undo) ----
const lockOf = (e) => (e.published && ['yes', 'no'].includes(e.published.state) ? e.published.state : 'unknown'); // не узнали – как вышедшая
const isOpen = (e) => unlocked.get(e.id) === lockOf(e);
// запрос с замком: unlock – статус, для которого его сняли. Статус у помощника уже другой (серия вышла) – спросить и повторить
async function sendLocked(path, e, body, askText) {
  const go = () => post(path, token, Object.assign({ id: e.id, baseSha: e.sha, engineSha }, body, isOpen(e) && lockOf(e) !== 'no' ? { unlock: lockOf(e) } : {}));
  try { return await go(); } catch (err) {
    if (err.status !== 423) throw err;
    e.published = Object.assign({}, e.published, { state: err.body.state === 'yes' ? 'yes' : 'unknown' });
    if (err.body.code === 'released') throw err; // названия сцен вышедшей серии: снятый замок не поможет
    if (!window.confirm(askText[lockOf(e)])) throw err;
    unlocked.set(e.id, lockOf(e));
    return go();
  }
}

// Уйти от несохранённой правки: спросить; true – можно
function leaveDraft() {
  if (!draft) return true;
  if (writing || (draft.ed.dirty() && !window.confirm(T.leaveDraft))) return false;
  dropDraft();
  return true;
}
function dropDraft() { if (draft) draft.ed.close(); draft = null; draftSeq++; }

function startEdit(it, key, sp, again) {
  if (!sceneApi || !sp || draft) return;
  if (ses && ses.id === it.e.id && ses.dirty) { note({ text: T.saveFirst, warn: true }); return; }
  const e = it.e, g = seriesOf(e), api = { parseStory2: format.parseStory2, decisionIds: format.decisionIds, detectFormat: format.detectFormat, sceneKey: parser.sceneKey };
  const send = (path, o, more) => sendLocked(path, e, Object.assign({ ops: [o] }, more), T.unlockAsk);
  const ed = openEditor({
    text: it.text, body: it.lines.slice(sp.start, sp.end), key, name: sp.name, api,
    check: (text) => checkDraft(g, e, text),
    preview: (o) => send('/api/preview', o),
    refuse: (st) => releasedNo(e, it.text, st),
    save: async (o, more) => {
      writing = true;
      const before = cachedCheck(g);
      // writing – до конца перечитывания: иначе ответ poll, ушедший до записи, примет свою запись за чужую правку
      let done = false;
      try { await send('/api/save', o, more); done = true; } finally { if (!done) writing = false; }
      await afterWrite(e.id, key, before, false);
    },
    onStory: (story) => { if (sceneApi) sceneApi.chat(story || it.parsed.story); },
    onCancel: () => { if (!leaveDraft()) return; again(); const b = document.querySelector('#panel [data-act="edit"]'); if (b) b.focus(); poll(); },
    onReopen: () => reopen(e.id, key),
  });
  draft = { id: e.id, key, ed };
  note(null);
  clear(sceneApi.box).append(ed.el);
  const b = document.querySelector('#panel [data-act="edit"]');
  if (b) b.disabled = true;
  ed.ready();
}

// Проверка черновика (override – текст только в памяти помощника): счёт и чего не было до правки
const probKey = (p) => [p.file, p.code, String(p.msg).replace(/\d+/g, '#')].join('|');
async function checkDraft(g, e, text) {
  const me = ++draftSeq, p = pending.get(String(g.series).toLowerCase());
  if (p) await p.promise.catch(() => {}); // идёт проверка записанного текста – не отменяем её
  if (me !== draftSeq) throw Object.assign(new Error('old'), { status: 409 });
  const r = await post('/api/check', token, { series: g.series, override: { id: e.id, text } });
  const c = countSev(r.problems.filter((x) => x.file === e.id)), was = cachedCheck(g);
  const old = was ? new Set(was.problems.map(probKey)) : null;
  return Object.assign(c, { fresh: old ? r.problems.filter((x) => !old.has(probKey(x))).map((x) => x.msg) : [] });
}

// Файл записан (сохранение или отмена): список и серия – заново, тест этой истории закрыть (текст другой), проверка – в фоне
async function afterWrite(id, key, before, undone) {
  dropDraft();
  cache.delete(id);
  note({ text: undone ? T.undone : T.savedChecking });
  let it;
  try { it = await reopen(id, key); } finally { writing = false; updateTop(); stepsNow(); }
  if (!it || undone) return;
  const g = seriesOf(it.e);
  try {
    const r = await checkSeries(g);
    if (!noteNow || noteNow.text !== T.savedChecking) return;
    const c = countSev(r.problems.filter((x) => x.file === id));
    const old = before ? new Set(before.problems.map(probKey)) : null;
    const fresh = old ? r.problems.find((x) => x.sev === 'E' && !old.has(probKey(x))) : null;
    note(fresh ? { text: T.savedBad(fresh.msg), warn: true } : { text: T.savedChecked(c.E, c.W), warn: c.E > 0 });
  } catch { if (noteNow && noteNow.text === T.savedChecking) note({ text: T.savedNoCheck, warn: true }); }
}

// fresh – из «Шаг назад» далеко за сохранения: после отмены окно начинает с нового текста файла (шаги назад сбрасываются)
async function undoLast(it, fresh) {
  if (writing || saving || !leaveDraft()) return;
  const e = it.e, key = view && view.scene;
  // серия вышла, и откат вернул бы прежние названия сцен или кнопки – отказ сразу, без вопроса
  if (it.undoNo) { note({ text: it.undoNo, warn: true }); return; }
  if (lockOf(e) !== 'no' && !isOpen(e)) { if (!window.confirm(T.undoLocked[lockOf(e)])) return; unlocked.set(e.id, lockOf(e)); }
  writing = true;
  try { await sendLocked('/api/undo', e, {}, T.undoLocked); }
  catch (err) { writing = false; updateTop(); stepsNow(); note({ text: T.error(err.message), warn: true }); return; }
  if (fresh && ses && ses.id === e.id) {
    if (ses.drafted) sendDraft({ id: e.id, drop: true });
    ses = null;
  }
  await afterWrite(e.id, key, null, true);
}

// Список и открытая серия – с диска; место (сцена, вкладка) – то же. Нет связи – поле правки остаётся как есть.
// outside – файл изменили снаружи: сказать об этом; начали печатать, пока читался список, – поле остаётся с пояснением
async function reopen(id, key, outside) {
  let next;
  try { next = await get('/api/stories', token); } catch (err) { note({ text: T.error(err.message), warn: true }); return null; }
  if (outside && draft && draft.ed.dirty()) { draft.ed.stale(); return null; }
  dropDraft();
  closeTest();
  groups = next;
  if (outside) note({ text: T.changedOutside, stale: true });
  drawSide();
  if (!view) return null;
  if (view.kind === 'series') { const g = groups.find((x) => x.series === view.name); if (g) await openSeries(g); return null; }
  if (view.id !== id) return null;
  mark({ id });
  const e = groups.flatMap((g) => g.episodes).find((x) => x.id === id);
  if (!e) { message(T.bad.gone, 'warn'); return null; }
  let it;
  try { it = await load(e); } catch (err) { message(T.error(err.message), 'warn'); return null; }
  if (!view || view.id !== id) return null;
  const scene = key && it.parsed && it.parsed.story.scenes[key] ? key : null;
  view.scene = scene;
  view.hl = null;
  if (!scene) closePanel();
  renderEpisode(it, true);
  return it;
}

// Файл изменили снаружи? Раз в 10 с и когда окно снова впереди – сравниваем sha открытой серии (или всех серий схемы)
async function poll() {
  if (polling || writing || document.hidden || !view) return;
  polling = true;
  try {
    const v = view;
    const eps = v.kind === 'series' ? (groups.find((g) => g.series === v.name) || { episodes: [] }).episodes : groups.flatMap((g) => g.episodes).filter((e) => e.id === v.id);
    for (const e of eps) {
      if (e.bad === 'encoding') continue;
      const was = e.sha;
      let sha = '';
      try { sha = (await get('/api/file?shaOnly=1&id=' + encodeURIComponent(e.id), token)).sha; } catch (err) {
        if (!err.status) linkLost(); // помощник не отвечает – сказать сразу, а не через минуту (Q3)
        if (err.status !== 404) return;
      }
      if (sha === was) continue;
      const now = groups.flatMap((g) => g.episodes).find((x) => x.id === e.id);
      if (writing || view !== v || !now || now.sha !== was) return; // пока спрашивали, уже обновилось (своё сохранение)
      if (draft && draft.ed.dirty()) { draft.ed.stale(); return; } // своё набранное не трогаем: что делать – под полем
      await reopen(e.id, v.scene, true);
      return;
    }
  } finally { polling = false; }
}

// Строка внизу окна: итог сохранения, отмены, чужой правки; null – убрать
let noteNow = null;
function note(n) {
  noteNow = n;
  const old = $('note');
  if (old) old.remove();
  if (!n) return;
  const el = h('div', { className: 'note' + (n.warn ? ' warn' : ''), role: 'status' }, h('span', { text: n.text }),
    n.act ? h('button', { className: 'tb note-act', type: 'button', 'data-act': 'note-act', onClick: () => { note(null); n.act.run(); }, text: n.act.label }) : null,
    h('button', { className: 'panel-close', type: 'button', 'aria-label': T.close, title: T.close, text: '×', onClick: () => note(null) }));
  el.id = 'note';
  $('app').append(el);
}

// ---- Тестовый режим (E6): прогон серии в памяти окна, помощника не спрашивает и ничего не пишет ----
const canTest = (it) => !!(it.parsed && !it.e.bad && engineSha && it.parsed.story.sceneOrder.length);
function closeTest() { if (test && test.ui) test.ui.close(); }

// Прошлые серии для теста: от ближайшей к серии 1 – [{ n, story }] (story null – не открылась)
async function prevChain(e) {
  const g = seriesOf(e), out = [];
  for (let n = e.n - 1; n > 0 && out.length < 50; n--) {
    const p = g ? g.episodes.find((x) => x.n === n && !x.bad) : null;
    let it = null;
    try { it = p ? await load(p) : null; } catch { /* файла уже нет */ }
    out.push({ n, story: it && it.parsed ? it.parsed.story : null });
    if (!out[out.length - 1].story) break;
  }
  return out;
}

// Конец прошлой серии «кнопками по умолчанию» (её начало – конец ещё более ранней, и так с серии 1)
// → { n, carry, why } или null – прошлой серии не бывает. limit – один срок на всю цепочку
function prevEnd(api, chain, limit) {
  let r = null;
  for (const p of chain.slice().reverse()) {
    if (!p.story) { r = { n: p.n, carry: null, why: T.noPrev(p.n) }; continue; }
    let carry = null, why = '';
    try { carry = defaultCarry(api, p.story, r ? r.carry : null, limit); }
    catch (err) { if (err instanceof TestTimeout) return { n: chain[0].n, carry: null, why: T.prevSlow(p.n) }; /* иначе ход прошлой серии упал */ }
    if (!carry) why = T.prevNoEnd(p.n);
    r = { n: p.n, carry, why };
  }
  return r;
}

// scene – «Тест отсюда» или null – с начала
async function startTest(it, scene) {
  if (!leaveDraft()) return;
  const e = it.e;
  view.scene = null; view.hl = null;
  closePanel();
  if (view.tab !== 'map') { view.tab = 'map'; renderEpisode(it); }
  if (scene && test && test.id === e.id && test.ui) { test.ui.goTo(scene); return; }
  const api = runApi;
  let chain;
  try { chain = await prevChain(e); } catch { banner(T.testFail); return; }
  if (!view || view.kind !== 'episode' || view.id !== e.id) return; // пока грузилось, открыли другое
  closeTest();
  // один срок на всё действие: прошлым сериям – чуть больше половины, остальное – дойти до сцены
  const limit = deadline(), prev = prevEnd(api, chain, deadline(ACTION_MS * 0.6));
  test = { id: e.id, ui: null };
  applyWay(); // J2б: идёт тест – живая переписка спрятана и молчит
  test.ui = openTest($('app'), {
    api, story: it.parsed.story, e: { n: e.n, title: e.title }, from: scene, prev, limit,
    onRun: (r) => { if (mapApi) mapApi.run(r); }, onClose: () => { test = null; applyWay(); },
  });
}

function closePanel() {
  dropDraft();
  sceneApi = null;
  const p = $('panel');
  if (p) p.remove();
  if (mapApi) mapApi.select(null);
}

function redraw() {
  if (!view) return;
  if (view.kind === 'episode') {
    const it = cache.get(view.id);
    const host = document.querySelector('.mapwrap');
    if (mapApi && host && mapApi.sameAt(host.clientWidth)) return; // раскладка та же – схема остаётся
    if (it && view.tab === 'map' && it.model) renderEpisode(it, true);
  }
  else if (view.kind === 'series') {
    const host = document.querySelector('.serieswrap');
    if (seriesApi && host && Math.max(320, host.clientWidth) === seriesApi.width) return; // ширина та же – схема остаётся
    const g = groups.find((x) => x.series === view.name);
    if (g) openSeries(g);
  }
}

// ---- K1: страница сцены «как в чате», «Шаг назад» / «Вернуть», «Сохранить», черновик ----
// Правки копятся в окне (ses), записываются кнопкой «Сохранить» тем же /api/save, что и правка текста (замки, проверки,
// коммит). Шаги назад идут и за сохранение: тогда «Сохранить» шлёт правки текста сцен (session.pending).
const engineApi = () => ({ parseStory2: format.parseStory2, decisionIds: format.decisionIds, detectFormat: format.detectFormat, sceneKey: parser.sceneKey });
let saving = false, draftTimer = 0, draftChain = Promise.resolve();
const media = new Map(); // id|имя файла → Promise(адрес blob: | null)

// Серия в окне: текст с диска (it) или с несохранёнными правками окна
function shown(it) {
  if (!it || !it.parsed || !format) return it;
  syncSession(it);
  if (!ses || ses.id !== it.e.id || !ses.dirty) return it;
  const t = ses.text;
  if (it.dv && it.dv.text === t) return it.dv;
  const parsed = ses.parsed(), lines = t.replace(/^\uFEFF/, '').split(/\r?\n/);
  let model = null;
  try { model = buildEpisodeMap(parsed.story, { lines, errors: parsed.errors }); } catch { model = null; }
  it.dv = Object.assign({}, it, { text: t, lines, parsed, model, spans: sceneSpans(splitDoc(t), parser.sceneKey), draftView: true, dv: null });
  return it.dv;
}

// Сессия правок той серии, что на экране; файл на диске изменился – правки окна переносятся на новый текст
function syncSession(it) {
  if (!writable || it.readOnly || it.e.bad) return;
  if (it.draftView) return; // текст с правками окна, а не с диска – сравнивать не с чем
  if (ses && ses.id === it.e.id) {
    if (ses.base === it.text) return;
    if (!ses.dirty) { ses = makeSession({ id: it.e.id, text: it.text, engine: engineApi() }); updateTop(); return; }
    const n = ses.count, r = ses.rebase(it.text);
    note(r.ok ? { text: T.rebased(n), stale: true } : { text: T.rebaseLost, warn: true, stale: true });
    updateTop(); saveDraftSoon();
    return;
  }
  if (ses && ses.dirty) flushDraft(ses);
  ses = makeSession({ id: it.e.id, text: it.text, engine: engineApi() });
  updateTop();
  restoreDraft(ses, it.e);
}

// Черновик прошлого раза (окно закрылось, компьютер выключился) – правки снова в окне
async function restoreDraft(s, e) {
  let d;
  try { d = await get('/api/draft?id=' + encodeURIComponent(e.id), token); } catch { return; }
  if (ses !== s || s.dirty || !d || !d.draft || !Array.isArray(d.draft.ops) || !d.draft.ops.length) return;
  const r = s.restore(d.draft.ops);
  s.drafted = true; // черновик лежит у помощника: «Шаг назад» до конца или «Сохранить» его уберут
  if (r.ok) note({ text: T.draftBack(s.count) });
  else { note({ text: T.draftLost, warn: true }); sendDraft({ id: e.id, drop: true }); }
  updateTop();
  const it = cache.get(e.id);
  if (it && view && view.kind === 'episode' && view.id === e.id) renderEpisode(it, true);
}

// Черновик на диске помощника – через секунду после правки; правок нет – убрать
function saveDraftSoon() { clearTimeout(draftTimer); const s = ses; draftTimer = setTimeout(() => flushDraft(s), 700); }
// Окно закрывают (hide) – сразу: иначе правки, убранные «Шагом назад» за миг до этого, вернулись бы в следующий раз
function flushDraft(s, hide) {
  clearTimeout(draftTimer); draftTimer = 0;
  if (!s) return;
  const e = groups.flatMap((g) => g.episodes).find((x) => x.id === s.id);
  if (!e) return;
  const ops = s.dirty ? s.pending() : [];
  if (s.dirty && ops && ops.length) { s.drafted = true; sendDraft({ id: s.id, baseSha: e.sha, ops }, hide); }
  else if (!s.dirty && s.drafted) { s.drafted = false; sendDraft({ id: s.id, drop: true }, hide); }
}
// по одному, в том порядке, в каком правили; keepalive браузер разрешает до 64 КБ
function sendDraft(body, hide) {
  const go = () => post('/api/draft', token, body, { keepalive: JSON.stringify(body).length < 20000 }).catch(() => {});
  draftChain = hide ? go() : draftChain.then(go);
}

// mark – пункт сцены, к которому прокрутить; opt – номер кнопки в нём (с 0)
function openPage(it, key, mark, opt) {
  if (!leaveDraft()) return;
  if (!view.page) view.backTop = $('main').scrollTop; // вернуться к схеме – на то же место страницы
  view.page = key; view.mark = Number.isInteger(mark) ? mark : null; view.markOpt = Number.isInteger(opt) ? opt : null; view.scene = null; view.hl = null;
  view.choice = null; view.inline = null;
  closePanel();
  selectAt(it, key, mark, opt);
  renderEpisode(cache.get(it.e.id) || it);
}

// K1 + K2: щелчок по дереву – сразу страница сцены. Карточка голосования – сцена, где голосуют; вариант или «если» –
// та же страница, прокрученная к своей кнопке или строке (n – карточка дерева, line – её строка в тексте)
function pageFromTree(it, key, line, n) {
  const story = it.parsed.story;
  let scene = key;
  if (n.kind === 'vote') { const v = it.model.votes.get(key); if (v && story.scenes[v.scene]) scene = v.scene; }
  else if ((n.kind === 'voteask' || n.kind === 'voteopt') && story.scenes[n.vote]) scene = n.vote;
  let mark = null, opt = null;
  const find = (k) => {
    if (!line || !story.scenes[k]) return false;
    story.scenes[k].items.forEach((x, i) => {
      if (mark !== null) return;
      const j = x.options ? x.options.findIndex((o) => o.line === line) : -1;
      if (j >= 0) { mark = i; opt = j; } else if (x.line === line || (x.node && x.node.line === line)) mark = i;
    });
    return mark !== null;
  };
  if (!find(scene)) for (const k of story.sceneOrder) if (find(k)) { scene = k; break; }
  if (n.kind === 'vote' && mark === null) story.scenes[scene].items.forEach((x, i) => { if (mark === null && x.t === 'choice') mark = i; });
  openPage(it, scene, mark, opt);
}

// Карточка варианта (K5): все кнопки выбора рядом; правки – те же, что у страницы сцены (pageOp)
function renderChoice(it, host, c) {
  const { story, key, items, lock, locked, on, disk, itemsOf } = c;
  const { item, opt } = view.choice;
  const node = story.scenes[key].items[item];
  if (!node || node.t !== 'choice') return false;
  const name = story.scenes[key].name, doc = splitDoc(it.text);
  const views = node.options.map((_, i) => optionView(engineApi(), doc, it.parsed, name, item, i, itemsOf));
  if (views.some((v) => !v)) return false;
  const row = chatRows(story, key, items).find((r) => r.item === item && r.view === 'choice');
  const vote = !!(row && (row.vote || row.replay));
  selectAt(it, key, item, opt);
  const mode = locked ? 'locked' : !on ? 'view' : vote ? 'vote' : lock !== 'no' ? 'words' : 'edit';
  pageApi = drawChoice(host, {
    story, key, item, focus: opt, views, mode,
    lock: locked ? { state: lock === 'yes' ? 'yes' : 'unknown', onUnlock: () => { unlocked.set(it.e.id, lock); renderEpisode(disk, true); } } : null,
    scenes: story.sceneOrder.map((k) => ({ key: k, name: story.scenes[k].name })),
    onOp: (op, mark) => pageOp(op, mark),
    onNote: (text, warn) => note({ text, warn: !!warn }),
    assets: () => assetsOf(it.e.id),
    readers: (flag) => readersOf(it, flag),
    // «Дальше»: та же правка, что перевести стрелку варианта на схеме
    nextCant: (i) => new Set([...targetsFor(story, optSrc(story, key, node, i))].filter(([, r]) => r.why === 'loop').map(([k]) => k)),
    retarget: (i, to) => { try { return treeOp(engineApi(), it.text, intent('retarget', { src: optSrc(story, key, node, i), to })); } catch { return { ok: false, msg: T.pgRefused }; } },
    onBack: () => { view.choice = null; view.mark = item; view.markOpt = opt; renderEpisode(disk); },
  });
  return true;
}

// Стрелка варианта для правок дерева – то же, что sourceOfNode (editor/shared/tree-intents.js), но без схемы
const optSrc = (story, key, node, i) => { const o = node.options[i], real = !!story.scenes[o.target]; return { kind: 'option', scene: key, n: i + 1, line: o.line, to: real ? o.target : null, broken: !real }; };

// Где условия «если» читают имя flag: эта серия (текст окна) и следующие серии сериала → [{ episode, scenes }]
async function readersOf(it, flag) {
  const g = seriesOf(it.e), eps = g ? g.episodes : [it.e], at = eps.findIndex((x) => x.id === it.e.id);
  const out = [{ episode: T.thisEpisode, scenes: flagReaders(it.parsed.story, flag) }];
  for (const e of eps.slice(at + 1)) {
    if (e.bad) continue;
    // текст с диска: правки окна – только в открытой серии (shown() здесь не зовём – он переключил бы сессию)
    const x = await load(e);
    if (x && x.parsed) out.push({ episode: e.n ? T.episodeN(e.n, shortTitle(e)) : shortTitle(e), scenes: flagReaders(x.parsed.story, flag) });
  }
  return out;
}

function renderPage(it, keep) {
  const key = view.page, main = $('main');
  if (!it.parsed || !it.parsed.story.scenes[key]) { view.page = null; renderEpisode(cache.get(it.e.id) || it, keep); return; }
  const top = main.scrollTop;
  if (pageApi) pageApi.close();
  const story = it.parsed.story, name = story.scenes[key].name;
  let items = null, L = null;
  try { L = sceneItems(engineApi(), splitDoc(it.text), it.parsed, name); items = L ? L.items : null; } catch { items = null; L = null; }
  const lock = lockOf(it.e), locked = lock !== 'no' && !isOpen(it.e);
  const on = writable && !it.readOnly && !it.e.bad && !!ses && ses.id === it.e.id && !!items;
  const host = h('div', { className: 'pg' });
  clear(main).append(host);
  const disk = cache.get(it.e.id) || it;
  const itemsOf = (n) => { try { return sceneItems(engineApi(), splitDoc(it.text), it.parsed, n); } catch { return null; } };
  // K5: открыта карточка варианта этой сцены
  if (view.choice && view.choice.key === key && renderChoice(it, host, { story, key, items, lock, locked, on, disk, itemsOf })) {
    drawOutline(it, (k) => {
      if (k === view.page) return;
      if (pageApi && pageApi.editing() && !pageApi.finish()) return;
      view.page = k; view.choice = null; view.mark = null; view.markOpt = null;
      selectAt(it, k);
      renderEpisode(cache.get(it.e.id) || it);
    });
    outlineAt(key);
    main.scrollTop = keep ? top : 0;
    return;
  }
  view.choice = null;
  pageApi = drawPage(host, {
    story, key, rows: chatRows(story, key, items), info: sceneInfo(story, key), mark: view.mark, markOpt: view.markOpt,
    media: mediaOf(it.e.id),
    edit: on ? { on: true, locked: locked ? (lock === 'yes' ? 'yes' : 'unknown') : '', open: lock !== 'no' && !locked ? lock : '',
      onUnlock: () => { unlocked.set(it.e.id, lock); renderEpisode(disk, true); } } : { on: false },
    onOp: (op, mark) => pageOp(op, mark), L, onNote: (text, warn) => note({ text, warn: !!warn }),
    onSelect: (i, opt) => selectAt(it, key, i, opt), onTyping: (op, i) => liveType(op, key, i),
    // K4, вторая часть: другие сцены (для «Передвинуть»), файлы и звуки серии, название сцены
    itemsOf,
    onChoice: (item, opt) => { view.choice = { key, item, opt }; view.choiceTop = main.scrollTop; renderEpisode(disk, false); },
    lineOf: (n) => { const d = splitDoc(it.text); return d.lines[n - 1] ? d.lines[n - 1].text : ''; },
    assets: () => assetsOf(it.e.id), sound: (n) => soundOf(n, it.e.id),
    // K8: свой файл с компьютера – экран «Звуки и картинки» с местом вставки (at: { after } или { i } – заменить)
    onOwn: (at) => { if (pageApi && pageApi.editing() && !pageApi.finish()) return; view.media = { target: { key, at } }; view.backTop = main.scrollTop; renderEpisode(disk); },
    rename: { why: lock === 'yes' ? T.pgRenameReleased : lock !== 'no' ? T.pgRenameUnknown : renameBlock(story, key) },
    onBack: () => { view.page = null; view.mark = null; renderEpisode(disk); $('main').scrollTop = view.backTop || 0; if (mapApi) mapApi.select(key); const g = document.querySelector(`svg.tree .card[data-key="${CSS.escape(key)}"]`); if (g) g.focus({ preventScroll: true }); },
    onText: () => { view.page = null; view.mark = null; view.tab = 'map'; renderEpisode(disk); openScene(shown(disk), key); },
    onRead: canTest(it) ? () => { view.page = null; view.mark = null; renderEpisode(disk); startTest(shown(disk), key); } : null,
  });
  view.mark = null; view.markOpt = null;
  // список сцен слева – и здесь: текущая выделена, щелчок – другая сцена (несохранённые правки остаются в окне)
  drawOutline(it, (k) => {
    if (k === view.page) return;
    if (pageApi && pageApi.editing() && !pageApi.finish()) return;
    view.page = k; view.mark = null; view.markOpt = null;
    selectAt(it, k);
    renderEpisode(cache.get(it.e.id) || it);
  });
  outlineAt(key);
  main.scrollTop = keep ? top : 0;
  // пришли со схемы к кнопке или строке – она посередине экрана
  if (keep || main.querySelector('.pg-mark-opt')) { const r = main.querySelector('.pg-mark-opt') || main.querySelector('.pg-mark'); if (r) r.scrollIntoView({ block: 'center' }); }
}

// R13: щелчок по словам на карточке дерева – строки этой сцены страницей поверх карточки, щёлкнутая строка – сразу в правке.
// view.inline: { node – карточка, item – строка (null – только показать) }; после правки дерево рисуется заново – строки снова поверх
function openInline(it) {
  const at = view.inline, map = mapApi, story = it.parsed ? it.parsed.story : null;
  if (!at || !map || !map.overlay || !story) { view.inline = null; return false; }
  const n = map.layout && map.layout.byId.get(at.node);
  let key = n ? n.key : null;
  if (n && n.kind === 'vote') { const v = it.model.votes.get(n.key); key = v ? v.scene : null; }
  if (!key || !story.scenes[key]) { view.inline = null; return false; }
  const name = story.scenes[key].name;
  let L = null;
  try { L = sceneItems(engineApi(), splitDoc(it.text), it.parsed, name); } catch { L = null; }
  const items = L ? L.items : null;
  const lock = lockOf(it.e), locked = lock !== 'no' && !isOpen(it.e);
  const on = writable && !it.readOnly && !it.e.bad && !!ses && ses.id === it.e.id && !!items;
  const disk = cache.get(it.e.id) || it;
  // нажали мимо: открытое поле – «Готово»; не прошло – строки остаются с причиной
  const out = () => {
    const was = view.inline;
    view.inline = null;
    if (inlineApi && inlineApi.editing() && !inlineApi.finish()) { view.inline = was; return; }
    if (inlineApi) { inlineApi.close(); inlineApi = null; }
    map.closeOverlay();
  };
  const host = map.overlay(at.node, out, Number.isInteger(at.item) ? at.item : null);
  if (!host) { view.inline = null; return false; }
  host.classList.add('pg');
  const api = drawPage(host, {
    story, key, rows: chatRows(story, key, items), info: sceneInfo(story, key), mark: at.item === null && Number.isInteger(view.mark) ? view.mark : null, markOpt: null,
    inline: true, media: mediaOf(it.e.id),
    edit: on ? { on: true, locked: locked ? (lock === 'yes' ? 'yes' : 'unknown') : '', open: lock !== 'no' && !locked ? lock : '',
      onUnlock: () => { unlocked.set(it.e.id, lock); renderEpisode(disk, true); } } : { on: false },
    onOp: (op, mark) => pageOp(op, mark), L, onNote: (text, warn) => note({ text, warn: !!warn }),
    onSelect: (i, opt) => selectAt(it, key, i, opt), onTyping: (op, i) => liveType(op, key, i),
    itemsOf: (k) => { try { return sceneItems(engineApi(), splitDoc(it.text), it.parsed, k); } catch { return null; } },
    onChoice: (item, opt) => { view.inline = null; view.page = key; view.choice = { key, item, opt }; view.choiceTop = 0; renderEpisode(disk, false); },
    lineOf: (k) => { const d = splitDoc(it.text); return d.lines[k - 1] ? d.lines[k - 1].text : ''; },
    assets: () => assetsOf(it.e.id), sound: (k) => soundOf(k, it.e.id),
    onOwn: (to) => { if (api.editing() && !api.finish()) return; view.inline = null; view.media = { target: { key, at: to } }; view.backTop = $('main').scrollTop; renderEpisode(disk); },
    rename: { why: '' },
    // R13 г: строку тянут на другую карточку схемы
    away: map.rowTarget ? { at: (x, y) => map.rowTarget(x, y, at.node), hint: (t) => map.dropHint(t), drop: (i, t) => moveRowTo(it, key, i, t) } : null,
    onBack: out,
    onOpen: () => { if (api.editing() && !api.finish()) return; openPage(it, key); },
    onText: () => {},
    onRead: null,
  });
  inlineApi = Object.assign({}, api, { close: (keep) => { api.close(); map.closeOverlay(keep); } });
  host.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !api.editing()) { e.preventDefault(); out(); } });
  view.mark = null;
  if (map.settle) map.settle(); // щёлкнутая строка – там же на экране, где были её слова
  // фон и звук: щелчок по словам – выбрать другой из списка серии
  const pickKind = (i) => { let y = story.scenes[key].items[i]; while (y && y.t === 'cond') y = y.node; return !!y && (y.t === 'bg' || y.t === 'sound'); };
  if (Number.isInteger(at.item)) { const i = at.item; at.item = null; if (pickKind(i)) api.runAct(i, 'replace'); else api.openRow(i); }
  else if (at.act) { const a = at.act; at.act = null; api.runAct(a.item, a.act); }
  return true;
}

// R13 г: строку i сцены fromKey перетащили на карточку схемы: t – { key, after, end } из rowTarget. Та же правка, что
// «Передвинуть» в меню строки (moveItem): место – ближайшее выше, куда можно; кнопки – только внутри своей сцены.
// Вышедшая серия – как у всех правок: решения зрителей не меняются (pageOp)
function moveRowTo(it, fromKey, i, t) {
  const story = it.parsed ? it.parsed.story : null;
  if (!story || !t || !story.scenes[fromKey] || !story.scenes[t.key]) return null;
  const from = story.scenes[fromKey].name, to = story.scenes[t.key].name, same = t.key === fromKey;
  let L = null, L2 = null;
  try { const d = splitDoc(it.text); L = sceneItems(engineApi(), d, it.parsed, from); L2 = same ? L : sceneItems(engineApi(), d, it.parsed, to); } catch { L = null; }
  const row = L && L.items[i];
  let n = story.scenes[fromKey].items[i];
  while (n && n.t === 'cond') n = n.node;
  if (!row || !L2 || !n || !row.can.move || row.kind === 'end') return null;
  if (!same && n.t === 'choice') { note({ text: T.pgMoveChoice, warn: true }); return { ok: false }; }
  let after = t.end ? L2.items.length - 1 : t.after;
  while (after >= -1 && !placeOk(L2, after)) after--;
  if (after < -1) { note({ text: T.pgMoveNoPlace, warn: true }); return { ok: false }; }
  if (same && (after === i || after === i - 1)) return null; // то же место
  const r = treeApply(rowOps.move(L, from, i, after, same ? undefined : to, L2));
  const said = r && r.ok ? [same ? '' : T.pgMovedInto(to), lockOf(it.e) !== 'no' ? T.pgMoveReleased : ''].filter(Boolean).join(' ') : '';
  if (r && !r.ok) note({ text: r.msg || T.pgRefused, warn: true });
  else if (said) note({ text: said, warn: lockOf(it.e) !== 'no' });
  return r;
}

// ▶ у звука на дереве: ещё раз – стоп. Нет файла – звук собирает телефон
let treePlayer = null;
function playTree(name, id, el) {
  const was = treePlayer;
  if (was) { was.audio.pause(); was.el.classList.remove('on'); treePlayer = null; if (was.name === name && was.el === el) return; }
  soundOf(name, id).then((url) => {
    if (!url) { note({ text: T.pgNoSound }); return; }
    const audio = new Audio(url);
    treePlayer = { audio, el, name };
    el.classList.add('on');
    audio.addEventListener('ended', () => { if (treePlayer && treePlayer.audio === audio) { el.classList.remove('on'); treePlayer = null; } });
    audio.play().catch(() => { el.classList.remove('on'); if (treePlayer && treePlayer.audio === audio) treePlayer = null; });
  });
}

// Картинка серии с помощника (git сайта) → адрес blob: или null – тогда подпись
// ответ без картинки (204) тоже читаем до конца: иначе браузер считает его оборванным
// «файла нет» помним минуту: файл могли добавить на сайт
function mediaOf(id) {
  return (name) => {
    const k = id + '|' + name;
    if (!media.has(k)) {
      const p = fetch('/api/media?id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(name), { headers: { 'X-Editor-Token': token }, cache: 'no-store', credentials: 'same-origin' })
        .then((r) => (r.status === 200 ? r.blob() : r.arrayBuffer().then(() => null))).then((b) => (b && b.size ? URL.createObjectURL(b) : null)).catch(() => null);
      media.set(k, p);
      p.then((url) => { if (!url) setTimeout(() => { if (media.get(k) === p) media.delete(k); }, 60000); });
    }
    return media.get(k);
  };
}
// Файлы и звуки серии для меню «+» (только имена) – раз на серию
const assetsCache = new Map();
function assetsOf(id) {
  if (!assetsCache.has(id)) {
    const p = get('/api/assets?id=' + encodeURIComponent(id), token).catch(() => ({ pictures: [], videos: [], audio: [], sounds: [] }));
    assetsCache.set(id, p);
  }
  return assetsCache.get(id);
}
// Звук для ▶ → адрес blob: или null (звук собирает телефон); id – серия: свой звук серии (K8)
function soundOf(name, id) {
  const k = (id ? id + '|♪' : '♪|') + name;
  if (!media.has(k)) {
    const p = fetch('/api/sound?name=' + encodeURIComponent(name) + (id ? '&id=' + encodeURIComponent(id) : ''), { headers: { 'X-Editor-Token': token }, cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.status === 200 ? r.blob() : r.arrayBuffer().then(() => null))).then((b) => (b && b.size ? URL.createObjectURL(b) : null)).catch(() => null);
    media.set(k, p);
  }
  return media.get(k);
}
// Освободить адреса blob: всех серий, кроме keep ('' – всех): смена серии или движка
// Не сразу: живая переписка ещё показывает прежнюю серию
const letGo = (p) => p.then((url) => { if (url) setTimeout(() => URL.revokeObjectURL(url), 5000); });
function dropMedia(keep) {
  for (const k of [...assetsCache.keys()]) if (!keep || k !== keep) assetsCache.delete(k);
  for (const [k, p] of [...media]) {
    if (keep && k.startsWith(keep + '|')) continue;
    media.delete(k);
    letGo(p);
  }
}

// ---- K8: экран «Звуки и картинки» (editor/mediascreen.js) ----
// Открыть: из полосы слева (target – null) или со страницы сцены («+» → «Свой файл», «Заменить» → «Свой файл с компьютера»)
async function openMedia(target) {
  if (!leaveDraft()) return;
  let e = view && view.kind === 'episode' ? groups.flatMap((g) => g.episodes).find((x) => x.id === view.id) : null;
  if (!e) { const g = (view && view.kind === 'series' && groups.find((x) => x.series === view.name)) || groups[0]; e = g ? g.episodes.find((x) => !x.bad) : null; }
  if (!e) return;
  if (!view || view.kind !== 'episode' || view.id !== e.id) await openEpisode(e);
  if (!view || view.id !== e.id) return;
  view.media = { target }; view.choice = null; view.people = false;
  const it = cache.get(e.id);
  if (it) renderEpisode(it);
}
// ---- R14: «Новая история», «Новая серия» (editor/newstory.js), «Герои» (editor/people.js) ----
function closeNew() { if (newApi) { newApi.close(); newApi = null; } }
// Пустой экран под форму: поле правки, тест, панель, страница сцены закрыты
function newScreen() {
  if (!leaveDraft()) return null;
  closeTest(); closePanel(); closeNew();
  if (pageApi) { pageApi.close(); pageApi = null; }
  if (mediaApi) { mediaApi.close(); mediaApi = null; }
  view = { kind: 'new' };
  updateTop();
  mark({});
  for (const x of document.querySelectorAll('.outline, .side-media.on, .side-new.on')) { if (x.classList.contains('outline')) x.remove(); else x.classList.remove('on'); }
  const main = clear($('main')), host = h('div', { className: 'nswrap' });
  main.append(host);
  main.scrollTop = 0;
  return host;
}
function openNew() {
  const host = newScreen();
  if (!host) return;
  const b = document.querySelector('[data-act="new-story"]');
  if (b) b.classList.add('on');
  newApi = drawNewStory(host, {
    onCancel: () => { closeNew(); view = null; list(); },
    onCreate: async (form, pics) => {
      const r = await createStory({ get, post, upload, token, engineSha }, form, pics);
      await afterCreate(r.id, r.warn ? { text: r.warn, warn: true } : { text: NT.created(form.title) });
    },
  });
}
async function openNewEpisode(g) {
  const last = g.episodes.filter((x) => !x.bad).slice(-1)[0];
  if (!last) { note({ text: T.bad[g.episodes[0] ? g.episodes[0].bad : 'gone'] || T.viewOnly, warn: true }); return; }
  const host = newScreen();
  if (!host) return;
  let people = [];
  try {
    const it = await load(last), st = it.parsed ? it.parsed.story : null;
    if (st) people = Object.values(st.characters).filter((c) => c && c.declared && !c.outside);
  } catch { people = []; }
  if (!view || view.kind !== 'new') return;
  const n = Math.max(0, ...g.episodes.map((x) => x.n || 0)) + 1;
  newApi = drawNewEpisode(host, {
    series: g.series, n, prev: last.n || n - 1, people,
    onCancel: () => { closeNew(); openSeries(g); },
    onCreate: async (title) => {
      const r = await post('/api/new-episode', token, { engineSha, from: last.id, title });
      await afterCreate(r.id, { text: NT.epCreated(r.n || n) });
    },
  });
}
// Создали файл: список заново, новая серия – на дереве
async function afterCreate(id, n) {
  closeNew();
  groups = await get('/api/stories', token);
  drawSide();
  const e = groups.flatMap((g) => g.episodes).find((x) => x.id === id);
  if (e) await openEpisode(e); else list();
  note(n);
}
// «Герои»: открытой серии (или первой серии сериала на экране)
async function openPeople() {
  if (!leaveDraft()) return;
  let e = view && view.kind === 'episode' ? groups.flatMap((g) => g.episodes).find((x) => x.id === view.id) : null;
  if (!e) { const g = (view && view.kind === 'series' && groups.find((x) => x.series === view.name)) || groups[0]; e = g ? g.episodes.find((x) => !x.bad) : null; }
  if (!e) return;
  if (!view || view.kind !== 'episode' || view.id !== e.id) await openEpisode(e);
  if (!view || view.id !== e.id) return;
  view.people = true; view.media = null; view.page = null;
  const it = cache.get(e.id);
  if (it) renderEpisode(it);
}
function renderPeople(it) {
  if (pageApi) { pageApi.close(); pageApi = null; }
  closePanel();
  const e = it.e, story = it.parsed ? it.parsed.story : null;
  const main = $('main'), host = h('div', { className: 'ppwrap' });
  clear(main).append(host);
  main.scrollTop = 0;
  const back = () => { view.people = false; renderEpisode(cache.get(e.id) || it); };
  drawOutline(it, (k) => { view.people = false; view.page = k; view.mark = null; renderEpisode(cache.get(e.id) || it); });
  outlineAt(null);
  if (!story) { host.append(h('p', { className: 'msg warn', text: T.noMap })); return; }
  const on = writable && !it.readOnly && !e.bad && !!ses && ses.id === e.id;
  // переименовали – сказать, где старое имя осталось: слова в сообщениях этой серии, другие серии истории (сами не меняем)
  const op = (x) => { const r = pageOp(x); if (r && r.ok && x.act === 'set' && x.name && x.name !== x.who) afterRename(e, x.who); return r; };
  newApi = drawPeople(host, {
    story, write: on, fixed: lockOf(e) !== 'no' ? NT.fixed(lockOf(e)) : '', op, photo: mediaOf(e.id), onBack: back,
    upload: async (name, pic) => { const key = await uploadPhoto({ upload, token }, e.id, name, pic); freshAssets(e.id); return key; },
  });
}
async function afterRename(e, old) {
  const it = cache.get(e.id), s = it ? shown(it) : null, parts = [];
  if (s && s.spans) { const l = nameLeft(s.lines, s.spans, old); if (l.count) parts.push(NT.renameLeft(old, l.count, l.scenes)); }
  const g = seriesOf(e), others = [];
  for (const x of g ? g.episodes : []) {
    if (x.id === e.id || x.bad) continue;
    try { const o = await load(x); if (o.parsed && Object.prototype.hasOwnProperty.call(o.parsed.story.characters, old)) others.push(MT.episodeShort(x.n || '–')); } catch { /* не прочиталась – пропускаем */ }
  }
  if (others.length) parts.push(NT.renameOther(old, others.join(', ')));
  if (!parts.length || !view || view.kind !== 'episode' || view.id !== e.id) return;
  // на экране «Герои» – строкой над карточками (внизу она закрывала бы поле «+ Герой»)
  const box = view.people ? document.querySelector('[data-act="pp-note"]') : null;
  if (box) { box.textContent = parts.join(' '); box.hidden = false; } else note({ text: parts.join(' '), warn: true });
}
// Свои файлы изменились: список заново, адреса blob: этой серии – заново
function freshAssets(id) {
  assetsCache.delete(id);
  for (const [k, p] of [...media]) if (k.startsWith(id + '|')) { media.delete(k); letGo(p); }
  live.refresh();
}
// Где стоят файлы и звуки: эта серия (с правками окна) и другие серии сериала → Map(имя → [{ ep, scenes }])
async function usesFor(it) {
  const out = new Map(), add = (ep, story) => { for (const [n, scenes] of usesOf(story)) { if (!out.has(n)) out.set(n, []); out.get(n).push({ ep, scenes }); } };
  if (it.parsed) add('', it.parsed.story);
  const g = seriesOf(it.e);
  for (const e of g ? g.episodes : []) {
    if (e.id === it.e.id || e.bad) continue;
    try { const x = await load(e); if (x && x.parsed) add(MT.episodeShort(e.n || '–'), x.parsed.story); } catch { /* не прочиталась – пропускаем */ }
  }
  return out;
}
function renderMedia(it) {
  if (pageApi) { pageApi.close(); pageApi = null; }
  closePanel();
  const e = it.e, g = seriesOf(e), m = view.media, story = it.parsed ? it.parsed.story : null;
  const main = $('main'), host = h('div', { className: 'md' });
  clear(main).append(host);
  main.scrollTop = 0;
  // место вставки: сцена ещё есть и серию можно править
  let target = null;
  const sc = m.target && story ? story.scenes[m.target.key] : null;
  const on = writable && !it.readOnly && !e.bad && !!ses && ses.id === e.id;
  if (sc && on) {
    const at = m.target.at, rows = chatRows(story, m.target.key, null);
    const words = (i) => { const r = rows.find((x) => x.item === i); return r ? String(r.text || r.mediaWords || r.label || '').replace(/\s+/g, ' ').slice(0, 40) : ''; };
    target = Number.isInteger(at.i) ? { scene: sc.name, words: words(at.i), replace: true } : { scene: sc.name, words: at.after >= 0 ? words(at.after) : '', first: at.after < 0 };
  }
  const back = () => { const k = m.target && m.target.key; view.media = null; if (k && story && story.scenes[k]) view.page = k; renderEpisode(cache.get(e.id) || it); };
  // список сцен слева: щелчок – страница сцены
  drawOutline(it, (k) => { view.media = null; view.page = k; view.mark = null; renderEpisode(cache.get(e.id) || it); });
  outlineAt(null);
  mediaApi = drawMedia(host, {
    title: g ? g.series : '', target, onNoTarget: back,
    assets: () => assetsOf(e.id).then((a) => { m.upload = a.upload || {}; return a; }), uses: () => usesFor(it), heroOf: (n) => (story ? heroOf(story, n) : ''),
    sound: (n) => soundOf(n, e.id), media: mediaOf(e.id),
    write: on || (writable && !it.readOnly && !e.bad), ffmpeg: true, fresh: m.fresh || '',
    upload: async (kind, name, source, blob) => {
      const q = new URLSearchParams(Object.assign({ id: e.id, kind, name }, source));
      return upload('/api/upload?' + q, token, blob);
    },
    remove: (key) => post('/api/media-remove', token, { id: e.id, key }),
    reload: (fresh) => { freshAssets(e.id); m.fresh = fresh || ''; renderEpisode(cache.get(e.id) || it); },
    freshen: (fresh) => { freshAssets(e.id); m.fresh = fresh || ''; }, // список на месте, экран не перерисовывается
    onInsert: (x) => insertOwn(it, m.target, x),
    onNote: (text, warn) => note({ text, warn: !!warn }),
  });
  // помощник без ffmpeg: кнопка «Звук с компьютера» выключена (узнаём из списка файлов)
  assetsOf(e.id).then((a) => { if (mediaApi && a && a.upload && a.upload.ffmpeg === false) { const b = host.querySelector('[data-act="md-sound-file"]'); if (b) { b.disabled = true; b.title = MT.noFfmpeg; } } });
}
// «Вставить» на экране «Звуки и картинки»: строка в место, откуда пришли (или замена строки) – одна правка
function insertOwn(it, t, x) {
  if (!t || !ses) return { ok: false, msg: MT.noTarget };
  const s = shown(it), story = s.parsed.story, sc = story.scenes[t.key];
  if (!sc) return { ok: false, msg: MT.noTarget };
  let L = null;
  try { L = sceneItems(engineApi(), splitDoc(s.text), s.parsed, sc.name); } catch { L = null; }
  if (!L) return { ok: false, msg: T.pgRefused };
  const set = Number.isInteger(t.at.i), old = set ? sc.items[t.at.i] : null, was = innerNode(old);
  let node;
  if (x.kind === 'sound') node = { t: 'sound', name: x.name };
  else {
    const kind = x.kind === 'video' ? 'video' : x.kind === 'voice' ? 'audio' : 'photo';
    // на месте сообщения с файлом – тот же герой и подпись
    node = was && was.t === 'msg' ? Object.assign({}, was, { kind, file: x.name }) : { t: 'msg', who: lastWriter(story, t.key, set ? t.at.i - 1 : t.at.after), kind, text: '', file: x.name };
    if (kind !== 'photo') delete node.hidden;
  }
  const op = set ? rowOps.set(L, sc.name, t.at.i, wrapLike(old, node)) : rowOps.insert(L, sc.name, t.at.after, node);
  const m = view.media;
  view.media = null; view.page = t.key;
  const r = pageOp(op, set ? t.at.i : t.at.after + 1);
  if (!r.ok) { view.media = m; return r; }
  return r;
}

// Правка со страницы: шаг в окне, перерисовка на месте, черновик
// Вышедшая серия (или неизвестно): правка не меняет решений зрителей – иначе отказ словами (editor/shared/released.js)
function releasedNo(e, baseText, story) {
  if (!e || lockOf(e) === 'no' || typeof baseText !== 'string' || !story) return null;
  const d = decisionsChanged(engineApi().parseStory2(baseText).story, story);
  return d ? releasedMsg(lockOf(e), d.scene, d.people) : null;
}
function pageOp(op, mark) {
  if (saving || writing) return { ok: false, msg: T.saving };
  if (!ses) return { ok: false, msg: T.pgRefused };
  // вышедшая серия: отказ до правки, а не только при сохранении
  const ep = view && cache.get(view.id) ? cache.get(view.id).e : null;
  if (ep && lockOf(ep) !== 'no') {
    const t = runOps(engineApi(), ses.text, [op]), no = t.ok ? releasedNo(ep, ses.base, t.parsed.story) : null;
    if (no) return { ok: false, code: 'released', msg: no };
  }
  const r = ses.do(op);
  if (!r.ok) return r;
  ses.seal(); // одно «Готово» – один шаг
  if (noteNow && noteNow.stale) note(null); // «Серию изменили в другом месте…» – уже не о том, что на экране (Q3)
  if (op.op === 'renameScene' && view && view.page) view.page = engineApi().sceneKey(op.name); // та же сцена, новое название
  view.mark = Number.isInteger(mark) ? mark : op.at.item;
  const at = placeAfter(op, false, view.mark);
  afterStep();
  if (at) selectAt(null, at.key, at.item, at.opt);
  return r;
}
// Правка мышью на дереве (место – новая или изменённая сцена): тот же шаг, потом схема показывает новое – раскрывает ветку, доводит до видного места, подсвечивает
const treeViews = new WeakMap(); // правка мышью → вид схемы до неё
function treeApply(op, focus) {
  const id = view ? view.id : null, before = id ? viewOf(id) : null;
  const r = pageOp(op);
  if (r && r.ok && before) treeViews.set(op, before);
  if (r && r.ok && focus && mapApi && mapApi.focus) mapApi.focus(focus);
  if (r && r.ok && focus) { const k = (focus.fresh || [])[0] || (focus.keys || [])[0]; if (k) selectAt(null, k); }
  return r;
}
function afterStep() {
  updateTop();
  saveDraftSoon();
  const it = view && view.kind === 'episode' ? cache.get(view.id) : null;
  if (it) renderEpisode(it, true);
}

// «Шаг назад» / «Вернуть»: правка была в другой сцене – открыть её
// нажали «Шаг назад» / «Вернуть», пока идёт сохранение или отмена: шаги ждут конца записи и не теряются
let stepsLater = [];
function stepsNow() {
  if (saving || writing) return;
  const list = stepsLater; stepsLater = [];
  for (const b of list) step(b);
}
function step(back) {
  if (ses && (saving || writing)) { if (stepsLater.length < 50) stepsLater.push(back); return; }
  if (!ses) return;
  if (pageApi && pageApi.editing() && !pageApi.finish()) return;
  const s = back ? ses.undo() : ses.redo();
  if (!s) return;
  const at = s.op && s.op.at ? s.op.at : {}, name = s.op.op === 'moveItem' && !back ? s.op.to.scene : s.op.op === 'renameScene' && !back ? s.op.name : at.scene;
  if (view && view.page && name && parser.sceneKey(name) !== view.page) {
    const k = parser.sceneKey(name), st = ses.parsed().story;
    if (st.scenes[k]) { view.page = k; note({ text: T.otherScene(st.scenes[k].name) }); }
  }
  view.mark = Number.isInteger(at.item) ? at.item : Number.isInteger(at.after) ? at.after + 1 : null;
  if (back && treeViews.has(s.op)) setView(view.id, treeViews.get(s.op)); // схема – как до правки мышью
  const to = placeAfter(s.op, back, view.mark);
  afterStep();
  if (to) selectAt(null, to.key, to.item, to.opt);
}

// «Сохранить»: что изменится – у помощника; новые ошибки, пустая сцена, заметки для Claude – с вопросом.
// Кнопки вышедшей серии не меняются вовсе – окно не даёт такую правку (releasedNo), помощник отказывает (422 released)
async function saveAll() {
  if (!ses || !ses.dirty || saving || writing) return;
  if (pageApi && pageApi.editing() && !pageApi.finish()) return;
  const s = ses, ops = s.pending(), text = s.text;
  if (!ops) { await stepBackSave(s); return; }
  const e = groups.flatMap((g) => g.episodes).find((x) => x.id === s.id);
  if (!e) return;
  const g = seriesOf(e), before = g ? cachedCheck(g) : null;
  saving = true; updateTop();
  try {
    const p = await sendLocked('/api/preview', e, { ops }, T.unlockAsk);
    let more = {};
    const notes = p.comments && p.comments.length > 0; // уходят заметки для Claude – тоже с вопросом
    if (p.newErrors.length || p.emptied || notes) {
      if (!(await askSave(p))) return;
      more = { acceptNewErrors: p.newErrors.length > 0, acceptEmpty: !!p.emptied, acceptComments: notes };
    }
    writing = true;
    let done = false;
    // черновик, который ещё ждёт отправки или в пути, пришёл бы уже после записи и остался бы у помощника: отменили
    // сохранение – и старая правка вернулась бы сама. Поэтому таймер гасим и ждём очередь; запись не вышла – черновик снова нужен
    clearTimeout(draftTimer); draftTimer = 0;
    try { await draftChain; await sendLocked('/api/save', e, Object.assign({ ops }, more), T.unlockAsk); done = true; } finally { if (!done) { writing = false; saveDraftSoon(); } }
    s.saved(text);
    s.drafted = false;
    saving = false;
    await afterWrite(e.id, view && view.scene, before, false);
  } catch (err) {
    note({ text: T.error(err.message), warn: true });
  } finally { saving = false; updateTop(); stepsNow(); }
}

// «Шаг назад» за сохранение, правками не собрать (новые, удалённые, переименованные сцены): если в окне ровно текст
// до последнего сохранения – «Сохранить» отменяет его у помощника (/api/undo со всеми его проверками и wantSha);
// дальше назад – сразу кнопка «Отменить последнее сохранение» и что нажать
async function stepBackSave(s) {
  const e = groups.flatMap((g) => g.episodes).find((x) => x.id === s.id), it = cache.get(s.id), text = s.text;
  const noWay = () => note({ text: T.saveNoWay(s.pendingWhy()), warn: true });
  if (!e || !it || !it.undo) { noWay(); return; }
  if (it.undoNo) { note({ text: it.undoNo, warn: true }); return; } // серия вышла: откат менял бы названия сцен или кнопки
  saving = true; updateTop();
  try {
    const want = await sha256hex(text);
    writing = true;
    try { await sendLocked('/api/undo', e, { wantSha: want }, T.undoLocked); }
    catch (err) {
      writing = false;
      if (err.status === 409 && err.body && err.body.code === 'far') { note({ text: T.backFar, warn: true, act: { label: T.undo, run: () => undoLast(it, true) } }); return; }
      throw err;
    }
    s.saved(text);
    if (s.drafted) { s.drafted = false; sendDraft({ id: e.id, drop: true }); }
    saving = false;
    await afterWrite(e.id, view && view.scene, null, true);
  } catch (err) {
    note({ text: T.error(err.message), warn: true });
  } finally { saving = false; updateTop(); stepsNow(); }
}
async function sha256hex(t) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Вопрос перед сохранением – строкой под верхней полосой → true (сохранить) / false
function askSave(p) {
  return new Promise((resolve) => {
    const old = $('ask'); if (old) old.remove();
    const done = (v) => { box.remove(); resolve(v); };
    const no = h('button', { className: 'tb main', type: 'button', 'data-act': 'save-no', text: T.saveAskNo, onClick: () => done(false) });
    const box = h('div', { className: 'ask-bar', role: 'alertdialog', 'aria-label': T.saveAsk },
      p.emptied ? h('p', { text: T.askEmpty }) : null,
      p.comments && p.comments.length ? h('div', null, h('p', { text: T.askComments }), h('ul', null, p.comments.slice(0, 6).map((x) => h('li', { text: x.trim().replace(/^\/\/\s*/, '') }))), p.lostComments > 6 ? h('p', { text: T.askMore(p.lostComments - 6) }) : null) : null,
      p.newErrors.length ? h('div', null, h('p', { text: T.askErrors }), h('ul', null, p.newErrors.slice(0, 6).map((x) => h('li', { text: x.msg })))) : null,
      h('div', { className: 'edit-btns' }, h('button', { className: 'tb danger', type: 'button', 'data-act': 'save-yes', text: T.askYes, onClick: () => done(true) }), no));
    box.id = 'ask';
    box.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); done(false); } });
    $('app').append(box);
    no.focus();
  });
}

// Верхняя полоса: «Шаг назад», «Вернуть», «Не сохранено: N правок» + «Сохранить»
function topBar() {
  const back = h('button', { className: 'top-btn', type: 'button', 'data-act': 'step-back', title: T.stepBackTip, onClick: () => step(true) }, h('span', { className: 'top-ic', 'aria-hidden': 'true', text: '↶' }), T.stepBack);
  const fwd = h('button', { className: 'top-btn', type: 'button', 'data-act': 'step-fwd', title: T.stepFwdTip, onClick: () => step(false) }, h('span', { className: 'top-ic', 'aria-hidden': 'true', text: '↷' }), T.stepFwd);
  const state = h('span', { className: 'top-state', role: 'status' });
  const save = h('button', { className: 'top-save', type: 'button', 'data-act': 'save-all', title: T.saveTip, onClick: () => saveAll(), text: T.saveAll });
  const box = h('div', { className: 'top-edit' }, h('div', { className: 'top-steps' }, back, fwd), h('div', { className: 'top-saveBox' }, state, save));
  box.id = 'topEdit';
  box.hidden = true;
  $('engine').before(box);
  ways = makeWays({ onPick: pickWay, onWidth: applyWay });
  $('engine').before(ways.el);
  live = makeLive($('app'), { onPick: fromChat, onKeys: keys });
  applyWay();
}

// ---- J2б: «Переписка», «Редактор», «Рядом» (editor/ways.js, editor/livechat.js) ----
// Что на экране сейчас: 'chat' | 'edit' | 'both' | '' (серия не открыта). Идёт тест – только редактор с тестом;
// «Звуки и картинки» и «Герои» – экраны редактора, даже если выбрана «Переписка»
function wayNow() {
  if (!view || view.kind !== 'episode') return '';
  if (test) return 'edit';
  return ways.way === 'chat' && (view.media || view.people) ? 'edit' : ways.way;
}
function applyWay() {
  if (!ways) return;
  const now = wayNow();
  $('app').dataset.way = now || 'none';
  ways.paint(!!now, now);
  live.visible(now === 'chat' || now === 'both');
}
// Нажали кнопку переключателя. Открытое поле – «Готово» (не прошло – остаёмся); из спрятанного – на то же сообщение
function pickWay(next) {
  const was = wayNow();
  if (next !== 'edit' && !fieldsDone()) return;
  if (next !== 'edit' && test) closeTest();
  const toEditor = was === 'chat' && next !== 'chat' ? live.place() : 0, toChat = was === 'edit' && next !== 'edit' ? editorLine() : 0;
  ways.set(next);
  if (next === 'chat' && view && (view.media || view.people)) {
    view.media = null; view.people = false;
    const it = cache.get(view.id);
    if (it) renderEpisode(it);
  }
  applyWay();
  if (toEditor) openAt(toEditor);
  if (toChat) { if (view.at || toChat !== firstLineOf()) live.go(toChat); else live.fromStart(); }
}
// Первая строка первой сцены: редактор стоит на ней, пока его не листали
function firstLineOf() {
  const it = shown(cache.get(view.id)), s = it && it.parsed && it.parsed.story, sc = s && s.scenes[s.sceneOrder[0]];
  return sc && sc.items.length ? sc.items[0].line : 0;
}
// Открытое поле правки закрыть, как «Готово»; false – не прошло или человек остался в правке текста
function fieldsDone() {
  if (draft && !leaveDraft()) return false;
  for (const a of [pageApi, inlineApi]) if (a && a.editing() && !a.finish()) return false;
  return true;
}

// Что показывать в переписке: текст окна (it – из shown()), файлы и звуки серии, начало – после прошлых серий
function liveShow(it) {
  const e = it.e;
  if (!it.parsed || !it.parsed.story.sceneOrder.length) { live.show({ id: e.id, why: T.liveNo(e.bad ? T.bad[e.bad] : T.liveNoScenes) }); return; }
  live.show({ id: e.id, text: it.text, story: it.parsed.story, media: mediaOf(e.id), sound: (n) => soundOf(n, e.id),
    own: () => assetsOf(e.id).then((a) => (a.sounds || []).filter((x) => x && x.own).map((x) => x.name)), carry: () => carryOf(e) });
}
// Перенос из прошлых серий («кнопками по умолчанию», как в тесте): без него часть строк «если …» не увидеть
const carries = new Map(); // серия → { key, p }
function carryOf(e) {
  if (!(e.n > 1)) return Promise.resolve(null);
  const g = seriesOf(e), key = g ? shaKey(g) : '';
  const c = carries.get(e.id);
  if (c && c.key === key) return c.p;
  const p = prevChain(e).then((chain) => { const r = prevEnd(runApi, chain, deadline(ACTION_MS * 0.6)); return r ? r.carry : null; });
  carries.set(e.id, { key, p });
  p.catch(() => carries.delete(e.id));
  return p;
}
// Набирают слова (op – правка, какой она будет): переписка показывает их сразу; op нет – текст окна
function liveType(op, key, item) {
  if (!op) { live.type(null); return; }
  const s = ses;
  live.type(() => {
    if (!s || ses !== s) return null;
    const r = runOps(engineApi(), s.text, [op]), sc = r.ok ? r.parsed.story.scenes[key] : null;
    return r.ok ? { text: r.text, line: sc && sc.items[item] ? lineAt(r.parsed.story, { key, item, opt: op.at.opt }) : 0 } : null;
  });
}

// ---- Место: view.at – { key, item, opt, line, text } – сообщение, выбранное в редакторе или в чате ----
function lineAt(story, a) {
  const sc = story.scenes[a.key], n = sc && Number.isInteger(a.item) ? sc.items[a.item] : null;
  if (!sc) return 0;
  if (!n) return sc.line;
  const y = innerNode(n), o = y && y.options && Number.isInteger(a.opt) ? y.options[a.opt] : null;
  return o ? o.line : n.line;
}
// Выбрали в редакторе сцену (item нет), строку или кнопку – переписка идёт туда же
function selectAt(it, key, item, opt) {
  if (following || !view || view.kind !== 'episode') return;
  const x = it || shown(cache.get(view.id));
  if (!x || !x.parsed) return;
  const line = lineAt(x.parsed.story, { key, item, opt });
  if (!line) return;
  const was = atNow(x);
  if (was && was.key === key && was.item === item && (Number.isInteger(was.opt) ? was.opt : null) === (Number.isInteger(opt) ? opt : null)) return void live.go(was.line);
  view.at = Number.isInteger(item) ? { key, item, opt: Number.isInteger(opt) ? opt : null, line, text: x.text } : null;
  if (!view.page && mapApi && mapApi.at) mapApi.at(atNow(x));
  live.go(line);
}
// Выбранное место, если текст с тех пор тот же (в другом тексте номера строк другие)
const atNow = (it) => (view.at && view.at.text === it.text ? Object.assign({}, view.at, { optLine: Number.isInteger(view.at.opt) ? lineAt(it.parsed.story, view.at) : 0 }) : null);
// Где правка: строка, которую поменяли, добавили или перенесли; новая сцена; удалили – чат стоит на месте
function placeAfter(op, back, mark) {
  const s = ses ? ses.parsed().story : null, key = (n) => (n && s ? parser.sceneKey(n) : '');
  if (!s || !op || !op.at) return null;
  if ((op.op === 'removeItem' && !back) || (op.op === 'insertItem' && back)) return null;
  const away = op.op === 'moveItem' && !back && op.to.scene !== op.at.scene;
  const k = key(op.op === 'moveItem' && !back ? op.to.scene : op.at.scene), item = away ? op.to.after + 1 : mark;
  if (!['setText', 'insertItem', 'removeItem', 'moveItem', 'setItem', 'option'].includes(op.op) || !s.scenes[k] || !Number.isInteger(item) || !s.scenes[k].items[item]) return null;
  return { key: k, item, opt: Number.isInteger(op.at.opt) ? op.at.opt : null };
}
// Нажали на сообщение в переписке: «Рядом» – редактор открывает его строку; одна переписка – сообщение обведено в чате
function fromChat({ line }) { if (wayNow() === 'both') openAt(line); }
function openAt(line) {
  if (!view || view.kind !== 'episode' || view.media || view.people || $('panel') || !fieldsDone()) return;
  const it = shown(cache.get(view.id));
  if (!it || !it.parsed) return;
  const story = it.parsed.story, t = targetOf(story, it.lines, line), items = story.scenes[t.scene].items;
  const item = Math.max(0, items.indexOf(t.at || t.node)), opt = t.kind === 'choice' && line >= t.node.options[0].line ? t.opt : null;
  following = true;
  try {
    view.at = { key: t.scene, item, opt, line, text: it.text };
    if (!view.page && (view.tab === 'text' || !it.model)) {
      view.hl = line;
      const list = [...document.querySelectorAll('.src li')];
      list.forEach((li, i) => li.classList.toggle('hl', i === line - 1));
      if (list[line - 1]) list[line - 1].scrollIntoView({ block: 'center' });
      return;
    }
    if (view.page) {
      if (view.page !== t.scene || view.choice || !pageApi || !pageApi.mark || !pageApi.mark(item, opt)) { openPage(it, t.scene, item, opt); if (pageApi && pageApi.mark) pageApi.mark(item, opt); }
      return;
    }
    if (inlineApi) { inlineApi.close(); inlineApi = null; }
    view.inline = null;
    if (mapApi && mapApi.pickRow) mapApi.pickRow(atNow(it));
    else if (mapApi) mapApi.show(t.scene);
  } finally { following = false; }
}
// Строка текста, на которой стоит редактор: выбранное сообщение, если его видно, иначе верхнее видимое (0 – не понять)
function editorLine() {
  const it = view && view.kind === 'episode' ? shown(cache.get(view.id)) : null;
  if (!it || !it.parsed || view.media || view.people) return 0;
  const story = it.parsed.story, at = atNow(it), main = $('main').getBoundingClientRect();
  if (view.page) {
    if (view.choice) return at ? at.line : 0;
    const head = document.querySelector('#main .pg-head'), top = head ? head.getBoundingClientRect().bottom : main.top;
    const inView = (el) => { const r = el.getBoundingClientRect(); return r.bottom > top + 12 && r.top < main.bottom - 12; };
    const rows = [...document.querySelectorAll('#main .pg-row[data-item]')].filter((r) => r.dataset.item !== 'new' && inView(r));
    if (at && at.key === view.page && rows.some((r) => Number(r.dataset.item) === at.item)) return at.line;
    return rows.length ? lineAt(story, { key: view.page, item: Number(rows[0].dataset.item) }) : 0;
  }
  if (view.tab === 'text' || !it.model) {
    const i = [...document.querySelectorAll('.src li')].findIndex((li) => li.getBoundingClientRect().top >= main.top - 2);
    return view.hl || i + 1;
  }
  const p = mapApi && mapApi.place ? mapApi.place() : null;
  if (!p) return at ? at.line : 0;
  return at && at.key === p.key && at.item === p.item ? at.line : lineAt(story, p);
}

function updateTop() {
  applyWay();
  const box = $('topEdit');
  if (!box) return;
  const on = !!ses && !!view && view.kind === 'episode' && view.id === ses.id;
  box.hidden = !on;
  if (!on) return;
  const busy = saving || writing;
  box.querySelector('[data-act="step-back"]').disabled = busy || !ses.canUndo;
  box.querySelector('[data-act="step-fwd"]').disabled = busy || !ses.canRedo;
  box.querySelector('.top-state').textContent = busy ? T.saving : ses.dirty ? T.unsaved(ses.count) : T.allSaved;
  box.querySelector('.top-save').hidden = !ses.dirty;
  box.querySelector('.top-save').disabled = busy;
}

// Ctrl + Z, Ctrl + Y (и Ctrl + Shift + Z), Ctrl + S; пока набирают текст – Z и Y принадлежат полю
function keys(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.code === 'KeyZ' ? 'z' : e.code === 'KeyY' ? 'y' : e.code === 'KeyS' ? 's' : '';
  if (!k) return;
  if (k === 's') { e.preventDefault(); if (!draft) saveAll(); return; }
  const t = e.target, typing = t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable);
  if (typing || !ses || !view || view.kind !== 'episode') return;
  e.preventDefault();
  step(k === 'z' && !e.shiftKey);
}
