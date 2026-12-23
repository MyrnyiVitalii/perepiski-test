// Схема серии (техзадание этапа 3, разделы 4.7, 5.2, 5.3 и 12.1): линия сцен, карманы выборов, голосование.
// На входе – разобранная история (story из parseStory2 движка) и строки файла; на выходе – данные для раскладки.
// Чистый модуль: без страницы и без node:*. Неизвестные команды движка (новые версии формата) пропускаются.

import { sayCond } from './condwords.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
export const cut = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

// Перенос текста по словам: не больше lines строк по n знаков, лишнее – «…»
export function wrap(s, n, lines) {
  const words = String(s == null ? '' : s).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const out = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i].length > n ? words[i].slice(0, n - 1) + '…' : words[i];
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= n) cur += ' ' + w;
    else {
      out.push(cur);
      cur = w;
      if (out.length === lines) { out[lines - 1] = cut(out[lines - 1] + ' ' + words.slice(i).join(' '), n); return out; }
    }
  }
  if (cur) out.push(cur);
  if (out.length > lines) { out.length = lines; out[lines - 1] = cut(out[lines - 1] + ' …', n); }
  return out;
}

// Значок изменения: «Аня: доверие ↑1» (рост – зелёный, спад – красный, как в приложении), «✝ Олег»
export function badge(e) {
  if (!e || typeof e !== 'object') return null;
  const who = e.who ? e.who + ': ' : '';
  if (e.op === 'kill' || e.t === 'kill') return { text: '✝ ' + (e.who || ''), tone: 'dead', who: e.who || '' };
  if (e.op === 'add' && typeof e.value === 'number') {
    return { text: `${who}${e.var} ${e.value >= 0 ? '↑' : '↓'}${Math.abs(e.value)}`, tone: e.value >= 0 ? 'up' : 'down', who: e.who || '', v: e.var };
  }
  if (e.op === 'set') return { text: `${who}${e.var} = ${e.value}`, tone: 'set', who: e.who || '', v: e.var };
  return null;
}

// Флаги, которые читает условие (на любой глубине: «не …», «… и …»)
export function flagsRead(cond, out = new Set()) {
  if (!cond || typeof cond !== 'object') return out;
  if (cond.type === 'flag' && typeof cond.name === 'string') out.add(cond.name);
  for (const k of Object.keys(cond)) if (cond[k] && typeof cond[k] === 'object') flagsRead(cond[k], out);
  return out;
}

const inner = (n) => { let x = n; while (x && x.t === 'cond') x = x.node; return x; };

// Строк «если …» на сцену и на всю историю. Больше не бывает: чужой файл с таким не открываем (author/copyfile.js), а история,
// которая уже лежит здесь, открывается, но дерево показывает из них не все (treecards.js)
export const MAX_IF = 300, MAX_IF_ALL = 3000;
export const isIf = (n) => n.t === 'cond' || (n.t === 'jump' && !!n.cond);
const heavy = new WeakMap();
export function tooManyIfs(story) {
  if (!heavy.has(story)) {
    let all = 0, one = 0;
    for (const k of Object.keys(story.scenes)) { let n = 0; for (const x of story.scenes[k].items) if (isIf(x)) n++; all += n; one = Math.max(one, n); }
    heavy.set(story, one > MAX_IF || all > MAX_IF_ALL);
  }
  return heavy.get(story);
}

// Куда ведёт сцена: { kind: 'choice'|'vote'|'jump'|'fall'|'end'|'none', targets, cond: [{ target, line, cond }], choice }
export function exitsOf(story, key) {
  const sc = story.scenes[key];
  const cond = [];
  for (const n of sc ? sc.items : []) {
    if (n.t === 'jump' && n.cond) { cond.push({ target: n.target, line: n.line, cond: n.cond }); continue; }
    if (n.t === 'cond' && inner(n) && inner(n).t === 'jump') { cond.push({ target: inner(n).target, line: n.line, cond: n.cond }); continue; }
    if (n.t === 'jump') return { kind: 'jump', targets: [n.target], cond, line: n.line };
    if (n.t === 'choice') return { kind: n.vote ? 'vote' : 'choice', targets: n.options.map((o) => o.target), cond, choice: n };
    if (n.t === 'end') return { kind: 'end', targets: [], cond };
  }
  const i = story.sceneOrder.indexOf(key);
  const next = story.sceneOrder[i + 1];
  return next ? { kind: 'fall', targets: [next], cond } : { kind: 'none', targets: [], cond };
}

