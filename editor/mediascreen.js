// Экран «Звуки и картинки» (K8, макет 05; замена – 09A): звуки приложения и свои, картинки и видео серии; поиск,
// ▶ послушать, где стоит; свой файл – кнопкой или перетащить с компьютера: картинку окно перерисовывает в JPG
// (так пропадают сведения о снимке и месте), звук и видео уходят помощнику как есть – там их переделывает ffmpeg.
// Перед добавлением – имя и вопрос «Это ваш … или у него разрешена публикация?». «Вставить» – в место, откуда пришли.
// Свой файл можно убрать из списка: сам файл помощник переносит в папку «На удаление». Всё – через textContent.
import { h, clear } from './dom.js';
import { MT } from './media-texts.js';
import { imageHead, fitSize, kindOfBytes } from './shared/mediause.js';

const MB = 1024 * 1024;
const SOURCE_MAX = 25 * MB, FILE_MAX = 30 * MB, PIXELS_MAX = 60e6, SIDE_MAX = 16000;
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[\s,-]+/g, ' ').trim();
const mmss = (sec) => { const s = Math.max(0, Math.round(sec || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const showName = (name) => String(name).replace(/-/g, ', ');

// имя из имени файла: без расширения, только буквы, цифры и пробелы
const nameFromFile = (f) => String(f || '').replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

let player = null; // { audio, btn }
function stopPlayer() {
  if (!player) return;
  player.audio.pause();
  player.btn.classList.remove('on'); player.btn.textContent = '▶'; player.btn.setAttribute('aria-label', MT.listen);
  player = null;
}

// Длина звука или видео в окне (по самому файлу) → секунды или 0
function lengthOf(url, tag = 'audio') {
  return new Promise((resolve) => {
    const a = document.createElement(tag);
    const done = (v) => { a.removeAttribute('src'); resolve(v); };
    a.preload = 'metadata';
    a.addEventListener('loadedmetadata', () => done(Number.isFinite(a.duration) ? a.duration : 0));
    a.addEventListener('error', () => done(0));
    setTimeout(() => done(0), 5000);
    a.src = url;
  });
}

// Картинку перерисовать в JPG: длинная сторона до 1920, ширина до 1080, не больше 1 МБ → Blob
async function redraw(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const { w, h: hh } = fitSize(bmp.width, bmp.height);
    const c = document.createElement('canvas');
    c.width = w; c.height = hh;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hh); // прозрачное – на белом
    ctx.drawImage(bmp, 0, 0, w, hh);
    for (const q of [0.86, 0.78, 0.7, 0.6, 0.5]) {
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= MB) return { blob, w, h: hh };
    }
    return null;
  } finally { bmp.close(); }
}

