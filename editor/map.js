// Схема серии в окне (техзадание этапа 3, раздел 5.2): карточки сцен, карманы выборов, голосование.
// Раскладка – editor/shared/layout.js (та же в тестах); здесь только рисование SVG и нажатия.
import { layoutEpisode, L, chipRowH } from './shared/layout.js';
import { wrap, cut } from './shared/mapmodel.js';
import { s, tspans, arrowDefs } from './svg.js';
import { h, clear } from './dom.js';
import { T } from './texts.js';
import { chapterFull, chapterRef } from './shared/chapterwords.js';

let st = null; // история, чья схема рисуется

// Значки изменений одной строкой: зелёный – рост, красный – спад, серый – «= число», «своя реплика»
function badgeParts(row, budget) {
  const parts = [];
  let used = 0;
  const push = (text, cls) => {
    if (used + text.length > budget) { if (!parts.length || parts[parts.length - 1].text !== ' …') parts.push({ text: ' …', cls: 'b-more' }); return; }
    parts.push({ text: (parts.length ? ' · ' : '') + text, cls });
    used += text.length + 3;
  };
  for (const b of row.badges) push(b.text, 'b-' + b.tone);
  if (row.ownLines) push(T.ownLines(row.ownLines), 'b-own');
  return parts;
}

const voteTag = (row) => (row.vote ? (row.vote.canon ? T.canon : T.notCanon) : '');

// Куда ведёт строка кармана, если не туда, где сходятся кнопки: назад, в другую ветку, конец серии, нет сцены
function rowNote(r, p, direct) {
  if (r.link) return { text: r.back ? T.backTo(chapterFull(st, r.link)) : T.goesTo(chapterFull(st, r.link)), cls: 'b-link' };
  if (r.end) return { text: T.endHere, cls: 'b-own' };
  if (r.broken) return { text: T.noSuchScene(chapterRef(st, r.target)), cls: 'b-down' };
  if (r.noTarget) return { text: T.noTarget, cls: 'b-down' };
  if (direct && r.target === p.to) return { text: T.straightTo(chapterFull(st, r.target)), cls: 'b-own' };
  return null;
}

// Имя сцены и значки справа от него: ошибки (красный), предупреждения (жёлтый), «если»;
// пришёл итог проверки – рисуются заново на той же карточке (схема не перерисовывается, фокус не теряется)
function cardIcons(g, el, cnt) {
  const c = el.card, y = el.row ? 37 : 21;
  for (const x of g.querySelectorAll('.c-err, .c-err-n, .c-warn, .c-if')) x.remove();
  const name = s('text', { class: 'c-name', x: 12, y, text: cut(chapterFull(st, c.key), c.hasCond || cnt.E || cnt.W ? 17 : 22) });
  const old = g.querySelector('.c-name');
  if (old) old.replaceWith(name); else g.append(name);
  let ix = el.w - 10;
  if (cnt.E) { g.append(s('circle', { class: 'c-err', cx: ix - 8, cy: y - 5, r: 9 }), s('text', { class: 'c-err-n', x: ix - 8, y: y - 1, text: cnt.E, title: T.errors(cnt.E) })); ix -= 22; }
  if (cnt.W) { g.append(s('circle', { class: 'c-warn', cx: ix - 8, cy: y - 5, r: 9 }), s('text', { class: 'c-err-n', x: ix - 8, y: y - 1, text: cnt.W, title: T.warns(cnt.W) })); ix -= 22; }
  if (c.hasCond) g.append(s('text', { class: 'c-if', x: ix, y, text: T.ifIcon, title: T.hasCond }));
  return name;
}

