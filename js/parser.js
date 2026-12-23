// Читает текстовый файл истории (формат описан в ФОРМАТ_ИСТОРИИ.md) и превращает его в данные для приложения.

const PALETTE = ['#FF8A65', '#81C784', '#BA68C8', '#4DD0E1', '#FFD54F', '#F06292', '#9575CD', '#4DB6AC', '#E57373', '#AED581'];

export const sceneKey = (s) => s.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');

// Служебные имена объектов JS (__proto__, constructor, toString…): так нельзя звать героя и сцену – иначе запись
// попала бы в общий прототип всех объектов (проверка безопасности 20.12.2026). Обычные истории это не задевает.
const BAD_NAMES = Object.getOwnPropertyNames(Object.prototype).concat(['__proto__', 'constructor', 'prototype']);
const ownKey = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const HEADER_KEYS = {
  'название': 'title',
  'описание': 'description',
  'чат': 'chatTitle',
  'аватар чата': 'chatAvatar',
  'тип': 'type',
  'я': 'me',
  'язык': 'lang',
  'сериал': 'series',
  'серия': 'episode',
  'снег': 'snow', // «Снег: да» – за сообщениями падает снег (новогодние серии, 08.12.2026)
  'звуки': 'soundSet', // «Звуки: плата» – свой набор звуков сериала (sounds.js → SOUND_SETS)
};

// Название сцены из строки «== … ==» (уже без пробелов по краям) или null. То же, что /^==\s*(.+?)\s*==$/, но без
// перебора: на строке из тысяч пробелов то выражение вешало страницу (файл друга, 22.12.2026; тест T36)
export function sceneTitle(line) {
  if (line.length < 5 || !line.startsWith('==') || !line.endsWith('==')) return null;
  const inside = line.slice(2, -2), name = inside.trim();
  if (name) return /[\n\r\u2028\u2029]/.test(name) ? null : name;
  const gap = [...inside].filter((c) => !/[\n\r\u2028\u2029]/.test(c)); // одни пробелы: названием был последний из них
  return gap.length ? gap[gap.length - 1] : null;
}

