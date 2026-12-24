// Экраны «Новая история» и «Новая серия» (R6, R14; макет 04A – одним экраном). Название, кто держит телефон, кто
// ему пишет (имя, цвет, фото), личный или общий чат. «Создать» – помощник пишет новый файл и коммит (helper/newstory.mjs);
// фото героев потом уходят тем же путём, что свои картинки (K8), и одной правкой героев встают в «Персонажи:».
// Всё – через textContent.
import { h, clear } from './dom.js';
import { NT } from './new-texts.js';
import { COLORS, autoColor, formProblem, likeAuthor, SAMPLE, MAX_PEOPLE } from './shared/newstory.js';

const hexOf = (name) => (COLORS.find((c) => c.name === name) || COLORS[2]).hex;

// Фото героя: квадрат 512, JPG до 1 МБ (сведения о снимке и месте при перерисовке пропадают) → { blob, url } или null
async function squarePhoto(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { return null; }
  try {
    const side = Math.min(bmp.width, bmp.height), size = Math.min(512, side);
    if (!size) return null;
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
    ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
    for (const q of [0.86, 0.75, 0.6]) {
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= 1024 * 1024) return { blob, url: URL.createObjectURL(blob) };
    }
    return null;
  } finally { bmp.close(); }
}

// Кружок героя: фото или первая буква на цвете имени
export function face(name, color, url, big) {
  const el = h('span', { className: 'ns-face' + (big ? ' big' : ''), 'aria-hidden': 'true' });
  el.style.background = hexOf(color);
  if (url) { const img = h('img', { className: 'ns-face-img' }); img.alt = ''; img.src = url; el.append(img); } else el.textContent = (String(name || '?').trim()[0] || '?').toUpperCase();
  return el;
}