// p: { title, target: null | { scene, words, first, replace }, onNoTarget(), assets() → Promise, uses() → Promise<Map>,
//      sound(name), media(name) → Promise<url | null>, upload(kind, name, source, blob) → Promise<{ key, name }>,
//      remove(key) → Promise<{ moved }>, onInsert({ kind, name }) → { ok, msg }, reload(), onNote(text, warn),
//      write: можно загружать и убирать, ffmpeg: помощник умеет звук и видео, fresh: имя только что добавленного }
// → { close() }
export function drawMedia(host, p) {
  let dead = false, filter = 'all', query = '', ask = null;
  let assets = null, uses = new Map(), ffmpegOk = p.ffmpeg !== false;
  let queue = []; // свои файлы до добавления: по одному переделывает помощник, остальные ждут с именем и ответами
  const urls = []; // свои адреса blob: (просмотр загрузки) – освободить при выходе
  const local = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
  clear(host);
  const note = (t, warn) => { if (p.onNote) p.onNote(t, warn); };

  const head = h('div', { className: 'md-head' }, h('h2', { text: MT.title }), h('span', { className: 'md-series', text: p.title || '' }),
    h('span', { className: 'md-gap' }), h('button', { className: 'tb', type: 'button', 'data-act': 'md-back', text: p.target ? MT.back : MT.backEpisode, onClick: () => p.onNoTarget() }));
  host.append(head);
  if (p.target) {
    const t = p.target;
    host.append(h('div', { className: 'md-target', role: 'status' },
      h('span', { className: 'md-target-plus', 'aria-hidden': 'true', text: '+' }),
      h('span', { className: 'md-target-t', text: t.replace ? MT.targetReplace(t.scene, t.words) : t.first ? MT.targetFirst(t.scene) : MT.target(t.scene, t.words) }),
      h('button', { className: 'md-target-no', type: 'button', 'data-act': 'md-no-insert', text: MT.noInsert, onClick: () => p.onNoTarget() })));
  }
  host.append(h('p', { className: 'md-note', text: !p.write ? MT.readOnly : MT.phoneLater }));

  // ---- карточки ----
  const soundBtn = h('button', { className: 'tb md-up', type: 'button', 'data-act': 'md-sound-file', text: '↑ ' + MT.soundFile, disabled: !p.write || !p.ffmpeg });
  const picBtn = h('button', { className: 'tb md-up', type: 'button', 'data-act': 'md-picture-file', text: '↑ ' + MT.pictureFile, disabled: !p.write });
  const soundIn = h('input', { type: 'file', className: 'md-file', 'data-act': 'md-sound-input', 'aria-label': MT.soundFile });
  soundIn.accept = 'audio/*,.mp3,.m4a,.wav,.ogg';
  const picIn = h('input', { type: 'file', className: 'md-file', 'data-act': 'md-picture-input', 'aria-label': MT.pictureFile });
  picIn.accept = 'image/jpeg,image/png,image/webp,video/mp4,.jpg,.jpeg,.png,.webp,.mp4';
  const soundWhy = h('span', { className: 'md-why', 'data-act': 'md-sound-why' }), picWhy = h('span', { className: 'md-why', 'data-act': 'md-picture-why' });
  // загрузка нельзя – кнопка серая, причина рядом словами
  const why = (btn, el, text) => { btn.disabled = !!text; btn.title = text || ''; el.textContent = text || ''; el.hidden = !text; };
  why(soundBtn, soundWhy, !p.write ? MT.readOnly : !ffmpegOk ? MT.noFfmpeg : '');
  why(picBtn, picWhy, !p.write ? MT.readOnly : '');
  soundBtn.addEventListener('click', () => soundIn.click());
  picBtn.addEventListener('click', () => picIn.click());
  soundIn.addEventListener('change', () => { if (soundIn.files[0]) take(soundIn.files[0], 'sounds'); soundIn.value = ''; });
  picIn.addEventListener('change', () => { if (picIn.files[0]) take(picIn.files[0], 'pictures'); picIn.value = ''; });

  const search = h('input', { className: 'md-search', type: 'search', 'data-act': 'md-search', 'aria-label': MT.search });
  search.placeholder = MT.search;
  search.addEventListener('input', () => { query = norm(search.value); drawLists(); });
  const chips = h('div', { className: 'md-chips', role: 'radiogroup' });
  const soundPend = h('div', { className: 'md-pend-host' }), picPend = h('div', { className: 'md-pend-host' });
  const soundList = h('div', { className: 'md-list', role: 'list', 'data-act': 'md-sounds' });
  const grid = h('div', { className: 'md-grid', role: 'list', 'data-act': 'md-pictures' });
  const soundsCard = h('section', { className: 'md-card md-sounds-card', 'data-drop': 'sounds' },
    h('div', { className: 'md-card-top' }, h('h3', { text: MT.sounds }), h('span', { className: 'md-sub', text: MT.soundsSub }), h('span', { className: 'md-gap' }), soundBtn, soundIn), soundWhy,
    soundPend, h('div', { className: 'md-tools' }, chips, search), soundList);
  const picsCard = h('section', { className: 'md-card md-pics-card', 'data-drop': 'pictures' },
    h('div', { className: 'md-card-top' }, h('h3', { text: MT.pictures }), h('span', { className: 'md-sub', text: MT.picturesSub }), h('span', { className: 'md-gap' }), picBtn, picIn), picWhy,
    picPend, grid);
  const hint = h('p', { className: 'md-note md-hint', text: MT.noTarget });
  hint.hidden = true;
  host.append(h('div', { className: 'md-cards' }, soundsCard, picsCard), hint);

  // перетащить с компьютера: на любую карточку; файл не открывается вместо редактора
  const over = (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); const c = e.target.closest && e.target.closest('[data-drop]'); for (const x of [soundsCard, picsCard]) x.classList.toggle('md-over', x === c); } };
  const leave = (e) => { if (!host.contains(e.relatedTarget)) for (const x of [soundsCard, picsCard]) x.classList.remove('md-over'); };
  const drop = (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    for (const x of [soundsCard, picsCard]) x.classList.remove('md-over');
    const c = e.target.closest && e.target.closest('[data-drop]');
    take(e.dataTransfer.files[0], c ? c.dataset.drop : '');
  };
  host.addEventListener('dragover', over);
  host.addEventListener('dragleave', leave);
  host.addEventListener('drop', drop);

  // ---- где стоит ----
  function whereOf(name) {
    const l = uses.get(name) || [];
    const n = l.reduce((s, x) => s + x.scenes.length, 0);
    if (!n) return p.heroOf && p.heroOf(name) ? MT.hero(p.heroOf(name)) : MT.unused;
    if (n > 2) return MT.inScenes(n);
    return l.map((x) => (x.ep ? x.ep + ', ' : '') + x.scenes.map(inQuotes).join(', ')).join('; ');
  }
  const inQuotes = (x) => `«${x}»`; // «Глава 2, путь 2 · Подвал» – со своей запятой внутри
  // сцены, где стоит файл: первые пять и «и ещё N» → строка или ''
  function placesOf(name) {
    const l = uses.get(name) || [], total = l.reduce((s, x) => s + x.scenes.length, 0);
    let left = 5;
    const parts = [];
    for (const x of l) {
      if (left <= 0) break;
      const sc = x.scenes.slice(0, left);
      left -= sc.length;
      if (sc.length) parts.push((x.ep ? x.ep + ', ' : '') + sc.map(inQuotes).join(', '));
    }
    return parts.length ? parts.join('; ') + (total > 5 ? MT.andMore(total - 5) : '') : '';
  }
  const ownOf = (name, kinds) => (assets && assets.own ? assets.own.find((o) => o.name === name && kinds.includes(o.kind)) : null);

  // ---- ▶ ----
  function play(btn, promise) {
    if (player && player.btn === btn) { stopPlayer(); return; }
    stopPlayer();
    btn.disabled = true;
    Promise.resolve(promise).then((url) => {
      btn.disabled = false;
      if (dead || !btn.isConnected) return;
      if (!url) { note(MT.selfSound); return; }
      const audio = new Audio(url);
      player = { audio, btn };
      btn.classList.add('on'); btn.textContent = '■'; btn.setAttribute('aria-label', MT.stop);
      audio.addEventListener('ended', () => { if (player && player.audio === audio) stopPlayer(); });
      audio.play().catch(() => { if (player && player.audio === audio) stopPlayer(); });
    }, () => { btn.disabled = false; });
  }
  const playBtn = (get) => {
    const b = h('button', { className: 'md-play', type: 'button', 'data-act': 'md-play', title: MT.listen, 'aria-label': MT.listen, text: '▶' });
    b.addEventListener('click', (e) => { e.stopPropagation(); play(b, get()); });
    return b;
  };

  // ---- списки ----
  function insertBtn(kind, name) {
    if (!p.target) return null;
    const b = h('button', { className: 'tb md-insert', type: 'button', 'data-act': 'md-insert', title: MT.insertTip, text: p.target.replace ? MT.replace : MT.insert });
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const r = p.onInsert({ kind, name });
      if (r && !r.ok) note(r.msg || MT.failed(''), true);
    });
    return b;
  }
  function removeBtn(o, where) {
    if (!o || !p.write) return null;
    const b = h('button', { className: 'md-x', type: 'button', 'data-act': 'md-remove', title: MT.removeTip, 'aria-label': MT.removeTip + ': ' + o.name, text: '×' });
    b.addEventListener('click', (e) => { e.stopPropagation(); askRemove(b, o, where); });
    return b;
  }
  function soundRows() {
    const out = [];
    for (const s of (assets && assets.sounds) || []) out.push({ kind: 'sound', name: s.name, own: s.own ? ownOf(s.name, ['sound']) : null, key: 'звук:' + s.name });
    for (const o of (assets && assets.own) || []) if (o.kind === 'voice') out.push({ kind: 'voice', name: o.name, own: o, key: o.name });
    return out.filter((r) => {
      if (filter === 'mine' && !r.own) return false;
      if (filter === 'app' && (r.own || r.kind !== 'sound')) return false;
      if (filter === 'voices' && r.kind !== 'voice') return false;
      return !query || norm(r.name).includes(query);
    });
  }
  function drawLists() {
    if (dead) return;
    // фильтры
    clear(chips);
    const hasVoice = !!(assets && assets.own && assets.own.some((o) => o.kind === 'voice'));
    for (const [id, label] of [['all', MT.all], ['mine', MT.mine], ['app', MT.app]].concat(hasVoice ? [['voices', MT.voices]] : [])) {
      const c = h('button', { className: 'md-chip' + (filter === id ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': filter === id ? 'true' : 'false', 'data-act': 'md-chip-' + id, text: label });
      c.addEventListener('click', () => { filter = id; drawLists(); });
      chips.append(c);
    }
    // звуки
    clear(soundList);
    const rows = soundRows();
    if (!assets) soundList.append(h('p', { className: 'md-empty', text: '…' }));
    else if (!rows.length) soundList.append(h('p', { className: 'md-empty', text: MT.nothing }));
    for (const r of rows) {
      const where = whereOf(r.key);
      const sub = [r.kind === 'voice' ? MT.voice : '', r.own ? MT.own : '', where].filter(Boolean).join(' · ');
      const get = () => (r.kind === 'voice' ? p.media(r.name) : p.sound(r.name));
      const row = h('div', { className: 'md-row' + (p.fresh === r.key ? ' md-fresh' : ''), role: 'listitem', tabindex: '0', 'data-name': r.name, 'data-kind': r.kind },
        playBtn(get),
        h('div', { className: 'md-row-t' }, h('span', { className: 'md-row-n', text: r.kind === 'sound' && !r.own ? showName(r.name) : r.name }), h('span', { className: 'md-row-s', text: sub })),
        h('span', { className: 'md-len', text: r.own && r.own.sec ? mmss(r.own.sec) : '' }),
        insertBtn(r.kind, r.name), removeBtn(r.own, where));
      // пробел – послушать (правила экранов, раздел 4)
      row.addEventListener('keydown', (e) => { if (e.key === ' ' && e.target === row) { e.preventDefault(); row.querySelector('.md-play').click(); } });
      soundList.append(row);
    }
    // картинки и видео
    clear(grid);
    const files = assets ? [].concat((assets.pictures || []).map((n) => ['picture', n]), (assets.videos || []).map((n) => ['video', n])) : [];
    if (!files.length) grid.append(h('p', { className: 'md-empty', text: assets ? MT.noPictures : '…' }));
    for (const [kind, name] of files) {
      const own = ownOf(name, kind === 'video' ? ['video'] : ['picture', 'sticker']), where = whereOf(name);
      const thumb = h('div', { className: 'md-thumb' + (kind === 'video' ? ' md-vid' : '') });
      // файл не пришёл или не открылся – плитка говорит «файла нет», а не остаётся пустой
      const gone = () => { if (dead || !thumb.isConnected || thumb.querySelector('.md-gone')) return; thumb.classList.add('md-nofile'); thumb.append(h('span', { className: 'md-gone', 'data-act': 'md-gone', text: MT.noFile })); };
      Promise.resolve(p.media(name)).then((url) => {
        if (dead || !thumb.isConnected) return;
        if (!url) { gone(); return; }
        if (kind === 'video') { const v = h('video', null); v.muted = true; v.preload = 'metadata'; v.addEventListener('error', () => { v.remove(); gone(); }); v.src = url; thumb.prepend(v); }
        else { const im = h('img', { 'aria-hidden': 'true' }); im.alt = ''; im.addEventListener('error', () => { im.remove(); gone(); }); im.src = url; thumb.prepend(im); }
      }, gone);
      if (kind === 'video') thumb.append(h('span', { className: 'md-badge', text: MT.video }));
      grid.append(h('div', { className: 'md-tile' + (p.fresh === name ? ' md-fresh' : ''), role: 'listitem', 'data-name': name, 'data-kind': kind },
        thumb, h('div', { className: 'md-tile-foot' }, h('div', { className: 'md-row-t' }, h('span', { className: 'md-row-n', text: name.replace(/\.(jpe?g|png|webp|mp4)$/i, '') }),
          h('span', { className: 'md-row-s', text: [own ? MT.own : '', where].filter(Boolean).join(' · ') })), insertBtn(kind, name), removeBtn(own, where))));
    }
    hint.hidden = !!p.target || !assets;
  }

  // ---- свой файл: подготовка в окне ----
  // Всё, что можно сказать сразу (тип, размер, длина, нет программы для звука и видео), – при выборе файла, до имени
  async function take(file, side) {
    if (dead) return;
    if (!p.write) { note(MT.readOnly, true); return; }
    if (file.size > FILE_MAX) { note(MT.hugeFile, true); return; }
    let bytes;
    try { bytes = new Uint8Array(await file.slice(0, 65536).arrayBuffer()); } catch { note(MT.notPicture, true); return; }
    const kind = kindOfBytes(bytes);
    if (kind === 'heic') { note(MT.heic, true); return; }
    if (!kind) { note(MT.notPicture, true); return; }
    if (kind !== 'picture') { await ready; if (!ffmpegOk) { note(MT.noFfmpeg, true); return; } }
    const pend = { file, kind, name: nameFromFile(file.name), source: '', from: '', sec: 0, blob: file, url: '', err: '', busy: false, wait: false, info: '', ui: null };
    if (kind === 'picture') {
      const hd = imageHead(bytes);
      if (file.size > SOURCE_MAX) { note(MT.hugeSource, true); return; }
      if (!hd.w || !hd.h || hd.w > SIDE_MAX || hd.h > SIDE_MAX || hd.w * hd.h > PIXELS_MAX) { note(hd.w ? MT.hugePixels : MT.badPicture, true); return; }
      let r = null;
      try { r = await redraw(file); } catch { r = null; }
      if (!r) { note(MT.heavyPicture, true); return; }
      Object.assign(pend, { blob: r.blob, info: r.w + '×' + r.h });
    } else if (kind === 'audio') {
      const sec = await lengthOf(local(file));
      if (sec > 180.5) { note(MT.tooLong, true); return; }
      pend.sec = sec;
      pend.kind = sec > 30.5 ? 'voice' : 'sound';
      if (pend.kind === 'voice') pend.info = MT.asVoice;
    } else if (kind === 'video') {
      const sec = await lengthOf(local(file), 'video');
      if (sec > 60.5) { note(MT.videoTooLong, true); return; }
      pend.sec = sec;
    }
    if (dead) return;
    pend.url = local(pend.blob);
    queue.push(pend);
    addCard(pend);
  }

  // Карточка файла рисуется один раз: пока другой файл переделывается, набранное в ней не сбрасывается
  function addCard(pd) {
    const where = pd.kind === 'sound' || pd.kind === 'voice' ? soundPend : picPend;
    const err = h('span', { className: 'md-err', role: 'status' });
    const nameIn = h('input', { className: 'md-name', type: 'text', 'data-act': 'md-name', 'aria-label': MT.name });
    nameIn.placeholder = MT.namePh; nameIn.value = pd.name; nameIn.maxLength = 60;
    nameIn.addEventListener('input', () => { pd.name = nameIn.value; if (!pd.wait) { pd.err = ''; paint(pd); } });
    const radio = (v, label) => {
      const r = h('input', { type: 'radio', 'data-act': 'md-whose-' + v, 'aria-label': label });
      r.name = 'md-whose-' + queue.indexOf(pd) + '-' + Math.random().toString(36).slice(2); r.checked = pd.source === v;
      r.addEventListener('change', () => { pd.source = v; if (!pd.wait) { pd.err = ''; paint(pd); } fromRow.hidden = v !== 'allowed'; if (v === 'allowed') fromIn.focus(); });
      return h('label', { className: 'md-radio' }, r, h('span', { text: label }));
    };
    const r1 = radio('own', MT.mineAnswer), r2 = radio('allowed', MT.allowedAnswer);
    r2.querySelector('input').name = r1.querySelector('input').name; // одна группа на карточку
    const fromIn = h('input', { className: 'md-name', type: 'text', 'data-act': 'md-from', 'aria-label': MT.from });
    fromIn.placeholder = MT.fromPh; fromIn.value = pd.from; fromIn.maxLength = 200;
    fromIn.addEventListener('input', () => { pd.from = fromIn.value; if (!pd.wait) { pd.err = ''; paint(pd); } });
    const fromRow = h('label', { className: 'md-f md-f-col' }, h('span', { className: 'md-f-l', text: MT.from }), fromIn);
    fromRow.hidden = pd.source !== 'allowed';
    const addBtn = h('button', { className: 'tb main md-add', type: 'button', 'data-act': 'md-add', text: MT.add });
    const noBtn = h('button', { className: 'md-link', type: 'button', 'data-act': 'md-not-needed', text: MT.notNeeded });
    noBtn.addEventListener('click', () => { if (!pd.busy) dropCard(pd); });
    addBtn.addEventListener('click', () => send(pd));
    let preview = null;
    if (pd.kind === 'picture') { preview = h('img', { className: 'md-pv', 'aria-hidden': 'true' }); preview.alt = ''; preview.src = pd.url; }
    else if (pd.kind === 'video') { preview = h('video', { className: 'md-pv' }); preview.controls = true; preview.preload = 'metadata'; preview.src = pd.url; }
    else preview = h('div', { className: 'md-pv-audio' }, playBtn(() => pd.url), h('span', { className: 'md-len', text: mmss(pd.sec) }));
    const card = h('div', { className: 'md-pend', 'data-act': 'md-pending', role: 'group', 'aria-label': pd.file.name },
      h('div', { className: 'md-pend-top' }, h('span', { className: 'md-pend-n', text: pd.file.name }), h('span', { className: 'md-ok', text: '✓ ' + MT.fits + (pd.info ? ' · ' + pd.info : '') })),
      preview,
      h('label', { className: 'md-f' }, h('span', { className: 'md-f-l', text: MT.name }), nameIn),
      h('div', { className: 'md-whose', role: 'radiogroup', 'aria-label': MT.whose(MT.whoseWhat[pd.kind]) },
        h('span', { className: 'md-f-l', text: MT.whose(MT.whoseWhat[pd.kind]) }), r1, r2),
      fromRow,
      h('div', { className: 'md-pend-foot' }, err, noBtn, addBtn));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!pd.busy) dropCard(pd); }
      else if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') { e.preventDefault(); send(pd); }
    });
    pd.ui = { card, err, addBtn, noBtn, inputs: [nameIn, fromIn, r1.querySelector('input'), r2.querySelector('input')] };
    where.append(card);
    paint(pd);
    nameIn.focus();
  }
  // Состояние карточки: переделывается, ждёт очереди, ошибка словами
  function paint(pd) {
    const u = pd.ui;
    if (!u) return;
    u.addBtn.textContent = pd.busy ? (pd.kind === 'picture' ? MT.adding : MT.converting) : pd.wait ? MT.waitBtn : MT.add;
    u.addBtn.disabled = pd.busy || pd.wait;
    u.noBtn.disabled = pd.busy;
    for (const x of u.inputs) x.disabled = pd.busy;
    u.err.textContent = pd.wait ? MT.waiting : pd.err;
    u.err.classList.toggle('md-wait', pd.wait);
    u.card.classList.toggle('md-pend-wait', pd.wait);
  }
  function dropCard(pd) {
    queue = queue.filter((x) => x !== pd);
    if (pd.ui) { pd.ui.card.remove(); pd.ui = null; }
  }

  function send(pd) {
    if (!pd || pd.busy || pd.wait || !queue.includes(pd)) return;
    const bad = !pd.name.trim() ? MT.needName : !pd.source ? MT.needWhose : pd.source === 'allowed' && !pd.from.trim() ? MT.needFrom : '';
    if (bad) { pd.err = bad; paint(pd); return; }
    pd.err = '';
    if (queue.some((x) => x.busy)) { pd.wait = true; paint(pd); return; } // помощник переделывает по одному
    run(pd);
  }
  // Один файл к помощнику; итог виден всегда: строка в списке и «Добавил», или отказ словами в карточке
  // (ушли с экрана – отказ внизу окна); потом – следующий из очереди
  async function run(pd) {
    pd.busy = true; pd.wait = false;
    paint(pd);
    const name = pd.name.trim();
    try {
      const r = await p.upload(pd.kind, name, pd.source === 'own' ? { source: 'own' } : { source: 'allowed', from: pd.from.trim() }, pd.blob);
      dropCard(pd);
      note(MT.added(r.name));
      refresh(r.key);
    } catch (e) {
      pd.busy = false; pd.err = (e && e.message) || '';
      if (dead || !pd.ui) note(MT.failedNamed(name, pd.err), true);
      else paint(pd);
    } finally {
      pump();
    }
  }
  function pump() {
    if (queue.some((x) => x.busy)) return;
    const next = queue.find((x) => x.wait);
    if (next) run(next);
  }

  // ---- убрать свой файл ----
  function askRemove(btn, o, where) {
    if (ask) ask.remove();
    const done = () => { if (ask) { ask.remove(); ask = null; } if (btn.isConnected) btn.focus({ preventScroll: true }); };
    const no = h('button', { className: 'tb main', type: 'button', 'data-act': 'md-remove-no', text: MT.removeNo, onClick: () => done() });
    const yes = h('button', { className: 'tb danger', type: 'button', 'data-act': 'md-remove-yes', text: MT.removeYes });
    const box = ask = h('div', { className: 'md-ask', role: 'alertdialog', 'aria-label': MT.removeAsk(o.name) },
      h('p', { className: 'md-ask-t', text: MT.removeAsk(o.name) }),
      h('p', { text: placesOf(o.key) ? MT.removeWhere(placesOf(o.key)) : MT.removeFree }),
      h('p', { className: 'md-ask-s', text: MT.removeDisk }),
      h('div', { className: 'md-ask-b' }, yes, no));
    yes.addEventListener('click', async () => {
      yes.disabled = true; no.disabled = true;
      try {
        await p.remove(o.key);
        if (dead) return;
        box.remove(); ask = null;
        note(MT.removed(o.name));
        refresh('');
      } catch (e) { yes.disabled = false; no.disabled = false; note(MT.removeFail((e && e.message) || ''), true); }
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); } });
    const at = btn.closest('.md-row, .md-tile');
    (at || btn).after(box);
    no.focus();
  }

  // ---- данные ----
  function load() {
    return Promise.all([Promise.resolve(p.assets()).catch(() => ({})), Promise.resolve(p.uses ? p.uses() : new Map()).catch(() => new Map())]).then(([a, u]) => {
      if (dead) return;
      assets = a || {}; uses = u || new Map();
      if (assets.upload && assets.upload.ffmpeg === false && ffmpegOk) { ffmpegOk = false; if (p.write) why(soundBtn, soundWhy, MT.noFfmpeg); }
      drawLists();
      const f = host.querySelector('.md-fresh');
      if (f && !queue.length) f.scrollIntoView({ block: 'center' }); // в очереди есть файлы – экран не прыгает
    });
  }
  // Свои файлы изменились: список на месте, очередь и набранное остаются (без freshen – экран заново, как раньше)
  function refresh(fresh) {
    if (!p.freshen) { if (!dead) p.reload(fresh); return; }
    p.freshen(fresh);
    if (dead) return;
    p.fresh = fresh || '';
    load();
  }
  const ready = load();
  drawLists();

  return {
    close() {
      dead = true;
      stopPlayer();
      for (const u of urls) URL.revokeObjectURL(u);
    },
  };
}
