// Сцена «как в чате» для страницы правки слов (K1, макет 02A): пункт сцены → строка экрана простыми словами,
// без скобок и команд. Что можно править – из sceneItems() (patch.js), сами правки делает окно.
// Чистый модуль: без страницы и без node:*.
import { w as our, named } from './words.js';
import { kindOf, innerNode } from './kinds.js';
import { exitsOf, isReplay } from './mapmodel.js';
import { chapterRef } from './chapterwords.js';
import { condWords as lockWords, sayCond } from './condwords.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const plain = (s) => String(s == null ? '' : s).replace(/_/g, ' ');
const sceneName = (story, key) => chapterRef(story, String(key || '')); // «2, путь 1 «Лестница»»

// Эффекты экрана словами; незнакомый – «эффект: …»
const FX = {
  'тряска': 'экран трясётся', 'помехи': 'помехи на экране', 'сбой': 'экран сбоит', 'вспышка': 'вспышка на экране',
  'темнота': 'экран гаснет', 'темнота-выбор': 'экран гаснет перед голосованием', 'стук-в-экран': 'стук в экран',
};
export const fxWords = (name) => (own(FX, name) ? FX[name] : 'эффект: ' + plain(name).replace(/-/g, ' '));
export const soundWords = (name) => 'звук: ' + (named(name) || plain(name).replace(/-/g, ', '));

// Изменение страха, доверия и т. п. словами: «страх Аня +1», «Олег погибает»
export function changeWords(story, e) {
  if (!e || typeof e !== 'object') return '';
  if (e.op === 'kill' || e.t === 'kill') return `${e.who} погибает`;
  const who = e.who ? ' ' + e.who : '';
  if (e.op === 'add' && typeof e.value === 'number') return `${plain(e.var)}${who} ${e.value < 0 ? '−' : '+'}${Math.abs(e.value)}`;
  if (e.op === 'set') return `${plain(e.var)}${who} = ${e.value}`;
  return '';
}

// Кого удалили: «Иру», «Рому», «Марка» – по последней букве; иностранное – как есть
export function whomOf(who) {
  const w = String(who || '');
  if (!/^[А-Яа-яЁё]+$/.test(w)) return w;
  const last = w.slice(-1).toLowerCase();
  if (last === 'а') return w.slice(0, -1) + 'у';
  if (last === 'я') return w.slice(0, -1) + 'ю';
  if (last === 'й' || last === 'ь') return w.slice(0, -1) + 'я';
  return 'бвгджзклмнпрстфхцчшщ'.includes(last) ? w + 'а' : w;
}
// «Рома удалил Аню из чата», «Лена вернула Аню в чат»
export const eventWords = (story, n) => { const whom = story.me ? whomOf(story.me) : 'главного героя'; return n.t === 'removed' ? `${n.who} ${pastOf(story, n.who, 'удалил', 'удалила')} ${whom} из чата` : `${n.who} ${pastOf(story, n.who, 'вернул', 'вернула')} ${whom} в чат`; };
export const pastOf = (story, who, m, f) => { const c = own(story.characters, who) ? story.characters[who] : null; return c && c.gender === 'ж' ? f : c && c.gender === 'м' ? m : m + '(а)'; };
// Условие словами: «если жив Олег»; непонятное – «если …»
export function ifWords(story, c) {
  return 'если ' + (sayCond(c, story) || '…');
}

const MEDIA = { photo: 'фото', video: 'видео', audio: 'голосовое', sticker: 'стикер' };
const stem = (f) => String(f || '').replace(/\.[^.]+$/, '');