function drawCard(el, sel, onScene, counts) {
  const c = el.card;
  // значки проверки (E5): красный – ошибки, жёлтый – предупреждения; до проверки – ошибки разбора
  const cnt = counts ? counts.get(el.key) || { E: 0, W: 0 } : { E: c.errors, W: 0 };
  const g = s('g', { class: `card k-${el.kind}${sel === el.key ? ' sel' : ''}`, 'data-key': el.key, transform: `translate(${el.x},${el.y})`, tabindex: '0', role: 'button',
    onClick: () => onScene(el.key) });
  g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onScene(el.key); } });
  const tip = [chapterFull(st, c.key), c.first, c.vars, c.deaths.map((d) => T.died(d.who)).join(', ')].filter(Boolean).join('\n');
  g.append(s('rect', { class: 'card-bg', width: el.w, height: el.h, rx: 10, title: tip }));
  let y = 21;
  if (el.row) {
    const tag = voteTag(el.row);
    g.append(s('text', { class: 'c-opt', x: 12, y: 17, text: (tag ? tag + ' · ' : '') + `${el.row.n}. ${el.row.full || el.row.label}` }));
    y = 37;
  }
  cardIcons(g, el, cnt);
  const msgLines = el.row ? 1 : 2;
  wrap(c.first || T.noMsg, 25, msgLines).forEach((t, i) => g.append(s('text', { class: c.first ? 'c-msg' : 'c-msg empty', x: 12, y: y + 19 + i * 16, text: t })));
  let yy = y + 19 + msgLines * 16 + 2;
  if (el.row) {
    const parts = badgeParts(el.row, 60);
    if (parts.length) { g.append(tspans({ class: 'c-badges', x: 12, y: yy }, parts)); yy += 16; }
  }
  // переменные сцены – всегда; высоту карточки под все строки считает layout.js cardHeight
  if (c.vars) { g.append(s('text', { class: 'c-vars', x: 12, y: yy, text: cut(c.vars, 40) })); yy += 16; }
  if (c.deaths.length) g.append(s('text', { class: 'c-dead', x: 12, y: el.h - 11, text: cut(c.deaths.map((d) => T.died(d.who)).join(', '), 28) }));
  return g;
}

function drawVote(el, model, sel, onScene) {
  const v = (model.votes && model.votes.get(el.key)) || model.vote;
  const g = s('g', { class: `card k-vote${sel === el.key ? ' sel' : ''}`, 'data-key': el.key, transform: `translate(${el.x},${el.y})`, tabindex: '0', role: 'button',
    onClick: () => onScene(el.key) });
  g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onScene(el.key); } });
  g.append(s('rect', { class: 'card-bg', width: el.w, height: el.h, rx: 10, title: v ? `${T.vote(v.id)}\n${v.question}\n` + v.options.map((o) => `${o.n}. ${o.full}`).join('\n') : chapterFull(st, el.card.key) }));
  g.append(s('text', { class: 'c-vote', x: 12, y: 21, text: v ? T.vote(v.id) : chapterFull(st, el.card.key) }));
  if (!v) return g;
  wrap(v.question, 25, 2).forEach((t, i) => g.append(s('text', { class: 'c-msg', x: 12, y: 41 + i * 16, text: t })));
  v.options.slice(0, 4).forEach((o, i) => g.append(s('text', { class: 'c-vopt', x: 12, y: 86 + i * 18, text: cut(`${o.n}. ${o.full}`, 25) })));
  return g;
}

