// Формат 2 файла истории (сюжетный движок, этап 1): тот же story.txt, но со строкой «Формат: 2» в шапке.
// Новое: «Переменные:», «Флаги:», «До серии:», «не в чате» и «пол: ж|м» у героя; команды [погиб …], [страх Вики +2],
// [телефон …], [воспоминание], [голосование v1 …], [концовка хорошая|плохая …]; у кнопки – «запомнится:»,
// «меняет:», «голосование:», «код:»; условия «жив», «погиб», числа, «живы … из …», «не …», «… и …».
// Этап 2: номер варианта в «голосование: v1 2 канон» (повтор голосования прошлой серии; можно и буквой: v1 Б),
// [итог v1], [потому что …].
// Кнопка с замком (22.12.2026): «нужно: доверие Рома >= 4» и «замок: Рома тебе не верит» под кнопкой.
// Главного героя удалили из группы и вернули (22.12.2026): [удалили из группы Рома], [вернули в группу Инга].
// Незнакомый герой (22.12.2026): «не знакомы» в «Персонажи:» – главный герой ему первым не пишет.
// makeExt() – крючки для parser.js (parseStory(text, ext)). Пока в шапке нет «Формат: 2», крючки ничего не делают:
// старые истории читаются байт в байт как раньше (тест T1). Одно расширение – на один разбор.
// Чистый модуль: без страницы и DOM.
import { parseStory, sceneKey, sceneTitle } from '../parser.js';
import { parseEffect, parseCondition, parseNeed, hasKey, badName } from './rules.js';
import { LETTERS, letterIndex } from './votes.js';

export const FORMAT_VERSION = 2;

// Слова, которыми нельзя назвать число или флаг: команды, слова условий, уточнения кнопки.
// «доверие» можно: объявленное число «доверие» заменяет старую команду [доверие …]
const RESERVED = new Set(['время', 'дата', 'система', 'автор', 'звонок', 'голос', 'печатает', 'звук', 'эффект', 'запомнить',
  'забыть', 'конец', 'вибрация', 'фон', 'переход', 'очистить', 'чат', 'закрепить', 'открепить', 'изменить', 'реакция',
  'погиб', 'погибла', 'телефон', 'воспоминание', 'голосование', 'концовка', 'итог', 'потому', 'жив', 'жива', 'живы', 'не', 'и', 'если', 'из',
  'текст', 'пояснение', 'запомнится', 'меняет', 'код']);
// Уточнения кнопки (старые и новые): так нельзя назвать героя – его сообщение после кнопки прочиталось бы как уточнение
const OPTION_KEYS = ['текст', 'доверие', 'запомнить', 'пояснение', 'звук', 'запомнится', 'меняет', 'голосование', 'код', 'нужно', 'замок'];
const CHOICE_KEY_RE = /^(запомнится|меняет|голосование|код|нужно|замок)\s*:\s*(.*)$/i;
const VAR_NAME_RE = /^[а-яёa-z][а-яёa-z0-9_]*$/;
// [удалили из группы Рома], [вернули в группу Инга]: слово команды и остальное. Числа так не назвать (флаги можно)
const GROUP_CMDS = { 'удалили': /^из\s+(?:группы|чата)\s+(\S.*)$/i, 'вернули': /^в\s+(?:группу|чат)\s+(\S.*)$/i };
const BEFORE_REMOVED_RE = /^удалили\s+из\s+(?:группы|чата)\s+(\S.*)$/i; // то же в «До серии: …»
const TRUST_HINT = 'В формате 2 доверие – обычное число: объявите «- доверие: у героев, 0–10, сначала 5» в блоке «Переменные:» и пишите «меняет: доверие Ник +1»';
// Между [голосование …] и кнопками можно ставить только это
const BEFORE_VOTE_OK = ['effect', 'sound', 'vibrate'];
// Команды формата 2: в файле без «Формат: 2» к ошибке «Неизвестная команда» добавляется подсказка.
// [итог] и [потому что] (этап 2) сюда не входят: файл формата 1 с ними читается байт в байт как раньше
const V2_COMMANDS = ['погиб', 'погибла', 'телефон', 'воспоминание', 'голосование', 'концовка'];
export const V2_HINT = ' – это команда формата 2: нужна строка «Формат: 2» в шапке';
const BAD_NAME_MSG = (what, s) => `${what} нельзя назвать «${s}»: это служебное слово программы`;
// Предел длины «код:» (знаков, как String.length) – меряется до шаблонов: на длинной строке PINNED_ID_RE перебирает долго.
// Редактор берёт то же число: автоматический код длиннее предела закрепить нельзя
export const MAX_CODE_LEN = 300;
// «код:» вида автоматического кода (<сцена>#<k>:<куда>:<флаги>, можно с ~<номер>) – редактор закрепляет им прежний id
const PINNED_ID_RE = /^[^\u0000-\u001f\u007f]+#\d+:[^\u0000-\u001f\u007f]*:[^\u0000-\u001f\u007f]*$/;

