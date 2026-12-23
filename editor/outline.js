// Список сцен под открытой серией слева – оглавление: щелчок прокручивает схему (или весь текст) к сцене (K2)
import { human } from './shared/treecards.js';
import { h } from './dom.js';
import { TT } from './tree-texts.js';

// it – серия из main.js; onPick(ключ сцены)
export function drawOutline(it, onPick) {
  for (const x of document.querySelectorAll('.outline')) x.remove();
  const ep = document.querySelector('.ep.on');
  if (!ep || !it.model || !it.parsed) return;
  const row = (key) => {
    const c = it.model.cards.get(key), vote = it.model.steps.some((s) => s.key === key && s.kind === 'vote');
    const dead = c ? [...new Set(c.deaths.map((d) => d.who))] : [];
    return h('li', null, h('button', { className: 'ol' + (vote ? ' vote' : ''), type: 'button', 'data-key': key, onClick: () => onPick(key) },
      h('span', { className: 'ol-n', text: vote ? TT.voteShort : human(c ? c.name : key) }),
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
