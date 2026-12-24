// Список сцен под открытой серией слева – оглавление: щелчок прокручивает схему (или весь текст) к сцене (K2)
import { chapterAt, titleOf } from './shared/chapterwords.js';
import { pathColor } from './shared/chapters.js';
import { h } from './dom.js';
import { TT } from './tree-texts.js';

// Кружок пути с номером (0 – без номера) и «Глава 2 Лестница»: номер главы – жирно
function nameOf(story, key) {
  const c = chapterAt(story, key) || { n: 0, path: 0 }, title = titleOf(story, key);
  return [dot(c.path),
    h('span', { className: 'ol-n' }, h('b', { text: `Глава ${c.n}` }), title ? ' ' : null, title ? h('span', { text: title }) : null)];
}
function dot(path) {
  const el = h('span', { className: 'ol-p' + (path ? '' : ' no'), title: path ? TT.pathN(path) : null, text: path ? String(path) : '' });
  el.style.setProperty('--path', pathColor(path));
  return el;
}
// it – серия из main.js; onPick(ключ сцены)
export function drawOutline(it, onPick) {
  for (const x of document.querySelectorAll('.outline')) x.remove();
  const ep = document.querySelector('.ep.on');
  if (!ep || !it.model || !it.parsed) return;
  const row = (key) => {
    const c = it.model.cards.get(key), vote = it.model.steps.some((s) => s.key === key && s.kind === 'vote');
    const dead = c ? [...new Set(c.deaths.map((d) => d.who))] : [];
    return h('li', null, h('button', { className: 'ol' + (vote ? ' vote' : ''), type: 'button', 'data-key': key, onClick: () => onPick(key) },
      vote ? h('span', { className: 'ol-n', text: TT.voteShort }) : nameOf(it.parsed.story, key),
      dead.length ? h('span', { className: 'ol-d', text: dead.map(TT.dies).join(', ') }) : null));
  };
  ep.after(h('ul', { className: 'outline', 'aria-label': TT.outline }, it.parsed.story.sceneOrder.map(row)));
}

// Какая сцена выбрана сейчас; null – никакая
export function outlineAt(key) {
  for (const b of document.querySelectorAll('.ol')) {
    const on = b.dataset.key === key;
    b.classList.toggle('on', on);
    if (on) { b.setAttribute('aria-current', 'true'); b.scrollIntoView({ block: 'nearest' }); } else b.removeAttribute('aria-current');
  }
}
