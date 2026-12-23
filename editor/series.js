// Схема сериала (техзадание этапа 3, раздел 5.3): серии полосками слева направо, при нехватке места – следующими
// строками (масштаб не меньше 0,85 – текст читается); голосование → канон, «запомнили в серии 1 – сработает
// в серии 2» (и через строки), развилки к концовкам, кто где погиб. Данные – editor/shared/seriesmodel.js.
import { deathText } from './shared/seriesmodel.js';
import { wrap, cut } from './shared/mapmodel.js';
import { s, arrowDefs } from './svg.js';
import { h, clear } from './dom.js';
import { T } from './texts.js';

// по высоте блока: название, «вышла», «До серии» (до y≈130), дуги связей (≈150), полоска (200), имена сцен
const DX = 30, PADX = 22, GAP = 170, GAP0 = 44, STRIP = 200, BH = STRIP + 84, RGAP = 74, MIN_SCALE = 0.85;
const FORK_DX = 26, FORK_DOT = 16, FORK_MAX = 5;

const forkOf = (e) => { const d = e.dots[e.dots.length - 1]; return d && d.pocket && d.pocket.kind === 'fork' ? d.pocket : null; };

// Нарисовать сериал в host; onEpisode(id) – открыть схему серии; counts – Map(id → { E, W, skip }) после проверки
// (skip – почему серия не проверена, коротко). Серия, которая не открылась, – блок с причиной вместо полоски
export function drawSeries(host, ser, { onEpisode, counts } = {}) {
  clear(host);
  const avail = Math.max(320, host.clientWidth);
  // ширина блоков; развилка в конце – ветки вправо от последней точки
  const blocks = ser.episodes.map((e) => {
    const f = forkOf(e);
    const extra = f ? FORK_DX + FORK_DOT * Math.min(FORK_MAX, Math.max(1, ...f.branches.map((b) => b.keys.length || 1))) + 16 : 0;
    // +56 справа: косые имена сцен у последней точки («голосование») не вылезают за блок
    return { e, w: Math.max(e.why ? 300 : 250, PADX * 2 + (e.dots.length - 1) * DX + 56 + extra), x: 0, y: 0, row: 0 };
  });
  // промежуток после блока: широкий – если там стрелка «канон» с подписью
  const gapAfter = (i) => (ser.links.some((l) => l.from === i) ? GAP : GAP0);
  // строки: сколько блоков влезает при масштабе не меньше 0,85
  const rows = [];
  let cur = null;
  blocks.forEach((b, i) => {
    const need = cur ? cur.w + gapAfter(i - 1) + b.w : 28 + b.w + 28;
    if (!cur || need > avail / MIN_SCALE) { cur = { list: [], w: 28 + b.w + 28 }; rows.push(cur); } else cur.w = need;
    cur.list.push(b);
  });
  rows.forEach((r, ri) => {
    let x = 28;
    for (const b of r.list) { b.x = x; b.y = ri * (BH + RGAP); b.row = ri; x += b.w + gapAfter(blocks.indexOf(b)); }
  });
  const width = Math.max(...rows.map((r) => r.w));
  const scale = Math.max(MIN_SCALE, Math.min(1, avail / width));
  const dotX = (b, i) => b.x + PADX + 10 + i * DX;
  const strip = (b) => b.y + STRIP;
  const findDot = (b, key) => {
    let i = b.e.dots.findIndex((d) => d.key === key);
    if (i < 0) i = b.e.dots.findIndex((d) => d.pocket && d.pocket.chain.includes(key));
    return i;
  };
  const rowsBottom = rows.length * (BH + RGAP) - RGAP;
  const deathsY = rowsBottom + 34;
  const height = deathsY + 16 + ser.deaths.length * 20 + 16;
  const svg = s('svg', { class: 'series-map', viewBox: `0 0 ${width} ${height}`, width: Math.round(width * scale), height: Math.round(height * scale), role: 'img', 'aria-label': T.seriesLabel });
  svg.append(arrowDefs());

  for (const b of blocks) {
    const e = b.e, top = b.y, sy = strip(b);
    const g = s('g', { class: 'ep-block', 'data-ep': e.n, tabindex: '0', role: 'button', onClick: () => onEpisode && onEpisode(e.id) });
    g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') onEpisode && onEpisode(e.id); });
    g.append(s('rect', { class: 'ep-bg', x: b.x, y: top + 4, width: b.w, height: BH - 4, rx: 12, title: T.openEpisode }));
    g.append(s('text', { class: 'ep-title', x: b.x + 14, y: top + 28, text: cut(T.episode(e.n, e.title.replace(/^.*?серия\s*\d+\s*[:.]\s*/i, '')), Math.floor(b.w / 8.4)) }));
    const st = e.published ? e.published.state : 'unknown';
    g.append(s('text', { class: st === 'yes' ? 'ep-pub on' : 'ep-pub', x: b.x + 14, y: top + 46, text: st === 'yes' ? T.published : st === 'no' ? T.notPublished : T.publishedUnknown }));
    // итог проверки серии (до ответа – «проверяю…», место под строку всегда есть); «До серии» – строкой ниже
    const cnt = counts ? counts.get(e.id) : null;
    const by = 16;
    const per = Math.floor((b.w - 28) / 6.4);
    g.append(s('text', { class: checkClass(cnt), 'data-id': e.id, 'data-per': per, x: b.x + 14, y: top + 63, text: cnt ? checkText(cnt, per) : T.epChecking }));
    if (!e.dots.length) {
      wrap(e.why, per, 4).forEach((t, i) => g.append(s('text', { class: 'ep-why', x: b.x + 14, y: top + 96 + i * 17, text: t })));
      svg.append(g);
      continue;
    }
    if (e.before) {
      // переносим по пунктам («страх Аня = 4» не рвём); длинный пункт – обрезаем
      const lines = [];
      for (const raw of T.before(e.before).split(', ')) {
        const item = cut(raw, per);
        const last = lines.length ? lines[lines.length - 1] : null;
        if (last !== null && (last + ', ' + item).length <= per) lines[lines.length - 1] = last + ', ' + item;
        else if (lines.length < 3) lines.push(item);
        else { lines[2] = cut(lines[2] + ', …', per); break; }
      }
      for (let k = 0; k + 1 < lines.length; k++) lines[k] += ',';
      lines.forEach((t, i) => g.append(s('text', { class: 'ep-before', x: b.x + 14, y: top + 68 + by + i * 15, text: t })));
      g.append(s('text', { class: 'ep-before-note', x: b.x + 14, y: top + 68 + by + lines.length * 15, text: T.beforeNote(e.n - 1) }));
    }
    // полоска: линия, точки сцен, горбики карманов, ✝
    g.append(s('line', { class: 'strip', x1: dotX(b, 0), y1: sy, x2: dotX(b, e.dots.length - 1), y2: sy }));
    e.dots.forEach((d, i) => {
      const cx = dotX(b, i);
      if (d.pocket && d.pocket.kind !== 'fork' && i + 1 < e.dots.length) {
        const x2 = dotX(b, i + 1), hgt = d.pocket.kind === 'inline' ? 12 : 22;
        g.append(s('path', { class: 'bump' + (d.pocket.replay ? ' replay' : ''), d: `M${cx},${sy} Q${(cx + x2) / 2},${sy - hgt * 2} ${x2},${sy}`, title: d.pocket.replay ? T.replayBump : T.pocket(d.pocket.n) }));
        d.pocket.chain.slice(0, 6).forEach((k, j, all) => g.append(s('circle', { class: 'dot small', cx: cx + (x2 - cx) * (j + 1) / (all.length + 1), cy: sy - hgt + 1, r: 3.5, title: k })));
      }
      if (d.pocket && d.pocket.kind === 'fork') drawFork(g, d.pocket, cx, sy);
      if (d.kind === 'vote') g.append(s('path', { class: 'dot vote', d: `M${cx},${sy - 9} L${cx + 9},${sy} L${cx},${sy + 9} L${cx - 9},${sy} z`, title: d.name }));
      else g.append(s('circle', { class: 'dot' + (d.dead.length ? ' dead' : '') + (i === 0 && d.pocket && d.pocket.replay ? ' replay' : ''), cx, cy: sy, r: 6.5, title: d.name }));
      if (d.dead.length) g.append(s('text', { class: 'dead-mark', x: cx, y: sy - 15, text: '✝', title: d.dead.map((w) => T.died(w)).join(', ') }));
      g.append(s('text', { class: 'dot-name', x: cx + 3, y: sy + 16, transform: `rotate(40 ${cx + 3} ${sy + 16})`, text: cut(d.name, 14) }));
    });
    svg.append(g);
  }

  // голосование серии n → канон в начале серии n+1 (в той же строке – прямо, на другой строке – через промежуток)
  for (const lk of ser.links) {
    const a = blocks[lk.from], b = blocks[lk.to];
    const i = findDot(a, lk.fromKey), j = findDot(b, lk.toKey);
    const x1 = dotX(a, i < 0 ? a.e.dots.length - 1 : i) + 10, x2 = dotX(b, j < 0 ? 0 : j) - 10;
    if (a.row === b.row) {
      svg.append(s('path', { class: 'canon', d: `M${x1},${strip(a)} L${x2 - 4},${strip(b)}`, 'marker-end': 'url(#arr)', title: lk.label }));
      wrap(lk.label, 22, 2).forEach((t, k, all) => svg.append(s('text', { class: 'canon-label', x: (x1 + x2) / 2, y: strip(a) - 12 - (all.length - 1 - k) * 15, text: t })));
    } else {
      const xr = a.x + a.w + 14, lane = a.y + BH + RGAP / 2 + 4, xl = 12;
      svg.append(s('path', { class: 'canon', d: `M${x1},${strip(a)} L${xr},${strip(a)} L${xr},${lane} L${xl},${lane} L${xl},${strip(b)} L${x2 - 4},${strip(b)}`, 'marker-end': 'url(#arr)', title: lk.label }));
      svg.append(s('text', { class: 'canon-label', x: Math.max(120, (xl + xr) / 2), y: lane - 8, text: cut(lk.label, 60) }));
    }
  }
  // связи через флаги: пунктирная дуга над полосками (на другую строку – через промежуток между строками)
  ser.carry.forEach((c, n) => {
    const a = blocks[c.from.ep], b = blocks[c.to.ep];
    const x1 = dotX(a, Math.max(0, findDot(a, c.from.key))), x2 = dotX(b, Math.max(0, findDot(b, c.to.key)));
    if (a.row === b.row) {
      const top = strip(a) - 62 - n * 12;
      svg.append(s('path', { class: 'carry', d: `M${x1},${strip(a) - 8} C${x1},${top} ${x2},${top} ${x2},${strip(b) - 12}`, 'marker-end': 'url(#arr)', title: c.tip }));
      svg.append(s('text', { class: 'carry-label', x: (x1 + x2) / 2, y: top + 8, text: T.carry(c.flag), title: c.tip }));
    } else {
      const up = strip(a) - 40 - n * 10, xr = a.x + a.w + 26 + n * 8, lane = b.y - RGAP / 2 + 10 + n * 10;
      svg.append(s('path', { class: 'carry', d: `M${x1},${strip(a) - 8} L${x1},${up} L${xr},${up} L${xr},${lane} L${x2},${lane} L${x2},${strip(b) - 12}`, 'marker-end': 'url(#arr)', title: c.tip }));
      svg.append(s('text', { class: 'carry-label start', x: x2 + 8, y: lane - 5, text: T.carry(c.flag), title: c.tip }));
    }
  });
  // кто где погиб
  svg.append(s('text', { class: 'deaths-title', x: 28, y: deathsY, text: ser.deaths.length ? T.deathsTitle : T.noDeaths }));
  ser.deaths.forEach((d, i) => svg.append(s('text', { class: 'death-row', x: 28, y: deathsY + 20 + i * 20, text: deathText(d) })));
  host.append(svg);
  // подсказки к связям под схемой – тем же текстом, что во всплывающей подсказке
  if (ser.carry.length) host.append(h('ul', { className: 'carry-list' }, ser.carry.map((c) => h('li', { text: `«${c.flag}»: ${c.tip}` }))));
  return {
    width: avail,
    // пришёл итог проверки (или проверка не получилась – counts = null): строки на месте, схема не перерисовывается
    counts(map) {
      for (const t of svg.querySelectorAll('.ep-check')) {
        const cnt = map ? map.get(t.dataset.id) : null;
        t.setAttribute('class', checkClass(cnt, !map));
        t.textContent = cnt ? checkText(cnt, +t.dataset.per) : map ? '' : T.epCheckFail;
      }
    },
  };
}