// Одна строка экрана. info – пункт из sceneItems (или null); → { item, view, … }
function rowOf(story, n, i, info) {
  const k = kindOf(n);
  const base = { item: i, kind: k ? k.id : '', can: info ? info.can : { text: false }, words: info ? info.words : null };
  const r = (view, more) => Object.assign({}, base, { view }, more);
  switch (n.t) {
    case 'msg': {
      const me = n.who === story.me;
      const media = own(MEDIA, n.kind) ? n.kind : '';
      return r('msg', {
        who: n.who, me, text: n.kind === 'deleted' ? '' : n.text || '', deleted: n.kind === 'deleted', media, file: n.file || '',
        hidden: n.hidden || '', mediaWords: media ? `${MEDIA[media]} «${stem(n.file)}»` : '',
        forwarded: n.forwarded || '', replyTo: n.replyTo || '', edited: !!n.edited, vanish: typeof n.vanish === 'number' ? n.vanish : null,
      });
    }
    case 'voice': return r('voice', { label: n.label || '', text: n.text || '', file: n.file || '' });
    case 'author': return r('author', { text: n.text || '' });
    case 'system': return r('center', { text: n.text || '' });
    case 'date': return r('center', { text: n.text || '' });
    case 'transition': return r('center', { text: n.text || '', trans: true });
    case 'time': return r('time', { text: n.value || '' });
    case 'sound': return r('line', { icon: 'sound', text: soundWords(n.name), sound: n.name || '' });
    case 'effect': return r('line', { icon: 'fx', text: fxWords(n.name) });
    case 'vibrate': return r('line', { icon: 'fx', text: 'вибрация' });
    case 'typing': return r('line', { icon: 'dots', text: `печатает… ${n.sec} с` });
    case 'bg': return r('line', { icon: 'pic', text: n.file ? `фон: ${stem(n.file)}` : 'фон убран', file: n.file || '' });
    case 'call': return r('line', { icon: 'call', text: `входящий звонок: ${n.name}${n.number ? ', ' + n.number : ''}` });
    case 'room': return r('line', { icon: 'chat', text: n.title ? `открывается чат: ${n.title}` : 'снова общий чат' });
    case 'clear': return r('line', { icon: 'chat', text: 'чат очищается' });
    case 'pin': return r('line', { icon: 'chat', text: n.who ? `${n.who} закрепляет сообщение` : 'сообщение закреплено' });
    case 'unpin': return r('line', { icon: 'chat', text: 'сообщение откреплено' });
    case 'edit': return r('msg', { who: n.who, me: n.who === story.me, text: n.text || '', edited: true, media: '' });
    case 'react': return r('line', { icon: 'chat', text: `${n.who} ставит реакцию ${n.emoji}` });
    case 'var': return r('line', { icon: 'measure', text: changeWords(story, n) });
    case 'kill': return r('dead', { text: changeWords(story, n) });
    case 'removed': case 'returned': return r('group', { out: n.t === 'removed', who: n.who, text: eventWords(story, n) });
    case 'phone': return r('line', { icon: 'chat', text: `дальше пишут с телефона: ${n.who}` });
    case 'flashback': return r('line', { icon: 'chat', text: 'воспоминание' });
    case 'flag': return r('line', { icon: 'memo', text: (n.on === false ? 'история забудет: ' : 'история запомнит: ') + plain(n.name) });
    case 'trust': return r('line', { icon: 'measure', text: `доверие ${n.who} ${n.delta < 0 ? '−' : '+'}${Math.abs(n.delta)}` });
    case 'end': return r('end', { text: our(n.kind === 'good' ? 'Конец серии, хорошая концовка' : n.kind === 'bad' ? 'Конец серии, плохая концовка' : 'Конец серии') });
    case 'jump': return r('jump', { text: `дальше – глава ${sceneName(story, n.target)}`, target: n.target });
    case 'vote': return r('vote', { text: n.question || 'Голосование зрителей' });
    case 'result': return r('vote', { text: 'Итог голосования зрителей' });
    case 'because': return r('vote', { text: 'Расплата за прошлое решение: ' + (n.text || '') });
    case 'choice': {
      const vote = !!n.vote, replay = !vote && isReplay(n);
      return r('choice', {
        vote, replay, question: vote ? n.vote.question || '' : '',
        options: n.options.map((o, oi) => ({
          n: oi + 1, label: o.label || '', target: o.target, targetName: sceneName(story, o.target),
          // что Ира отправит: свои сообщения или сама надпись кнопки
          sent: Array.isArray(o.msgs) ? o.msgs.map((m, mi) => ({ msg: mi, text: m.kind === 'text' ? m.text || '' : '', media: own(MEDIA, m.kind) ? `${MEDIA[m.kind]} «${stem(m.file)}»` : '' })) : null,
          changes: (o.effects || []).map((e) => changeWords(story, e)).filter(Boolean)
            .concat((o.trust || []).map((t) => `доверие ${t.who} ${t.delta < 0 ? '−' : '+'}${Math.abs(t.delta)}`)),
          remember: (o.flags || []).map(plain).concat(o.remember ? [o.remember] : []),
          lock: o.need ? { text: lockWords(o.need, story), words: o.lock || '' } : null,
        })),
      });
    }
    default: return r('line', { icon: 'chat', text: 'строка, которую редактор пока не показывает' });
  }
}