// То же для обходов: у сцены бывают тысячи стрелок «если …» в одни и те же сцены, для «куда дойдёшь» хватает одной.
// first – цели «если …» по первой встрече, last – по последней (обход со стопкой берёт с конца). Разобранная история
// не меняется, второй раз не считаем
const outs = new WeakMap();
export function outsOf(story, key) {
  let m = outs.get(story);
  if (!m) outs.set(story, m = new Map());
  let e = m.get(key);
  if (!e) {
    const ex = exitsOf(story, key), to = ex.cond.map((c) => c.target);
    m.set(key, e = { kind: ex.kind, choice: ex.choice, targets: ex.targets, first: [...new Set(to)], last: [...new Set(to.reverse())].reverse() });
  }
  return e;
}

// Голосование у карточки сцены key (панель сцены): то, что ведёт в эту сцену одной стрелкой (карточка «Голосование»),
// иначе – голосование на несколько сцен в самой key. Не зависит от того, под какой сценой его записал обход
export function voteOf(model, key) {
  if (!model || !model.votes) return null;
  const all = [...model.votes.values(), ...(model.voteAfter ? model.voteAfter.values() : [])];
  return all.find((v) => v.target === key) || all.find((v) => !v.target && v.scene === key) || null;
}

// Повтор голосования прошлой серии: кнопки с «голосование: v1 канон» / «голосование: v1» (или choice.replay движка C14)
export const isReplay = (ch) => !!ch && (!!ch.replay || (Array.isArray(ch.options) && ch.options.some((o) => o && o.vote)));

// Карточка сцены
function card(story, key, errorsByScene) {
  const sc = story.scenes[key];
  const items = sc ? sc.items : [];
  let first = '';
  const deaths = [], vars = new Map();
  let hasCond = false, ending = null;
  for (const n of items) {
    if (n.t === 'cond' || (n.t === 'jump' && n.cond)) hasCond = true;
    if (!first && n.t === 'msg') first = (n.who ? n.who + ': ' : '') + (n.text || (n.file ? 'фото: ' + n.file : ''));
    if (n.t === 'kill') deaths.push({ who: n.who, line: n.line, cond: false });
    if (n.t === 'cond' && inner(n) && inner(n).t === 'kill') deaths.push({ who: inner(n).who, line: n.line, cond: true });
    if (n.t === 'var' && typeof n.var === 'string') {
      // по переменной, внутри – по герою: «страх: Аня ↓1 ↑1, Олег ↑1» (обе стрелки, без суммы)
      const mark = n.op === 'add' && typeof n.value === 'number' ? (n.value >= 0 ? '↑' : '↓') + Math.abs(n.value) : n.op === 'set' ? '= ' + n.value : null;
      if (mark) {
        if (!vars.has(n.var)) vars.set(n.var, new Map());
        const byWho = vars.get(n.var), who = n.who || '';
        if (!byWho.has(who)) byWho.set(who, []);
        byWho.get(who).push(mark);
      }
    }
    if (n.t === 'ending' || (n.t === 'end' && n.kind)) ending = n.kind || n.type || null;
  }
  const varText = [...vars].map(([v, byWho]) => `${v}: ${[...byWho].map(([who, list]) => (who ? who + ' ' : '') + list.join(' ')).join(', ')}`).join(' · ');
  return {
    key, name: sc ? sc.name : key, line: sc ? sc.line : 0, first: cut(first, 40), deaths, vars: varText, hasCond,
    errors: errorsByScene ? errorsByScene.get(key) || 0 : 0, ending, role: 'loose',
  };
}

// Все выходы сцены: сначала «если …», потом обычные
const allExits = (ex) => ex.cond.map((c) => c.target).concat(ex.targets);

// Сцены, достижимые из start (обход в ширину), не заходя в уже поставленные на схему и не дальше stop
function reach(story, start, isPlaced, stop, limit = 80) {
  const out = [], seen = new Set(), q = [start];
  while (q.length && out.length < limit) {
    const k = q.shift();
    if (seen.has(k) || !own(story.scenes, k) || isPlaced(k)) continue;
    seen.add(k);
    out.push(k);
    if (k !== stop) { const ex = outsOf(story, k); q.push(...ex.first, ...ex.targets); }
  }
  return out;
}

// Все ли пути из start доходят до c. Конец серии, битая стрелка или выход за stop – «нет»;
// петля назад (в уже поставленную сцену) путь не уводит. Голосование – проходим к его сцене.
function allReach(story, start, c, isPlaced, stop) {
  const seen = new Set(), st = [start];
  while (st.length) {
    const k = st.pop();
    if (k === c || seen.has(k)) continue;
    seen.add(k);
    if (!own(story.scenes, k)) return false;
    if (isPlaced(k)) continue;
    if (k === stop || seen.size > 400) return false;
    const ex = outsOf(story, k);
    if (ex.kind === 'end' || ex.kind === 'none') return false;
    st.push(...ex.last, ...ex.targets);
  }
  return true;
}