// ext – расширение формата 2 (js/narrative/format.js → makeExt(), этап 1 сюжетного движка). Без него (null) и без
// строки «Формат: 2» в шапке разбор такой же, как раньше, байт в байт (тест T1 в тесты_движка.mjs)
export function parseStory(text, ext = null) {
  const story = {
    title: '', description: '', chatTitle: '', chatAvatar: '', type: '', me: '', lang: 'ru',
    characters: {}, charOrder: [], scenes: {}, sceneOrder: [],
  };
  const errors = [];
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  let mode = 'header';
  let scene = null;
  let lastMsg = null;

  const err = (ln, msg) => errors.push({ line: ln, msg });

  const addChar = (name, props = {}, ln = 0) => {
    if (BAD_NAMES.indexOf(name) >= 0) { err(ln, `Героя нельзя звать «${name}»: это служебное слово программы`); return null; }
    if (!ownKey(story.characters, name)) {
      story.characters[name] = { name, color: '', avatar: '', about: '', trust: 5, side: '', declared: false };
      story.charOrder.push(name);
    }
    Object.assign(story.characters[name], props);
    return story.characters[name];
  };

  const push = (node) => { scene.items.push(node); };

  for (let i = 0; i < lines.length; i++) {
    const ln = i + 1;
    const raw = lines[i];
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;

    // Новая сцена
    const sceneName = sceneTitle(line);
    if (sceneName !== null) {
      const key = sceneKey(sceneName);
      scene = { key, name: sceneName, items: [], line: ln };
      if (BAD_NAMES.indexOf(key) >= 0) err(ln, `Сцену нельзя назвать «${sceneName}»: это служебное слово программы`); // строки сцены не попадут в историю
      else {
        if (ownKey(story.scenes, key)) err(ln, `Сцена «${sceneName}» уже есть выше`);
        story.scenes[key] = scene;
        story.sceneOrder.push(key);
      }
      mode = 'scene';
      lastMsg = null;
      continue;
    }

    if (mode !== 'scene') {
      // формат 2: «Формат: 2», «Переменные:», «Флаги:», «До серии:»
      if (ext && ext.headerLine(line, ln, story, err)) continue;
      if (/^персонажи(?:\s*:)?\s*$/i.test(line)) { mode = 'chars'; continue; }
      if (mode === 'chars' && line.startsWith('-')) {
        const parts = line.replace(/^-\s*/, '').split('|').map((p) => p.trim());
        const name = parts.shift();
        if (!name) { err(ln, 'Нет имени персонажа'); continue; }
        const props = { declared: true };
        for (const p of parts) {
          if (p.toLowerCase() === 'я') { story.me = story.me || name; continue; }
          if (ext && ext.charPart(p, props, name, ln)) continue; // формат 2: «не в чате»
          const m = p.match(/^([^:]+):\s*(.*)$/);
          if (!m) { err(ln, `Не понял «${p}» у персонажа ${name}`); continue; }
          const k = m[1].trim().toLowerCase(), v = m[2].trim();
          if (k === 'цвет') props.color = v;
          else if (k === 'аватар') props.avatar = v.toLowerCase() === 'нет' ? '' : v;
          else if (k === 'о себе') props.about = v;
          else if (k === 'доверие') props.trust = clamp(parseInt(v, 10) || 0);
          else if (k === 'сторона') props.side = v.toLowerCase().startsWith('спр') ? 'right' : 'left';
          else err(ln, `Неизвестное свойство «${m[1]}» у персонажа ${name}`);
        }
        addChar(name, props, ln);
        continue;
      }
      const hm = line.match(/^([^:]+):\s*(.*)$/);
      if (hm && ownKey(HEADER_KEYS, hm[1].trim().toLowerCase())) {
        story[HEADER_KEYS[hm[1].trim().toLowerCase()]] = hm[2].trim();
        mode = 'header';
        continue;
      }
      // Если сцены ещё нет, а пошли сообщения, создаём сцену «начало» сами
      scene = { key: 'начало', name: 'начало', items: [], line: ln };
      story.scenes[scene.key] = scene;
      story.sceneOrder.push(scene.key);
      mode = 'scene';
    }

    // ---- Внутри сцены ----

    // Продолжение сообщения на новой строке
    if (line.startsWith('|')) {
      if (lastMsg && lastMsg.kind === 'text') lastMsg.text += '\n' + line.slice(1).trim();
      else if (lastMsg) lastMsg.text = (lastMsg.text ? lastMsg.text + '\n' : '') + line.slice(1).trim();
      else err(ln, 'Строка с «|» должна идти сразу после сообщения');
      continue;
    }

    // Кнопка выбора
    if (line.startsWith('?')) {
      const m = line.slice(1).match(/^\s*(\S(?:.*?\S)??|[^\S\n\r\u2028\u2029](?=[\n\r\u2028\u2029]*->))\s*->\s*(.+)$/);
      if (!m) { err(ln, 'У кнопки выбора нет перехода: нужно «? текст -> сцена»'); continue; }
      let last = scene.items[scene.items.length - 1];
      if (!last || last.t !== 'choice') { last = { t: 'choice', options: [], line: ln }; push(last); }
      if (last.options.length >= 4) err(ln, 'Больше 4 кнопок выбора подряд');
      // «Текст кнопки (пояснение)» – пояснение в скобках показывается мелко под кнопкой
      let label = m[1], desc = '';
      const pm = label.match(/^(.*?\S)\s*\(([^()]+)\)\s*$/);
      if (pm && pm[1]) { label = pm[1]; desc = pm[2].trim(); }
      last.options.push({ label, desc, text: label, target: sceneKey(m[2]), trust: [], flags: [], line: ln });
      lastMsg = null;
      continue;
    }

    // Уточнения к кнопке
    const dm = line.match(/^(текст|доверие|запомнить|пояснение|звук)\s*:\s*(.*)$/i);
    const lastNode = scene.items[scene.items.length - 1];
    if (dm && lastNode && lastNode.t === 'choice') {
      const opt = lastNode.options[lastNode.options.length - 1];
      const k = dm[1].toLowerCase(), v = dm[2].trim();
      if (k === 'текст') {
        if (v === '-') { opt.text = ''; opt.msgs = []; }
        else {
          // каждая строка «текст:» – отдельное сообщение героини; первая заменяет текст кнопки
          const node = parseSceneLine('Я: ' + v, ln, err, ext);
          if (!opt.msgs || !opt.msgsFromText) { opt.msgs = []; opt.msgsFromText = true; }
          if (node && node.t === 'msg') opt.msgs.push(node);
          opt.text = opt.msgs.length ? opt.msgs[0].text : v;
        }
      }
      else if (k === 'пояснение') opt.desc = v;
      else if (k === 'доверие') {
        for (const part of v.split(',')) {
          const tm = part.trim().match(/^(\S(?:.*?\S)??)\s*([+-]\d+)$/);
          if (tm) opt.trust.push({ who: tm[1].trim(), delta: parseInt(tm[2], 10) });
          else err(ln, `Не понял доверие «${part.trim()}» (нужно «Имя +1»)`);
        }
      } else if (k === 'запомнить') {
        v.split(',').map((s) => s.trim()).filter(Boolean).forEach((f) => opt.flags.push(f));
      } else if (k === 'звук') {
        // звук в момент, когда Ира отправляет сообщения этой кнопки (щелчок камеры, стук в ответ)
        opt.sounds = (opt.sounds || []).concat(v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
      }
      continue;
    }
    // формат 2: «запомнится:», «меняет:», «голосование:», «код:» под кнопкой
    if (ext && lastNode && lastNode.t === 'choice' && ext.choiceKey(line, lastNode, ln, err)) continue;

    const node = parseSceneLine(line, ln, err, ext);
    if (!node) continue;
    push(node);
    lastMsg = (node.t === 'msg' || node.t === 'author') ? node : (node.t === 'cond' && node.node.t === 'msg' ? node.node : null);
  }

  // ---- Проверки и доводка ----
  if (!story.title) err(0, 'Нет строки «Название: …» в начале файла');
  if (!story.sceneOrder.length) err(0, 'В истории нет ни одной сцены (строка вида «== начало ==»)');

  const speakers = new Set();
  const visit = (n) => {
    if (n.t === 'msg') speakers.add(n.who);
    if (n.t === 'cond') visit(n.node);
  };
  for (const key of story.sceneOrder) {
    for (const n of story.scenes[key].items) {
      visit(n);
      const targets = [];
      if (n.t === 'jump') targets.push(n);
      if (n.t === 'choice') targets.push(...n.options);
      for (const tg of targets) {
        if (!ownKey(story.scenes, tg.target)) err(tg.line, `Нет сцены «${tg.target}» (нужна строка «== ${tg.target} ==»)`);
      }
    }
  }
  if (!story.me) {
    // Если главный герой не указан, считаем им того, кто пишет «Я:»
    story.me = 'Я';
  }
  for (const who of speakers) {
    if (who === 'Я') continue;
    if (!ownKey(story.characters, who)) addChar(who);
  }
  if (!ownKey(story.characters, story.me) && story.me !== 'Я') addChar(story.me);

  let pi = 0;
  for (const name of story.charOrder) {
    const c = story.characters[name];
    if (!c.color) c.color = PALETTE[pi++ % PALETTE.length];
    if (!c.side) c.side = name === story.me ? 'right' : 'left';
  }

  story.others = story.charOrder.filter((n) => n !== story.me);
  if (!story.type) story.type = story.others.length > 1 ? 'группа' : 'личный';
  story.isGroup = story.type.toLowerCase().startsWith('гр');
  if (!story.chatTitle) story.chatTitle = story.isGroup ? story.title : (story.others[0] || story.title);

  // Серии: «Сериал: Светлый» + «Серия: 2», или название вида «Светлый. Серия 2: Вежливые»
  if (!story.series || !story.episode) {
    const sm2 = story.title.match(/^((?:.*?[^\s.,:—-])??)[\s.,:—-]*серия\s*(\d+)/i);
    if (sm2 && sm2[1].trim()) {
      story.series = story.series || sm2[1].trim();
      story.episode = story.episode || sm2[2];
    }
  }
  story.episode = parseInt(story.episode, 10) || 0;
  if (!story.episode) story.series = '';

  if (ext) ext.finish(story, errors);
  return { story, errors };
}

const clamp = (n) => Math.max(0, Math.min(10, n));

function parseCond(s, ln, err, ext) {
  s = s.trim();
  if (ext) { const c = ext.cond(s, ln, err); if (c) return c; }
  const tm = s.match(/^доверие\s+(\S(?:.*?\S)??|[^\S\n\r\u2028\u2029](?=[\n\r\u2028\u2029]*[><=]))\s*(>=|<=|>|<|=)\s*(-?\d+)$/i);
  if (tm) return { type: 'trust', who: tm[1].trim(), op: tm[2], value: parseInt(tm[3], 10) };
  const nm = s.match(/^не\s+(\S+)$/i);
  if (nm) return { type: 'flag', name: nm[1], neg: true };
  if (/^\S+$/.test(s)) return { type: 'flag', name: s, neg: false };
  err(ln, `Не понял условие «${s}»`);
  return { type: 'flag', name: s, neg: false };
}

// Выражения ниже записаны так, чтобы строка из тысяч пробелов не вешала страницу (файл друга, тест T40): кусок текста
// начинается и кончается не пробелом – «\S(?:.*?\S)??», а не «.+?\s*». Разбор тот же, что у прежних выражений
function parseSceneLine(line, ln, err, ext) {
  // Переход
  let m = line.match(/^->\s*(.+)$/);
  if (m) return { t: 'jump', target: sceneKey(m[1]), line: ln };

  // Условие
  m = line.match(/^если\s+(.*)$/i);
  if (m) {
    const rest = m[1];
    const iArrow = rest.indexOf('->');
    const iColon = rest.indexOf(':');
    if (iArrow >= 0 && (iColon < 0 || iArrow < iColon)) {
      return { t: 'jump', target: sceneKey(rest.slice(iArrow + 2)), cond: parseCond(rest.slice(0, iArrow), ln, err, ext), line: ln };
    }
    if (iColon >= 0) {
      const inner = parseSceneLine(rest.slice(iColon + 1).trim(), ln, err, ext);
      if (!inner) return null;
      return { t: 'cond', cond: parseCond(rest.slice(0, iColon), ln, err, ext), node: inner, line: ln };
    }
    err(ln, 'После «если …» нужно «-> сцена» или «: сообщение»');
    return null;
  }

  // Команда в квадратных скобках
  // без «]» в конце – не команда: сразу дальше, иначе строка из тысяч «[» вешает страницу (T36)
  m = line.endsWith(']') && line.match(/^\[\s*([^\s\]]+)\s*((?:\S(?:.*?\S)??)??)\s*\]$/);
  if (m) {
    const cmd = m[1].toLowerCase(), arg = m[2];
    // формат 2: [погиб …], [страх Вики +2], [голосование …] и другие; undefined – команда не из формата 2
    if (ext) { const r = ext.command(cmd, arg, ln, err); if (r !== undefined) return r; }
    switch (cmd) {
      case 'время': return { t: 'time', value: arg, line: ln };
      case 'дата': return { t: 'date', text: arg, line: ln };
      case 'система': return { t: 'system', text: arg, line: ln };
      // [автор Текст…] – «слова автора»: одно большое сообщение без отправителя (история хозяина в «Новогоднем доме» 3,
      // Виталик 19.12.2026). Новые абзацы – строками «| текст», пустой абзац – строка «|»
      case 'автор': return { t: 'author', text: arg, line: ln };
      // [звонок Мама ❤️ · 1986] – входящий звонок сверху экрана, как на iPhone: имя, номер, вибрация.
      // Следующий выбор показывается кнопками звонка: 1-й вариант – зелёная «принять», 2-й – красная «отклонить».
      case 'звонок': {
        const [name, ...rest] = arg.split(/\s·\s+/).map((x) => x.trimEnd());
        return { t: 'call', name: name || '', number: rest.join(' · '), line: ln };
      }
      // [голос 🚪 За дверью · голос мамы | файл.mp3 | Текст] – голос, который герои СЛЫШАТ (не сообщение):
      // чёрное облако посередине, текст проявляется по буквам. Звука нет (решение 01.12.2026: голоса Ира озвучивает сама);
      // файл в строке можно написать, но он не играет.
      case 'голос': {
        const parts = arg.split(/\s\|\s+/).map((x) => x.trimEnd());
        if (parts.length < 2) { err(ln, 'Голос: нужно «[голос Где · чей | файл.mp3 | текст]» или «[голос Где | текст]»'); return null; }
        const label = parts.shift();
        const file = /\.(mp3|ogg|wav|m4a)$/i.test(parts[0]) && parts.length > 1 ? parts.shift() : '';
        return { t: 'voice', label, file, text: parts.join(' | '), line: ln };
      }
      case 'печатает': return { t: 'typing', sec: parseFloat(arg.replace(',', '.').match(/[\d.]+/)?.[0] || '2'), line: ln };
      case 'звук': return { t: 'sound', name: arg.toLowerCase(), line: ln };
      case 'эффект': return { t: 'effect', name: arg.toLowerCase(), line: ln };
      case 'доверие': {
        const tm = arg.match(/^(\S(?:.*?\S)??)\s*([+-]\d+)$/);
        if (!tm) { err(ln, 'Нужно «[доверие Имя +1]»'); return null; }
        return { t: 'trust', who: tm[1].trim(), delta: parseInt(tm[2], 10), line: ln };
      }
      case 'запомнить': return { t: 'flag', name: arg, on: true, line: ln };
      case 'забыть': return { t: 'flag', name: arg, on: false, line: ln };
      case 'конец': return { t: 'end', title: arg, line: ln };
      case 'вибрация': {
        const ms = parseInt(arg, 10);
        return { t: 'vibrate', pattern: ms > 0 ? [Math.min(ms, 3000)] : [400, 150, 400], line: ln };
      }
      case 'фон': return { t: 'bg', file: /^нет$/i.test(arg) ? '' : arg, line: ln };
      // [переход Посёлок Светлый · 16:41] – затемнение между сценами с названием места и временем
      case 'переход': return { t: 'transition', text: arg, line: ln };
      // [очистить чат] – всё, что было в ленте, исчезает (например, после хука «из будущего» история идёт с начала)
      case 'очистить': return { t: 'clear', line: ln };
      // [чат Неизвестный · был(а) недавно] – открыть личный чат с героем: шапка меняется, лента у личного чата своя.
      // [чат группа] – вернуться в общий чат (его лента на месте)
      case 'чат': {
        const parts = arg.split('·').map((x) => x.trim());
        const title = /^(группа|общий)?$/i.test(parts[0]) ? '' : parts[0];
        return { t: 'room', title, sub: parts[1] || '', line: ln };
      }
      // [закрепить] или [закрепить Аня] – закрепить последнее сообщение; [открепить]
      case 'закрепить': return { t: 'pin', who: arg, line: ln };
      case 'открепить': return { t: 'unpin', line: ln };
      // [изменить Аня: новый текст] – Аня исправляет своё последнее сообщение
      case 'изменить': {
        const em = arg.match(/^([^:]+):\s*(.+)$/);
        if (!em) { err(ln, 'Нужно «[изменить Имя: новый текст]»'); return null; }
        return { t: 'edit', who: em[1].trim(), text: em[2], line: ln };
      }
      case 'реакция': {
        // [реакция Аня 😱] – последний «кусок» строки это эмодзи, перед ним имя
        const rm = arg.match(/^(\S(?:.*?\S)??)\s+(\S+)$/u);
        if (!rm) { err(ln, 'Нужно «[реакция Имя 😱]»'); return null; }
        return { t: 'react', who: rm[1].trim(), emoji: rm[2], line: ln };
      }
      default:
        err(ln, `Неизвестная команда «[${m[1]}]»`);
        return null;
    }
  }

  // Сообщение «Имя: текст»
  const ci = line.indexOf(':');
  if (ci > 0 && ci <= 40) {
    const who = line.slice(0, ci).trim();
    let body = line.slice(ci + 1).trim();
    const msg = { t: 'msg', who, kind: 'text', text: body, file: '', line: ln };
    // Пометки в начале сообщения (можно несколько): [ответ Имя], [переслано Имя], [изменено]
    for (;;) {
      let pm = body.match(/^\[\s*ответ\s+([^\]\s](?:[^\]]*[^\]\s])?|\s(?=\]))\s*\]\s*/i);
      if (pm) { msg.replyTo = pm[1]; body = body.slice(pm[0].length); continue; }
      pm = body.match(/^\[\s*переслано(?:\s+от)?\s+([^\]\s](?:[^\]]*[^\]\s])?|\s(?=\]))\s*\]\s*/i);
      if (pm) { msg.forwarded = pm[1]; body = body.slice(pm[0].length); continue; }
      pm = body.match(/^\[\s*изменено\s*\]\s*/i);
      if (pm) { msg.edited = true; body = body.slice(pm[0].length); continue; }
      // [удалит] или [удалит 3] – сообщение видно N секунд (по умолчанию 2), потом на его месте «Сообщение удалено»
      pm = body.match(/^\[\s*удалит(?:ь)?(?:\s+через)?(?:\s+(\d+(?:[.,]\d+)?))?(?:\s*(?:(?:с|сек)\.?|\.))?\s*\]\s*/i);
      if (pm) { msg.vanish = pm[1] ? parseFloat(pm[1].replace(',', '.')) : 2; body = body.slice(pm[0].length); continue; }
      break;
    }
    msg.text = body;
    // [фото скрыто файл] – размытое фото, открывается нажатием; [фото скрыто! файл] – страшное открытие
    let bm = body.match(/^\[\s*фото\s+скрыто(!?)\s+([^\]\s](?:[^\]]*[^\]\s])?|\s(?=\]))\s*\]\s*(.*)$/i);
    if (bm) { msg.kind = 'photo'; msg.hidden = bm[1] ? 'scary' : 'soft'; msg.file = bm[2]; msg.text = bm[3]; return msg; }
    bm = body.match(/^\[\s*фото\s+([^\]\s](?:[^\]]*[^\]\s])?|\s(?=\]))\s*\]\s*(.*)$/i);
    if (bm) { msg.kind = 'photo'; msg.file = bm[1]; msg.text = bm[2]; return msg; }
    // [аудио файл.mp3] или [голосовое файл.mp3] – голосовое сообщение (кнопка ▶, полоски, длительность)
    bm = body.match(/^\[\s*(?:аудио|голосовое)\s+([^\]\s](?:[^\]]*[^\]\s])?|\s(?=\]))\s*\]\s*(.*)$/i);
    if (bm) { msg.kind = 'audio'; msg.file = bm[1]; msg.text = bm[2]; return msg; }
    bm = body.match(/^\[\s*видео\s+([^\]\s](?:[^\]]*[^\]\s])?|\s(?=\]))\s*\]\s*(.*)$/i);
    if (bm) { msg.kind = 'video'; msg.file = bm[1]; msg.text = bm[2]; return msg; }
    bm = body.match(/^\[\s*стикер\s+([^\]\s](?:[^\]]*[^\]\s])?|\s(?=\]))\s*\]\s*$/i);
    if (bm) { msg.kind = 'sticker'; msg.file = bm[1]; msg.text = ''; return msg; }
    if (/^\[\s*удалено\s*\]$/i.test(body)) { msg.kind = 'deleted'; msg.text = ''; return msg; }
    if (!body) { err(ln, `Пустое сообщение у «${who}»`); return null; }
    return msg;
  }

  err(ln, `Не понял строку: «${line.slice(0, 60)}»`);
  return null;
}
