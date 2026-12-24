// Свои истории на компьютере: то же дерево, что у серий, только всё лежит в этом браузере (техзадание 20). Здесь – то, чего
// нет у помощника: запись после каждой правки, полосы «открыта ещё раз» и «нет места», левая колонка, название, свои фото
// и звуки, место, общее с телефоном. Окно (main.js) грузит этот файл, только когда открыли свою историю; папка author/ –
// тоже отсюда. Всё – через textContent.
import { db, askPersistent } from '../js/storage.js';
import { makeStore } from '../author/store.js';
import { deviceStore } from './store-device.js';
import { useWords, D } from './device-words.js';
import { T as P, hhmm, countLine, whyNot } from '../author/texts.js';
import { storyInfo, titleShown, OPEN_END, NO_TITLE } from '../author/info.js';
import { findHoles } from '../author/holes.js';
import { clean } from '../author/edit.js';
import { withHidden } from '../author/heroops.js';
import { shutChoices } from '../author/trust.js';
import { pastLimit } from '../author/copyfile.js';
import { handOver } from '../author/download.js';
import { fromIcon } from '../author/keepicon.js';
import { mayWipeOnMac } from './keepdock.js';
import { picksTo, sceneEnd } from '../author/model.js';
import { BACKS, backFile } from '../author/backs.js';
import { readPhoto } from '../author/photo.js';
import { readSound } from '../author/record.js';
import { decode } from '../author/player.js';
import { ourVoice } from '../author/oldvoice.js';
import { SOUND_SEC } from '../author/media.js';
import { SOUNDS } from '../author/soundlist.js';
import { pathOp } from './shared/pathops.js';
import { runOps } from './shared/verify.js';
import { ownProblems, lineOf, stubs } from './owncheck.js';
import { setNames } from './shared/words.js';
import { setSynth, bar as smallBar } from './pop.js';
import { h, clear } from './dom.js';

const HOME = '../index.html';
const MAX_LONG = 480000, MAX_SCENES = 390; // как author/edit.js: своя история всегда помещается в файл
const PIC = /\.(jpe?g|png|webp|gif|heic|heif)$/i;
export { D };

