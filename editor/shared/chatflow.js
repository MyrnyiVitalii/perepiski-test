// Какой чат открыт у каждой строки сцены (техзадание 17, раздел Д): общий или личный. Правило – как у читалки (js/engine.js):
// строка «[чат Имя · подпись]» открывает личный чат, «[чат группа]» – снова общий; ни переход, ни выбор чат не меняют.
// Строка «если …» может сработать, а может нет – дальше возможны оба чата (mixed).
// Здесь же – какие строки вставить, чтобы сообщение встало в нужный чат, а остальные остались в своих, и что убрать вместе
// с последним сообщением личного чата. Сами правки делает ядро (insertItem, removeItem).
// [удалили из группы Рома] (план 16): общий чат главному герою больше не виден, пока не вернут – ему пишут только лично;
// обе строки («удалили», «вернули») стоят в общем чате и открывают его.
// Чистый модуль: без страницы и без node:*. '' – общий чат.
import { flowOf } from './bgflow.js';
import { innerNode } from './kinds.js';

const SEP = '\u0001';
const OUT = '\u0004'; // значение места: «имя · подпись» чата, а вне общего чата – ещё и кто удалил
const WHO = '\u0005'; // и – только где это важно (friends ниже) – кто уже написал сам и кто погиб
const val = (n) => (n.title ? n.title + SEP + (n.sub || '') : '');
export const roomPart = (v) => String(v || '').split(OUT)[0];
export const outOf = (v) => (String(v || '').split(OUT)[1] || '').split(WHO)[0];
export const titleOf = (v) => roomPart(v).split(SEP)[0];
const subOf = (v) => roomPart(v).split(SEP)[1] || '';
// что строка делает с чатом: функция «было → стало» или null
const move = (x) => {
  if (x.t === 'room') return (v) => val(x) + (outOf(v) ? OUT + outOf(v) : '');
  if (x.t === 'removed') return (v) => (outOf(v) ? v : OUT + (x.who || '?')); // второй раз не удаляют – и чат тот же
  if (x.t === 'returned') return (v) => (outOf(v) ? '' : v);
  return null;
};
// Удалить можно, только если есть кому написать лично (js/narrative/runner.js, friends): иначе откроется общий чат – и всё.
// Обычно такой герой есть всегда. Если нет – незнакомцы, погибшие – следим, кто уже написал и кто жив → правило или null
function friendsRule(story) {
  const main = (n) => n === story.me || n === 'Я', all = (story.charOrder || []).filter((n) => story.characters[n].declared && !main(n)), die = new Set((story.before || []).filter((e) => e && e.op === 'kill').map((e) => e.who));
  const kills = (o) => (o.effects || []).filter((e) => e.op === 'kill').map((e) => e.who);
  let group = (story.before || []).some((e) => e && e.op === 'removed');
  for (const k of story.sceneOrder || []) for (const n of story.scenes[k].items) { const x = innerNode(n); if (!x) continue; if (x.t === 'removed') group = true; else if (x.t === 'kill') die.add(x.who); else if (x.t === 'choice') for (const o of x.options) for (const w of kills(o)) die.add(w); }
  const known = (n) => !story.characters[n].stranger || story.episode > 1; // дальше первой серии знакомство могло быть раньше
  if (!story.isGroup || !group || all.some((n) => known(n) && !die.has(n))) return null;
  // список: «+имя» – написал сам, «-имя» – погиб
  const list = (v) => { const s = String(v || '').split(WHO)[1]; return s ? s.split(SEP) : []; };
  const join = (room, who, l) => room + (who || l.length ? OUT + who : '') + (l.length ? WHO + l.join(SEP) : '');
  const add = (w) => (v) => { const l = list(v); return l.includes(w) ? v : join(roomPart(v), outOf(v), l.concat(w).sort()); };
  const friend = (v) => { const l = list(v); return all.some((n) => !l.includes('-' + n) && (known(n) || l.includes('+' + n))); };
  const rule = (x) => {
    if (x.t === 'room') return (v) => join(val(x), outOf(v), list(v));
    if (x.t === 'removed') return (v) => (outOf(v) ? v : join('', friend(v) ? x.who || '?' : '', list(v)));
    if (x.t === 'returned') return (v) => (outOf(v) ? join('', '', list(v)) : v);
    if (x.t === 'kill') return add('-' + x.who);
    if (x.t === 'msg' && all.includes(x.who) && !known(x.who)) return (v) => (outOf(v) && !titleOf(v) ? v : add('+' + x.who)(v));
    return null;
  };
  rule.opt = (o) => { const l = kills(o); return l.length ? (v) => l.reduce((a, w) => add('-' + w)(a), v) : null; };
  rule.first = (v) => [...die].filter((w) => (story.before || []).some((e) => e && e.op === 'kill' && e.who === w)).reduce((a, w) => add('-' + w)(a), v);
  return rule;
}
// писать лично может быть некому: тогда и чужое первое сообщение, и гибель решают, сработает ли «удалили»
export const lonely = (story) => !!friendsRule(story);
const beforeOut = (story) => { const e = (story.before || []).find((x) => x && x.op === 'removed'); return e ? OUT + (e.who || '?') : ''; };
const uniq = (l) => [...new Set(l)];
const isRoom = (n) => !!n && n.t === 'room'; // без «если …»
const isEvent = (n) => !!n && (n.t === 'removed' || n.t === 'returned');
// сработает ли «удалили» или «вернули» на этом месте наверняка: второй раз подряд ничего не происходит
const fires = (n, now) => isEvent(n) && now.length > 0 && now.every((v) => !!outOf(v) === (n.t === 'returned'));

