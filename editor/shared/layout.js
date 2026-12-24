// Раскладка схемы серии (техзадание этапа 3, раздел 5.2): своя раскладка «линия + карманы», без сторонних библиотек.
// Колонки по 220 px, карточки 180 px; линия – строка y = 0; строки кармана – друг под другом, по центру линии.
// Отличие от 5.2: вместо масштаба схема переносится на новую строку по ширине окна (maxCols) – текст остаётся
// читаемым; при той же ширине раскладка всегда одна и та же. Карманы и развилки – на любой глубине: у строки
// кармана своя линия со своими карманами (блок в блоке). Чистый модуль: только числа и строки.

export const L = { COL: 220, CW: 180, CH: 112, VH: 150, ROW: 140, PAD: 28, CHIP_W: 190, CHIP_ROW: 36, CHIP_ROW1: 22, ROW_GAP: 64, GAP: 28, DH: 68 };

// строка кармана: кнопка + строка значков (или «канон», «назад в …», «конец серии»); иначе – одна строка
export const chipRowH = (r) => ((r.badges && r.badges.length) || r.ownLines || r.vote || r.link || r.end || r.broken || r.noTarget ? L.CHIP_ROW : L.CHIP_ROW1);
const chipH = (rows) => 12 + rows.reduce((a, r) => a + chipRowH(r), 0);

// Высота карточки по строкам: [кнопка, которая сюда ведёт], имя, реплика (1–2 строки), [значки кнопки], [переменные], [погиб]
// (те же отступы, что в editor/map.js drawCard)
export function cardHeight(c, row) {
  let y = row ? 37 : 21;
  y += 19 + (row ? 1 : 2) * 16 + 2;
  if (row && ((row.badges && row.badges.length) || row.ownLines)) y += 16;
  if (c && c.vars) y += 16;
  if (c && c.deaths && c.deaths.length) y += 16;
  return Math.max(L.CH, y - 16 + 13);
}

const shift = (els, dx, dy) => { for (const e of els) { e.x += dx; e.y += dy; } };

