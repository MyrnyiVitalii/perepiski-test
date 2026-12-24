// Меню «…» и правой кнопки у строки сцены (K4, первая часть; правила экранов 3, макет 07A): какие строки меню подходят
// пункту и какую правку делает каждая. Порядок групп всегда один: свои действия | «Добавить выше», «Добавить ниже»,
// «Передвинуть» | «Копировать», «Сделать копию рядом» | «Удалить». Что не подходит – не показываем, порядок не меняем.
// Правки – те же, что у ядра K1 (setItem, insertItem, moveItem, removeItem); удаление оставляет заметки для Claude.
// Чистый модуль: без страницы и без node:*.
import { kindOf, innerNode } from './kinds.js';
import { addKinds, addIdOf } from './addkinds.js';
import { chapterRef } from './chapterwords.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const TIME_RE = /^\d{1,2}:\d{2}$/;

// Тот же пункт с другими полями внутри условия «если …» (условие и вид остаются)
function withInner(node, fields) {
  if (node && node.t === 'cond') { const c = Object.assign({}, node, { node: withInner(node.node, fields) }); delete c.line; return c; }
  const n = Object.assign({}, node, fields);
  delete n.line;
  return n;
}
const bare = (node) => withInner(node, {});
// Другой пункт на месте старого: условие «если …» старого остаётся (для «Заменить на другое»)
export function wrapLike(node, inner) {
  if (node && node.t === 'cond') { const c = Object.assign({}, node, { node: wrapLike(node.node, inner) }); delete c.line; return c; }
  const n = Object.assign({}, inner);
  delete n.line;
  return n;
}

// Кто писал последним выше места after (для «Добавить …» – как в правилах экранов 7); нет – первый герой, кроме «я»
export function lastWriter(story, key, after) {
  const items = story.scenes[key].items;
  for (let i = after; i >= 0; i--) { const n = innerNode(items[i]); if (n && n.t === 'msg' && n.who) return n.who; }
  const heroes = Object.keys(story.characters || {});
  return heroes.find((x) => x !== story.me) || heroes[0] || '';
}

// Готовые правки: L – sceneItems() сцены { head, items }, scene – имя сцены (как в файле)
export const rowOps = {
  insert: (L, scene, after, node) => ({ op: 'insertItem', at: { scene, after }, expect: after < 0 ? L.head.expect : L.items[after].expect, node }),
  set: (L, scene, i, node) => ({ op: 'setItem', at: { scene, item: i }, expect: L.items[i].expect, node }),
  // в другую сцену: to – её имя, L2 – её sceneItems()
  move: (L, scene, i, after, to, L2) => {
    const T = L2 || L;
    return { op: 'moveItem', at: { scene, item: i }, expect: L.items[i].expect, to: { scene: to || scene, after }, toExpect: after < 0 ? T.head.expect : T.items[after].expect };
  },
  remove: (L, scene, i) => ({ op: 'removeItem', at: { scene, item: i }, expect: L.items[i].expect, keepComments: true }), // заметки Claude он не видит – остаются
};
export const placeOk = (L, after) => (after < 0 ? L.head : L.items[after]) && (after < 0 ? L.head : L.items[after]).can.after;