// Чаты по серии. Сочетаний «кто написал, кто погиб» больше предела (bgflow.js, MAX_VALUES) – big: тогда правило простое,
// «удалили» срабатывает всегда, а сами строки «удалили» и «вернули» не трогаем (samePaths)
const runs = new WeakMap(); // разобранная серия не меняется – второй раз не считаем
function runOf(story) {
  let r = runs.get(story);
  if (r) return r;
  const rule = friendsRule(story), exact = rule && flowOf(story, rule, '', rule.first(beforeOut(story)), true);
  const f = exact && !exact.big ? exact : flowOf(story, move, '', beforeOut(story));
  r = { scenes: f.scenes, big: !!f.big || f !== exact && !!rule };
  runs.set(story, r);
  return r;
}
// Путей так много, что строки «удалили» и «вернули» в этой серии не ставят, не переносят и не убирают
export const tangled = (story) => runOf(story).big;

// → { scenes: Map(ключ → { start, rows: Map(пункт → [чаты]), end }), any – в серии есть личные чаты, group – переписка группы,
//     big – посчитано простым правилом }
export function chatFlow(story) {
  const f = runOf(story);
  const any = (story.sceneOrder || []).some((k) => story.scenes[k].items.some((n) => { const x = innerNode(n); return !!x && x.t === 'room'; }));
  return { scenes: f.scenes, any, group: !!story.isGroup, start: beforeOut(story), big: f.big };
}
// Чат на месте «после пункта after» (-1 – начало сцены) → [названия]; больше одного – зависит от прошлых решений
const valsAt = (flow, key, after) => { const s = flow.scenes.get(key); return !s ? [''] : after < 0 ? s.start : s.rows.get(after) || s.end; };
export const chatAt = (flow, key, after) => uniq(valsAt(flow, key, after).map(titleOf));
// Вне общего чата на этом месте: '' – нет, 'all' – да, 'some' – зависит от прошлых решений; who – кто удалил
export function outAt(flow, key, after) {
  const l = valsAt(flow, key, after).map(outOf), n = l.filter(Boolean);
  return { out: !n.length ? '' : n.length === l.length ? 'all' : 'some', who: uniq(n) };
}
// Знаком ли главный герой с who на этом месте: незнакомцу («не знакомы») – только после того, как тот написал сам.
// Хотя бы на одном пути написал – знакомы; у следующих серий знакомство могло быть раньше (точно скажет проверка, U3)
export function knowsAt(story, key, after, who) {
  const c = Object.prototype.hasOwnProperty.call(story.characters || {}, who) ? story.characters[who] : null;
  if (!c || !c.stranger || story.episode > 1) return true;
  return valsAt(flowOf(story, (x) => (x.t === 'msg' && x.who === who ? '1' : null), ''), key, after).includes('1');
}
// Строки, которых зритель не увидит: сообщения, реакции, правки и закреп в общем чате, пока главного героя там нет
const IN_GROUP = ['msg', 'react', 'edit', 'pin'];
// some – и те, что не увидят только на части путей
export function hiddenRows(story, some = false) {
  const out = [];
  if (!story.isGroup) return out;
  const fl = chatFlow(story);
  for (const k of story.sceneOrder || []) story.scenes[k].items.forEach((n, i) => {
    const x = innerNode(n), l = fl.scenes.get(k).rows.get(i);
    if (x && l && l.length && IN_GROUP.includes(x.t) && l[some ? 'some' : 'every']((v) => outOf(v) && !titleOf(v))) out.push({ key: k, item: i });
  });
  return out;
}

