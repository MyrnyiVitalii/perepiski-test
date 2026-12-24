// Экран «Герои» (R6): имя, цвет, фото, новый герой, убрать неиспользуемого. Каждая правка – одна правка окна
// ({ op: 'people' }, editor/shared/peopleops.js) и один «Шаг назад»; сохраняется общей кнопкой «Сохранить».
// Всё – через textContent.
import { h, clear } from './dom.js';
import { NT } from './new-texts.js';
import { face, swatches, photoAdd } from './newstory.js';
import { autoColor, MAX_NAME, likeAuthor } from './shared/newstory.js';

// p: { story, write, fixed – '' или почему имена не меняются (вышедшая серия), op(op) → { ok, msg }, photo(name) → Promise(адрес | null),
//      upload(name, pic) → Promise(имя файла), onBack(), onNote(text, warn) } → { close() }
export function drawPeople(host, p) {
  const st = p.story, urls = [];
  const list = Object.values(st.characters || {}).filter((c) => c && c.declared);
  const order = new Map((st.charOrder || []).map((k, i) => [k, i]));
  list.sort((a, b) => (a.name === st.me ? -1 : b.name === st.me ? 1 : (order.get(a.name) ?? 99) - (order.get(b.name) ?? 99)));
  const err = h('p', { className: 'ns-err', role: 'status', 'data-act': 'pp-err' });
  const say = (r) => { err.textContent = r && !r.ok ? r.msg || '' : ''; return !!(r && r.ok); };
  const run = (op) => say(p.op(Object.assign({ op: 'people', at: {} }, op)));

  clear(host);
  const me = (st.characters || {})[st.me];
  const cards = h('div', { className: 'pp-list' });
  for (const c of list) {
    const isMe = c.name === st.me;
    const pic = h('span', { className: 'pp-face' }, face(c.name, c.color, null, true));
    if (c.avatar && p.photo) p.photo(c.avatar).then((u) => { if (u && pic.isConnected) clear(pic).append(face(c.name, c.color, u, true)); });
    const nameIn = h('input', { className: 'ns-in pp-name', type: 'text', 'data-act': 'pp-name', 'aria-label': NT.rename });
    const named = p.write && !p.fixed; // вышедшая серия: имя, новый и убранный герой – нет
    nameIn.value = c.name; nameIn.maxLength = MAX_NAME; nameIn.disabled = !named;
    const rename = () => { const v = nameIn.value.trim(); if (v && v !== c.name) run({ act: 'set', who: c.name, name: v }); else nameIn.value = c.name; };
    nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rename(); } if (e.key === 'Escape') { e.preventDefault(); nameIn.value = c.name; } });
    const renameBtn = h('button', { className: 'md-link', type: 'button', 'data-act': 'pp-rename', text: NT.rename, onClick: rename });
    renameBtn.disabled = !named;
    if (p.fixed) { nameIn.title = p.fixed; renameBtn.title = p.fixed; }
    const tags = h('div', { className: 'pp-tags' }, isMe ? h('span', { className: 'ns-chip', text: NT.phone }) : null, c.stranger || c.outside ? h('span', { className: 'ns-chip', text: c.stranger ? NT.unknown : NT.outside }) : null);
    // «Незнакомец» (план 16): главный герой не пишет ему, пока тот не написал сам
    const strangeIn = h('input', { type: 'checkbox', 'data-act': 'pp-stranger' });
    strangeIn.checked = !!c.stranger; strangeIn.disabled = !named;
    strangeIn.addEventListener('change', () => { if (!run({ act: 'set', who: c.name, stranger: strangeIn.checked })) strangeIn.checked = !!c.stranger; });
    const strange = isMe || st.format !== 2 || (!p.write && !c.stranger) ? null : h('label', { className: 'pp-strange', title: p.fixed || null }, strangeIn, h('span', null, NT.stranger(st.me || 'Главный герой', me && me.gender), h('small', { text: NT.strangerSub })));
    const photoBox = p.write ? photoAdd(c.name, { upload: p.upload, urls, say: (t) => { err.textContent = t; }, done: (key) => run({ act: 'set', who: c.name, avatar: key }) }) : null;
    cards.append(h('section', { className: 'ns-card pp-card', 'data-name': c.name },
      pic,
      h('div', { className: 'pp-main' },
        h('div', { className: 'pp-row' }, nameIn, renameBtn, tags),
        p.write ? swatches(c.color, (col) => { if (col !== c.color) run({ act: 'set', who: c.name, color: col }); }, NT.color(c.name)) : null,
        photoBox,
        strange,
        named && !isMe ? h('button', { className: 'md-link danger', type: 'button', 'data-act': 'pp-remove', text: NT.removeHero, onClick: () => run({ act: 'remove', who: c.name }) }) : null)));
  }
  // новый герой: имя, цвет – следующий свободный
  const addIn = h('input', { className: 'ns-in', type: 'text', 'data-act': 'pp-add-name', 'aria-label': NT.heroPh });
  addIn.placeholder = NT.heroPh; addIn.maxLength = MAX_NAME;
  const ask = h('div', { className: 'pp-ask', role: 'alert', 'data-act': 'pp-ask' });
  ask.hidden = true;
  const make = (v) => run({ act: 'add', name: v, color: autoColor(Math.max(0, list.length - 1)) });
  const author = () => { addIn.value = ''; ask.hidden = false; clear(ask).append(h('p', { text: NT.authorHow })); };
  const add = () => {
    const v = addIn.value.trim();
    if (!v) return;
    if (!likeAuthor(v)) { make(v); return; }
    ask.hidden = false;
    clear(ask).append(h('p', { text: NT.askAuthor(v) }), h('div', { className: 'pp-row' }, h('button', { className: 'tb', type: 'button', 'data-act': 'pp-is-author', text: NT.isAuthor, onClick: author }), h('button', { className: 'tb', type: 'button', 'data-act': 'pp-is-hero', text: NT.isHero, onClick: () => make(v) })));
    ask.querySelector('button').focus();
  };
  addIn.addEventListener('input', () => { ask.hidden = true; });
  addIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  host.append(h('div', { className: 'ns pp' }, h('div', { className: 'ns-form' },
    h('div', { className: 'ns-head' },
      h('button', { className: 'md-link', type: 'button', 'data-act': 'pp-back', text: '← ' + NT.backEpisode, onClick: () => p.onBack() }),
      h('h2', { text: NT.people }), h('span', { className: 'ns-sub', text: p.write ? NT.peopleSub : NT.readOnly }),
      p.write && p.fixed ? h('p', { className: 'msg warn pp-fixed', 'data-act': 'pp-fixed', text: p.fixed }) : null),
    err, Object.assign(h('p', { className: 'msg warn pp-note', 'data-act': 'pp-note' }), { hidden: true }), cards,
    p.write && !p.fixed ? h('section', { className: 'ns-card pp-add' }, h('h3', { text: '+ ' + NT.addHero }), h('div', { className: 'pp-row' }, addIn, h('button', { className: 'tb main', type: 'button', 'data-act': 'pp-add', text: NT.addHeroBtn, onClick: add })),
      h('button', { className: 'md-link', type: 'button', 'data-act': 'pp-not-hero', text: NT.notHero, onClick: author }), ask) : null)));
  return { close() { for (const u of urls) URL.revokeObjectURL(u); } };
}
