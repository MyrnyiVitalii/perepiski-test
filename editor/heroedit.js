// «⋯» у имени в списке «Кто пишет» (техзадание 23, пункт 4): имя, картинка и цвет героя – здесь же, без экрана «Герои».
// Правки и отказы – те же, что там: { op: 'people' } через io.person, фото – io.upload (main.js). Всё – через textContent.
import { h } from './dom.js';
import { CT } from './card-texts.js';
import { NT } from './new-texts.js';
import { openPop, closePop } from './pop.js';
import { btn, faceOf } from './cards.js';
import { swatches, photoAdd } from './newstory.js';
import { MAX_NAME } from './shared/newstory.js';

// back(новое имя | undefined) – вернуться к списку имён; wrap(правка) – кто открыл, тот и делает правку (строка, которой ещё нет в файле)
export function editHero(at, story, who, io, back, wrap) {
  const c = story.characters[who], urls = [];
  const err = h('p', { className: 'ch-err', role: 'alert', 'data-act': 'ch-err' });
  err.hidden = true;
  let over = false;
  const say = (t) => { err.textContent = t || ''; err.hidden = !t; if (p) p.place(); };
  // list – после правки снова показать список имён
  const run = (fields, list = true) => {
    const op = Object.assign({ op: 'people', at: {}, act: 'set', who }, fields), r = wrap ? wrap(op) : io.person(op);
    if (!r || !r.ok) { say((r && r.msg) || CT.refused); return false; }
    over = true;
    closePop(false);
    if (list || wrap) back(fields.name || who);
    return true;
  };
  const go = () => { over = true; closePop(false); back(); };
  const name = h('input', { className: 'cp-f', type: 'text', 'data-act': 'ch-name', 'aria-label': NT.rename });
  name.value = who; name.maxLength = MAX_NAME; name.disabled = !!io.fixed;
  const typed = () => { const v = name.value.trim(); return !!v && v !== who; };
  const rename = (list) => (typed() ? run({ name: name.value.trim() }, list) : (list ? go() : null, true));
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); rename(true); } });
  name.addEventListener('input', () => { say(''); ok.disabled = !typed(); });
  const ok = h('button', { className: 'tb', type: 'button', 'data-act': 'ch-name-ok', text: CT.heroDone, onClick: () => rename(true) });
  ok.disabled = true;
  const prev = btn('ch-back', CT.heroBack, 'left', 'c-ib');
  prev.addEventListener('click', go);
  const box = h('div', { className: 'ch' },
    h('div', { className: 'ch-h' }, prev, faceOf(story, who, io.media), h('b', { text: who })),
    h('div', { className: 'ch-l', text: CT.heroName }), h('div', { className: 'ch-row' }, name, io.fixed ? null : ok),
    io.fixed ? h('p', { className: 'ch-sub', 'data-act': 'ch-fixed', text: io.fixed }) : null,
    photoAdd(who, { label: CT.heroPic, upload: io.upload, urls, say, done: (key) => run({ avatar: key }) }),
    h('div', { className: 'ch-l', text: CT.heroColor }), swatches(c.color, (col) => { if (col !== c.color) run({ color: col }); else go(); }, NT.color(who)), err);
  let p = null;
  p = openPop(at, box, { label: CT.heroEdit(who), cls: 'hero', busy: () => typed() || !!urls.length,
    leave: () => rename(false), // набрали имя и щёлкнули мимо – то же «Готово»
    onClose: () => { for (const u of urls) URL.revokeObjectURL(u); } });
  if (!io.fixed) { name.focus({ preventScroll: true }); name.select(); } else prev.focus({ preventScroll: true });
  // Esc – назад к списку, а не прочь с карточки
  p.el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !over) { e.preventDefault(); e.stopPropagation(); go(); } }, true);
  return p;
}