// Подпись личного чата – та же, что в прошлый раз («был(а) недавно»)
export function lastSub(story, title) {
  let sub = '';
  for (const k of story.sceneOrder || []) for (const n of story.scenes[k].items) { const x = innerNode(n); if (x && x.t === 'room' && x.title === title && x.sub) sub = x.sub; }
  return sub;
}
// С кем есть личные чаты: сначала те, что уже открывались
export function chatNames(story) {
  const out = [];
  for (const k of story.sceneOrder || []) for (const n of story.scenes[k].items) { const x = innerNode(n); if (x && x.t === 'room' && x.title && !out.includes(x.title)) out.push(x.title); }
  for (const n of story.charOrder || Object.keys(story.characters || {})) if (n !== story.me && !out.includes(n) && n !== 'Я') out.push(n);
  return out;
}

// Поставить строку node после пункта after в чат to ('' – общий) → { list: [{ after, node }], at } | { error: 'mixed' }
// list – вставки снизу вверх (у всех after – номера до правки); at – номер, под которым строка встанет
export function planAdd(story, flow, key, after, to, node, back = false) {
  const items = story.scenes[key].items, now = uniq(valsAt(flow, key, after));
  if (uniq(now.map(titleOf)).length > 1) return { error: 'mixed' };
  const cur = now[0] || '', next = items[after + 1], prev = after >= 0 ? items[after] : null;
  if (titleOf(cur) === to) return { list: [{ after, node }], at: after + 1 };
  // рядом уже есть переключение в нужный чат или из него – второе не пишем
  if (isRoom(next) && next.title === to) return { list: [{ after: after + 1, node }], at: after + 2 };
  // место сразу за переключением: своё ставим перед ним – оно же и вернёт следующие строки в их чат
  if (isRoom(prev)) {
    const w = chatAt(flow, key, after - 1), one = { after: after - 1, node };
    if (w.length === 1 && w[0] === to) return { list: [one], at: after };
    return { list: [one, { after: after - 1, node: { t: 'room', title: to, sub: to ? lastSub(story, to) : '' } }], at: after + 1 };
  }
  const list = [{ after, node }, { after, node: { t: 'room', title: to, sub: to ? lastSub(story, to) : '' } }];
  // вне общего чата возвращать на экран закрытый общий чат незачем: дальше остаётся эта личка; back – всё же вернуть
  // (ниже остались невидимые сообщения общего чата – в личку они попасть не должны)
  if (!isRoom(next) && !fires(next, now) && (back || titleOf(cur) || !now.every(outOf))) list.unshift({ after, node: { t: 'room', title: titleOf(cur), sub: subOf(cur) } });
  return { list, at: after + 2 };
}

// Поставить «удалили» или «вернули» после пункта after: на экране станет общий чат. keep – следующие строки были в личке
// и остаются в ней → вставки снизу вверх, как у planAdd
export function planEvent(story, flow, key, after, node, keep) {
  const cur = valsAt(flow, key, after)[0] || '', next = story.scenes[key].items[after + 1];
  const back = keep && titleOf(cur) && !isRoom(next) ? [{ after, node: { t: 'room', title: titleOf(cur), sub: subOf(cur) } }] : [];
  return { list: back.concat([{ after, node }]), at: after + 1 };
}

