// Цвета путей на схеме (техзадание 23, пункт 6): какой путь у карточки и у стрелки. Кнопка номер N открывает путь N; дальше –
// путь главы (chapters.js), пока пути не сошлись: тогда 0 – серый. Чистый модуль: без страницы.
import { chapterAt } from './chapterwords.js';

const scenePath = (story, key) => { const c = chapterAt(story, key); return c ? c.path : 0; };
// n – карточка раскладки (layout-tree.js), by – Map(id → карточка)
export function cardPath(story, n, by) {
  if (!n) return 0;
  if (n.kind === 'option') return n.n || 0;
  if (n.id.startsWith('s:')) return scenePath(story, n.key);
  // «если …», «конец», «никуда не ведёт», «Назад к …» – путь той карточки, под которой стоят
  if (n.kind === 'cond') return scenePath(story, n.scene);
  if (typeof n.owner !== 'string') return 0;
  const o = by.get(n.owner);
  return o && o !== n ? cardPath(story, o, by) : 0;
}
// a – стрелка раскладки: к кнопке – цвет кнопки, от кнопки – тоже; от главы – путь главы; общий кусок после встречи – путь того, куда ведёт
export function arrowPath(story, a, by) {
  const to = by.get(a.tid || a.to);
  if (to && to.kind === 'option') return cardPath(story, to, by);
  if (Array.isArray(a.from)) return cardPath(story, to, by);
  const from = by.get(a.from);
  return from && ['vote', 'after'].includes(a.kind) ? 0 : cardPath(story, from, by);
}
