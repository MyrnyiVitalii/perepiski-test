// J2б: живая переписка рядом с редактором – рамка editor/preview.html (настоящий экран чата, память – своя) и всё, что ей
// нужно от окна: текст серии с несохранёнными правками, картинки и звуки, место. Одно действие за раз; пока оно идёт,
// новые правки ждут, выполняется только последняя. Чат спрятан – ничего не грузим, покажут – догонит.
// Что показать и куда вести редактор – решает main.js (onPick).
import { h } from './dom.js';
import { T } from './texts.js';
import { usesOf } from './shared/mediause.js';

const TYPE_MS = 180;      // печатают – обновить чат после паузы
const FIRST_MEDIA = 1000; // столько ждём картинки первой сцены, прежде чем открыть чат без них
const MEDIA_MS = 250;     // пришли ещё файлы – показываем разом не чаще этого
const AT_ONCE = 4;
const FIRST_ROWS = 6;     // серию только открыли – столько первых сообщений уже пришло: видно, что это за переписка
const SAY_MS = 9000;      // «до этого места не дойти» – прочитали и убрали

// app – сетка окна; deps: onPick({ line, scene }), onHead() – нажали на шапку чата, true – занято нами, onKeys(событие клавиши в рамке)
export function makeLive(app, { onPick, onHead, onKeys }) {
  let frame = null, win = null, ready = null;
  let src = null;      // что показать: { id, text, story, why, media, sound, own, carry, quiet } – от окна
  let shown = null;    // что показано: { id, text, files } (files – какой по счёту набор файлов)
  let line = 0;        // место, к которому пора перейти (0 – некуда)
  let on = false, busy = false, bad = false, opened = false;
  let begin = false;   // серию только открыли, места ещё не выбирали
  let typeTimer = 0;
  let files = new Map(), sounds = new Map(), asked = new Set(), coming = new Set(), filesV = 0, filesTimer = 0, mediaRun = 0;

  const wait = h('p', { className: 'live-wait', text: T.liveWait });
  const say = h('p', { className: 'live-say', role: 'status' });
  say.hidden = true;
  const box = h('div', { className: 'live-box' }, wait, say);
  const el = h('section', { className: 'live', 'aria-label': T.live }, box);
  el.id = 'live';
  el.hidden = true;
  app.append(el);

  // kind: '' – тихо (не дойти до места), 'warn' – текст с ошибкой, 'only' – показывать нечего, слова посередине
  let sayTimer = 0;
  function tell(text, kind = '') {
    clearTimeout(sayTimer);
    if (text && !kind) sayTimer = setTimeout(() => tell(''), SAY_MS);
    say.textContent = text || '';
    say.hidden = !text;
    say.className = 'live-say' + (kind ? ' ' + kind : '');
  }
  const cover = (yes) => { wait.hidden = !yes; if (frame) frame.classList.toggle('off', !opened); };

  function start() {
    if (ready) return ready;
    frame = document.createElement('iframe');
    frame.className = 'live-frame off';
    frame.title = T.live;
    ready = new Promise((resolve) => {
      frame.addEventListener('load', () => {
        let p = null;
        try { win = frame.contentWindow; p = win.preview; } catch { /* вместо страницы – ошибка браузера */ }
        if (!p) { win = null; resolve(null); return; }
        p.on('pick', (e) => onPick(e));
        p.on('head', () => onHead());
        // клавиши и нажатия в рамке до окна не доходят: Ctrl + Z, Ctrl + S – сюда, открытые меню закрыть
        win.addEventListener('keydown', (e) => onKeys(e), true);
        win.addEventListener('pointerdown', () => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), true);
        resolve(p);
      }, { once: true });
    });
    frame.src = './preview.html';
    box.prepend(frame);
    return ready;
  }

  // ---------- Картинки и звуки серии ----------
  function namesOf(story) {
    const list = [], known = new Set();
    const put = (n) => { if (typeof n === 'string' && n && !known.has(n)) { known.add(n); list.push(n); } };
    put(story.chatAvatar);
    for (const c of Object.values(story.characters || {})) put(c && c.avatar);
    const heads = list.length, first = story.scenes[story.sceneOrder[0]];
    for (const n of usesOf(story).keys()) if (!n.startsWith('звук:')) put(n);
    // к открытию чата нужны фото героев и файлы первой сцены
    const need = new Set(list.slice(0, heads));
    if (first) for (const n of usesOf({ sceneOrder: ['a'], scenes: { a: first } }).keys()) need.add(n);
    return { list, need };
  }
  const arrived = () => { if (!filesTimer) filesTimer = setTimeout(() => { filesTimer = 0; filesV++; pump(); }, MEDIA_MS); };
  const noTimer = () => { clearTimeout(filesTimer); filesTimer = 0; };
  // Догрузить недостающее; → обещание «файлы для первого экрана есть»
  function fetchMedia() {
    const me = mediaRun, now = src, { list, need } = namesOf(now.story);
    const todo = list.filter((n) => !asked.has(n)).sort((a, b) => need.has(b) - need.has(a));
    for (const n of todo) { asked.add(n); coming.add(n); }
    const head = [], jobs = todo.map((name) => { let done; const p = new Promise((r) => { done = r; }); if (need.has(name)) head.push(p); return { name, done }; });
    const work = async () => {
      for (let j = jobs.shift(); j; j = jobs.shift()) {
        const url = await now.media(j.name).catch(() => null);
        if (me !== mediaRun) return;
        coming.delete(j.name);
        if (url) files.set(j.name, url);
        arrived(); // файла нет – тоже новость: вместо серой рамки – его имя
        j.done();
      }
    };
    for (let i = 0; i < Math.min(AT_ONCE, todo.length); i++) work();
    // звуки самого приложения чат берёт сам; здесь – свои звуки серии
    now.own().then((names) => Promise.all([...usesOf(now.story).keys()].filter((n) => n.startsWith('звук:')).map((n) => n.slice(5))
      .filter((n) => names.includes(n) && !asked.has('звук:' + n)).map(async (n) => {
        asked.add('звук:' + n);
        const url = await now.sound(n).catch(() => null);
        if (url && me === mediaRun) { sounds.set(n, url); arrived(); }
      }))).catch(() => {});
    return Promise.all(head);
  }
  function dropFiles() { mediaRun++; files = new Map(); sounds = new Map(); asked = new Set(); coming = new Set(); noTimer(); }

  // последнее из первых сообщений первой сцены (до кнопок)
  function firstLine(story) {
    let n = 0, k = 0;
    const sc = story && story.scenes[story.sceneOrder[0]];
    for (const x of (sc && sc.items) || []) {
      if (x.t === 'choice' || k === FIRST_ROWS) break;
      if (x.t === 'msg') { n = x.line; k++; }
    }
    return n;
  }

  async function toStart(p) {
    begin = false;
    const n = line > 0 ? 0 : firstLine(src.story);
    if (n) await p.goTo(n, { quiet: true });
  }

  // ---------- Очередь ----------
  const need = () => !!src && on && (!shown || shown.id !== src.id || (!src.why && (shown.text !== src.text || shown.files !== filesV || ((line > 0 || begin) && !bad))));
  async function pump() {
    if (busy) return;
    busy = true;
    try { while (need()) await once(); } finally { busy = false; }
  }
  async function once() {
    const p = await start();
    if (!p) { shown = { id: src.id, text: src.text, files: filesV }; line = 0; begin = false; cover(false); tell(T.liveFail, 'only'); return; }
    const now = src;
    if (!shown || shown.id !== now.id) {
      // другая серия: прежний чат убрать, пока грузится новый – спокойный фон
      opened = false; bad = false; begin = true;
      tell(''); cover(true);
      await p.close();
      shown = { id: now.id, text: null, files: -1 };
      if (src !== now && src.id !== now.id) { shown = null; return; }
      if (now.why) { cover(false); tell(now.why, 'only'); return; }
      const [carry] = await Promise.all([now.carry().catch(() => null), Promise.race([fetchMedia(), new Promise((r) => setTimeout(r, FIRST_MEDIA))])]);
      if (!src || src.id !== now.id) { shown = null; return; }
      shown.carry = carry;
      noTimer(); filesV++;
    }
    if (shown.text !== src.text || shown.files !== filesV) {
      const text = src.text, v = filesV;
      const r = await p.load(Object.assign({ text, files, sounds, coming: [...coming], carry: shown.carry }, src.quiet ? { quiet: true } : {}));
      if (!shown || !src || shown.id !== src.id) return;
      shown.text = text; shown.files = v;
      bad = !r.ok;
      if (r.ok && begin) await toStart(p);
      if (r.ok) opened = true;
      cover(false);
      if (r.ok) tell(''); else tell(opened ? T.liveOld(r.error) : T.liveBad(r.error), opened ? 'warn' : 'only');
      if (r.ok && src.story) fetchMedia();
      return;
    }
    if (begin && !bad) await toStart(p);
    if (line > 0 && !bad) {
      const to = line, r = await p.goTo(to);
      if (line === to) line = 0;
      tell(!r.ok ? r.error : r.exact === false ? T.liveNear : '');
    }
  }

  return {
    el,
    // окно показывает серию (или перерисовало её): x.why – почему переписки не будет
    show(x) {
      clearTimeout(typeTimer);
      if (src && src.id === x.id && (src.why || '') !== (x.why || '')) shown = null; // текст перестал или снова начал разбираться
      if (src && src.id !== x.id) { dropFiles(); line = 0; if (opened || !say.hidden) { opened = false; tell(''); cover(true); } }
      src = x;
      pump();
    },
    // печатают в поле: make() → { text, line } или null (так записать нельзя – чат прежний); без make – текст окна
    type(make) {
      clearTimeout(typeTimer);
      const now = src;
      if (!now || now.why || !on) return;
      if (!make) { if (now.base !== undefined && now.text !== now.base) { now.text = now.base; pump(); } return; }
      typeTimer = setTimeout(() => {
        if (src !== now) return;
        const r = make();
        if (!r) return;
        if (now.base === undefined) now.base = now.text;
        now.text = r.text;
        if (r.line) line = r.line;
        pump();
      }, TYPE_MS);
    },
    // к сообщению этой строки; спрятан – перейдёт, когда покажут
    go(n) { if (n > 0) { line = n; pump(); } },
    // к началу серии: в редакторе ничего не выбрано и он на самом верху
    fromStart() { begin = true; line = 0; pump(); },
    visible(yes) {
      if (yes === on) return;
      on = yes;
      el.hidden = !yes;
      if (yes) pump(); else if (win && win.preview) win.preview.pause();
    },
    // где чат: отмеченное сообщение, если его видно, иначе – посередине экрана
    place() { const p = win && opened && win.preview; return p ? p.marked() || p.place() || 0 : 0; },
    // адреса blob: этой серии освобождены – взять заново
    refresh() {
      dropFiles();
      if (!src || src.why || !shown || shown.id !== src.id) return;
      if (on) { const me = mediaRun; fetchMedia().then(() => { if (me === mediaRun) arrived(); }); } else shown.files = -1;
    },
    get ready() { return opened && !busy; },
  };
}
