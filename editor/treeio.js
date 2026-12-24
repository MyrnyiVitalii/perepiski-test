// Чем правится карточка дерева (техзадание 17): что можно у строк и кнопок, сама правка, место, списки файлов. Своих правок
// здесь нет – те же функции окна (main.js), что у страницы сцены; дерево (cardedit.js, bgtrack.js) про окно не знает.
import { sceneItems, renameBlock, sceneDiff } from './shared/patch.js';
import { splitDoc } from './shared/lines.js';
import { optionView } from './shared/optionops.js';
import { runOps } from './shared/verify.js';
import { sameChats, tangled } from './shared/chatflow.js';
import { chatHead } from './shared/chatops.js';
import { groupEventOp } from './shared/released.js';
import { nameColor } from './scene.js';
import { T } from './texts.js';
import { CT } from './card-texts.js';

// it – серия на экране (текст окна), w – окно: { engine, on, lock: 'no' | 'yes' | 'unknown', locked, unlock(), op(правка, место),
// typing, words(набрали новое?), select, note, assets, sound, media, own(ключ, место), open(ключ, пункт, вариант), move, save }
export function makeTreeIo(it, w) {
  const story = it.parsed.story, items = new Map();
  let doc = null;
  const text = () => doc || (doc = splitDoc(it.text));
  // строки сцены со всем, что с ними можно: раз на текст, только у тех сцен, до которых дошло дело
  const itemsBy = (name) => { if (!items.has(name)) { let L = null; try { L = sceneItems(w.engine, text(), it.parsed, name); } catch { L = null; } items.set(name, L); } return items.get(name); };
  const nameOf = (key) => (story.scenes[key] ? story.scenes[key].name : '');
  return {
    can: w.on, why: CT.readOnly, released: w.lock, locked: w.locked ? (w.lock === 'yes' ? 'yes' : 'unknown') : '', unlock: w.unlock,
    items: (key) => itemsBy(nameOf(key)), itemsBy,
    optView: (key, item, opt) => optionView(w.engine, text(), it.parsed, nameOf(key), item, opt, itemsBy),
    op: w.op,
    // несколько правок одной сцены – одним шагом (текстом сцены). Чаты остальных строк обязаны остаться теми же:
    // map(номер пункта до) → номер после или null; иначе – отказ
    ops(key, list, map, mark) {
      const r = runOps(w.engine, it.text, list);
      if (!r.ok) return { ok: false, msg: r.msg || CT.refused };
      if (!sameChats(story, r.parsed.story, key, map)) return { ok: false, msg: list.some(groupEventOp) && tangled(story) ? CT.chatsMany : CT.chatsMoved };
      const d = sceneDiff(w.engine, it.text, r.text);
      if (!d || d.length !== 1) return { ok: false, msg: CT.refused };
      return w.op(d[0], mark, key);
    },
    note: w.note, typing: w.typing, words: w.words, select: w.select, assets: w.assets, sound: w.sound, media: w.media, own: w.own, ownPic: w.ownPic || null, open: w.open, move: w.move, save: w.save, back: w.back,
    chatHead: () => chatHead(text().lines), people: w.people, person: w.person, fixed: w.fixed || '', upload: w.upload,
    lineOf: (n) => { const l = text().lines[n - 1]; return l ? l.text : ''; },
    renameWhy: (key) => (w.lock === 'yes' ? T.pgRenameReleased : w.lock !== 'no' ? T.pgRenameUnknown : renameBlock(story, key)),
    color: (who) => nameColor(story, who),
  };
}