// Цвета имени: кружки, один выбран
export function swatches(cur, onPick, label) {
  const box = h('div', { className: 'ns-colors', role: 'radiogroup', 'aria-label': label });
  for (const c of COLORS) {
    const b = h('button', { className: 'ns-color' + (c.name === cur ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': c.name === cur ? 'true' : 'false', 'data-color': c.name, title: NT.color(c.name), 'aria-label': NT.color(c.name) });
    b.style.background = c.hex;
    b.addEventListener('click', () => onPick(c.name));
    box.append(b);
  }
  return box;
}

// Выбор фото с вопросом «ваше ли оно»; pd.pic – { blob, url, source, from } или null
export function photoPart(pd, redraw, note) {
  const input = h('input', { type: 'file', className: 'ns-file', 'data-act': 'ns-photo-input', 'aria-label': NT.photo });
  input.accept = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';
  input.addEventListener('change', async () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    const r = f.size <= 25 * 1024 * 1024 ? await squarePhoto(f) : null;
    if (!r) { note(NT.badPhoto); return; }
    pd.pic = { blob: r.blob, url: r.url, source: '', from: '' };
    redraw();
  });
  const pick = h('button', { className: 'md-link ns-photo-btn', type: 'button', 'data-act': 'ns-photo', text: pd.pic ? NT.photoOther : pd.label || NT.photo, onClick: () => input.click() });
  const out = [pick, input];
  if (pd.pic) {
    out.push(h('button', { className: 'md-link', type: 'button', 'data-act': 'ns-photo-drop', text: NT.photoDrop, onClick: () => { pd.pic = null; redraw(); } }));
    if (!NT.whose) { pd.pic.source = 'own'; out.push(h('span', { className: 'ns-sub', text: NT.ask })); return out; } // своя история: файл никуда не публикуется
    const name = 'ns-whose-' + Math.random().toString(36).slice(2);
    const radio = (v, label) => {
      const r = h('input', { type: 'radio', 'data-act': 'ns-whose-' + v, 'aria-label': label });
      r.name = name; r.checked = pd.pic.source === v;
      r.addEventListener('change', () => { pd.pic.source = v; redraw(); });
      return h('label', { className: 'md-radio' }, r, h('span', { text: label }));
    };
    const whose = h('div', { className: 'ns-whose', role: 'radiogroup', 'aria-label': NT.whose }, h('span', { className: 'ns-l', text: NT.whose }), radio('own', NT.mine), radio('allowed', NT.allowed));
    out.push(whose);
    if (pd.pic.source === 'allowed') {
      const from = h('input', { className: 'ns-in', type: 'text', 'data-act': 'ns-photo-from', 'aria-label': NT.from });
      from.placeholder = NT.fromPh; from.value = pd.pic.from; from.maxLength = 200;
      from.addEventListener('input', () => { pd.pic.from = from.value; });
      out.push(h('label', { className: 'ns-f ns-f-col' }, h('span', { className: 'ns-l', text: NT.from }), from));
    }
  }
  return out;
}
// Фото героя у готовой серии (экран «Герои» и «⋯» в списке «Кто пишет»): выбрать, ответить «ваше ли», «Добавить».
// o: { upload(имя, фото) → Promise(имя файла), done(имя файла), say(текст), urls – адреса, которые потом отпустить, label – слова кнопки }
export function photoAdd(name, o) {
  const pd = { pic: null, label: o.label }, box = h('div', { className: 'ns-photo' });
  const draw = () => {
    clear(box).append(...photoPart(pd, draw, o.say));
    if (!pd.pic) return;
    if (!o.urls.includes(pd.pic.url)) o.urls.push(pd.pic.url);
    const ok = h('button', { className: 'tb', type: 'button', 'data-act': 'pp-photo-ok', text: NT.addHeroBtn, onClick: async () => {
      const no = photoProblem(name, pd.pic);
      if (no) { o.say(no); return; }
      ok.disabled = true;
      try { o.done(await o.upload(name, pd.pic)); } catch (e) { ok.disabled = false; o.say((e && e.message) || ''); }
    } });
    box.append(ok, h('span', { className: 'pp-notyet', 'data-act': 'pp-photo-notyet', text: NT.photoNotYet }));
  };
  draw();
  return box;
}
// Фото без ответа «ваше ли» – что сказать, или ''
const photoProblem = (name, pic) => (!pic ? '' : !pic.source ? NT.needWhose(name) : pic.source === 'allowed' && !pic.from.trim() ? NT.needFrom(name) : '');

// ---- «Новая история» ----
// p: { onCreate(form, pics) → Promise, onCancel(), note(text, warn) } → { close() }
export function drawNewStory(host, p) {
  const st = { title: '', episode: NT.episodeDef, me: '', meColor: 'фиолетовый', people: [{ name: '', color: autoColor(0), pic: null }], type: 'private', typeSet: false, chat: '', chatSet: false, busy: false, err: '' };
  const urls = [];
  const note = (t) => { st.err = t; paintErr(); };
  clear(host);
  const err = h('p', { className: 'ns-err', role: 'status', 'data-act': 'ns-err' });
  const paintErr = () => { err.textContent = st.err; };
  const field = (label, input, sub) => h('label', { className: 'ns-f' }, h('span', { className: 'ns-l', text: label }), input, sub ? h('span', { className: 'ns-sub', text: sub }) : null);
  const textIn = (act, value, ph, max, on) => {
    const i = h('input', { className: 'ns-in', type: 'text', 'data-act': act, 'aria-label': ph });
    i.value = value; i.placeholder = ph; i.maxLength = max;
    i.addEventListener('input', () => { on(i.value); st.err = ''; paintErr(); paintPreview(); });
    return i;
  };
  const autoType = () => { if (st.people.length > 1) st.type = 'group'; else if (!st.typeSet) st.type = 'private'; };

  const titleIn = textIn('ns-title', st.title, NT.titlePh, 80, (v) => { st.title = v; if (!st.chatSet) { st.chat = v; if (chatIn) chatIn.value = v; } });
  const epIn = textIn('ns-episode', st.episode, NT.episodeDef, 80, (v) => { st.episode = v; });
  const meIn = textIn('ns-me', st.me, NT.mePh, 30, (v) => { st.me = v; });
  let chatIn = null;
  // имя похоже на слова автора – спрашиваем там же, где его написали; ответ помним, пока имя то же
  const heroes = new Set(), meAsk = h('div', { className: 'pp-ask', role: 'alert', 'data-act': 'ns-ask' });
  meAsk.hidden = true;
  const doubt = (name) => likeAuthor(name) && !heroes.has(name.trim());
  // yes() – это имя героя; no() – слова автора: героя не нужно
  function askIn(box, name, yes, no) {
    box.hidden = false;
    clear(box).append(h('p', { text: NT.askAuthor(name.trim()) }), h('div', { className: 'pp-row' },
      h('button', { className: 'tb', type: 'button', 'data-act': 'ns-is-author', text: NT.isAuthor, onClick: () => { no(); note(NT.authorLater); } }),
      h('button', { className: 'tb', type: 'button', 'data-act': 'ns-is-hero', text: NT.isHero, onClick: () => { heroes.add(name.trim()); box.hidden = true; note(''); yes(); } })));
  }
  const askMe = () => { meAsk.hidden = !doubt(st.me); if (!meAsk.hidden) askIn(meAsk, st.me, () => meIn.focus(), () => { st.me = meIn.value = ''; meAsk.hidden = true; paintPreview(); meIn.focus(); }); return !meAsk.hidden; };
  meIn.addEventListener('change', askMe); meIn.addEventListener('input', () => { meAsk.hidden = true; });
  const peopleBox = h('div', { className: 'ns-people' }), chatBox = h('div', { className: 'ns-chat' });
  const createBtn = h('button', { className: 'tb main ns-create', type: 'button', 'data-act': 'ns-create', text: NT.create });
  const cancelBtn = h('button', { className: 'md-link', type: 'button', 'data-act': 'ns-cancel', text: NT.cancel, onClick: () => p.onCancel() });
  const phone = h('div', { className: 'ns-phone', 'aria-hidden': 'true' });

  function drawPeople() {
    clear(peopleBox);
    st.people.forEach((pd, i) => {
      const ask = h('div', { className: 'pp-ask', role: 'alert', 'data-act': 'ns-ask' }), nameIn = textIn('ns-person', pd.name, NT.otherPh(i), 30, (v) => { pd.name = v; ask.hidden = true; });
      ask.hidden = true;
      const asks = () => { ask.hidden = !doubt(pd.name); if (!ask.hidden) askIn(ask, pd.name, () => nameIn.focus(), () => { if (st.people.length > 1) st.people.splice(st.people.indexOf(pd), 1); else pd.name = ''; autoType(); drawPeople(); drawChat(); paintPreview(); peopleBox.querySelector('[data-act="ns-person"]').focus(); }); };
      nameIn.addEventListener('change', asks);
      const row = h('div', { className: 'ns-person', 'data-i': String(i) },
        face(pd.name, pd.color, pd.pic && pd.pic.url),
        h('div', { className: 'ns-person-main' }, nameIn, ask,
          swatches(pd.color, (c) => { pd.color = c; drawPeople(); paintPreview(); }, NT.color(pd.name || '')),
          h('div', { className: 'ns-photo' }, photoPart(pd, () => { if (pd.pic && !urls.includes(pd.pic.url)) urls.push(pd.pic.url); st.err = ''; paintErr(); drawPeople(); paintPreview(); }, note))),
        st.people.length > 1 ? h('button', { className: 'md-x', type: 'button', 'data-act': 'ns-person-x', title: NT.removePerson, 'aria-label': NT.removePerson, text: '×', onClick: () => { st.people.splice(i, 1); autoType(); drawPeople(); drawChat(); paintPreview(); } }) : null);
      peopleBox.append(row);
      if (doubt(pd.name)) asks(); // список собрали заново – вопрос остаётся
    });
    if (st.people.length < MAX_PEOPLE) {
      peopleBox.append(h('button', { className: 'ns-add', type: 'button', 'data-act': 'ns-add-person', text: '+ ' + NT.addPerson, onClick: () => {
        st.people.push({ name: '', color: autoColor(st.people.length), pic: null });
        autoType(); drawPeople(); drawChat(); paintPreview();
        const ins = peopleBox.querySelectorAll('[data-act="ns-person"]');
        if (ins.length) ins[ins.length - 1].focus();
      } }));
    }
  }
  function drawChat() {
    clear(chatBox);
    const one = st.people.length === 1;
    const radio = (v, label, sub, off) => {
      const r = h('input', { type: 'radio', 'data-act': 'ns-type-' + v, 'aria-label': label });
      r.name = 'ns-type'; r.checked = st.type === v; r.disabled = !!off;
      r.addEventListener('change', () => { st.type = v; st.typeSet = true; drawChat(); paintPreview(); });
      return h('label', { className: 'ns-radio' + (off ? ' off' : '') }, r, h('span', null, h('b', { text: label }), h('span', { className: 'ns-sub', text: off ? NT.privateOff : sub })));
    };
    chatBox.append(radio('private', NT.private, NT.privateSub, !one), radio('group', NT.group, NT.groupSub, false));
    if (st.type === 'group') {
      chatIn = textIn('ns-chat-name', st.chat, NT.titlePh, 60, (v) => { st.chat = v; st.chatSet = true; });
      chatBox.append(field(NT.chatName, chatIn));
    } else chatIn = null;
  }
  // телефон справа: шапка чата и первое сообщение – как увидят зрители
  function paintPreview() {
    clear(phone);
    const first = st.people[0] || {}, group = st.type === 'group';
    const title = group ? (st.chat || st.title || NT.group) : (first.name || NT.otherPh(0));
    phone.append(h('div', { className: 'ns-ph-head' }, face(title, group ? 'фиолетовый' : first.color, group ? null : first.pic && first.pic.url),
      h('div', null, h('div', { className: 'ns-ph-t', text: title }), h('div', { className: 'ns-ph-s', text: group ? NT.previewMembers(st.people.length + 1) : NT.previewOnline }))),
    h('div', { className: 'ns-ph-chat' }, h('div', { className: 'ns-ph-row' }, group ? face(first.name, first.color, first.pic && first.pic.url) : null,
      h('div', { className: 'ns-ph-msg' }, group ? h('div', { className: 'ns-ph-who', text: first.name || '…' }) : null, h('div', { text: SAMPLE })))),
    h('div', { className: 'ns-ph-input', text: NT.previewInput }));
    const who = phone.querySelector('.ns-ph-who');
    if (who) who.style.color = hexOf(first.color);
  }

  async function create() {
    if (st.busy) return;
    if (askMe() || st.people.some((x) => doubt(x.name))) { const b = host.querySelector('[data-act="ns-ask"]:not([hidden]) button'); if (b) { b.focus(); return; } }
    const form = { title: st.title.trim(), episode: st.episode.trim() || NT.episodeDef, me: st.me.trim(), meColor: st.meColor, people: st.people.map((x) => ({ name: x.name.trim(), color: x.color })), type: st.type, chat: (st.chat || st.title).trim() };
    if (form.type === 'private') form.chat = '';
    const bad = formProblem(form) || st.people.map((x) => photoProblem(x.name.trim(), x.pic)).find(Boolean) || '';
    if (bad) { note(bad); return; }
    st.busy = true; createBtn.disabled = true; createBtn.textContent = NT.creating; note('');
    try {
      await p.onCreate(form, st.people.filter((x) => x.pic).map((x) => ({ name: x.name.trim(), blob: x.pic.blob, source: x.pic.source, from: x.pic.from.trim() })));
    } catch (e) {
      st.busy = false; createBtn.disabled = false; createBtn.textContent = NT.create;
      note((e && e.message) || '');
    }
  }
  createBtn.addEventListener('click', create);
  host.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') { e.preventDefault(); create(); } });

  drawPeople(); drawChat(); paintPreview();
  host.append(h('div', { className: 'ns' },
    h('div', { className: 'ns-form' },
      h('div', { className: 'ns-head' }, h('h2', { text: NT.newStory }), h('span', { className: 'ns-sub', text: NT.sub })),
      h('section', { className: 'ns-card' }, field(NT.title, titleIn), field(NT.episode, epIn)),
      h('section', { className: 'ns-card' }, h('h3', { text: NT.me }), h('p', { className: 'ns-sub', text: NT.meSub }), meIn, meAsk),
      h('section', { className: 'ns-card' }, h('h3', { text: NT.others }), h('p', { className: 'ns-sub', text: NT.othersSub }), peopleBox),
      h('section', { className: 'ns-card' }, h('h3', { text: NT.chat }), chatBox),
      h('div', { className: 'ns-foot' }, err, cancelBtn, createBtn)),
    h('div', { className: 'ns-side' }, h('p', { className: 'ns-sub', text: NT.preview }), phone)));
  titleIn.focus();
  return { close() { for (const u of urls) URL.revokeObjectURL(u); } };
}

// ---- «Новая серия» ----
// p: { series, n, prev, people: [{ name, color, outside }], onCreate(title) → Promise, onCancel() }
export function drawNewEpisode(host, p) {
  clear(host);
  const err = h('p', { className: 'ns-err', role: 'status', 'data-act': 'ns-err' });
  const titleIn = h('input', { className: 'ns-in', type: 'text', 'data-act': 'ns-ep-title', 'aria-label': NT.epTitle });
  titleIn.value = `Серия ${p.n}`; titleIn.maxLength = 80;
  const btn = h('button', { className: 'tb main ns-create', type: 'button', 'data-act': 'ns-create', text: NT.create });
  let busy = false;
  const go = async () => {
    if (busy) return;
    const t = titleIn.value.trim();
    if (!t) { err.textContent = NT.epTitle; return; }
    busy = true; btn.disabled = true; btn.textContent = NT.creating; err.textContent = '';
    try { await p.onCreate(t); } catch (e) { busy = false; btn.disabled = false; btn.textContent = NT.create; err.textContent = (e && e.message) || ''; }
  };
  btn.addEventListener('click', go);
  titleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  host.append(h('div', { className: 'ns' }, h('div', { className: 'ns-form' },
    h('div', { className: 'ns-head' }, h('h2', { text: NT.newEpisode }), h('span', { className: 'ns-sub', text: p.series })),
    h('section', { className: 'ns-card' }, h('label', { className: 'ns-f' }, h('span', { className: 'ns-l', text: NT.epTitle }), titleIn), h('p', { className: 'ns-sub', text: NT.epInfo(p.n, p.prev) }),
      h('div', { className: 'ns-chips' }, p.people.map((x) => h('span', { className: 'ns-chip' }, face(x.name, x.color, null), h('span', { text: x.name }))))),
    h('div', { className: 'ns-foot' }, err, h('button', { className: 'md-link', type: 'button', 'data-act': 'ns-cancel', text: NT.cancel, onClick: () => p.onCancel() }), btn))));
  titleIn.focus(); titleIn.select();
  return { close() {} };
}

// Создать историю и поставить фото героям: новый файл (коммит), фото – свои картинки серии, одна правка героев → { id, warn }
// api: { store, engineSha }
export async function createStory(api, form, pics) {
  const r = await api.store.newStory({ engineSha: api.engineSha, form });
  return { id: r.id, warn: pics.length ? await setPhotos(api, r.id, pics) : '' };
}
// Фото героя – своя картинка серии; имя файла занято – «Имя фото», «Имя фото 2»… → имя файла
// pic: { blob, source: 'own' | 'allowed', from }
export async function uploadPhoto(api, id, name, pic) {
  for (const n of [name, name + ' фото', name + ' фото 2', name + ' фото 3']) {
    try {
      return (await api.store.upload(Object.assign({ id, kind: 'picture', name: n }, pic.source === 'own' ? { source: 'own' } : { source: 'allowed', from: pic.from }), pic.blob)).key;
    } catch (e) { if (!(e && e.status === 409)) throw e; }
  }
  throw new Error(NT.photoBusy);
}
export async function setPhotos(api, id, pics) {
  const ops = [];
  let warn = '';
  for (const x of pics) {
    try { ops.push({ op: 'people', at: {}, act: 'set', who: x.name, avatar: await uploadPhoto(api, id, x.name, x) }); } catch (e) { warn = NT.photoFail(x.name, (e && e.message) || ''); }
  }
  if (ops.length) {
    try {
      const f = await api.store.file(id);
      await api.store.save({ id, baseSha: f.sha, engineSha: api.engineSha, ops });
    } catch (e) { warn = NT.photoFail(ops[0].who, (e && e.message) || ''); }
  }
  return warn;
}