// Сцена, где сходятся все ветки (ближайшая, через которую проходят все пути), или null
function meet(story, targets, isPlaced, stop) {
  const sets = targets.map((t) => reach(story, t, isPlaced, stop));
  for (const c of sets[0]) {
    if (sets.every((x) => x.includes(c)) && targets.every((t) => allReach(story, t, c, isPlaced, stop))) return c;
  }
  // одна длинная ветка и короткие тупики (ранняя концовка) – линия идёт дальше по длинной
  const size = sets.map((x) => x.length);
  const big = size.indexOf(Math.max(...size));
  if (size[big] >= 5 && size.every((n, i) => i === big || (n <= 3 && n * 2 < size[big]))) return targets[big];
  return null;
}

// Строки «запомнить: флаг» под кнопкой (номер строки файла) – для связей между сериями
function rememberLine(lines, opt, flag) {
  if (!lines || !Number.isInteger(opt.line)) return opt.line || 0;
  for (let j = opt.line; j < lines.length && j < opt.line + 8; j++) {
    const t = String(lines[j]).trim();
    if (t.startsWith('?') || t.startsWith('==')) break;
    if (/^запомнить\s*:/i.test(t) && t.split(/[\s,:]+/).includes(flag)) return j + 1;
  }
  return opt.line;
}

function optionRow(story, opt, idx, ownScene) {
  const badges = [];
  for (const e of opt.effects || []) { const b = badge(e); if (b) badges.push(b); }
  // свои строки кармана: «если <флаг>:» в сцене, куда ведут кнопки, по флагам этой кнопки
  let ownLines = 0;
  const flags = new Set(opt.flags || []);
  if (flags.size && ownScene && own(story.scenes, ownScene)) {
    for (const n of story.scenes[ownScene].items) {
      if (n.t !== 'cond') continue;
      for (const f of flagsRead(n.cond)) if (flags.has(f)) { ownLines++; break; }
    }
  }
  const vote = opt.vote && typeof opt.vote === 'object' ? { id: opt.vote.id, canon: !!opt.vote.canon } : null;
  return { n: idx + 1, label: cut(opt.label || opt.text, 28), full: opt.label || opt.text || '', text: opt.text || '', target: opt.target, line: opt.line, badges, flags: [...flags], ownLines, vote };
}

// Все сцены линии и её карманов (вглубь)
export function lineKeys(line) {
  const out = [];
  for (const s of line ? line.steps : []) {
    out.push(s.key);
    if (s.pocket) for (const r of s.pocket.rows) out.push(...lineKeys(r.sub));
  }
  return out;
}

// Сцена без кнопок, где строк «если … -> сцена» очень много: карточек – не больше ROWS, дальше – по одной на каждую новую
// сцену, а на всю историю – не больше ALL_ROWS (потом по три на сцену). Сколько строк без карточки – пишет последняя (more)
const ROWS = 40, ALL_ROWS = 1500;
function rowPicker() {
  let all = 0;
  return (cond) => {
    if (cond.length <= ROWS && all + cond.length <= ALL_ROWS) { all += cond.length; return { cond: cond.map((c, i) => [c, i]), more: 0, over: false }; }
    const out = [], to = new Set();
    let over = false;
    cond.forEach((c, i) => {
      const ok = all < ALL_ROWS || out.length < 3;
      if (out.length < ROWS ? ok : ok && !to.has(c.target)) { all++; out.push([c, i]); to.add(c.target); } else if (!to.has(c.target)) over = true;
    });
    return { cond: out, more: cond.length - out.length, over };
  };
}

