// Герои серии (R6, R14): имя, цвет, фото, новый герой, убрать героя – одной правкой { op: 'people' } и одним «Шаг назад».
// Новое имя меняется во всех местах, где файл называет героя: строка в «Персонажи:», «Я:», кто пишет сообщение (и в
// «если …: Имя: …»), условия «если», «меняет:», «нужно:», команды [погиб Имя], [удалили из группы Имя], [телефон Имя], [система Имя …], [страх Имя +1],
// «у героев …» в «Переменные:», «До серии:». Слова внутри сообщений не трогаются. Убрать можно только героя, которого
// нигде нет; иначе – где он есть. Проверка после правки (peopleGuard): разбор нового текста = прежний с новым именем.
// Незнакомец (stranger: true | false) – пометка «не знакомы» в строке героя (план 16): главный герой не пишет ему первым, в общем
// чате его нет. Список «у героев …» у доверия и страха, где названы все, остаётся «все» (scales.js, autoLines).
// Чистый модуль: без страницы и без node:*.
import { nameProblem, COLOR_NAMES, personLine } from './newstory.js';
import { innerNode } from './kinds.js';
import { chatFlow, chatAt } from './chatflow.js';
import { autoLines, withNames, believers } from './scales.js';
import { chapterNamed } from './chapterwords.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lower = (s) => String(s).toLowerCase();
const MAX_FILE = 200;
const SCENE_RE = /^==(.*)==$/;