// model – из buildEpisodeMap; maxCols – сколько колонок помещается в окно (не меньше 3)
// → { width, height, cards: [...], chips: [...], links: [...], marks: [...], labels: [...], rows }
export function layoutEpisode(model, story, maxCols = 6) {
  maxCols = Math.max(3, Math.floor(maxCols));
  const cards = [], chips = [], links = [], marks = [], labels = [];
  const at = new Map();   // key → карточка
  const wants = [];       // стрелки по устройству схемы: { a, b (элемент или ключ), kind, pair }
  const markOf = [];      // { el, pocket }

  // Карточка сцены и всё, что к ней относится: карман-строка под ней или строки кармана справа (в своих координатах)
  function stepBlock(step, depth, row) {
    const c = model.cards.get(step.key);
    const vote = step.kind === 'vote';
    const h = vote ? L.VH : cardHeight(c, row);
    const card = { kind: vote ? 'vote' : depth ? 'chain' : 'spine', key: step.key, x: 0, y: -h / 2, w: L.CW, h, card: c, row: row || null, pocket: null };
    const els = [card];
    let top = card.y, bottom = card.y + h, cols = 1;
    const p = step.pocket;
    if (p) markOf.push({ el: card, pocket: p });
    if (p && p.kind === 'inline') {
      // карман-строка под карточкой; правый край – ровно у следующей колонки (там может стоять карточка)
      const ch = { kind: 'inline', pocket: p, x: L.COL - L.CHIP_W, y: h / 2 + 12, w: L.CHIP_W, h: chipH(p.rows), rows: p.rows, scene: step.key };
      els.push(ch);
      bottom = ch.y + ch.h;
    } else if (p) {
      // строки кармана: своя линия или карточка-кнопка («сразу в …», «назад в …»)
      const blocks = p.rows.map((r) => {
        if (r.sub && r.sub.steps.length) {
          const b = lineBlock(r.sub, depth + 1, r);
          wants.push({ a: card, b: b.first, kind: 'pocket', pair: p.from + '>' + r.target });
          return b;
        }
        const chip = { kind: 'direct', pocket: p, row: r, rows: [r], x: 0, y: -L.DH / 2, w: L.CW, h: L.DH, scene: step.key };
        wants.push({ a: card, b: chip, kind: 'pocket' });
        if (r.link) wants.push({ a: chip, b: r.link, kind: 'link', pair: p.from + '>' + r.link });
        else if (r.target && r.target === p.to) wants.push({ a: chip, b: p.to, kind: 'pocket', pair: p.from + '>' + p.to });
        return { els: [chip], top: chip.y, bottom: chip.y + chip.h, cols: 1, first: chip };
      });
      const centers = [];
      blocks.forEach((b, i) => centers.push(i ? centers[i - 1] + blocks[i - 1].bottom + L.GAP - b.top : 0));
      const mid = (centers[0] + centers[centers.length - 1]) / 2;
      blocks.forEach((b, i) => {
        const dy = centers[i] - mid;
        shift(b.els, L.COL, dy);
        els.push(...b.els);
        top = Math.min(top, b.top + dy);
        bottom = Math.max(bottom, b.bottom + dy);
        cols = Math.max(cols, 1 + b.cols);
      });
    }
    return { els, top, bottom, cols, card };
  }

  // Линия внутри кармана: шаги слева направо, без переноса (в своих координатах)
  function lineBlock(line, depth, row) {
    const els = [];
    let top = 0, bottom = 0, cols = 0;
    const groups = line.steps.map((s, i) => stepBlock(s, depth, i === 0 ? row : null));
    groups.forEach((g, i) => {
      shift(g.els, cols * L.COL, 0);
      els.push(...g.els);
      top = Math.min(top, g.top);
      bottom = Math.max(bottom, g.bottom);
      cols += g.cols;
      steer(line, i, g, groups[i + 1], depth);
    });
    return { els, top, bottom, cols, first: groups[0].card };
  }

  // Стрелка от шага i к следующему (или к концу линии: туда, где сходится карман выше, или ссылкой)
  function steer(line, i, g, next, depth) {
    const s = line.steps[i];
    const p = s.pocket;
    if (p && p.kind !== 'inline') return; // строки кармана ведут сами
    const kind = s.via === 'fall' ? 'fall' : depth ? 'pocket' : 'main';
    if (next) { wants.push({ a: g.card, b: next.card, kind, pair: s.key + '>' + next.card.key, title: s.via === 'fall' ? 'дальше по тексту' : '' }); return; }
    const end = line.end;
    if (end.kind === 'merge') wants.push({ a: g.card, b: end.to, kind, pair: s.key + '>' + end.to });
    else if (end.kind === 'link') wants.push({ a: g.card, b: end.to, kind: 'link', pair: s.key + '>' + end.to });
  }

  // 1. группы по шагам линии
  const groups = model.steps.map((s) => stepBlock(s, 0, null));
  // 2. перенос по строкам
  const rows = [];
  let row = null;
  groups.forEach((g, i) => {
    if (!row || (row.cols + g.cols > maxCols && row.groups.length)) { row = { groups: [], cols: 0 }; rows.push(row); }
    g.col = row.cols;
    row.cols += g.cols;
    row.groups.push(g);
    steer({ steps: model.steps, end: model.end || { kind: 'none' } }, i, g, groups[i + 1], 0);
  });

  // 3. строки линии одна под другой
  let y0 = L.PAD;
  const rowBox = [];
  for (const r of rows) {
    const top = Math.min(...r.groups.map((g) => g.top)), bottom = Math.max(...r.groups.map((g) => g.bottom));
    const dy = y0 - top;
    for (const g of r.groups) shift(g.els, L.PAD + g.col * L.COL, dy);
    for (const g of r.groups) {
      for (const e of g.els) {
        if (e.kind === 'spine' || e.kind === 'vote' || e.kind === 'chain') { cards.push(e); at.set(e.key, e); } else chips.push(e);
      }
    }
    rowBox.push({ top: y0, bottom: y0 + bottom - top, line: dy });
    y0 += bottom - top + L.ROW_GAP;
  }

  // 4. стрелки
  let maxX = 0, maxY = 0;
  const rowOf = (el) => rowBox.findIndex((b) => el.y >= b.top - 1 && el.y <= b.bottom + 1);
  const inlineOf = (key) => chips.find((c) => c.kind === 'inline' && c.scene === key);
  // справа от карточки; вниз на перенос строки – правее её кармана, чтобы линия не шла по нему
  const right = (el) => {
    const chip = el.key ? inlineOf(el.key) : null;
    return { x: el.x + el.w, y: el.y + el.h / 2, row: rowOf(el), down: chip ? chip.x + chip.w + 12 : el.x + el.w + 14 };
  };
  const left = (el) => ({ x: el.x, y: el.y + el.h / 2, row: rowOf(el) });
  const path = (a, b) => {
    if (a.row === b.row) {
      const mx = (a.x + b.x) / 2;
      return a.y === b.y ? `M${a.x},${a.y} L${b.x - 6},${b.y}` : `M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x - 6},${b.y}`;
    }
    // перенос строки: вправо, вниз под строку, влево к началу, вниз к цели
    const yb = rowBox[a.row].bottom + L.ROW_GAP / 2;
    const xl = L.PAD - 16;
    maxX = Math.max(maxX, a.down + 2);
    return `M${a.x},${a.y} L${a.down},${a.y} L${a.down},${yb} L${xl},${yb} L${xl},${b.y} L${b.x - 6},${b.y}`;
  };
  // пунктир под карточками: назад или в сцену в другом месте схемы
  const under = (a, b, title) => {
    const pa = { x: a.x + a.w / 2, y: a.y + a.h }, pb = { x: b.x + b.w / 2, y: b.y + b.h };
    const yb = Math.max(pa.y, pb.y) + 26;
    maxY = Math.max(maxY, yb);
    links.push({ d: `M${pa.x},${pa.y} C${pa.x},${yb} ${pb.x},${yb} ${pb.x},${pb.y + 6}`, kind: 'back', title });
  };
  const drawn = new Set();
  for (const w of wants) {
    const a = w.a, b = typeof w.b === 'string' ? at.get(w.b) : w.b;
    if (!a || !b || a === b) continue;
    if (w.pair) drawn.add(w.pair);
    const ra = right(a), lb = left(b);
    if (w.kind === 'link') {
      // вперёд в той же строке – сплошной дугой; назад – пунктиром под карточками
      if (ra.row === lb.row && b.x >= a.x + a.w - 1) links.push({ d: path(ra, lb), kind: 'cross', title: '' });
      else under(a, b, `${(a.key || a.scene)} → ${b.key}`);
      continue;
    }
    links.push({ d: path(ra, lb), kind: w.kind, title: w.title || '' });
  }
  // остальные стрелки (обратные из кармана-строки, к сценам вне линии) – пунктиром под строкой
  for (const e of model.edges) {
    const pair = e.from + '>' + e.to;
    if (drawn.has(pair)) continue;
    const a = inlineOf(e.from) || at.get(e.from), b = at.get(e.to);
    if (!a || !b || a === b || at.get(e.from) === b) continue;
    under(a, b, `${e.from} → ${e.to}`);
    drawn.add(pair);
  }
  for (const m of markOf) marks.push({ x: m.el.x + m.el.w + 2, y: m.el.y + m.el.h / 2 - 22, pocket: model.pockets.indexOf(m.pocket), n: m.pocket.rows.length });

  // 5. сцены вне линии – строкой «Отдельно»
  if (model.loose.length) {
    y0 = Math.max(y0, maxY + 24);
    labels.push({ x: L.PAD, y: y0 + 4, text: 'Отдельно – до этих глав линия не доходит' });
    let col = 0, yy = y0 + 20;
    for (const key of model.loose) {
      if (col >= maxCols) { col = 0; yy += L.CH + 24; }
      const el = { kind: 'loose', key, x: L.PAD + col * L.COL, y: yy, w: L.CW, h: L.CH, card: model.cards.get(key) };
      cards.push(el);
      at.set(key, el);
      col++;
    }
    y0 = yy + L.CH + L.ROW_GAP;
  }
  const all = cards.concat(chips);
  const width = Math.max(maxX, ...all.map((e) => e.x + e.w), ...marks.map((m) => m.x + 35), 0) + L.PAD;
  const height = Math.max(y0 - L.ROW_GAP + L.PAD, maxY + L.PAD, ...all.map((e) => e.y + e.h + L.PAD));
  return { width, height, cards, chips, links, marks, labels, rows: rowBox.length };
}
