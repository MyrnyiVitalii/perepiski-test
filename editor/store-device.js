// Хранилище окна, вариант «свои истории»: лежат в этом браузере, там же и так же, как на телефоне (author/store.js –
// те же ключи, прошлые сохранения, уборка). Имена – как у editor/store-helper.js; чего здесь нет, того окно не показывает.
// Пишет сразу после каждой правки. Без страницы: рисовать фоны и открывать файлы умеет окно (tools) – так проще проверять.
import { ApiError } from './api.js';
import { runOps } from './shared/verify.js';
import { imageHead } from './shared/mediause.js';
import { usedMedia, ownSounds, isSound, freshName, namesIn, fits, VOICE_SEC } from '../author/media.js';
import { SOUNDS, soundUrls } from '../author/soundlist.js';
import { soundSeconds } from '../author/soundlen.js';
import { storyInfo } from '../author/info.js';
import { otherName } from '../author/edit.js';
import { dropWait, dropFound, keepWait, leftWords, readWait, waitText, waitTexts } from '../author/wait.js';
import { soundName } from '../js/storysounds.js';

const STATUS = { other: 409, gone: 404, big: 413, space: 507, db: 507 };
const no = (code) => new ApiError(code, STATUS[code] || 400, { code });
const VIEW = 'own-tree', placesKey = (id) => 'own-places|' + id; // второе имя стирает author/store.js вместе с историей
const base = (n) => n.replace(/\.[^.]+$/, '');
const readLs = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } };
const writeLs = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) { /* нет места – вид окна не запомнится */ } };