// «проблем нет» – только у проверенной серии; у пропущенной – «не проверена: причина · ошибок N»
const checkText = (cnt, per) => (cnt.skip ? cut(T.epNotChecked(cnt.skip, cnt.E), per) : T.epCounts(cnt.E, cnt.W));
const checkClass = (cnt, failed) => 'ep-check' + (cnt ? (cnt.E ? ' err' : cnt.W || cnt.skip ? ' warn' : ' ok') : failed ? ' warn' : ' wait');

// Развилка в конце серии: ветки вправо от последней точки, в каждой – точки её сцен, последняя – концовка
function drawFork(g, p, cx, sy) {
  const k = p.branches.length;
  p.branches.forEach((br, i) => {
    const by = sy + (i - (k - 1) / 2) * 22;
    const keys = br.keys.slice(0, FORK_MAX);
    const xEnd = cx + FORK_DX + FORK_DOT * Math.max(0, keys.length - 1);
    const tip = `${br.n}. ${br.label}` + (br.keys.length ? ` → ${br.keys.join(' → ')}` : br.link ? ` → ${br.link}` : '');
    g.append(s('path', { class: 'fork', d: `M${cx},${sy} L${cx + FORK_DX},${by} L${xEnd},${by}`, title: tip }));
    keys.forEach((key, j) => g.append(s('circle', { class: 'dot small' + (j === keys.length - 1 ? ' end' : ''), cx: cx + FORK_DX + j * FORK_DOT, cy: by, r: j === keys.length - 1 ? 4.5 : 3.5, title: tip })));
    if (!keys.length && br.link) g.append(s('text', { class: 'fork-link', x: cx + FORK_DX + 4, y: by + 4, text: '↩', title: tip }));
  });
}