// Главное: схема серии
// → { title, episode, cards: Map(key → карточка), steps: [...], pockets: [...], vote, votes, replay, loose: [keys], edges, before }
// Линия (steps) – шаги { key, kind: 'scene'|'vote', pocket }; карман – { kind: 'inline'|'scene'|'fork', from, to, rows };
// у строки кармана своя линия (sub) – развилки и карманы на любой глубине. Каждая сцена ставится один раз,
// повторные стрелки – ссылки (link: назад или в соседнюю ветку).
export function buildEpisodeMap(story, { lines = null, errors = [] } = {}) {
  const order = story.sceneOrder || [];
  const errorsByScene = new Map();
  const sceneOfLine = (ln) => { let k = null; for (const key of order) { const s = story.scenes[key]; if (s && s.line <= ln) k = key; } return k; };
  for (const e of errors) if (e && e.line > 0) { const k = sceneOfLine(e.line); if (k) errorsByScene.set(k, (errorsByScene.get(k) || 0) + 1); }
  const cards = new Map(order.filter((k) => own(story.scenes, k)).map((k) => [k, card(story, k, errorsByScene)]));
  const pick = rowPicker();
  const pockets = [];    // все карманы, и вложенные: { kind, from, to, rows: [{ ...optionRow, chain, sub, link, back }], replay, depth, keys }
  const edges = [];      // все стрелки: { from, to, kind }
  const placed = new Set();
  const votes = new Map(); // сцена после голосования → голосование
  let replay = null;
  const isPlaced = (k) => placed.has(k);
  const place = (key, role) => { placed.add(key); const c = cards.get(key); if (c) c.role = role; };

  // Линия от start до stop (сцена, где сходится карман выше) – шаги по порядку и чем линия кончилась
  function walk(start, stop, depth) {
    const line = { steps: [], end: { kind: 'none', to: null } };
    let cur = start;
    for (;;) {
      if (!cur || !own(story.scenes, cur)) { line.end = { kind: cur ? 'broken' : 'none', to: cur || null }; break; }
      if (cur === stop) { line.end = { kind: 'merge', to: cur }; break; }
      if (placed.has(cur)) { line.end = { kind: 'link', to: cur }; break; }
      place(cur, depth ? 'chain' : 'spine');
      const step = { key: cur, kind: 'scene', pocket: null };
      line.steps.push(step);
      const ex = exitsOf(story, cur);
      if (ex.kind === 'vote') {
        const ch = ex.choice;
        const targets = [...new Set(ex.targets)];
        const v = {
          scene: cur, id: (ch.vote && ch.vote.id) || '', question: (ch.vote && ch.vote.question) || '', line: ch.line,
          options: ch.options.map((o, i) => ({ n: i + 1, label: cut(o.label, 30), full: o.label, desc: o.desc || '', line: o.line })),
          target: targets.length === 1 ? targets[0] : null,
        };
        if (v.target && own(story.scenes, v.target) && !placed.has(v.target)) {
          place(v.target, 'vote');
          line.steps.push({ key: v.target, kind: 'vote', pocket: null });
          votes.set(v.target, v);
        } else votes.set(cur, v);
        line.end = { kind: 'vote', to: v.target };
        break;
      }
      if (ex.kind === 'end' && !ex.cond.length) { line.end = { kind: 'end', to: null }; break; }
      if (ex.kind === 'none' && !ex.cond.length) { line.end = { kind: 'none', to: null }; break; }
      const ch = ex.kind === 'choice' ? ex.choice : null;
      const few = !ch && ex.cond.length ? pick(ex.cond) : null;
      const branch = ch ? ch.options.map((o) => o.target) : few ? few.cond.map(([c]) => c.target).concat(ex.targets) : null;
      if (!branch) { step.via = ex.kind; cur = ex.targets[0]; continue; }
      const before = new Set(placed);
      const live = [...new Set(branch.filter((t) => t && own(story.scenes, t) && !placed.has(t)))];
      let kind = 'inline', R = live[0] || null;
      if (live.length > 1) { R = meet(story, live, isPlaced, stop); kind = R ? 'scene' : 'fork'; }
      // строки кармана: кнопки выбора или «если …» / «иначе» (иначе – конец серии, если сцена кончается)
      const rows = ch ? ch.options.map((o, i) => optionRow(story, o, i, R))
        : branch.map((t, i) => {
          const [c, at] = i < few.cond.length ? few.cond[i] : [null, ex.cond.length + i - few.cond.length];
          const label = c ? 'если ' + (sayCond(c.cond, story) || 'условие') : 'иначе';
          return { n: at + 1, label: cut(label, 28), full: label, text: '', target: t, line: c ? c.line : ex.line, badges: [], flags: [], ownLines: 0, vote: null };
        });
      if (!ch && (ex.kind === 'end' || ex.kind === 'none')) rows.push({ n: ex.cond.length + 1, label: 'иначе', full: 'иначе', text: '', target: null, line: 0, badges: [], flags: [], ownLines: 0, vote: null, end: true });
      if (few && few.more) rows[few.cond.length - 1].more = few.more;
      const p = { kind, from: cur, to: R, rows, replay: isReplay(ch), depth: 0, keys: [] };
      if (few && few.over) p.over = true; // не у каждой сцены, куда ведут «если …», есть карточка
      pockets.push(p);
      step.pocket = p;
      if (p.replay && !replay) replay = { scene: cur, pocket: p };
      for (const r of rows) {
        r.chain = [];
        r.sub = null;
        r.link = null;
        r.back = false;
        const t = r.target;
        r.broken = !!t && !own(story.scenes, t);                         // нет такой сцены
        r.noTarget = !t && !r.end;                                       // кнопка без стрелки
        if (!t || r.broken) continue;
        if (kind !== 'inline' && t !== R && !placed.has(t)) {
          r.sub = walk(t, kind === 'scene' ? R : stop, depth + 1);
          r.chain = r.sub.steps.map((s) => s.key);
        } else if (placed.has(t) && t !== R) {
          r.link = t;                                                      // назад или в соседнюю ветку
          r.back = before.has(t);
        }
      }
      p.depth = Math.max(0, ...rows.map((r) => r.chain.length));
      p.keys = rows.flatMap((r) => lineKeys(r.sub));
      if (kind === 'fork') { line.end = { kind: 'fork', to: null }; break; }
      if (!R) { line.end = { kind: 'end', to: null }; break; }
      cur = R;
    }
    return line;
  }

  const main = walk(order[0], null, 0);
  const steps = main.steps;
  // все стрелки поставленных сцен
  for (const k of placed) {
    const ex = exitsOf(story, k);
    for (const t of ex.targets) edges.push({ from: k, to: t, kind: ex.kind === 'choice' ? 'option' : ex.kind });
    for (const c of ex.cond) edges.push({ from: k, to: c.target, kind: 'cond' });
  }
  const loose = order.filter((k) => own(story.scenes, k) && !placed.has(k));
  for (const k of loose) cards.get(k).role = 'loose';
  // гибель «на всех путях»: через сцену проходит любое прохождение серии
  for (const c of cards.values()) c.onAll = !!c.deaths.length && c.role !== 'loose' && allReach(story, order[0], c.key, () => false, null);
  // флаги кнопок с номерами строк «запомнить:» – для связей между сериями
  const sets = [];
  for (const k of order) {
    for (const n of (story.scenes[k] || { items: [] }).items) {
      if (n.t !== 'choice') continue;
      for (const o of n.options) for (const f of o.flags || []) sets.push({ flag: f, scene: k, line: rememberLine(lines, o, f), option: o.label || '' });
    }
  }
  const reads = [];
  for (const k of order) {
    for (const n of (story.scenes[k] || { items: [] }).items) {
      if (n.t === 'cond' || (n.t === 'jump' && n.cond)) for (const f of flagsRead(n.cond)) reads.push({ flag: f, scene: k, line: n.line });
    }
  }
  const vote = votes.size ? votes.values().next().value : null;
  // «Отдельно» для дерева (layout-tree.js): линии из сцен, до которых история не доходит, – со своими кнопками; сначала те,
  // куда не ведёт ни одна из таких же сцен. Всё, что выше, уже посчитано: старая схема и проверка этого не замечают
  const nPockets = pockets.length, wasReplay = replay;
  // сцена после голосования со своими кнопками: её ветки дерево рисует под голосованием, а не «Отдельно»
  const afterVote = new Map(), voteAfter = new Map(), voteSeen = new Set();
  const addAfter = () => {
    for (let more = true; more;) {
      more = false;
      for (const [k, v] of [...votes]) {
        if (v.target !== k || voteSeen.has(k)) continue;
        voteSeen.add(k);
        const ex = exitsOf(story, k);
        if ((ex.kind === 'end' || ex.kind === 'none') && !ex.cond.length) continue;
        // у самой сцены тоже голосование на несколько сцен: walk запишет его на k – держим отдельно
        placed.delete(k);
        afterVote.set(k, walk(k, null, 1));
        place(k, 'vote');
        if (votes.get(k) !== v) { voteAfter.set(k, votes.get(k)); votes.set(k, v); }
        more = true;
      }
    }
  };
  addAfter();
  const led = new Set(loose.flatMap((k) => { const ex = exitsOf(story, k); return allExits(ex).filter((t) => t !== k); }));
  const looseLines = [];
  for (const k of loose.filter((x) => !led.has(x)).concat(loose)) if (!placed.has(k)) { looseLines.push(walk(k, null, 1)); addAfter(); }
  const loosePockets = pockets.splice(nPockets);
  replay = wasReplay;
  for (const k of loose) cards.get(k).role = 'loose';
  return {
    title: story.title || '', episode: story.episode || 0, series: story.series || '',
    cards, steps, end: main.end, pockets, vote, votes, replay, loose, looseLines, loosePockets, afterVote, voteAfter, edges, sets, reads,
    before: Array.isArray(story.before) ? story.before : [],
  };
}