// own – author/store.js; engine – разбор и правила; tools: { root – адрес сайта, backs: [{ name, title }], drawBack(имя) → байты,
// readPhoto(файл), readSound(файл, секунд), words(код, вид) – отказ словами, check(текст, файлы) → { problems, part } }
export function deviceStore(own, engine, tools = {}) {
  const opened = new Map(); // id → { sha, rev, text, past, tidied } – история, открытая в этом окне
  const shelves = new Map(); // id → Promise(Map(имя → { name, type, size, at, sec, w, h, blob }))
  const backs = new Map((tools.backs || []).map((b) => [b.name, b]));

  const said = (code, kind) => new ApiError(tools.words ? tools.words(code, kind) : code, STATUS[code] || 422, { code });
  const thing = (m) => {
    const x = { name: m.name, type: m.type, size: m.size || m.bytes.byteLength, at: m.at || 0, sec: 0, w: 0, h: 0, blob: new Blob([m.bytes], { type: m.type }) };
    if (isSound(m)) x.sec = soundSeconds(m.bytes) || 0; else { const q = imageHead(new Uint8Array(m.bytes)); x.w = q.w; x.h = q.h; }
    return x;
  };
  const shelf = (id) => {
    if (!shelves.has(id)) shelves.set(id, own.media.list(id).then((l) => new Map(l.map((m) => [m.name, thing(m)])), () => { shelves.delete(id); return new Map(); }));
    return shelves.get(id);
  };
  async function put(id, name, bytes, type, exact = false) {
    const r = await own.media.put(id, bytes, { name, type, exact });
    if (!r.ok) throw said(r.code, '');
    const s = await shelf(id);
    if (!s.has(r.name)) s.set(r.name, thing({ name: r.name, type, bytes, at: Date.now() }));
    return r.name;
  }
  // Нарисованный фон выбрали – он становится обычной картинкой истории (уйдёт и в копию, и другу)
  async function putBacks(id, text) {
    if (!backs.size || !/\[фон/i.test(text)) return;
    const s = await shelf(id);
    for (const n of namesIn(engine.parseStory2(text).story).files) if (backs.has(n) && !s.has(n)) await put(id, n, await tools.drawBack(n), 'image/jpeg', true);
  }
  const row = (x) => ({ series: x.title, episodes: [{ id: x.id, n: 0, title: x.title, sha: (opened.get(x.id) || {}).sha || String(x.rev), dirty: false, bad: null, published: { state: 'no', siteId: '' }, draft: null }] });
  const textOf = (id) => { const o = opened.get(id); return o ? o.text : ''; };

  const me = {
    kind: 'device', device: true, own,
    ping: async () => ({ readOnly: false }),
    // одна история – один «сериал» из одной серии
    async stories() { return (await own.list()).filter((x) => x.kind === 'own').map(row); },
    // Ждали записи слова из прошлого раза – продолжаем с них
    async file(id) {
      const r = await own.open(id);
      if (!r || (r.kind || 'own') !== 'own') throw no('gone');
      const w = readWait(id, r);
      let text = r.text, rev = r.rev, took = w; // took – с чьих слов продолжили, пока они не в базе
      if (w) { text = w.text; const s = await own.save(id, text, rev); if (s.ok) { rev = s.rev; dropFound(w); took = null; } }
      const old = opened.get(id);
      opened.set(id, { sha: String(rev), rev, text, last: rev, past: (old ? old.past : []).concat([text]), tidied: !!old && old.tidied, took });
      putBacks(id, text).catch(() => {});
      return { id, text, sha: String(rev), readOnly: false, undo: false, undoNo: '', vscode: '' };
    },
    // свои же записи этого окна – не «изменили снаружи»
    async sha(id) {
      const r = await own.open(id), o = opened.get(id);
      if (!r) throw no('gone');
      return { id, sha: o && r.by === own.tab ? o.sha : String(r.rev) };
    },
    // body: { id, baseSha, text } – текст окна целиком, или { …, ops } – правками. Другая вкладка успела раньше – 409 'other'
    async save(body) {
      const { id } = body, o = opened.get(id);
      let text = body.text;
      if (body.ops) {
        const r = await own.open(id), d = r ? runOps(engine, r.text, body.ops) : null;
        if (!r) throw no('gone');
        if (!d.ok) throw new ApiError(d.msg || 'refused', 422, { code: d.code });
        text = d.text;
      }
      keepWait(id, text, o ? o.last : Number(body.baseSha), own.tab); // сразу: дальше запись может не успеть
      if (o) { o.text = text; if (o.past) o.past.push(text); }
      const s = await own.save(id, text, Number(body.baseSha), storyInfo(text));
      if (!s.ok) throw no(s.code);
      if (o) { o.last = s.rev; if (o.took) dropFound(o.took); o.took = null; }
      if (waitText(id, own.tab) === text) dropWait(id, own.tab); // ушла более новая запись – её слова ещё ждут
      putBacks(id, text).catch(() => {});
      tidy(id);
      return { sha: body.baseSha, rev: s.rev, at: s.at };
    },
    preview: async () => ({ newErrors: [], emptied: false, comments: [] }), // спрашивать не о чем: пишется каждая правка
    draft: async () => ({ draft: null }), setDraft: async () => ({}),     // черновик – сама запись
    prefs: async () => readLs(VIEW) || {}, setPrefs: async (p) => { writeLs(VIEW, p); },
    places: async (id) => ({ hand: readLs(placesKey(id)), draft: null }),
    setPlaces: async ({ id, hand, draft }) => { writeLs(placesKey(id), draft || hand || null); },

    async check(body) {
      const id = body.override ? body.override.id : body.id || '', text = body.override ? body.override.text : textOf(id), s = await shelf(id), t0 = Date.now();
      const files = [...s.values()].map((m) => ({ name: m.name, type: m.type })).concat([...backs.keys()].filter((n) => !s.has(n)).map((name) => ({ name, type: 'image/jpeg' })));
      const r = await tools.check(text, files);
      return { problems: r.problems.map((p) => Object.assign({ file: id }, p)), stats: { episodes: [{ file: id, stopped: r.part }] }, ms: Date.now() - t0, shas: {}, skipped: [] };
    },

    // ---- фото и звуки: только этой истории, звуки из списка с разрешением и нарисованные фоны ----
    async media(id, name) {
      const m = (await shelf(id)).get(name);
      if (m) return m.blob;
      return backs.has(name) && tools.drawBack ? new Blob([await tools.drawBack(name)], { type: 'image/jpeg' }) : null;
    },
    // адрес звука: «synth:имя» – его делает само приложение; '' – такого здесь нет
    async soundUrl(name, id) {
      const n = soundName(name), mine = {};
      if (ownSounds([{ name: n + '.wav', type: 'audio/wav' }]).length) for (const m of ownSounds([...(await shelf(id)).values()])) mine[base(m.name)] = m;
      const u = soundUrls([n], mine)[n];
      return !u ? '' : typeof u === 'object' ? URL.createObjectURL(u.blob) : /^synth:/.test(u) ? u : new URL(u, tools.root || 'http://x/').href;
    },
    async assets(id) {
      const all = [...(await shelf(id)).values()], mine = ownSounds(all), voices = all.filter((m) => isSound(m) && !mine.includes(m));
      const titles = Object.fromEntries(SOUNDS.map((x) => [x.name, x.title]).concat([...backs.values()].map((b) => [b.name, b.title])));
      return { pictures: all.filter((m) => !isSound(m)).map((m) => m.name), videos: [], audio: voices.map((m) => m.name), backs: [...backs.keys()],
        sounds: [...mine.sort((a, b) => b.at - a.at).map((m) => ({ name: base(m.name), own: true })), ...SOUNDS.map((x) => ({ name: x.name }))], titles, own: [], upload: { ffmpeg: true } };
    },
    // Свой файл с компьютера: what – { id, kind: 'picture' | 'sound' | 'voice' } → { key, name, quiet, cut, moving };
    // отказ: код читателя файла (big, heic, video, other, broken), 'full' – история не поместится в файл для друга
    async upload({ id, kind }, file) {
      const photo = kind === 'picture', r = photo ? await tools.readPhoto(file) : await tools.readSound(file, kind === 'voice' ? VOICE_SEC : 30);
      if (!r.ok) throw said(r.code, kind);
      const { story } = engine.parseStory2(textOf(id)), s = await shelf(id), n = namesIn(story);
      if (fits(usedMedia(story, [...s.values()]), r.bytes.byteLength)) throw said('full', kind);
      const name = await put(id, freshName(photo ? 'фото' : kind === 'voice' ? 'голос' : 'мой звук', photo ? 'jpg' : r.ext, [...s.keys(), ...n.files, ...n.sounds]), r.bytes, photo ? 'image/jpeg' : r.type);
      return { key: name, name: kind === 'sound' ? base(name) : name, quiet: !!r.quiet, cut: !!r.cut, moving: !!r.moving };
    },

    // Сохранить отдельно: новая история с этим текстом и её фото и звуками → id; название уже занято – «… (2)»
    // from – слова другой вкладки (left): из ожидания уходят они, а не свои
    async apart(id, text, from = null) {
      const near = (await own.list().catch(() => [])).filter((x) => x.kind === 'own').map((x) => x.title);
      const r = await own.open(id), c = await own.create(otherName(text, near), { icon: r ? r.icon : '', hint: r ? r.hint : null });
      if (!c.ok) throw no(c.code);
      try {
        for (const m of usedMedia(engine.parseStory2(text).story, await own.media.list(id))) if (!(await own.media.put(c.id, m.bytes, { name: m.name, type: m.type, exact: true })).ok) throw no('space');
      } catch (e) { await own.wipe(c.id).catch(() => {}); throw e; }
      if (from) dropFound(from); else dropWait(id, own.tab);
      return c.id;
    },
    // Показать то, что записала другая вкладка: свои слова отпускаем
    forget(id) { opened.delete(id); shelves.delete(id); dropWait(id, own.tab); },
    // Слова другой вкладки, которые в базу не легли, → { text, … } или null; drop – они не нужны
    left(id) { const o = opened.get(id); return leftWords(id, own.tab, o && o.took ? o.took.key : ''); },
    drop: dropFound,
    textOf,
  };
  // Лишние фото и звуки – раз за открытие, когда текст с экрана уже в базе; всё, к чему вернёт «Шаг назад», на месте
  function tidy(id) {
    const o = opened.get(id);
    if (!o || o.tidied) return;
    o.tidied = true;
    own.media.tidy(id, [], () => ({ names: [], texts: [...o.past, ...waitTexts(id)] })).catch(() => {}).then(() => { o.past = null; });
  }
  return me;
}