// engine() – разбор и правила; win – окно: { note(текст, тревога), open(id), take() – показать то, что новее, ses(), paint(),
// done(правка) – поле закрыть, false – не прошло, put(правка) – сделать правку → прошла ли }
export function makeDevice({ engine, win }) {
  useWords();
  setNames(SOUNDS.map((s) => [s.name, s.title]).concat(BACKS.map((b) => [`фон-${b.id}.jpg`, b.title]), [['конец ' + OPEN_END, OPEN_END]]));
  document.title = D.title;
  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = new URL('./device.css', import.meta.url).href;
  document.head.append(link);
  document.documentElement.classList.add('own-tree');

  const own = makeStore(db, { persist: askPersistent, voice: (b) => ourVoice(b, decode, SOUND_SEC) }); // как у телефона: author/home.js
  const root = new URL('../', location.href).href, E = engine();
  const store = deviceStore(own, E, {
    root, backs: BACKS.map((b) => ({ name: `фон-${b.id}.jpg`, title: b.title })), drawBack: (n) => backFile(BACKS.find((b) => `фон-${b.id}.jpg` === n)),
    readPhoto, readSound, check, words: (code, kind) => (code === 'full' ? D.full : code === 'space' ? D.noPlace : code === 'db' ? D.noDb : kind === 'picture' ? D.photo[code] || D.photo.other : D.audio[code] || D.audio.other),
  });

  // ---------- Проверка: рядом со страницей; пришёл новый текст – прежний счёт бросаем ----------
  let worker = null, job = null;
  function check(text, media) {
    if (job) { job.no(Object.assign(new Error('old'), { status: 499 })); if (worker) worker.terminate(); worker = null; job = null; }
    return new Promise((ok, no) => {
      const me = job = { no }, here = () => setTimeout(() => { if (job !== me) return; job = null; try { ok(ownProblems(text, media)); } catch (e) { no(e); } }, 30);
      try { worker = worker || new Worker(new URL('./check-worker.js', import.meta.url), { type: 'module' }); } catch (e) { here(); return; }
      worker.onmessage = (e) => { if (job !== me) return; job = null; if (e.data.error) no(new Error(e.data.error)); else ok(e.data); };
      worker.onerror = (e) => { e.preventDefault(); worker = null; here(); };
      worker.postMessage({ text, media });
    });
  }

  // ---------- Правка: общие правила дерева и то, что знает только своя история (доверие, «удалили из чата», размер файла) ----------
  function one(t, op) {
    if (op.op === 'own-head') return pathOp(E, t, { act: 'head', title: op.title }, OPEN_END);
    if (op.op === 'own-end') return pathOp(E, t, { act: 'end', scene: op.scene, title: '' }, OPEN_END);
    if (op.op !== 'people') return runOps(E, t, [op]);
    const r = withHidden(E, t, (x) => runOps(E, x, [op]), { from: op.act === 'set' ? op.who : '', to: op.name }), was = E.parseStory2(t).story;
    // третий герой в личной переписке – это уже общий чат, как на телефоне
    return r.ok && op.act === 'add' && !was.isGroup && was.charOrder.length >= 2 ? pathOp(E, r.text, { act: 'head', group: true, chat: 'Общий чат' }, OPEN_END) : r;
  }
  const shut = (t) => (/^\s*нужно\s*:/im.test(t) ? shutChoices(E.parseStory2(t).story).length : 0);
  function run(text, ops) {
    let r = null;
    if (ops.some((o) => o.op === 'people' || o.op === 'own-head' || o.op === 'own-end')) { r = { ok: true, text }; for (const o of ops) { r = one(r.text, o); if (!r.ok) return Object.assign({ msg: whyNot(r.code) }, r); } } else r = runOps(E, text, ops);
    if (!r.ok || r.text === text) return r;
    if (r.text.length > text.length && (r.text.length > MAX_LONG || (r.text.match(/\n==/g) || []).length > MAX_SCENES)) return { ok: false, code: 'long', msg: whyNot('long') };
    if (shut(r.text) > shut(text)) return { ok: false, code: 'allshut', msg: whyNot('allshut') };
    // такой файл потом не открылся бы ни у друга, ни из копии. История уже за пределом – не растёт, но слова править и сокращать можно
    const c = pastLimit(text, r.text);
    if (c) return { ok: false, code: c, msg: c === 'gaps' ? D.gaps : c === 'many' ? D.many : c === 'long' ? D.long : D.cantOpen };
    return r.parsed ? r : Object.assign(r, { parsed: E.parseStory2(r.text) });
  }

  // ---------- Запись: сразу после правки ----------
  let turn = 0, st = { kind: '', at: 0, code: '' }, slow = 0, tick = 0, last = Promise.resolve(), box = null, cur = null; // cur – { id, title }
  const set = (x) => { st = x; clearTimeout(tick); if (x.kind === 'saved') tick = setTimeout(win.paint, 60000 - Math.min(59000, Date.now() - x.at)); win.paint(); };
  function write(id, text) {
    const me = ++turn;
    clearTimeout(slow);
    slow = setTimeout(() => { if (me !== turn) return; set({ kind: 'wait', at: 0, code: '' }); slow = setTimeout(() => { if (me === turn) win.paint(); }, 4000); }, 350); // место освобождается долго – слова другие
    last = store.save({ id, baseSha: cur && cur.id === id ? cur.sha : '', text }).then((r) => {
      if (me !== turn) return;
      clearTimeout(slow); set({ kind: 'saved', at: r.at || Date.now(), code: '' }); if (!asks) hideBar();
    }, (err) => {
      if (me !== turn) return;
      clearTimeout(slow);
      const code = (err.body && err.body.code) || 'db', again = st.kind === 'fail' && st.code === code;
      set({ kind: 'fail', at: 0, code });
      if (!again || !box) trouble(code);
    });
    return last;
  }
  const words = () => (st.kind === 'wait' ? (own.freeing() > 3500 ? P.freeing : P.saving) : st.kind === 'fail' ? P.notSaved : st.kind === 'saved' && Date.now() - st.at < 60000 ? P.savedNow : st.at ? P.savedAt(hhmm(st.at)) : '');

  // ---------- Полоса: открыта ещё раз, удалили, нет места ----------
  let asks = false; // на полосе вопрос о словах другой вкладки: своя запись его не закрывает
  function hideBar() { if (box) box.remove(); box = null; asks = false; }
  function showBar(title, text, btns, more = null) {
    hideBar();
    box = h('div', { className: 'ask-bar own-bar', role: 'alertdialog', 'aria-label': title, 'data-act': 'own-bar' }, h('p', { className: 'own-bar-t', text: title }), text ? h('p', { text }) : null, more,
      h('div', { className: 'edit-btns' }, btns.map(([act, label, fn], i) => h('button', { className: 'tb' + (i ? '' : ' main'), type: 'button', 'data-act': act, text: label, onClick: fn }))));
    document.getElementById('app').append(box);
  }
  function trouble(code) {
    if (code === 'other') showBar(P.otherTitle, D.other, [['own-apart', P.otherMine, () => apart()], ['own-take', P.otherTake, () => { set({ kind: '', at: 0, code: '' }); hideBar(); win.take(); }]]);
    else if (code === 'gone') showBar(P.goneTitle, P.goneText, [['own-apart', P.goneMine, () => apart()], ['own-all', D.all, () => leave('')]]);
    else if (code === 'big') showBar(P.failTitle, whyNot('long'), [['own-copy', P.failCopy, () => copy()]]);
    else showBar(P.failTitle, code === 'space' ? D.space : D.db, [['own-copy', P.failCopy, () => copy()], ['own-again', P.failRetry, async () => { const s = win.ses(); if (!s) return; await write(s.id, s.text); if (st.kind === 'fail') { const p = box && box.querySelectorAll('p')[1]; if (p) p.textContent = D.still; } }]]);
  }
  // В другом окне остались слова, которые в базу не легли, – спрашиваем, а не стираем
  function askLeft(id) {
    const w = store.left(id);
    if (!w) return;
    showBar(P.leftTitle, P.leftText, [['own-left', P.leftKeep, () => apart(w)], ['own-left-no', P.leftDrop, () => { store.drop(w); hideBar(); askLeft(id); }]]);
    asks = true;
  }
  // Мою версию – новой историей; она и открывается
  // from – слова другой вкладки (askLeft)
  async function apart(from = null) {
    const s = from ? { id: cur.id, text: from.text } : win.ses();
    if (!s) return;
    let id = '';
    try { id = await store.apart(s.id, s.text, from); } catch (e) { win.note(e.code === 'space' || (e.body && e.body.code === 'space') ? D.space : P.notSaved, true); return; }
    turn++;
    set({ kind: '', at: 0, code: '' }); hideBar();
    await win.open(id);
    win.note(D.apart);
  }

  // ---------- Копия, уход на экраны телефона ----------
  // Копия потом не откроется – говорим до скачивания, как на телефоне (author/download.js): слова в ней всё равно есть → да или нет
  const askShut = (many) => new Promise((yes) => {
    const end = (r) => { hideBar(); if (!r && st.kind === 'fail') trouble(st.code); yes(r); };
    showBar(P.shutTitle, D.shutOne(many), [['own-shut-yes', P.shutGo, () => end(true)], ['own-shut-no', P.shutNo, () => end(false)]]);
  });
  async function copy() {
    const s = win.ses();
    if (!s) return;
    let done = '', lost = 0, shut = false;
    try {
      const rec = await own.open(s.id).catch(() => null), f = await own.packOne({ title: storyInfo(s.text).title, icon: rec ? rec.icon : '', text: s.text }, s.id);
      if (f && f.heavy) { win.note(D.copyHeavy, true); return; }
      lost = f ? f.lost : 0;
      shut = !!f && !!f.shut && f.shut.length > 0;
      if (shut && !(await askShut(f.shut[0].code === 'many'))) return;
      done = f ? await handOver(f, false) : '';
    } catch (e) { console.warn(e); }
    if (done === 'stop') return;
    if (done && !shut) own.copied(s.id).catch(() => {}); // такая копия – не копия: напоминать про неё не перестаём
    win.note(!done ? D.copyFail : lost ? P.copyLost(lost) : D.copyDone, !done || lost > 0);
  }
  async function leave(page) {
    if (!win.done()) return;
    putPlace(true);
    await last;
    if (st.kind === 'fail' && page !== '') { trouble(st.code); return; }
    location.href = `${HOME}#own${page ? '/' + page : ''}`;
  }

  // ---------- «Готово»: история появится в «Читать». Порядок и слова – как на телефоне (author/write.js) ----------
  const oneTitle = (v) => clean(v).replace(/\s+/g, ' ').replace(/->/g, '→').slice(0, 80).trim();
  const finB = h('button', { className: 'top-save own-fin', type: 'button', 'data-act': 'own-finish', text: P.done, onClick: () => finish() });
  let toCheck = null, finBusy = false;
  function finBar(title, text, btns, more) {
    showBar(title, text, btns, more);
    asks = true; // запись её не закрывает – только сам человек
    box.classList.add('own-finbar'); box.tabIndex = -1;
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finClose(); } });
    (box.querySelector('input') || box).focus();
  }
  // вопрос о словах другой вкладки мог ждать под этой полосой – возвращаем его
  function finClose() { hideBar(); if (cur) askLeft(cur.id); finB.focus(); }
  async function finish() {
    if (finBusy || !win.done()) return; // поле не закрылось – о нём уже сказали
    finBusy = true;
    try { await finGo(); } finally { finBusy = false; }
  }
  async function finGo() {
    const s = win.ses(), info = s && storyInfo(s.text);
    if (!s) return;
    if (!info.msgs) { win.note(P.rdyEmpty, true); return; }
    if (info.title === NO_TITLE) { askName(); return; }
    await last;
    if (!cur || cur.id !== s.id) return;
    if (st.kind === 'fail') { trouble(st.code); return; }
    const ok = await own.setReady(s.id, true).catch(() => false), media = await own.media.list(s.id).catch(() => []);
    if (!cur || cur.id !== s.id) return;
    if (!ok) { win.note(P.notSaved, true); return; }
    win.note('');
    const parsed = E.parseStory2(s.text), n = findHoles(parsed, s.text, media).bad.filter((x) => x.title !== P.hole.end).length + stubs(parsed.story).length; // не дописана – не «недоделанное»
    finBar(P.rdyTitle, P.finText, [
      ['own-fin-read', P.finRead, async () => { hideBar(); await own.place.set(s.id, null, true).catch(() => {}); leave(`r/${s.id}/lib`); }],
      ['own-fin-send', P.toFriend, () => { hideBar(); leave('s/' + s.id); }], ['own-fin-more', P.toEdit, finClose]],
    n ? h('p', { className: 'own-finbad' }, P.finBad(n) + ' ', h('button', { className: 'lnk', type: 'button', 'data-act': 'own-fin-look', text: P.finLook, onClick: () => { finClose(); if (toCheck) toCheck(); } })) : null);
  }
  function askName() {
    const f = h('input', { className: 'ns-in', type: 'text', 'data-act': 'own-fin-name', 'aria-label': P.storyName }), warn = h('p', { className: 'own-finwarn', role: 'status' });
    f.placeholder = P.finHint; f.maxLength = 80;
    const go = () => {
      const t = oneTitle(f.value);
      if (!t || t === NO_TITLE) { warn.textContent = P.finNoName; f.focus(); return; }
      if (win.put({ op: 'own-head', at: {}, title: t })) { finClose(); finish(); }
    };
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } });
    finBar(P.finName, '', [['own-fin-ok', P.done, go], ['own-fin-no', P.cancel, finClose]], h('div', { className: 'own-finname' }, f, warn));
  }

  // ---------- Место: общее с телефоном – метка «новое встанет сюда» и открытые кнопки в черновике ----------
  let placeT = 0, spot = null;
  const jumpKey = (id) => 'own-jump|' + id;
  // выбрали строку: { key, item }
  function placeAt(id, story, at) { spot = { id, story, at }; clearTimeout(placeT); placeT = setTimeout(putPlace, 400); }
  function putPlace() {
    clearTimeout(placeT);
    const s = spot;
    spot = null;
    if (!s || !s.story.scenes[s.at.key]) return;
    const end = sceneEnd(s.story, s.at.key), item = Number.isInteger(s.at.item) ? s.at.item : -1;
    own.draft.get(s.id).then((d) => own.draft.set(s.id, Object.assign({}, d && typeof d === 'object' ? d : { text: '' }, { id: s.id, picks: picksTo(s.story, s.at.key) || {}, mark: { scene: s.at.key, after: Math.min(item, end ? end.after : item) } }))).catch(() => {});
  }
  // где открыть: пришли с проверки, карты, переписки – туда; иначе – где писали в прошлый раз. → строка текста или 0
  async function placeOf(id, story) {
    let j = null;
    try { j = JSON.parse(sessionStorage.getItem(jumpKey(id)) || 'null'); sessionStorage.removeItem(jumpKey(id)); } catch (e) { /* нет памяти */ }
    if (j && typeof j === 'object') { const n = lineOf(story, j); if (n) return n; }
    const d = await own.draft.get(id), m = d && d.mark, sc = m && typeof m.scene === 'string' && Object.prototype.hasOwnProperty.call(story.scenes, m.scene) ? story.scenes[m.scene] : null;
    return sc && Number.isInteger(m.after) ? (sc.items[Math.max(0, m.after)] || sc).line || 0 : 0;
  }

  // ---------- Левая колонка и заголовок ----------
  const act = (name, icon, label, fn, cls = '') => h('button', { className: 'side-new own-act ' + cls, type: 'button', 'data-act': name, onClick: fn }, h('span', { className: 'side-new-ic', 'aria-hidden': 'true', text: icon }), label);
  // groups – истории; o: { pick(e), people(), check() }
  function side(el, groups, o) {
    toCheck = o.check;
    clear(el).append(h('h2', { className: 'side-title', text: D.title }),
      act('new-story', '+', D.fresh, () => leave('new')),
      h('section', { className: 'series' }, h('ul', { className: 'own-list' }, groups.flatMap((g) => g.episodes).map((e) => h('li', null, h('button', { className: 'ep', type: 'button', 'data-id': e.id, title: titleShown(e.title), onClick: () => o.pick(e) }, h('span', { className: 't', text: titleShown(e.title) })))))),
      h('div', { className: 'side-foot' }, ...(!cur ? [] : [
        act('open-people', '◉', D.people, o.people, 'side-people'), act('own-check', '✓', D.check, o.check), act('own-send', '↗', D.send, () => leave('s/' + cur.id)),
        act('own-copy', '↓', D.copy, () => { if (win.done()) copy(); }), act('own-past', '↺', D.past, () => leave('v/' + cur.id))]), act('own-all', '‹', D.all, () => leave('')),
        mayWipeOnMac(navigator.userAgent, navigator.maxTouchPoints, fromIcon()) ? h('p', { className: 'own-dock' }, h('span', { text: D.dock }), h('small', { text: D.dockHow })) : null));
  }
  let renaming = null, pressed = false;
  addEventListener('pointerdown', () => { pressed = true; }, true);
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { pressed = false; }, true);
  function head(it, put) {
    const info = storyInfo(it.text, it.parsed || undefined), name = h('h2', { text: titleShown(info.title) }), row = h('div', { className: 'own-name' }, name);
    const b = h('button', { className: 'tb', type: 'button', 'data-act': 'own-rename', text: D.rename, onClick: () => {
      const f = h('input', { className: 'ns-in', type: 'text', 'data-act': 'own-title', 'aria-label': D.name });
      f.value = info.title === NO_TITLE ? '' : info.title; f.placeholder = D.name; f.maxLength = 80;
      const end = (keep) => {
        if (renaming !== end) return;
        renaming = null;
        const t = oneTitle(f.value) || NO_TITLE;
        row.replaceChildren(name, b);
        if (keep && t !== info.title) put({ op: 'own-head', at: {}, title: t });
      };
      renaming = end;
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); } });
      // поле теряет курсор, потому что нажимают кнопку: запись перерисует страницу, и нажатие пропало бы – сначала дождёмся его
      f.addEventListener('blur', () => {
        if (!pressed) { end(true); return; }
        const then = () => { removeEventListener('pointerup', then, true); removeEventListener('pointercancel', then, true); setTimeout(() => end(true), 0); };
        addEventListener('pointerup', then, true); addEventListener('pointercancel', then, true);
      });
      row.replaceChildren(f, h('button', { className: 'tb main', type: 'button', 'data-act': 'own-title-ok', text: P.done, onClick: () => end(true) }));
      f.focus(); f.select();
    } });
    row.append(b);
    return h('div', { className: 'head' }, row, h('p', { className: 'meta', text: countLine(info) }));
  }

  // ---------- Свой файл с компьютера: at – где спросить «звук или голосовое»; then({ kind, name }) – вставить ----------
  function ownFile(id, at, then, only = '') {
    const i = h('input', { type: 'file', 'data-act': 'own-file-input' }), spotAt = at || { x: innerWidth / 2 - 120, y: innerHeight / 3 };
    i.accept = only === 'picture' ? 'image/*' : only === 'sound' || only === 'voice' ? 'audio/*,.mp3,.m4a,.wav,.ogg' : 'image/*,audio/*,.mp3,.m4a,.wav,.ogg';
    i.hidden = true;
    i.addEventListener('change', () => {
      const f = i.files[0];
      i.remove();
      if (!f) return;
      const put = async (kind) => {
        win.note(D.wait);
        try {
          const r = await store.upload({ id, kind }, f);
          if (!then({ kind, name: r.name, key: r.key })) return;
          win.note(r.moving ? D.gif : r.cut ? D.cut : r.quiet ? D.quiet : '', false);
        } catch (e) { win.note(e.message, true); }
      };
      if (only) put(only);
      else if (/^image\//.test(f.type) || PIC.test(f.name) || /^video\//.test(f.type)) put('picture');
      else smallBar(spotAt, [{ act: 'own-as-sound', label: D.sound, run: () => put('sound') }, { act: 'own-as-voice', label: D.voice, run: () => put('voice') }], D.kind);
    });
    document.body.append(i);
    i.click();
  }

  // Звук, который делает само приложение («synth:имя»), – для ▶ в списках. Проигрыватель – с первого нажатия: сам он готовит все звуки
  let player = null;
  setSynth((url) => {
    let end = null, timer = 0;
    const x = SOUNDS.find((s) => s.file === url), sec = x ? x.sec : 3;
    return { addEventListener: (n, fn) => { end = fn; }, pause() { clearTimeout(timer); if (player) { player.stopSound(); player.hush(); } }, async play() {
      if (!player) { const [p, s] = await Promise.all([import('../author/player.js'), import('../js/sounds.js')]); player = { ...p, hush: () => s.useStorySounds(null) }; }
      if (!(await player.playSound('tree', url, sec))) throw new Error('no'); timer = setTimeout(() => { if (end) end(); }, sec * 1000);
    } };
  });

  return {
    store, D, finB, run, write, words, side, head, placeOf, placeAt, ownFile, trouble, leave, copy,
    // последняя правка записана? нет – полоса со словами и false
    async written() { await last; if (st.kind === 'fail') trouble(st.code); return st.kind !== 'fail'; },
    get failed() { return st.kind === 'fail'; },
    // открыли историю: запись – с этого номера
    opened(id, sha) { const first = !cur; cur = { id, sha }; if (first) win.side(); turn++; clearTimeout(slow); hideBar(); set({ kind: '', at: 0, code: '' }); if (sha) askLeft(id); },
    // недописанное название – в текст
    finish() { if (renaming) renaming(true); },
    async at(id) { const r = await own.open(id).catch(() => null); if (r && cur && cur.id === id && !st.kind) set({ kind: 'old', at: r.at, code: '' }); },
  };
}
