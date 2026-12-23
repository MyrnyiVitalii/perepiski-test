// «Все пути» – карта истории: нажал на строку – открылось это место в редакторе.
import { parseStory2 } from '../js/narrative/format.js';
import { sceneKey } from '../js/parser.js';
import { pathMap } from './pathmap.js';
import { chaptersOf, chapterName } from '../editor/shared/chapters.js';
import { pathColor } from './feedview.js';
import { jumpTo } from './write.js';
import { screen, h, ic, pageHead, note, go, back, toastNext, sheet, btn, field, alive } from './ui.js';
import { makeEdit } from './edit.js';
import { readWait, dropFound } from './wait.js';
import { T, msgs, buttons, ways } from './texts.js';

const NEUTRAL = '#dfe8f1', LINE = '#7b8c9d', STEP = 26;
const X = (lane) => 16 + lane * STEP;
const SVG = 'http://www.w3.org/2000/svg';

// Кусочек линий для строки k: высота строки – 100 частей, середина – 50
function lineSvg(lines, k, w) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('class', 'ln'); s.setAttribute('viewBox', `0 0 ${w} 100`); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('fill', 'none'); s.setAttribute('stroke-width', '4'); s.setAttribute('aria-hidden', 'true');
  const put = (d, color) => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); p.setAttribute('stroke', color < 0 ? LINE : pathColor(color)); s.append(p); };
  for (const l of lines) {
    if (k < l.from || k > l.to) continue;
    const x = X(l.lane), into = l.into !== null && k === l.to;
    if (l.curve !== null && k === l.from) { if (l.to > l.from) put(`M${X(l.curve)} 50C${X(l.curve)} 80 ${x} 60 ${x} 100`, l.color); continue; }
    if (into) { put(`M${x} 0C${x} 40 ${X(l.into)} 20 ${X(l.into)} 50`, l.color); continue; }
    const a = k === l.from ? 50 : 0, b = k === l.to ? 50 : 100;
    if (b > a) put(`M${x} ${a}V${b}`, l.color);
  }
  return s;
}

// Какие главы в этой строке: «Глава 2», «Глава 2 · Лестница», «Главы 2–4». Номер пути рядом уже есть
function chapter(r, all) {
  const list = (r.scenes.length ? r.scenes : r.t === 'meet' ? [r.scene] : []).map((k) => all.get(k)).filter(Boolean), n = list.map((c) => c.n);
  const a = n.reduce((x, y) => Math.min(x, y), Infinity), b = n.reduce((x, y) => Math.max(x, y), 0);
  return !b ? '' : a === b ? chapterName({ n: a, path: 0, title: list.length === 1 ? list[0].title : '' }) : T.mapChapters(a, b);
}
function rowWords(r, all) {
  const c = chapter(r, all), and = c ? c + ', ' : '';
  if (r.t === 'start') return [c || T.mapStart, msgs(r.msgs)];
  if (r.t === 'pick') return [r.nested ? T.mapNested : T.pickTitle, buttons(r.n)];
  if (r.t === 'way') { const label = `${r.opt + 1}. ${r.fresh ? T.emptyOpt : r.label}`; return r.empty ? [label, and + T.mapEmpty, 'em'] : [label, and + msgs(r.msgs) + (r.end ? ', ' + T.mapEnds : ''), '', r.open ? T.mapOpen : '']; }
  if (r.t === 'meet') return [T.mapMeet, and + T.mapSame(r.msgs)];
  if (r.t === 'more') return ['Ещё ' + ways(r.n), T.mapApart];
  return [T.mapEnd, r.title ? `«${r.title}»` : ''];
}

// Главы этой строки, которым можно дать название
const chaptersIn = (r, all) => (r.scenes.length ? r.scenes : r.t === 'meet' ? [r.scene] : []).map((k) => ({ scene: k, ch: all.get(k) })).filter((x) => x.ch);
// Записать названия: list – [{ scene, name }] → { code: '' или отказ, moved: прежний ключ → новый }. История и слова, которые ещё ждали записи, – самые свежие
async function saveNames(store, id, list) {
  const rec = await store.open(id);
  if (!rec) return { code: 'other' };
  const wait = readWait(id, rec), E = makeEdit(wait ? wait.text : rec.text), moved = new Map();
  for (const x of list) { const r = E.chapter(x.scene, x.name); if (!r.ok) return { code: r.code }; if (r.to !== x.scene) moved.set(x.scene, r.to); }
  const s = await store.save(id, E.text, rec.rev);
  if (!s.ok) return { code: 'other' };
  if (wait) dropFound(wait);
  // где писали и какие пути открыты – записано по именам
  const d = await store.draft.get(id), at = (k) => moved.get(k) || k;
  if (d && moved.size) {
    if (d.mark && d.mark.scene) d.mark.scene = at(d.mark.scene);
    if (d.opt && d.opt.scene) d.opt.scene = at(d.opt.scene);
    if (d.picks) d.picks = Object.fromEntries(Object.entries(d.picks).map(([k, v]) => [at(k), v]));
    await store.draft.set(id, Object.assign(d, { at: Date.now() })).catch(() => {});
  }
  return { code: '', moved };
}