// Строки меню пункта i. clip – скопированный пункт (узел) или null; itemsOf(имя сцены) → sceneItems() другой сцены
// (для «Передвинуть» в другую сцену; нет – только выше и ниже).
// → [[{ act, label, key?, danger?, op? | ask? | list? | edit? }]] – группы; пустые группы убраны
//   op – правка сразу; edit – открыть поле слов; ask – спросить строку ({ label, value, make(v) → op | { error } });
//   list – подменю [{ label, op | replace }]; add – новое сообщение (поле): { after, who }; replace – вид из меню «+» для формы
export function rowActions(story, key, L, i, clip, itemsOf) {
  const it = L && L.items[i];
  const node = story.scenes[key] && story.scenes[key].items[i];
  if (!it || !node) return [];
  const scene = story.scenes[key].name, n = innerNode(node), k = kindOf(n);
  const mine = [], place = [], copy = [], del = [];
  // свои действия
  if (it.can.text && typeof it.words === 'string') mine.push({ act: 'edit', label: 'Изменить слова', key: 'Enter', edit: true });
  // «Заменить на другое»: виды меню «+»; текущий отмечен. Не у кнопок, конца, голосования и того, что окно не добавляет
  const cur = addIdOf(node);
  if (it.can.set && cur) mine.push({ act: 'replace', label: 'Заменить на другое', list: addKinds(story).map((x) => ({ act: 'replace', label: x.label + (x.id === cur ? ' (сейчас)' : ''), replace: x.id })) });
  if (n.t === 'time' && it.can.set) {
    mine.push({ act: 'time', label: 'Изменить время', key: 'Enter', ask: { label: 'Время', value: n.value, make: (v) => timeOp(v, () => rowOps.set(L, scene, i, withInner(node, { value: v }))) } });
  }
  if (n.t === 'msg' && it.can.set) {
    const heroes = Object.keys(story.characters || {}).filter((x) => x !== n.who);
    if (heroes.length) mine.push({ act: 'who', label: 'Кто пишет', list: heroes.map((x) => ({ label: x, op: rowOps.set(L, scene, i, withInner(node, { who: x })) })) });
  }
  if (k && k.id !== 'time' && n.t !== 'choice') {
    // «Время» перед строкой: уже стоит – поменять его, нет – поставить
    const prev = i > 0 ? innerNode(story.scenes[key].items[i - 1]) : null;
    if (prev && prev.t === 'time' && L.items[i - 1].can.set && story.scenes[key].items[i - 1].t !== 'cond') {
      mine.push({ act: 'time', label: 'Время', ask: { label: 'Время перед этой строкой', value: prev.value, make: (v) => timeOp(v, () => rowOps.set(L, scene, i - 1, { t: 'time', value: v })) } });
    } else if (placeOk(L, i - 1)) {
      mine.push({ act: 'time', label: 'Время', ask: { label: 'Время перед этой строкой', value: '', make: (v) => timeOp(v, () => rowOps.insert(L, scene, i - 1, { t: 'time', value: v })) } });
    }
  }
  // «Ответ на сообщение»: чьё сообщение цитируется; «Без ответа» – убрать цитату
  if (n.t === 'msg' && n.kind !== 'deleted' && it.can.set) {
    const list = Object.keys(story.characters || {}).filter((x) => x !== n.replyTo).map((x) => ({ label: x, op: rowOps.set(L, scene, i, withInner(node, { replyTo: x })) }));
    if (n.replyTo) list.push({ label: 'Без ответа', op: rowOps.set(L, scene, i, withInner(node, { replyTo: '' })) });
    if (list.length) mine.push({ act: 'reply', label: 'Ответ на сообщение', list });
  }
  // место
  if (placeOk(L, i - 1)) place.push({ act: 'add-above', label: 'Добавить выше', add: { after: i - 1, who: lastWriter(story, key, i - 1) } });
  if (placeOk(L, i)) place.push({ act: 'add-below', label: 'Добавить ниже', add: { after: i, who: lastWriter(story, key, i) } });
  if (it.can.move && k && k.id !== 'end') {
    const moves = [];
    if (i > 0 && placeOk(L, i - 2)) moves.push({ act: 'up', label: 'Выше', key: 'Alt + ↑', op: rowOps.move(L, scene, i, i - 2) });
    if (i + 1 < L.items.length && placeOk(L, i + 1)) moves.push({ act: 'down', label: 'Ниже', key: 'Alt + ↓', op: rowOps.move(L, scene, i, i + 1) });
    // в другую сцену – в конец, на последнее место, куда можно (перед кнопками, переходом или концом)
    if (typeof itemsOf === 'function' && n.t !== 'choice') {
      for (const k2 of story.sceneOrder) {
        if (k2 === key) continue;
        const name = story.scenes[k2].name, L2 = itemsOf(name);
        if (!L2) continue;
        let after = L2.items.length - 1;
        while (after >= -1 && !placeOk(L2, after)) after--;
        if (after >= -1) moves.push({ act: 'to-scene', label: `В главу ${chapterRef(story, k2)}`, op: rowOps.move(L, scene, i, after, name, L2) });
      }
    }
    if (moves.length) place.push({ act: 'move', label: 'Передвинуть', key: 'Alt + ↑ ↓', list: moves });
  }
  // копия: пункты, которые можно вставить заново (не кнопки, не голосование, не конец)
  const copyable = it.can.set && k && k.id !== 'end';
  if (copyable) copy.push({ act: 'copy', label: 'Копировать', key: 'Ctrl + C', clip: bare(node) });
  if (copyable && placeOk(L, i)) copy.push({ act: 'dup', label: 'Сделать копию рядом', key: 'Ctrl + D', op: rowOps.insert(L, scene, i, bare(node)) });
  if (clip && placeOk(L, i)) copy.push({ act: 'paste', label: 'Вставить ниже', key: 'Ctrl + V', op: rowOps.insert(L, scene, i, clip) });
  if (it.can.remove) del.push({ act: 'delete', label: 'Удалить', key: 'Delete', danger: true, op: rowOps.remove(L, scene, i) });
  return [mine, place, copy, del].filter((g) => g.length);
}

// Время «00:13»: проверяем сами, чтобы ответить простыми словами
function timeOp(v, make) {
  const s = String(v == null ? '' : v).trim();
  if (!TIME_RE.test(s)) return { error: 'Время пишется так: 00:13' };
  const [hh, mm] = s.split(':').map(Number);
  if (hh > 23 || mm > 59) return { error: 'Такого времени нет – часы до 23, минуты до 59' };
  return make(s);
}

// Новое простое сообщение после after
export function addOp(L, scene, after, who, text) {
  return rowOps.insert(L, scene, after, { t: 'msg', who, kind: 'text', text });
}

// Найти строку меню по act (для клавиш): первая подходящая
export function findAct(groups, act) {
  for (const g of groups) for (const a of g) { if (a.act === act) return a; if (a.list) for (const b of a.list) if (b.act === act) return b; }
  return null;
}
export { own };