// Номер формата по шапке (строки до первой сцены «== … ==»): 2 – «Формат: 2», иначе 1
export function detectFormat(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    if (sceneTitle(line) !== null) break;
    const m = line.match(/^формат\s*:\s*(\d+)\s*$/i);
    if (m) return parseInt(m[1], 10);
  }
  return 1;
}

// Разобрать историю формата 2 (для формата 1 – то же, что parseStory(text))
export function parseStory2(text) {
  return parseStory(text, makeExt(detectFormat(text)));
}

// Ключ сцены для кода решения: одинаковый для NFC и NFD (буквы «й», «ё» бывают записаны двумя знаками)
const nfc = (s) => String(s).normalize('NFC');
const idKey = (s) => sceneKey(nfc(s));

// Автоматический код кнопки (без «код:»): <сцена>#<k>:<куда>:<флаги и запомнится по алфавиту через +>
function autoId(sceneK, k, o) {
  const fl = [...new Set((o.flags || []).concat(o.remember ? [o.remember] : []).map(nfc))]; // без повторов; тысячи флагов – не квадрат
  return idKey(sceneK) + '#' + k + ':' + idKey(o.target) + ':' + fl.sort().join('+');
}

// Коды решений одной кнопки выбора: «код:» или автоматический (autoId).
// k – номер выбора в сцене (с 0). Одинаковые коды у двух вариантов – к ним дописывается ~<номер варианта>.
export function decisionIds(sceneK, k, choice) {
  const raw = choice.options.map((o) => (o.code ? nfc(o.code) : autoId(sceneK, k, o)));
  const count = Object.create(null);
  for (const x of raw) count[x] = (count[x] || 0) + 1;
  return raw.map((x, i) => (count[x] > 1 ? x + '~' + i : x));
}

// Для редактора (план 10, «движок 1»): все кнопки разобранной истории формата 2 по порядку файла →
// [{ line, scene, k, i, id, code }]: line – строка кнопки «? …», id – нынешний код решения (его пишут сохранения),
// code – «код:» кнопки ('' – нет, id автоматический). Чтобы правка не сдвинула id, редактор закрепляет прежний: «код: <id>»
export function buttonIds(story) {
  const out = [];
  for (const key of (story && story.sceneOrder) || []) {
    const sc = story.scenes[key];
    let k = 0;
    for (const n of (sc && sc.items) || []) {
      if (n.t !== 'choice') continue;
      n.options.forEach((o, i) => out.push({ line: o.line, scene: key, k, i, id: n.ids ? n.ids[i] : '', code: o.code || '' }));
      k++;
    }
  }
  return out;
}

// Повтор голосования прошлой серии (этап 2): кнопки с «голосование: vN <номер>» → { id, letters, canon } или null.
// letters – значки кнопок по порядку буквой, как в votes.json ('А' = 1, 'Б' = 2; '' – у кнопки нет номера),
// canon – значок кнопки «канон» ('' – нет). Зрителю показываются цифры: LETTERS[letterIndex(x)].digit
function replayOf(options) {
  const first = options.find((o) => o.vote);
  if (!first) return null;
  const c = options.find((o) => o.vote && o.vote.canon);
  return { id: first.vote.id, letters: options.map((o) => (o.vote ? o.vote.letter : '')), canon: c ? c.vote.letter : '' };
}

const optDefaults = (o) => {
  if (!hasKey(o, 'remember')) o.remember = '';
  if (!hasKey(o, 'effects')) o.effects = [];
  if (!hasKey(o, 'vote')) o.vote = null;
  if (!hasKey(o, 'code')) o.code = '';
};