// Убрать пункт i: вместе с ним – переключения чата, если между ними больше ничего нет → [номера, с конца]
export function planRemove(story, flow, key, i) {
  const items = story.scenes[key].items, prev = items[i - 1], next = items[i + 1];
  // «удалили» и «вернули» сами открывают общий чат – личный чат перед ними остался бы пустым
  if (!isRoom(items[i]) && isRoom(prev) && fires(next, valsAt(flow, key, i)) && !isEvent(items[i])) return [i, i - 1];
  if (isRoom(items[i]) || !isRoom(prev) || !isRoom(next)) return [i];
  const same = uniq(valsAt(flow, key, i - 2)).join('\u0002') === uniq(valsAt(flow, key, i + 1)).join('\u0002');
  return same ? [i + 1, i, i - 1] : [i, i - 1];
}

// Чаты остальных строк те же – и все вместе, и на каждом пути (samePaths)? map(номер пункта сцены key до правки) → номер после или null (убрали); key null – правка
// в двух сценах: map(номер, сцена) → [сцена, номер] или null
export function sameChats(a, b, key, map) {
  // только чат; вне общего чата или нет – решают строки «удалили» и «вернули», их ставят нарочно
  const fa = chatFlow(a), fb = chatFlow(b), str = (l) => uniq((l || []).map(roomPart)).sort().join('\u0002');
  // закрытый общий чат, в котором ничего не показывают: кнопки и переходы под ним может подхватить личка
  const shut = (l) => !!l && l.length > 0 && l.every((v) => outOf(v) && !titleOf(v));
  for (const [k, s] of fa.scenes) {
    const t = fb.scenes.get(k);
    if (!t) return false;
    if (!shut(s.start) && str(s.start) !== str(t.start) && k !== a.sceneOrder[0]) return false;
    for (const [i, l] of s.rows) {
      const n = innerNode(a.scenes[k].items[i]), to = key === null ? map(i, k) : [k, k === key ? map(i) : i], j = to && to[1];
      if (j === null || (n && n.t === 'room')) continue;
      if (shut(l) && !(n && IN_GROUP.includes(n.t))) continue;
      if (str(l) !== str(fb.scenes.get(to[0]).rows.get(j))) return false;
    }
  }
  return samePaths(a, b, key === null ? map : (i, k) => { const j = k === key ? map(i) : i; return j === null ? null : [k, j]; });
}

