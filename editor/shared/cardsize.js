// Высота карточек дерева до того, как их нарисовали (техзадание 17): по таблице ширин букв, страница не нужна.
// Окно рисует карточки словами и картинками (editor/cards.js), меряет их и отдаёт настоящие размеры раскладке (opts.sizes);
// здесь – прикидка для первой раскладки и для тестов без окна.
// Чистый модуль.
import { textW, cutTo, wrapTo } from './textwidth.js';

export const FOLD_MIN = 6, FOLD_SHOW = 3; // длинная сцена (больше FOLD_MIN строк) сворачивается до FOLD_SHOW первых
export const PIC_MAX = 300;               // фото и видео – не выше (в размерах дерева); карточку растянули – крупнее
const picMax = (w) => PIC_MAX + Math.max(0, w - 500) * 0.45;
const PAD = 16, WIDE = 430, LINE = 19, BAR = 43, SEC = 23, BUB = 32; // BUB – имя над словами и поля пузыря
export const wideCard = (w) => w >= WIDE; // справа место под корзину и «⋯»

// ширина картинки: 60 % карточки; высокая – по высоте. ratio – ширина к высоте
export function picBox(w, ratio) {
  const r = ratio > 0 ? ratio : 9 / 16, W = Math.round((w - 2 * PAD) * 0.6), h = Math.min(picMax(w), W / r);
  return { w: Math.round(h * r), h: Math.round(h) };
}
const lines = (t, w, fs, f) => String(t || '').split('\n').reduce((n, x) => n + Math.max(1, wrapTo(x, w, fs, 99, { font: f }).length), 0);

export function rowHeight(q, w) {
  const W = w - 24 - (wideCard(w) ? 78 : 34) - 22, r = q.r || {};
  let y = q.pre ? 20 : 0;
  if (q.view === 'msg' && !r.deleted && ['photo', 'video', 'sticker'].includes(r.media)) return y + 30 + (r.media === 'sticker' ? 90 : picBox(w).h) + lines(r.text, W, 13, 's') * LINE + 5;
  if (q.view === 'msg') return y + BUB + (r.media === 'audio' ? 36 + (r.text ? lines(r.text, W, 13, 's') * LINE : 0) : lines(`${r.text || ''}${q.tm ? '  00:00' : ''}`, W, 13, 's') * LINE);
  if (q.view === 'voice' || q.view === 'author') return y + lines(q.text, W - 14, 14, 'r') * LINE + 8;
  return y + 34;
}

// Карточка сцены: { h, rows: [{ item, y, h }], long }
export function sceneSize(sc, w, small, folded) {
  const all = sc.rows || [], long = all.length > FOLD_MIN, list = long && folded ? all.slice(0, FOLD_SHOW) : all, rows = [];
  let y = 42, was = null, out = '';
  if (!all.length) y += 24;
  if (sc.more) y += 24;
  for (const r of list) {
    const s = r.sec ? r.sec.id : '';
    if (r.sec && (r.sec.out || '') !== out) { out = r.sec.out || ''; if (out) y += SEC + 8; } // «Аня вне чата»
    if (r.sec && s !== was) y += SEC;
    was = s;
    const h = rowHeight(r, w);
    rows.push({ item: r.item, y, h });
    y += h + 2;
  }
  if (long) y += 26;
  if (sc.gone) y += 22;
  return { h: Math.round(y + (small ? 2 : 4) + BAR), rows, long };
}

export function foldSize(o, w, note) {
  return { h: Math.round((o.cond ? 12 : 37) + wrapTo(o.label, w - 16, 14, 4, { font: 'b' }).length * 19 + (note ? 20 : 0) + 12) };
}
export function optionSize(o, w) {
  const W = w - (o.cond ? 16 : 43) - 14;
  let y = 26 + Math.max(21, lines(o.label, W, 14, 'b') * LINE);
  if (o.desc) y += 4 + lines(o.desc, W, 13.5) * 19;
  if (o.say) y += 6 + lines(o.say.text === o.label ? `${o.say.who} напишет в чат то же самое Написать в чат другое` : `В чат уйдёт: ${o.say.text}`, W, 14, 's') * LINE;
  const chips = (o.effects || []).length + (o.canon ? 1 : 0) + (o.remember ? 1 : 0);
  if (chips) y += 6 + Math.ceil(chips / Math.max(1, Math.floor(W / 130))) * 26;
  if (o.lock) y += 104 + (o.lock.hint && o.lock.hint.text ? lines(o.lock.hint.text, W - 20, 13) * 18 : 0) + (o.lock.shut ? 38 : 0); // замок и подсказка под ним
  if (o.own && o.own.length) { y += 34; for (const m of o.own) y += lines(`${m.who}: ${m.text}`, W, 14, 's') * LINE + 2; }
  return { h: Math.round(y + 12) };
}
export function voteSize(v, w, sc) {
  let y = 36 + (v && v.question ? lines(v.question, w - 32, 15) * 21 : 0);
  const rows = [];
  for (const r of (sc && sc.rows) || []) {
    if (r.c === 't-vote') { rows.push({ item: r.item, y: 34, h: y - 34 }); continue; }
    const h = rowHeight(r, w);
    rows.push({ item: r.item, y, h });
    y += h + 2;
  }
  return { h: Math.round(y + 12), rows };
}
export const noteSize = (words, w) => ({ h: Math.round(34 + (words ? lines(words, w - 28, 14) * LINE : 0) + 10) });
export function pillSize(t, max) {
  const s = cutTo(t, max - 28, 13, 's');
  return { w: Math.ceil(textW(s, 13, 's') + 30), h: 30, text: s };
}