// format – номер формата, если он уже известен (detectFormat); без него расширение включается строкой «Формат: 2»
export function makeExt(format = 0) {
  let active = format === 2;
  let seenFormat = false;
  let block = '';
  const vars = {};
  const flagList = [];
  const flagLine = Object.create(null);
  const beforeRaw = [];
  const needs = []; // условия «нужно:» с их строками – имена проверяются в finish
  const joined = new WeakSet(); // условия, сложенные здесь из нескольких строк «нужно:»: к ним можно дописывать
  const own = []; // ошибки формата 2: { line, msg, code } – в finish уходят в общий список
  const report = (line, msg, code) => own.push({ line, msg, code: code || 'S1' });
  const decl = { vars };

  function declareVar(text, ln) {
    const m = text.match(/^([^:]+):\s*(.*)$/);
    if (!m) { report(ln, `Не понял число «${text}»: нужно «- страх: у героев, 0–10, сначала 2»`); return; }
    const name = m[1].trim().toLowerCase();
    if (!VAR_NAME_RE.test(name)) { report(ln, `Имя числа «${m[1].trim()}»: только буквы, цифры и «_», первая – буква`); return; }
    if (RESERVED.has(name) || hasKey(GROUP_CMDS, name)) { report(ln, `«${name}» – слово формата, так число назвать нельзя`); return; }
    if (badName(name)) { report(ln, BAD_NAME_MSG('Число', name), 'V1'); return; }
    if (hasKey(vars, name)) { report(ln, `Число «${name}» уже объявлено в строке ${vars[name].line}`); return; }
    // heroes – у кого это число: «у героев Ник, Вики, Дэн» – только у них; просто «у героев» – пусто здесь,
    // в finish станет списком всех из «Персонажи:», кроме «не в чате» (техзадание 11.9)
    const d = { per: '', heroes: [], min: null, max: null, start: null, line: ln };
    let inHeroes = false;
    for (const part of m[2].split(',').map((x) => x.trim()).filter(Boolean)) {
      let r;
      if ((r = part.match(/^у\s+героев(?:\s+(.+))?$/i))) { d.per = 'char'; inHeroes = true; if (r[1]) d.heroes.push(r[1].trim()); }
      else if ((r = part.match(/^(?:от\s+)?(-?\d+)\s*(?:[–\u2014-]|до)\s*(-?\d+)$/i))) { inHeroes = false; d.min = parseInt(r[1], 10); d.max = parseInt(r[2], 10); }
      else if ((r = part.match(/^сначала\s+(-?\d+)$/i))) { inHeroes = false; d.start = parseInt(r[1], 10); }
      else if (inHeroes) d.heroes.push(part);
      else report(ln, `Не понял «${part}» у числа «${name}» (нужно «у героев», «0–10», «сначала 2»)`);
    }
    d.listed = d.heroes.length > 0;
    if (d.min === null) { report(ln, `У числа «${name}» нет пределов: нужно, например, «0–10»`); d.min = 0; d.max = 10; }
    if (d.min > d.max) { report(ln, `У числа «${name}» нижний предел больше верхнего`); const t = d.min; d.min = d.max; d.max = t; }
    if (d.start === null) d.start = d.min;
    if (d.start < d.min || d.start > d.max) { report(ln, `У числа «${name}» начало ${d.start} вне пределов ${d.min}–${d.max}`); d.start = Math.max(d.min, Math.min(d.max, d.start)); }
    vars[name] = d;
  }

  function declareFlags(text, ln) {
    for (const raw of text.split(',')) {
      const f = raw.trim();
      if (!f) continue;
      if (/\s/.test(f)) { report(ln, `Флаг «${f}»: в имени не должно быть пробелов (флаги – через запятую)`); continue; }
      if (RESERVED.has(f.toLowerCase())) { report(ln, `«${f}» – слово формата, так флаг назвать нельзя`); continue; }
      if (badName(f)) { report(ln, BAD_NAME_MSG('Флаг', f), 'V1'); continue; }
      if (!(f in flagLine)) { flagList.push(f); flagLine[f] = ln; }
    }
  }

  return {
    // строка шапки (до первой сцены); true – строку разобрали здесь
    headerLine(line, ln) {
      const fm = line.match(/^формат\s*:\s*(.*)$/i);
      if (fm) {
        if (fm[1].trim() === '2') { active = true; seenFormat = true; block = ''; return true; }
        if (!active) return false; // формат 1 – строка читается как раньше
        report(ln, `Неизвестный формат «${fm[1].trim()}»: бывает только «Формат: 2»`);
        return true;
      }
      if (!active) return false;
      if (/^переменные(?:\s*:)?\s*$/i.test(line)) { block = 'vars'; return true; }
      if (block === 'vars' && line.startsWith('-')) { declareVar(line.replace(/^-\s*/, ''), ln); return true; }
      block = '';
      let m = line.match(/^флаги\s*:\s*(.*)$/i);
      if (m) { declareFlags(m[1], ln); return true; }
      m = line.match(/^до\s+серии\s*:\s*(.*)$/i);
      if (m) { beforeRaw.push({ text: m[1], ln }); return true; }
      return false;
    },

    // часть строки героя после «|»: «не в чате» – не участник группы (Хозяин, Макс); «пол: ж» или «пол: м» –
    // для экрана «Герои» («жива», «погибла», «она написала»; C8b). Без пола экран пишет «жив(а)»
    charPart(p, props, name, ln) {
      if (!active) return false;
      if (/^не\s+в\s+чате$/i.test(p)) { props.outside = true; return true; }
      // «не знакомы»: главный герой его не знает, пока тот не напишет сам. В группе знакомы все – значит, он и «не в чате»
      if (/^не\s+знаком[ыа]?$/i.test(p)) { props.stranger = true; props.outside = true; return true; }
      const g = p.match(/^пол\s*:\s*(.*)$/i);
      if (g) {
        const v = g[1].trim().toLowerCase();
        if (v === 'ж' || v === 'м') props.gender = v;
        else report(ln, `Пол героя ${name} – «ж» или «м», а не «${g[1].trim()}»`, 'V1');
        return true;
      }
      if (/^доверие\s*:/i.test(p)) { report(ln, TRUST_HINT, 'V4'); return true; }
      return false;
    },

    // уточнение под кнопкой выбора: запомнится, меняет, голосование, код, нужно, замок
    choiceKey(line, choice, ln) {
      if (!active) return false;
      const m = line.match(CHOICE_KEY_RE);
      if (!m) return false;
      const opt = choice.options[choice.options.length - 1];
      optDefaults(opt);
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === 'запомнится') {
        if (!/^\S+$/.test(v)) report(ln, 'После «запомнится:» – один флаг, одним словом');
        else if (opt.remember) report(ln, 'У этой кнопки уже есть «запомнится:»');
        else opt.remember = v;
      } else if (k === 'меняет') {
        const parts = v.split(',').map((x) => x.trim()).filter(Boolean);
        if (!parts.length) report(ln, 'После «меняет:» пусто');
        for (const part of parts) {
          const r = parseEffect(part, decl);
          if (r.error) report(ln, r.error, r.code); else opt.effects.push(r.effect);
        }
      } else if (k === 'нужно') {
        // поля need и lock – только у кнопки с замком: у остальных кнопок узел прежний. Несколько строк – нужны все
        const r = parseNeed(v, decl);
        if (!v) report(ln, 'После «нужно:» пусто: нужно условие, например «нужно: доверие Рома >= 4»');
        else if (r.error) report(ln, r.error, r.code);
        else {
          needs.push({ cond: r.cond, ln });
          const more = r.cond.type === 'and' ? r.cond.parts : [r.cond];
          if (!opt.need) opt.need = r.cond;
          else {
            if (!joined.has(opt.need)) { opt.need = { type: 'and', parts: opt.need.type === 'and' ? opt.need.parts.slice() : [opt.need] }; joined.add(opt.need); }
            for (const c of more) opt.need.parts.push(c);
          }
        }
      } else if (k === 'замок') {
        if (!v) report(ln, 'После «замок:» пусто: нужны слова для зрителя, например «замок: Рома тебе не верит»');
        else if (opt.lock) report(ln, 'У этой кнопки уже есть «замок:»');
        else opt.lock = v;
      } else if (k === 'голосование') {
        // номер – место варианта в голосовании прошлой серии (1 – первая кнопка); буквой тоже можно: А = 1, Б = 2 (и a, b).
        // Хранится буквой, как result в votes.json: '1', 'а', 'a' → 'А'. Без номера – как в этапе 1
        const vm = v.match(/^([vв]\d+)(?:\s+([1-4абвгabcd]))?(?:\s+(канон))?$/i);
        if (!vm) report(ln, 'Нужно «голосование: v1 2 канон» или «голосование: v1 1» (цифра – место варианта в голосовании прошлой серии, 1 – первая кнопка)');
        else if (opt.vote) report(ln, 'У этой кнопки уже есть «голосование:»');
        else {
          opt.vote = { id: 'v' + vm[1].slice(1), letter: vm[2] ? LETTERS[letterIndex(vm[2])].letter : '', canon: !!vm[3] };
          opt.voteLine = ln; // строка «голосование:» – для ошибок проверки сюжета (P4)
        }
      } else if (v.length > MAX_CODE_LEN) report(ln, `Код решения длиннее ${MAX_CODE_LEN} знаков`);
      else if (!/^[\wа-яё.-]+$/i.test(v) && !PINNED_ID_RE.test(v)) report(ln, 'Код решения – одно слово (буквы, цифры, «_», «.», «-») или прежний код кнопки вида «сцена#0:куда:флаги»');
      else if (badName(v)) report(ln, BAD_NAME_MSG('Код решения', v), 'V1');
      else if (opt.code) report(ln, 'У этой кнопки уже есть «код:»');
      else opt.code = v;
      return true;
    },

    // команда в квадратных скобках: узел сцены, null (ошибка уже записана) или undefined (не наша – как раньше)
    command(cmd, arg, ln, err) {
      if (!active) {
        // файл без «Формат: 2», а команда – из формата 2: та же ошибка парсера, но с подсказкой
        if (err && V2_COMMANDS.indexOf(cmd) >= 0) { err(ln, `Неизвестная команда «[${cmd}]»` + V2_HINT); return null; }
        return undefined;
      }
      const who = arg.trim();
      if (hasKey(vars, cmd)) {
        const r = parseEffect(cmd + ' ' + arg, decl);
        if (r.error) { report(ln, r.error, r.code); return null; }
        return Object.assign({ t: 'var' }, r.effect, { line: ln });
      }
      switch (cmd) {
        case 'погиб': case 'погибла':
          if (!who) { report(ln, 'Нужно имя: «[погиб Дэн]»'); return null; }
          return { t: 'kill', op: 'kill', who, line: ln };
        case 'телефон':
          if (!who) { report(ln, 'Нужно имя: «[телефон Ник]»'); return null; }
          return { t: 'phone', who, line: ln };
        case 'воспоминание': return { t: 'flashback', line: ln };
        case 'голосование': {
          const vm = who.match(/^([vв]\d+)(?:\s+(.*))?$/i);
          if (!vm) { report(ln, 'Нужно «[голосование v1 Вопрос зрителям?]»'); return null; }
          return { t: 'vote', id: 'v' + vm[1].slice(1), question: (vm[2] || '').trim(), line: ln };
        }
        case 'концовка': {
          const em = who.match(/^(\S+)(?:\s+(.*))?$/);
          const kind = em && /^хорош/i.test(em[1]) ? 'good' : em && /^плох/i.test(em[1]) ? 'bad' : '';
          if (!kind) { report(ln, 'Нужно «[концовка хорошая Название]» или «[концовка плохая Название]»'); return null; }
          return { t: 'end', title: (em[2] || '').trim(), kind, line: ln };
        }
        // [итог v1] – карточка «Зрители выбрали: … · NN %» в серии N+1, перед повтором голосования (этап 2)
        case 'итог': {
          const im = who.match(/^[vв](\d+)$/i);
          if (!im) { report(ln, 'Нужно «[итог v1]»'); return null; }
          return { t: 'result', id: 'v' + im[1], line: ln };
        }
        // [потому что …] – строка-расплата за решение прошлой серии; пишется под «если флаг:» (этап 2)
        case 'потому': {
          const pm = who.match(/^что\s+(\S.*)$/i);
          if (!pm) { report(ln, 'Нужно «[потому что …]»: после «что» – текст'); return null; }
          return { t: 'because', text: pm[1].trim(), line: ln };
        }
        // [удалили из группы Рома], [вернули в группу Инга] – главного героя; без места – понятная ошибка
        case 'удалили': case 'вернули': {
          const gm = who.match(GROUP_CMDS[cmd]), out = cmd === 'удалили';
          if (!gm) { report(ln, out ? 'Нужно «[удалили из группы Рома]»: кто удалил главного героя' : 'Нужно «[вернули в группу Инга]»: кто вернул главного героя'); return null; }
          const t = out ? 'removed' : 'returned';
          return { t, op: t, who: gm[1].trim(), line: ln };
        }
        case 'доверие': report(ln, TRUST_HINT, 'V4'); return null; // «доверие» не объявлено числом
        default: return undefined;
      }
    },

    // условие «если …»: новое условие, null – обычный флаг (его разберёт parser.js, как раньше)
    cond(s, ln) {
      if (!active) return null;
      const r = parseCondition(s, decl);
      if (!r) return null;
      if (r.error) { report(ln, r.error, r.code); return { type: 'invalid', text: s }; }
      return r.cond;
    },

    // после разбора всего файла: объявления в историю, голосования к кнопкам, коды решений, проверка имён
    finish(story, errors) {
      if (!active) return;
      if (!seenFormat) report(0, 'Строка «Формат: 2» должна стоять в шапке, до первой сцены');
      story.format = FORMAT_VERSION;
      story.vars = vars;
      story.flagList = flagList;
      story.before = [];
      const beforeLines = [];
      for (const b of beforeRaw) {
        for (const part of b.text.split(',').map((x) => x.trim()).filter(Boolean)) {
          const out = part.match(BEFORE_REMOVED_RE);
          const r = out ? { effect: { op: 'removed', who: out[1].trim() } } : parseEffect(part, decl);
          if (r.error) report(b.ln, r.error, r.code);
          else { story.before.push(r.effect); beforeLines.push(b.ln); }
        }
      }

      const chars = new Set(story.charOrder.filter((n) => story.characters[n].declared));
      const flags = new Set(flagList);
      for (const f of flagList) if (hasKey(vars, f.toLowerCase())) report(flagLine[f], `«${f}» – и флаг, и число: назовите по-разному`, 'V1');
      for (const n of story.charOrder) {
        if (OPTION_KEYS.indexOf(n.toLowerCase()) >= 0) report(0, `Героя «${n}» зовут как уточнение кнопки – его сообщение после кнопки прочитается как уточнение`, 'G4');
      }
      if (hasKey(story.characters, story.me) && story.characters[story.me].stranger) report(0, `Главный герой (${story.me}) не может быть «не знакомы»: эта пометка – у того, кого он не знает`, 'V1');
      const needChar = (who, ln) => {
        if (chars.has(who)) return true;
        report(ln, who.indexOf(',') >= 0 ? `«${who}»: одна команда – один герой, для каждого героя – своя строка` : `Нет героя «${who}» в «Персонажи:»`, 'V1');
        return false;
      };
      // у кого есть числа «у героев»: перечисленные или все из «Персонажи:», кроме «не в чате»
      for (const name of Object.keys(vars)) {
        const d = vars[name];
        if (d.per === 'char') {
          if (d.listed) d.heroes = d.heroes.filter((h, i) => needChar(h, d.line) && d.heroes.indexOf(h) === i);
          else d.heroes = story.charOrder.filter((n) => chars.has(n) && !story.characters[n].outside);
        }
        delete d.listed;
      }
      // число «у героев» – только у своих героев
      const needVarWho = (v, who, ln) => {
        if (!who || !needChar(who, ln)) return;
        const d = hasKey(vars, v) ? vars[v] : null;
        if (d && d.per === 'char' && d.heroes.indexOf(who) < 0) report(ln, `У героя «${who}» нет числа «${v}» (оно у: ${d.heroes.join(', ') || 'никого'})`, 'V1');
      };
      const needFlag = (f, ln) => {
        if (flags.has(f)) return;
        report(ln, `Флаг «${f}» не объявлен в «Флаги:»` + (chars.has(f) ? ' (если это имя в «живы … из …» – имена пишутся через запятую, «и» значит «и одновременно»)' : ''), 'V1');
      };
      // кто удаляет и возвращает: герой из «Персонажи:», но не сам главный герой, и только в групповой истории
      const needGroup = (e, ln) => {
        if (!story.isGroup) report(ln, 'Удалить из группы и вернуть можно только в групповой истории (в шапке «Тип: группа»)');
        else if (e.who === story.me || e.who === 'Я') report(ln, `Главный герой (${story.me || 'Я'}) сам себя не удаляет и не возвращает: нужно имя того, кто это сделал`, 'V1');
        else needChar(e.who, ln);
      };
      const needEffect = (e, ln) => {
        if (e.op === 'kill') needChar(e.who, ln);
        else if (e.op === 'removed') needGroup(e, ln);
        else needVarWho(e.var, e.who, ln);
      };
      const checkCond = (c, ln) => {
        if (!c) return;
        switch (c.type) {
          case 'flag': needFlag(c.name, ln); break;
          case 'alive': case 'dead': needChar(c.who, ln); break;
          case 'aliveCount': c.of.forEach((n) => needChar(n, ln)); break;
          case 'var': needVarWho(c.var, c.who, ln); break;
          case 'not': checkCond(c.c, ln); break;
          case 'and': c.parts.forEach((p) => checkCond(p, ln)); break;
          case 'trust': report(ln, TRUST_HINT, 'V4'); break;
          default: break; // 'invalid' – ошибка уже записана
        }
      };
      const checkNode = (n0) => {
        // «если а: если б: …» – вложенные условия обходим циклом, не рекурсией
        let n = n0;
        while (n && n.t === 'cond') { checkCond(n.cond, n.line); n = n.node; }
        if (!n) return;
        switch (n.t) {
          case 'var': needVarWho(n.var, n.who, n.line); break;
          case 'kill': case 'phone': needChar(n.who, n.line); break;
          case 'removed': case 'returned': needGroup(n, n.line); break;
          case 'flag': needFlag(n.name, n.line); break;
          case 'trust': report(n.line, TRUST_HINT, 'V4'); break;
          case 'jump': if (n.cond) checkCond(n.cond, n.line); break;
          default: break;
        }
      };
      story.before.forEach((e, i) => needEffect(e, beforeLines[i]));
      for (const x of needs) checkCond(x.cond, x.ln);

      const codes = Object.create(null), votes = Object.create(null), autos = Object.create(null);
      for (const key of story.sceneOrder) {
        const items = story.scenes[key].items;
        let k = 0;
        items.forEach((n, idx) => {
          checkNode(n);
          if (n.t === 'vote') {
            if (votes[n.id]) report(n.line, `Голосование ${n.id} уже есть в строке ${votes[n.id]}`, 'G4');
            else votes[n.id] = n.line;
            let j = idx + 1;
            while (j < items.length && BEFORE_VOTE_OK.indexOf(items[j].t) >= 0) j++;
            if (j < items.length && items[j].t === 'choice') items[j].vote = { id: n.id, question: n.question };
            else report(n.line, '[голосование …] ставится прямо перед кнопками выбора (между ними – только эффекты, звуки, вибрация)');
          }
          if (n.t !== 'choice') return;
          if (!hasKey(n, 'vote')) n.vote = null;
          for (const o of n.options) {
            optDefaults(o);
            if (o.trust && o.trust.length) report(o.line, TRUST_HINT, 'V4');
            o.flags.forEach((f) => needFlag(f, o.line));
            if (o.remember) needFlag(o.remember, o.line);
            o.effects.forEach((e) => needEffect(e, o.line));
            if (o.lock && !o.need) report(o.line, 'У кнопки есть «замок:», но нет «нужно:» – без условия она всегда открыта');
            if (o.need && (n.vote || o.vote)) report(o.line, 'Кнопка голосования не бывает закрытой: уберите «нужно:»', 'P3');
            if (o.code) {
              const c = nfc(o.code); // NFC и NFD – один код (как в decisionIds)
              if (codes[c]) report(o.line, `Код решения «${o.code}» уже есть в строке ${codes[c]}`, 'G4');
              else codes[c] = o.line;
            }
          }
          n.ids = decisionIds(key, k, n);
          // автоматические коды кнопок без «код:» (и до ~номера) – для сверки с закреплёнными ниже
          n.options.forEach((o, i) => {
            if (o.code) return;
            const a = autoId(key, k, o);
            if (!autos[a]) autos[a] = o.line;
            if (!autos[n.ids[i]]) autos[n.ids[i]] = o.line;
          });
          k++;
          n.replay = replayOf(n.options);
        });
      }
      // закреплённый «код:» не должен совпасть с автоматическим кодом другой кнопки: повтор решений спутал бы их
      for (const key of story.sceneOrder) {
        for (const n of story.scenes[key].items) {
          if (n.t !== 'choice') continue;
          for (const o of n.options) {
            if (o.code && autos[nfc(o.code)]) report(o.line, `Код решения «${o.code}» совпадает с кодом кнопки в строке ${autos[nfc(o.code)]}`, 'G4');
          }
        }
      }
      for (const e of errors) if (!e.code) e.code = 'S1';
      for (const e of own) errors.push(e);
      errors.sort((a, b) => a.line - b.line);
    },
  };
}