// Имя целым словом: до него – начало, пробел, запятая, скобка; после – конец, пробел, запятая, скобка, двоеточие
function words(s, who, to) {
  const re = new RegExp('(^|[\\s,(\\[])' + esc(who) + '(?=$|[\\s,)\\]:])', 'gu');
  return s.replace(re, (m, a) => a + to);
}
// [удалили из группы Имя], [вернули в группу Имя]
const GROUP_RE = /^(\[(?:удалили\s+из\s+(?:группы|чата)|вернули\s+в\s+(?:группу|чат))\s+)(.*)$/isu;
// Команда в скобках: имя героя – второе слово у [погиб …], [телефон …], [система …], [реакция …], [закрепить …],
// [изменить Имя: …], [чат Имя · …] и чисел серии ([страх Имя +1])
function command(body, who, to, vars) {
  const g = GROUP_RE.exec(body);
  if (g) return g[2].startsWith(who) && /^\s*\]/.test(g[2].slice(who.length)) ? g[1] + to + g[2].slice(who.length) : body;
  const m = /^\[(\S+)(\s+)(\S+)(.*)$/su.exec(body);
  if (!m) return body;
  const cmd = lower(m[1]);
  if (!['погиб', 'погибла', 'погибли', 'телефон', 'система', 'реакция', 'закрепить', 'изменить', 'чат'].includes(cmd) && !vars.has(cmd)) return body;
  const rest = m[3] + m[4];
  // имя может быть из нескольких слов: «[система Анна Мария вступила в чат]»
  if (rest.startsWith(who + ' ') || rest.startsWith(who + ']') || rest.startsWith(who + ':')) return `[${m[1]}${m[2]}${to}${rest.slice(who.length)}`;
  return body;
}

// Строка сцены с новым именем героя (или та же строка)
export function renameSceneLine(text, who, to, vars) {
  const lead = /^\s*/.exec(text)[0], body = text.slice(lead.length);
  if (!body || body.startsWith('//')) return text;
  if (/^если\s/i.test(body)) {
    const a = body.indexOf('->'), c = body.indexOf(':');
    const end = [a, c].filter((x) => x >= 0).reduce((x, y) => Math.min(x, y), body.length);
    const cond = words(body.slice(0, end), who, to), rest = body.slice(end);
    if (rest.startsWith(':')) {
      const sp = /^:\s*/.exec(rest)[0];
      return lead + cond + sp + renameSceneLine(rest.slice(sp.length), who, to, vars);
    }
    return lead + cond + rest;
  }
  if (/^(?:меняет|нужно)\s*:/i.test(body)) return lead + words(body, who, to);
  if (body.startsWith('[')) return lead + command(body, who, to, vars);
  if (body.startsWith('?') || body.startsWith('->')) return text;
  const sp = /^([^:[\]?]+?)(\s*:)(\s*)/u.exec(body);
  if (!sp) return text;
  // кто пишет, и у сообщения – [ответ Имя], [переслано Имя]
  let msg = body.slice(sp[0].length);
  const m = /^\[(ответ|переслано)(\s+)/i.exec(msg);
  if (m && msg.slice(m[0].length).startsWith(who + ']')) msg = msg.slice(0, m[0].length) + to + msg.slice(m[0].length + who.length);
  return lead + (sp[1] === who ? to : sp[1]) + sp[2] + sp[3] + msg;
}

// Шапка: «Я: Имя», «- … у героев Имя, …» в «Переменные:», «До серии: погиб Имя»
function renameHeadLine(text, who, to, block) {
  const t = text.trim();
  if (/^я\s*:/i.test(t)) { const m = /^(\s*я\s*:\s*)(.*?)(\s*)$/i.exec(text); return m && m[2] === who ? m[1] + to + m[3] : text; }
  if (/^до серии\s*:/i.test(t)) return words(text, who, to);
  if (block === 'vars' && t.startsWith('-') && /у героев/i.test(t)) return words(text, who, to);
  return text;
}

// Своё название чата из шапки: последняя строка «Чат: …» ('' – нет, тогда личка называется именем собеседника)
const ownChat = (lines) => lines.reduce((was, l) => { const m = /^чат\s*:\s*(.*)$/i.exec(l.text.trim()); return m ? m[1] : was; }, '');

// Разметка файла: где кончается шапка, строки героев и их имена, какой блок у строки шапки
export function castOf(doc) {
  let headEnd = doc.lines.length;
  for (let i = 0; i < doc.lines.length; i++) if (SCENE_RE.test(doc.lines[i].text.trim())) { headEnd = i; break; }
  const people = [], blocks = [];
  let block = '', persons = -1;
  for (let i = 0; i < headEnd; i++) {
    const t = doc.lines[i].text.trim();
    if (/^персонажи\s*:\s*$/i.test(t)) { block = 'people'; persons = i; blocks.push(''); continue; }
    if (/^переменные\s*:\s*$/i.test(t)) { block = 'vars'; blocks.push(''); continue; }
    if (block && !t.startsWith('-') && !t.startsWith('//')) block = '';
    blocks.push(block);
    if (block === 'people' && t.startsWith('-')) {
      const m = /^(\s*-\s*)([^|]*?)(\s*)(\|.*)?$/.exec(doc.lines[i].text);
      if (m) people.push({ i, name: m[2], lead: m[1], gap: m[3], rest: m[4] || '' });
    }
  }
  return { headEnd, people, persons, blocks };
}

// «не знакомы» значит и «не в чате»: на месте одной пометки встаёт другая, знакомый герой – без обеих
const OUT_PART = /\|\s*не\s+(?:знаком[ыа]?|в\s+чате)\s*(?=\||$)/giu;
function strangerPart(rest, on) {
  if (!on) return rest.replace(OUT_PART, '').replace(/\s+$/, '');
  let was = false;
  const t = rest.replace(OUT_PART, () => { if (was) return ''; was = true; return '| не знакомы '; });
  return was ? t.replace(/\s+$/, '') : rest.replace(/\s+$/, '') + ' | не знакомы';
}
// Почему этого героя не сделать незнакомцем – словами; '' – можно
export function strangerWhy(story, who) {
  if (who === story.me) return 'Это главный герой: незнакомцем бывает тот, кто ему пишет';
  const fl = story.isGroup ? chatFlow(story) : null;
  let common = false, trust = false;
  for (const k of story.sceneOrder || []) story.scenes[k].items.forEach((n0, i) => {
    const n = innerNode(n0);
    if (!n) return;
    if ((n.t === 'removed' || n.t === 'returned') && n.who === who) common = true;
    if (fl && ['msg', 'react', 'edit', 'pin'].includes(n.t) && n.who === who && chatAt(fl, k, i).includes('')) common = true;
    if (n.t === 'choice') for (const o of n.options) if (names(o.need, who) || (o.effects || []).some((e) => e.op !== 'kill' && e.who === who)) trust = true;
  });
  if (common) return `${who} уже пишет в общем чате, значит, там все знакомы. Сначала уберите эти сообщения или поставьте их в личный чат`;
  return trust ? `От доверия или страха героя ${who} зависят кнопки. Сначала уберите это у кнопок` : '';
}
const names = (c, who, d = 0) => !!c && d < 20 && ((c.type === 'var' && c.who === who) || (Array.isArray(c.parts) && c.parts.some((x) => names(x, who, d + 1))) || (c.type === 'not' && names(c.c, who, d + 1)));

// Новый текст строки героя: другое имя, цвет или фото, знакомы ли; прочие части – как были
function personEdit(p, { name, color, avatar, stranger }) {
  let rest = p.rest;
  const setPart = (key, val) => {
    const re = new RegExp('\\|(\\s*)' + key + '(\\s*):(\\s*)[^|]*', 'i');
    if (re.test(rest)) rest = rest.replace(re, (m, a, b, c) => `|${a}${key}${b}:${c}${val}${/\s$/.test(m) ? ' ' : ''}`);
    else rest = rest + ` | ${key}: ${val}`;
  };
  if (color !== undefined) setPart('цвет', color);
  if (avatar !== undefined) setPart('аватар', avatar || 'нет');
  if (stranger !== undefined) rest = strangerPart(rest, stranger);
  const gap = rest && !p.gap ? ' ' : p.gap;
  return p.lead + (name !== undefined ? name : p.name) + (rest ? gap : '') + rest;
}

// Где файл называет героя (кроме его строки в «Персонажи:»): [{ line, scene }] – scene '' = шапка
export function usesOfPerson(doc, story, who, skip = []) {
  const c = castOf(doc), vars = new Set(Object.keys((story && story.vars) || {}).map(lower)), out = [];
  const mark = '\u0001';
  let scene = '';
  doc.lines.forEach((l, i) => {
    const m = SCENE_RE.exec(l.text.trim());
    if (m) { scene = m[1].trim(); return; }
    if (c.people.some((p) => p.i === i) || skip.includes(i)) return;
    const next = i < c.headEnd ? renameHeadLine(l.text, who, mark, c.blocks[i]) : renameSceneLine(l.text, who, mark, vars);
    if (next !== l.text) out.push({ line: i + 1, scene: i < c.headEnd ? '' : scene });
  });
  return out;
}

export function peopleOps(H) {
  const { refuse, unchanged, build, checkLines } = H;
  function people(engine, doc, parsed, op) {
    const st = parsed.story, c = castOf(doc), act = op.act;
    if (!['set', 'add', 'remove'].includes(act) || !isObj(op.at)) return refuse('op', 'Такую правку редактор пока не умеет'); // at: {} – у героев сцены нет
    if (c.persons < 0) return refuse('people', 'В файле нет списка героев «Персонажи:» – добавьте его в VS Code');
    const find = (n) => c.people.filter((p) => p.name === n);
    const taken = (n, except) => c.people.some((p) => p.name !== except && lower(p.name) === lower(n)) || (lower(n) === lower(st.me) && st.me !== except);
    const vars = new Set(Object.keys(st.vars || {}).map(lower));
    // доверие и страх «у всех»: список героев – снова все; list – кому теперь можно верить
    const auto = autoLines(st, doc.lines.slice(0, c.headEnd).map((l) => l.text));
    const every = (list, put) => { if (list.length) for (const i of auto) put(i, withNames(doc.lines[i].text, list)); };
    if (act === 'add') {
      const bad = nameProblem(op.name);
      if (bad) return refuse('name', bad);
      if (taken(op.name) || own(st.characters, op.name)) return refuse('name', `Герой «${op.name}» уже есть`);
      const color = op.color === undefined ? COLOR_NAMES[c.people.length % COLOR_NAMES.length] : op.color;
      if (!COLOR_NAMES.includes(color)) return refuse('op', 'Непонятный цвет');
      const last = c.people.length ? c.people[c.people.length - 1].i : c.persons;
      const line = personLine(op.name, color, '');
      const no = checkLines([line]);
      if (no) return no;
      const repl = new Map();
      every(believers(st).concat([op.name]), (i, t) => repl.set(i, t));
      return build(doc, { repl, ins: new Map([[last, [{ text: line }]]]) }, { kind: 'people', act, who: '', name: op.name });
    }
    if (typeof op.who !== 'string' || find(op.who).length !== 1) return refuse('stale', 'Такого героя в списке нет – откройте серию заново');
    const p = find(op.who)[0];
    if (act === 'remove') {
      if (op.who === st.me) return refuse('people', 'Это тот, кто держит телефон, – его убрать нельзя, только переименовать');
      const rest = believers(st).filter((n) => n !== op.who), used = usesOfPerson(doc, st, op.who, rest.length ? auto : []);
      if (used.length) {
        const sc = [...new Set(used.map((u) => u.scene || 'шапка серии'))];
        return refuse('used', `«${op.who}» ещё есть здесь: ${sc.slice(0, 5).map((x) => chapterNamed(st, x)).join('; ')}${sc.length > 5 ? ` и ещё ${sc.length - 5}` : ''} – сначала уберите или передайте эти сообщения`, { scenes: sc });
      }
      const repl = new Map();
      every(rest, (i, t) => repl.set(i, t));
      return build(doc, { repl, del: new Set([p.i]) }, { kind: 'people', act, who: op.who, name: '' });
    }
    // set: имя, цвет, фото
    const name = op.name === undefined ? op.who : op.name;
    if (name !== op.who) {
      const bad = nameProblem(name);
      if (bad) return refuse('name', bad);
      if (taken(name, op.who)) return refuse('name', `Герой «${name}» уже есть`);
    }
    if (op.color !== undefined && !COLOR_NAMES.includes(op.color)) return refuse('op', 'Непонятный цвет');
    if (op.avatar !== undefined && (typeof op.avatar !== 'string' || op.avatar.length > MAX_FILE || /[|\r\n[\]]/.test(op.avatar))) return refuse('op', 'Непонятное имя файла фото');
    if (op.stranger !== undefined && typeof op.stranger !== 'boolean') return refuse('op', 'Такую правку редактор пока не умеет');
    const odd = op.stranger !== undefined && op.stranger !== !!st.characters[op.who].stranger;
    if (odd && op.stranger) { const why = strangerWhy(st, op.who); if (why) return refuse('people', why); }
    const repl = new Map();
    if (odd) every((st.charOrder || []).filter((n) => (n === op.who ? !op.stranger : believers(st).includes(n))), (i, t) => repl.set(i, t));
    repl.set(p.i, personEdit(p, { name: name !== op.who ? name : undefined, color: op.color, avatar: op.avatar, stranger: odd ? op.stranger : undefined }));
    if (name !== op.who) {
      doc.lines.forEach((l, i) => {
        if (i === p.i || SCENE_RE.test(l.text.trim())) return;
        const next = i < c.headEnd ? renameHeadLine(repl.get(i) || l.text, op.who, name, c.blocks[i]) : renameSceneLine(l.text, op.who, name, vars);
        if (next !== l.text) repl.set(i, next);
      });
    }
    const no = checkLines([...repl.values()]);
    if (no) return no;
    const step = build(doc, { repl }, { kind: 'people', act, who: op.who, name, color: op.color, avatar: op.avatar, stranger: odd ? op.stranger : undefined, titled: !!ownChat(doc.lines.slice(0, c.headEnd)) });
    return step.ok && !step.changedNew.size && !step.changedOld.size ? refuse('same', 'Ничего не изменилось') : step;
  }
  return { people };
}

// ---- Проверка после правки: разбор нового текста = прежний разбор, где герой назван по-новому ----
const TEXT_KEYS = new Set(['text', 'lock', 'label', 'desc', 'title', 'about', 'description', 'chatTitle', 'texts']);
function mapNames(x, who, to, sys) {
  if (typeof x === 'string') return x === who ? to : x;
  if (Array.isArray(x)) return x.map((v) => mapNames(v, who, to, sys));
  if (isObj(x)) {
    const o = Object.create(null), system = x.t === 'system';
    for (const k of Object.keys(x)) {
      const v = x[k], key = k === who ? to : k;
      if (TEXT_KEYS.has(k) && typeof v === 'string') o[key] = system ? words(v, who, to) : x.t === 'room' && k === 'title' && v === who ? to : v; // [чат Имя · …] – личный чат героя
      else if (TEXT_KEYS.has(k)) o[key] = v;
      else o[key] = typeof v === 'string' ? (v === who ? to : v) : mapNames(v, who, to, sys);
    }
    return o;
  }
  return x;
}
export function peopleGuard(engine, oldParsed, newParsed, step, X) {
  const problems = [], info = step.info, a = oldParsed.story, b = newParsed.story;
  let exp = X.remapLines(a, X.fwd);
  if (info.act === 'set' && info.name !== info.who) exp = mapNames(exp, info.who, info.name);
  // личка без своей строки «Чат:» названа именем собеседника – новое имя и у неё; любое другое название должно остаться
  if (info.act === 'set' && !a.isGroup && !info.titled && a.others[0] === info.who && a.chatTitle === info.who) exp.chatTitle = info.name;
  const n = info.act === 'remove' ? info.who : info.name;
  if (info.act === 'set' && own(exp.characters, n) && own(b.characters, n)) {
    if (info.color !== undefined) exp.characters[n].color = b.characters[n].color;
    if (info.avatar !== undefined) exp.characters[n].avatar = b.characters[n].avatar;
    if (info.stranger !== undefined) for (const k of ['stranger', 'outside']) if (own(b.characters[n], k)) exp.characters[n][k] = b.characters[n][k]; else delete exp.characters[n][k];
  }
  if (info.act === 'add' && own(b.characters, n)) exp.characters[n] = b.characters[n];
  if (info.act === 'remove') delete exp.characters[n];
  if (info.act !== 'set') {
    // порядок героев и «остальные» – как получились у движка, если состав тот, что задуман
    const want = new Set(Object.keys(exp.characters));
    if (b.charOrder.length === want.size && b.charOrder.every((k) => want.has(k))) { exp.charOrder = b.charOrder.slice(); exp.others = (b.others || []).slice(); }
  }
  // у кого числа «у героев»: прибавился или убыл только этот герой
  if (info.act !== 'set' || info.stranger !== undefined) for (const v of Object.keys(exp.vars || {})) {
    const x = exp.vars[v], y = own(b.vars, v) ? b.vars[v] : null, less = (l) => l.filter((q) => q !== n).join('\u0001');
    if (y && Array.isArray(x.heroes) && Array.isArray(y.heroes) && less(x.heroes) === less(y.heroes)) x.heroes = y.heroes.slice();
  }
  // цвета незаявленных героев движок раздаёт по порядку – после правки списка они могут сдвинуться
  for (const k of Object.keys(exp.characters)) if (own(b.characters, k) && !exp.characters[k].declared) exp.characters[k].color = b.characters[k].color;
  const where = X.firstDiff(exp, b);
  if (where) problems.push({ code: 'model', msg: 'Не смог переименовать аккуратно – правка не записана', path: where });
  const bad = X.errorDiff(oldParsed.errors, newParsed.errors, X.map).added;
  if (bad.length) problems.push({ code: 'line', msg: 'С этой правкой в тексте появится ошибка: ' + bad[0].msg });
  return { ok: !problems.length, problems };
}

// После переименования (R6): старое имя осталось словами в сообщениях – где (комментарии не в счёт; падежи – «Кейту»,
// «Кейтом» – тоже). lines – строки серии, spans – sceneSpans → { count, scenes: [имя сцены] }
export function nameLeft(lines, spans, name) {
  const esc = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${esc}\\p{L}{0,3}(?![\\p{L}\\p{N}])`, 'u');
  let count = 0;
  const scenes = [];
  for (const sp of spans) {
    let here = 0;
    for (let i = sp.start; i < sp.end; i++) { const t = String(lines[i] || '').trim(); if (t && !t.startsWith('//') && re.test(t)) here++; }
    if (here) { count += here; scenes.push(sp.name); }
  }
  return { count, scenes };
}