function drawChip(el, onScene) {
  const g = s('g', { class: 'chip k-' + el.kind, 'data-scene': el.scene, 'data-line': el.kind === 'direct' && el.row ? el.row.line : null, transform: `translate(${el.x},${el.y})`, onClick: () => onScene(el.scene) });
  const tip = el.rows.map((r) => `${r.n}. ${r.full || r.label}${r.badges.length ? ' – ' + r.badges.map((b) => b.text).join(', ') : ''}${r.ownLines ? ' – ' + T.ownLines(r.ownLines) : ''}`).join('\n');
  g.append(s('rect', { class: 'chip-bg', width: el.w, height: el.h, rx: 8, title: tip }));
  let y = 20;
  for (const r of el.rows) {
    const tag = voteTag(r);
    g.append(s('text', { class: 'ch-label', x: 10, y, text: `${r.n}. ${r.full || r.label}` }));
    const parts = badgeParts(r, 60);
    // куда ведёт: «канон · сразу в «кухня»», «↩ назад в «начало»», «конец серии»
    const note = rowNote(r, el.pocket, el.kind === 'direct');
    if (note || tag) parts.unshift({ text: [tag, note && note.text].filter(Boolean).join(' · '), cls: note ? note.cls : 'b-own' });
    if (parts.length) g.append(tspans({ class: 'ch-badges', x: 10, y: y + 15 }, parts.map((p, j) => (j === 0 ? { text: p.text.replace(/^ · /, ''), cls: p.cls } : p))));
    y += el.kind === 'direct' ? L.CHIP_ROW : chipRowH(r);
  }
  return g;
}

// Подогнать строку под ширину по настоящей длине текста в окне (заглавные буквы шире – по числу знаков не угадать)
function fit(t, max) {
  if (max <= 0 || t.getComputedTextLength() <= max) return;
  const spans = t.querySelectorAll('tspan');
  if (spans.length > 1) {
    let list = [...spans];
    while (list.length > 1 && t.getComputedTextLength() > max) { list.pop().remove(); }
    if (t.getComputedTextLength() > max - 12 && list.length) list[list.length - 1].textContent = list[list.length - 1].textContent.replace(/…?$/, '');
    t.append(s('tspan', { class: 'b-more', text: ' …' }));
    if (t.getComputedTextLength() <= max) return;
  }
  const full = t.textContent;
  let lo = 0, hi = full.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    t.textContent = full.slice(0, mid).trimEnd() + '…';
    if (t.getComputedTextLength() <= max) lo = mid; else hi = mid - 1;
  }
  t.textContent = full.slice(0, lo).trimEnd() + '…';
}

// Нарисовать схему серии в host; → { select(key) }
// Колонок – сколько влезает; если схема всё же шире окна (карман-строка у края) – на колонку меньше
function pickCols(model, story, avail) {
  let cols = Math.max(3, Math.floor((avail - 2 * L.PAD - 20) / L.COL));
  let lay = layoutEpisode(model, story, cols);
  while (lay.width > avail && cols > 3) lay = layoutEpisode(model, story, --cols);
  return { cols, lay };
}

// Отпечаток раскладки: размеры и места карточек и карманов
const layoutSig = (lay) => [lay.width, lay.height, ...lay.cards.map((c) => `${c.key}:${c.x},${c.y}`), ...lay.chips.map((c) => `${c.x},${c.y}`)].join('|');