// То же – по каждому пути отдельно: наборы чатов у строки могут совпасть, а на одном из путей она всё равно уехала. Идём по
// старой и новой серии вместе, одной и той же дорогой, и помним только место и чат, поэтому похожие дороги второй раз не
// проходим. map(номер, сцена) → [сцена, номер] после правки или null. «Если …» у одной и той же строки срабатывает
// одинаково; где дороги разошлись (новая стрелка, другая кнопка), сравнивать нечего
const MAX_STEPS = 400000, FEW_STEPS = 120000; // дальше – только злой файл; FEW – когда путей и так слишком много (tangled)
const NOT_SHOWN = ['room', 'removed', 'returned', 'bg', 'jump', 'end'];
export function samePaths(a, b, map) {
  if (!tangled(a) && !tangled(b)) return walkBoth(a, b, map, friendsRule) === true;
  // путей слишком много: строки «удалили» и «вернули» обязаны стоять, где стояли; остальное – точно, а не успели – простым правилом
  const events = (st) => (st.sceneOrder || []).flatMap((k) => st.scenes[k].items.map((n, i) => ({ k, i, n, x: innerNode(n) })).filter((q) => isEvent(q.x)));
  const was = events(a), now = new Map(events(b).map((q) => [q.k + SEP + q.i, q]));
  let left = 0;
  for (const q of was) {
    if (!b.scenes[q.k]) { left++; continue; } // убрали всю ветку вместе с этой строкой
    const to = map(q.i, q.k), p = to && now.get(to[0] + SEP + to[1]); if (!p || p.x.t !== q.x.t || p.x.who !== q.x.who || (p.n === p.x) !== (q.n === q.x)) return false;
  }
  if (was.length - left !== now.size) return false;
  const r = walkBoth(a, b, map, friendsRule, FEW_STEPS);
  return r === null ? walkBoth(a, b, map, () => null) === true : r;
}
// → true, false или null – не хватило шагов
function walkBoth(a, b, map, ruleOf, max = MAX_STEPS) {
  const side = (st) => {
    const rule = ruleOf(st), pick = rule || move, near = (v) => v.replace(/\u0004[^\u0005]+/, OUT + '1'); // кто удалил, для чата не важно
    return { st, own: new Set(), first: near(rule ? rule.first(beforeOut(st)) : beforeOut(st)), next: new Map((st.sceneOrder || []).map((k, i, l) => [k, l[i + 1]])),
      go: (x, v) => { const f = pick(x); return f ? near(f(v)) : v; }, opt: (o, v) => { const f = rule ? rule.opt(o) : null; return f ? near(f(v)) : v; } };
  };
  const A = side(a), B = side(b), pairs = new Map(), at = (k, i) => k + SEP + i;
  for (const k of a.sceneOrder || []) a.scenes[k].items.forEach((n, i) => { const to = map(i, k); if (to) { pairs.set(at(k, i), at(to[0], to[1])); B.own.add(at(to[0], to[1])); } });
  const seen = new Set(), work = [], put = (ka, i, va, kb, j, vb) => { if (!ka || !kb || !a.scenes[ka] || !b.scenes[kb]) return; const q = [ka, i, va, kb, j, vb].join('\u0003'); if (!seen.has(q)) { seen.add(q); work.push([ka, i, va, kb, j, vb]); } };
  // шаг одной стороны, пока другая стоит: такой строки у неё нет → [[сцена, номер, чат]] – где эта сторона окажется
  const alone = (S, k, i, v) => {
    const n = S.st.scenes[k].items[i], x = innerNode(n), cond = !!n && (n !== x || (n.t === 'jump' && !!n.cond)), here = [k, i + 1, v];
    if (!x) return [here];
    if (x.t === 'jump') return cond ? [here, [x.target, 0, v]] : [[x.target, 0, v]];
    if (!cond && x.t === 'choice') return x.options.map((o) => [o.target, 0, S.opt(o, v)]);
    if (!cond && x.t === 'end') return [];
    const w = S.go(x, v);
    return cond && w !== v ? [here, [k, i + 1, w]] : [[k, i + 1, w]];
  };
  put(a.sceneOrder[0], 0, A.first, b.sceneOrder[0], 0, B.first);
  for (let q = 0, steps = 0; q < work.length; q++) {
    let [ka, i, va, kb, j, vb] = work[q];
    for (;;) {
      if (++steps > max) return null;
      // конец сцены – дальше следующая по порядку
      if (i >= a.scenes[ka].items.length) { put(A.next.get(ka), 0, va, kb, j, vb); break; }
      const pa = pairs.get(at(ka, i));
      if (!pa) { const l = alone(A, ka, i, va); if (l.length === 1 && l[0][0] === ka && l[0][1] > i) { i++; va = l[0][2]; continue; } for (const [k, n, v] of l) put(k, n, v, kb, j, vb); break; }
      if (j >= b.scenes[kb].items.length) { put(ka, i, va, B.next.get(kb), 0, vb); break; }
      if (!B.own.has(at(kb, j))) { const l = alone(B, kb, j, vb); if (l.length === 1 && l[0][0] === kb && l[0][1] > j) { j++; vb = l[0][2]; continue; } for (const [k, n, v] of l) put(ka, i, va, k, n, v); break; }
      if (pa !== at(kb, j)) break; // дороги разошлись
      const n = a.scenes[ka].items[i], m = b.scenes[kb].items[j], x = innerNode(n), y = innerNode(m), cond = n !== x || (n.t === 'jump' && !!n.cond);
      if (!x || !y) { i++; j++; continue; }
      const wa = A.go(x, va), wb = B.go(y, vb);
      if (!NOT_SHOWN.includes(x.t) && roomPart(wa) !== roomPart(wb) && (IN_GROUP.includes(x.t) || !outOf(wa) || titleOf(wa))) return false;
      if (x.t === 'jump' && y.t === 'jump') { if (x.target === y.target) put(x.target, 0, va, y.target, 0, vb); if (!cond) break; }
      else if (!cond && x.t === 'choice' && y.t === 'choice') { x.options.forEach((o, z) => { const p = y.options[z]; if (p && o.target === p.target) put(o.target, 0, A.opt(o, va), p.target, 0, B.opt(p, vb)); }); break; }
      else if (!cond && x.t === 'end') break;
      if (cond && (wa !== va || wb !== vb)) put(ka, i + 1, va, kb, j + 1, vb);
      i++; j++; va = wa; vb = wb;
    }
  }
  return true;
}