// Строки сцены key; items – sceneItems().items (может не быть: только просмотр)
export function chatRows(story, key, items) {
  const sc = own(story.scenes, key) ? story.scenes[key] : null;
  if (!sc) return [];
  return sc.items.map((node, i) => {
    const info = items && items[i] ? items[i] : null;
    const row = rowOf(story, innerNode(node) || node, i, info);
    if (node.t === 'cond') row.cond = ifWords(story, node.cond);
    else if (node.t === 'jump' && node.cond) row.cond = ifWords(story, node.cond); // K5: переход с условием
    return row;
  });
}

// Правая панель: номер сцены, откуда сюда попадают, что дальше, фон, страх и доверие
export function sceneInfo(story, key) {
  const order = story.sceneOrder, i = order.indexOf(key);
  const from = [];
  order.forEach((k) => {
    const sc = story.scenes[k];
    const ex = exitsOf(story, k);
    if (ex.kind === 'fall' && ex.targets[0] === key) from.push(`Из главы ${sceneName(story, k)}, сразу`);
    if (ex.kind === 'jump' && ex.targets[0] === key) from.push(`Из главы ${sceneName(story, k)}, переходом`);
    if ((ex.kind === 'choice' || ex.kind === 'vote') && ex.choice) {
      const opts = ex.choice.options.filter((o) => o.target === key).map((o) => `«${o.label}»`);
      if (opts.length) from.push(`Из главы ${sceneName(story, k)}, кнопка ${opts.join(', ')}`);
    }
    for (const c of ex.cond) if (c.target === key) from.push(`Из главы ${sceneName(story, k)}, ${ifWords(story, c.cond)}`);
  });
  if (i === 0) from.unshift(our('Серия начинается с этой главы'));
  const ex = exitsOf(story, key);
  let next;
  if (ex.kind === 'choice') {
    const t = [...new Set(ex.targets)];
    next = `${story.me || 'Владелец телефона'} выбирает: ${ex.targets.length} ${ex.targets.length < 5 ? 'варианта' : 'вариантов'}` + (t.length === 1 ? `, все ведут в главу ${sceneName(story, t[0])}` : '');
  } else if (ex.kind === 'vote') next = 'Голосование зрителей';
  else if (ex.kind === 'jump') next = `Дальше – глава ${sceneName(story, ex.targets[0])}`;
  else if (ex.kind === 'fall') next = `Дальше по порядку – глава ${sceneName(story, ex.targets[0])}`;
  else if (ex.kind === 'end') next = our('Конец серии');
  else next = 'Дальше ничего нет';
  const sc = story.scenes[key];
  let bg = null;
  const measures = [];
  for (const n0 of sc.items) {
    const n = innerNode(n0) || n0;
    if (n.t === 'bg') bg = n.file || '';
    if (n.t === 'var' || n.t === 'kill') measures.push(changeWords(story, n));
    if (n.t === 'choice') for (const o of n.options) for (const e of o.effects || []) measures.push(`«${o.label}»: ${changeWords(story, e)}`);
  }
  return { index: i + 1, total: order.length, name: sc.name, from, next, bg, measures: measures.filter(Boolean) };
}
