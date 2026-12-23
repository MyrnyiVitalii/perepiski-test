// «Все пути» – карта истории: нажал на строку – открылось это место в редакторе.
import { parseStory2 } from '../js/narrative/format.js';
import { sceneKey } from '../js/parser.js';
import { pathMap } from './pathmap.js';
import { chaptersOf, chapterName } from '../editor/shared/chapters.js';
import { pathColor } from './feedview.js';
import { jumpTo } from './write.js';
import { screen, h, pageHead, note, go, back, toastNext } from './ui.js';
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

export async function openPaths(root, store, id, inner = '') {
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
    return h('button', { type: 'button', class: 'o-mr' + (r === here ? ' here' : ''), style: `--lw:${w}px`, onclick: () => open(r) }, lineSvg(map.lines, k, w), h('i', { class: shape, style: `--x:${X(r.lane)}px;--pc:${color}` }),
      h('span', { class: 'm' }, h('b', {}, b), small ? h('small', { class: cls || '' }, small) : null, more ? h('small', { class: 'em' }, more) : null), r === here ? h('span', { class: 'hr' }, T.mapHere) : null);
  });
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
  screen(root, pageHead(from ? T.mapInner : T.mapTitle, () => back(from ? '#own/p/' + id : edit)), h('main', { class: 'o-body map' }, h('div', { style: 'padding-left:10px' }, note(T.mapText)), list));
  const el = root.querySelector('.o-mr.here');
  if (el) el.scrollIntoView({ block: 'center' });
}