// top – где стояла страница: дали название – она на том же месте
export async function openPaths(root, store, id, inner = '', top = -1) {
  const rec = await store.open(id);
  if (!rec) { toastNext(T.storyGone); go('#own', true); return; }
  const { story } = parseStory2(rec.text), draft = (await store.draft.get(id)) || {};
  const from = inner && story.scenes[sceneKey(inner)] ? sceneKey(inner) : '';
  const map = pathMap(story, from), w = X(map.lanes - 1) + 18, edit = '#own/w/' + id;
  // где сейчас метка «новое встанет сюда»
  const here = draft.mark && draft.mark.scene ? map.rows.find((r) => r.scenes.includes(draft.mark.scene)) : null;
  const all = chaptersOf(story);
  const list = map.rows.map((r, k) => {
    const [b, small, cls, more] = rowWords(r, all), shape = r.t === 'pick' || r.t === 'meet' || r.t === 'more' ? 'fork' : r.t === 'end' ? 'end' : r.empty ? 'empty' : '';
    const color = r.t === 'way' ? pathColor(r.color) : NEUTRAL;
    const names = chaptersIn(r, all), named = names.filter((x) => x.ch.title);
    return h('div', { class: 'o-mr' + (r === here ? ' here' : ''), style: `--lw:${w}px` }, lineSvg(map.lines, k, w), h('i', { class: shape, style: `--x:${X(r.lane)}px;--pc:${color}` }),
      h('div', { class: 'm' }, h('button', { type: 'button', class: 'go', onclick: () => open(r) }, h('b', {}, b), small ? h('small', { class: cls || '' }, small) : null, more ? h('small', { class: 'em' }, more) : null, r === here ? h('span', { class: 'hr' }, T.mapHere) : null),
        names.length ? h('button', { type: 'button', class: 'nm', 'aria-label': named.length ? T.chapEdit(names[0].ch.n) : null, onclick: () => nameSheet(names) }, named.length ? ic('edit', 20) : T.chapAdd) : null));
  });
  // Название главы. В строке может быть и несколько глав подряд – тогда поле у каждой
  function nameSheet(list) {
    const one = list.length === 1, say = h('p', { class: 'o-warnline', role: 'status' });
    const f = list.map((x) => field(one ? T.chapName : T.chapField(x.ch.n), { value: x.ch.title, placeholder: T.chapHint, maxlength: '40', enterkeyhint: 'done' }));
    let busy = false;
    const put = async () => {
      if (busy) return;
      busy = true;
      const done = await saveNames(store, id, list.map((x, i) => ({ scene: x.scene, name: f[i].input.value })).filter((x, i) => x.name.trim() !== list[i].ch.title)).catch(() => ({ code: 'other' })), why = done.code;
      busy = false;
      if (!s.open || !alive(me)) return;
      if (why) { say.textContent = why === 'meet' ? T.chapMeet : T.chapBad[why] || T.chapBad.other; return; }
      s.close();
      if (from && done.moved.has(from)) go(`#own/p/${id}/${encodeURIComponent(done.moved.get(from))}`, true); else openPaths(root, store, id, inner, me.querySelector('.o-body').scrollTop);
    };
    const s = sheet(one ? T.chapTitle(list[0].ch.n) : T.chapTitles, [...f.map((x) => x.el), say, note(T.chapText), btn(T.done, 'pri', put)]);
    for (const x of f) x.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); put(); } });
    f[0].input.focus({ preventScroll: true });
  }
  function open(r) {
    if (r.t === 'more') { go(`#own/p/${id}/${encodeURIComponent(r.scene)}`); return; }
    const picks = Object.assign({}, r.picks);
    if (r.t === 'way') jumpTo(id, { picks, scene: r.scenes[r.scenes.length - 1] || r.scene || r.at, top: 'p:' + r.at });
    else if (r.t === 'pick') jumpTo(id, { picks, top: 'p:' + r.scene });
    else if (r.t === 'start') jumpTo(id, { picks, scene: '', top: 'first' });
    else if (r.t === 'meet') jumpTo(id, { picks, top: 'm:' + r.scene });
    else jumpTo(id, { picks });
    if (from) go(edit, true); else back(edit);
  }
  const me = screen(root, pageHead(from ? T.mapInner : T.mapTitle, () => back(from ? '#own/p/' + id : edit)), h('main', { class: 'o-body map' }, h('div', { style: 'padding-left:10px' }, note(T.mapText)), list));
  const el = root.querySelector('.o-mr.here');
  if (top >= 0) root.querySelector('.o-body').scrollTop = top; else if (el) el.scrollIntoView({ block: 'center' });
}