export function drawEpisode(host, model, story, { onScene, selected, counts } = {}) {
  st = story;
  clear(host);
  const { lay } = pickCols(model, story, host.clientWidth);
  const svg = s('svg', { class: 'map', width: lay.width, height: lay.height, viewBox: `0 0 ${lay.width} ${lay.height}`, role: 'img', 'aria-label': T.mapLabel });
  svg.append(arrowDefs());
  for (const lk of lay.links) svg.append(s('path', { class: 'lk lk-' + lk.kind, d: lk.d, 'marker-end': 'url(#arr)', title: lk.title || null }));
  for (const lb of lay.labels) svg.append(s('text', { class: 'map-label', x: lb.x, y: lb.y, text: lb.text }));
  for (const el of lay.chips) svg.append(drawChip(el, onScene));
  for (const el of lay.cards) svg.append(el.kind === 'vote' ? drawVote(el, model, selected, onScene) : drawCard(el, selected, onScene, counts));
  for (const m of lay.marks) {
    svg.append(s('g', { class: 'pocket-mark', transform: `translate(${m.x + 23},${m.y + 4})` },
      s('circle', { r: 10, title: T.pocket(m.n) }), s('text', { y: 4, text: m.n })));
  }
  host.append(svg);
  // текст – в пределах своей карточки или кармана; имя сцены – левее значков
  const fitText = (g, t) => {
    const w = +g.querySelector('rect').getAttribute('width');
    const icons = t.classList.contains('c-name') ? g.querySelectorAll('.c-if, .c-err, .c-warn').length * 23 : 0;
    fit(t, w - (+t.getAttribute('x')) - 8 - icons);
  };
  for (const g of svg.querySelectorAll('.card, .chip')) {
    for (const t of g.querySelectorAll('text')) {
      if (t.classList.contains('c-if') || t.classList.contains('c-err-n')) continue;
      fitText(g, t);
    }
  }
  const byKey = new Map(lay.cards.map((el) => [el.key, el]));
  return {
    layout: lay,
    // окно стало другой ширины: раскладка та же – перерисовывать незачем
    sameAt: (avail) => layoutSig(pickCols(model, story, avail).lay) === layoutSig(lay),
    // итог проверки (E5): значки на карточках – на месте, без перерисовки схемы
    counts(byScene) {
      for (const g of svg.querySelectorAll('.card')) {
        const el = byKey.get(g.dataset.key);
        if (!el || el.kind === 'vote') continue;
        fitText(g, cardIcons(g, el, (byScene && byScene.get(el.key)) || { E: 0, W: 0 }));
      }
    },
    select(key) { for (const g of svg.querySelectorAll('.card')) g.classList.toggle('sel', g.dataset.key === key); },
    // тестовый режим (E6): пройденные сцены и сцена, где сейчас ход (пульсирует); null – тест закрыт.
    // Ход перешёл в другую сцену (moved) – её карточка сдвигается на видное место
    run(r) {
      const seen = new Set(r ? r.visited : []);
      let cur = null;
      for (const g of svg.querySelectorAll('.card')) {
        g.classList.toggle('vis', seen.has(g.dataset.key));
        const on = !!r && g.dataset.key === r.current;
        g.classList.toggle('cur', on);
        if (on) cur = g;
      }
      if (!cur || !r.moved) return;
      cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      uncover(host, cur);
    },
    // «Показать» из панели проблем: карточка сцены и то, где подписана кнопка (карман или карточка её линии), – обведены
    mark(key, { chip, line, rowKey } = {}) {
      for (const g of svg.querySelectorAll('.hl')) g.classList.remove('hl');
      const cardOf = (k) => [...svg.querySelectorAll('.card')].find((g) => g.dataset.key === k);
      const card = cardOf(key);
      if (card) card.classList.add('hl');
      const ch = chip ? [...svg.querySelectorAll('.chip')].find((g) => g.dataset.scene === key && (!line || g.dataset.line === String(line))) : null;
      if (ch) ch.classList.add('hl');
      const rc = rowKey ? cardOf(rowKey) : null;
      if (rc) rc.classList.add('hl');
      const target = ch || rc || card;
      if (!target) return;
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
      uncover(host, target);
    },
  };
}

// Карточка под открытой панелью (сцены или теста) – сдвинуть схему влево, чтобы карточка была видна целиком. Место для сдвига
// даёт поле справа у .mapwrap (style.css, пока панель открыта); панель закрыли – схема сама встаёт на место
function uncover(host, target) {
  const panel = document.getElementById('panel') || document.getElementById('test');
  if (!panel) return;
  const over = target.getBoundingClientRect().right + 14 - panel.getBoundingClientRect().left;
  if (over > 0) host.scrollLeft += Math.ceil(over);
}

// Подпись под схемой: что значат значки
export function legend() {
  return h('p', { className: 'legend' },
    h('span', { className: 'lg lg-pocket', text: T.lgPocket }), h('span', { className: 'lg lg-up', text: T.lgUp }),
    h('span', { className: 'lg lg-down', text: T.lgDown }), h('span', { className: 'lg lg-dead', text: T.lgDead }),
    h('span', { className: 'lg lg-fall', text: T.lgFall }), h('span', { className: 'lg lg-back', text: T.lgBack }));
}
