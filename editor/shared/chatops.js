// Карточка «Чат» (техзадание 23, пункт 5): название и картинка чата – строки «Чат: …» и «Аватар чата: …» в шапке серии, одной
// правкой { op: 'chat', at: {}, title?, avatar? } и одним «Шаг назад». Пустое название убирает строку: личка снова зовётся
// именем собеседника, общий чат – названием истории. У вышедшей серии можно: по этим строкам у зрителей ничего не хранится.
// Чистый модуль: без страницы и без node:*.
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const SCENE_RE = /^==(.*)==$/, KEY = { title: /^\s*чат\s*:\s*(.*?)\s*$/i, avatar: /^\s*аватар чата\s*:\s*(.*?)\s*$/i };
export const MAX_CHAT = 60, MAX_FILE = 200;

// Что написано в шапке → { title, avatar – слова или '', at: { title, avatar } – номера строк с 0 или -1 }
export function chatHead(lines) {
  const out = { title: '', avatar: '', at: { title: -1, avatar: -1 } };
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].text;
    if (SCENE_RE.test(t.trim())) break;
    for (const k of ['title', 'avatar']) { const m = KEY[k].exec(t); if (m) { out[k] = m[1]; out.at[k] = i; } }
  }
  return out;
}
// новая строка встаёт рядом со своими: название – после «Тип:», «Серия:»…, картинка – после названия чата
const AFTER = { title: ['тип', 'серия', 'сериал', 'формат', 'название'], avatar: ['чат', 'тип', 'серия', 'сериал', 'формат', 'название'] };
function placeFor(lines, key) {
  for (const w of AFTER[key]) for (let i = 0; i < lines.length && !SCENE_RE.test(lines[i].text.trim()); i++) if (lines[i].text.trim().toLowerCase().replace(/\s*:.*$/, '') === w && lines[i].text.includes(':')) return i;
  return -1;
}
const fallback = (st) => (st.isGroup ? st.title : (st.others || [])[0] || st.title);

export function chatOps(H) {
  const { refuse, build, checkLines } = H;
  function chat(engine, doc, parsed, op) {
    if (!isObj(op.at) || (op.title === undefined && op.avatar === undefined)) return refuse('op', 'Такую правку редактор пока не умеет');
    const now = chatHead(doc.lines), repl = new Map(), del = new Set(), ins = new Map();
    const put = (key, name, val) => {
      const i = now.at[key];
      if (i >= 0) { if (val) { if (val !== now[key]) repl.set(i, `${name}: ${val}`); } else del.add(i); return true; }
      if (!val) return true;
      const p = placeFor(doc.lines, key);
      if (p < 0) return false;
      ins.set(p, (ins.get(p) || []).concat([{ text: `${name}: ${val}` }]));
      return true;
    };
    if (op.title !== undefined) {
      if (typeof op.title !== 'string' || /[\r\n]/.test(op.title)) return refuse('op', 'Название чата – одной строкой');
      if (op.title.trim().length > MAX_CHAT) return refuse('name', `Название чата длинное – оставьте до ${MAX_CHAT} букв`);
      if (!put('title', 'Чат', op.title.trim())) return refuse('op', 'Такую правку редактор пока не умеет');
    }
    if (op.avatar !== undefined) {
      if (typeof op.avatar !== 'string' || op.avatar.length > MAX_FILE || /[|\r\n[\]]/.test(op.avatar)) return refuse('op', 'Непонятное имя файла картинки');
      if (!put('avatar', 'Аватар чата', op.avatar.trim())) return refuse('op', 'Такую правку редактор пока не умеет');
    }
    if (!repl.size && !del.size && !ins.size) return refuse('same', 'Ничего не изменилось');
    const no = checkLines([...repl.values(), ...[...ins.values()].flat().map((x) => x.text)]);
    if (no) return no;
    return build(doc, { repl, del, ins }, { kind: 'chat', title: op.title === undefined ? undefined : op.title.trim(), avatar: op.avatar === undefined ? undefined : op.avatar.trim() });
  }
  return { chat };
}

// Проверка после правки: разбор нового текста = прежний, где у чата новое название и картинка
export function chatGuard(oldParsed, newParsed, step, X) {
  const problems = [], info = step.info, exp = X.remapLines(oldParsed.story, X.fwd);
  if (info.title !== undefined) exp.chatTitle = info.title || fallback(oldParsed.story);
  if (info.avatar !== undefined) exp.chatAvatar = info.avatar;
  const where = X.firstDiff(exp, newParsed.story);
  if (where) problems.push({ code: 'model', msg: 'Такое название программа прочитает не так, как написано, – напишите по-другому', path: where });
  const bad = X.errorDiff(oldParsed.errors, newParsed.errors, X.map).added;
  if (bad.length) problems.push({ code: 'line', msg: 'С этой правкой в тексте появится ошибка: ' + bad[0].msg });
  return { ok: !problems.length, problems };
}
