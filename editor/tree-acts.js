// K6: один вход для правок мышью на дереве (treeActs). Намерение → правка ядра (editor/shared/treeops.js) → шаг в окне
// (apply – тот же путь, что у правок со страницы: один «Шаг назад» на действие). Правка дерева включена всегда,
// когда серию можно править. Событие 'tree-intent' (намерение) – по нему проверки видят, что ушло в ядро.
import { INTENTS } from './shared/tree-intents.js';
import { treeOp, treeReport, NEW_MSG } from './shared/treeops.js';
import './shared/verify.js'; // подключает правки дерева к ядру (patch.js → treeops.js)
import { chapterNamed, chapterRef } from './shared/chapterwords.js';
import { TT } from './tree-texts.js';

const short = (t, n = 60) => { const s = String(t).trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// released – серия вышла (или неизвестно); onNote(text, warn) – строка внизу;
// engine() – движок для ядра; text() – текст серии в окне; apply(op, focus) – шаг в окне → { ok, msg };
// focus – что показать на схеме после правки: { keys: [сцены], ids: [карточки вариантов], field – в какое новое поле писать };
// refuse(story) – отказ словами, если правка меняет решения зрителей вышедшей серии (editor/shared/released.js), или null
export function makeTreeActs({ released = false, onNote = null, engine = null, text = null, apply = null, refuse = null } = {}) {
  const note = (t, warn) => { if (onNote) onNote(t, !!warn); };
  return {
    released,
    // → { ok } – сделано; { ok: false, msg } – отказ (уже в строке внизу); { ok: false, ask } – сначала спросить (удаление)
    do(x, sure = false) {
      if (!x || !INTENTS.includes(x.type)) return { ok: false };
      document.dispatchEvent(new CustomEvent('tree-intent', { detail: JSON.parse(JSON.stringify(x)) }));
      const t = text ? text() : null;
      if (!engine || !apply || typeof t !== 'string') { note(TT.noCore, true); return { ok: false }; }
      let m;
      try { m = treeOp(engine(), t, x); } catch { m = { ok: false, msg: TT.crash }; }
      if (!m.ok) { note(m.msg, true); return m; }
      const rep = treeReport(m.old, m.parsed.story, m.info);
      // вышедшая серия: решения зрителей (кнопки, их порядок, куда ведут) не меняются – отказ до правки
      const no = refuse ? refuse(m.parsed.story) : null;
      if (no) { note(no, true); return { ok: false, code: 'released', msg: no }; }
      // удаление ветки и сцены – всегда с вопросом; варианта – если пропадут сообщения или заметки
      const lossy = x.what === 'branch' || x.what === 'scene' || (x.what === 'option' && (rep.messages > 0 || (m.info.comments || []).length > 0));
      if (!sure && x.type === 'remove' && lossy) return { ok: false, ask: ask(x, m, rep) };
      const r = apply(m.op, focusOf(x, m));
      if (!r || !r.ok) { note((r && r.msg) || TT.crash, true); return r || { ok: false }; }
      const said = [TT.done[x.type] || ''];
      if (rep.orphans.length) said.push(TT.orphans(rep.orphans.map((n) => chapterNamed(m.parsed.story, n))));
      if (m.info.joined && m.parsed.story.scenes[m.info.joined]) said.push(TT.joined(chapterRef(m.parsed.story, m.info.joined)));
      if (released) said.push(TT.releasedWarn);
      note(said.filter(Boolean).join(' '), rep.orphans.length > 0 || released);
      return { ok: true };
    },
  };
}

// Что показать на схеме после правки: новые сцены и кнопки, сцена правки, куда теперь ведёт стрелка
function focusOf(x, m) {
  const st = m.parsed.story, info = m.info, keys = [], ids = [];
  const put = (k) => { if (k && st.scenes[k] && !keys.includes(k)) keys.push(k); };
  for (const k of info.scenes || []) put(k);
  if (typeof x.to === 'string') put(x.to);
  if (info.joined) put(info.joined);
  for (const k of info.added || []) put(k);
  for (const b of info.buttons || []) if (b.to && st.scenes[b.to.scene]) ids.push(`o:${b.to.scene}:${b.to.n}`);
  return { keys, ids, fresh: (info.added || []).filter((k) => st.scenes[k]), field: newField(x, m) };
}

// Куда писать сразу после «добавить»: слова первой новой кнопки, иначе новое сообщение → { key, a } | null (a – как data-a на карточке)
export function newField(x, m) {
  if (!['insertOnArrow', 'addOption', 'addBranch', 'retarget'].includes(x.type)) return null;
  const st = m.parsed.story, old = m.old, info = m.info, news = (info.buttons || []).filter((b) => !b.from && b.to && st.scenes[b.to.scene]);
  if (news.length && (x.type === 'addOption' || x.what === 'choice')) {
    const { scene, n } = news[0].to, item = st.scenes[scene].items.findIndex((q) => q.t === 'choice');
    if (item >= 0) return { key: scene, a: `o:${item}:${n - 1}:label` };
  }
  const isNew = (n) => { const q = n && n.t === 'cond' ? n.node : n; return !!q && q.t === 'msg' && q.text === NEW_MSG; }, had = (k) => (old.scenes[k] ? old.scenes[k].items.filter(isNew).length : 0);
  for (const k of (info.added || []).slice().reverse().concat(info.scenes || [])) {
    const list = st.scenes[k] ? st.scenes[k].items : [], at = list.map((n, i) => (isNew(n) ? i : -1)).filter((i) => i >= 0);
    // такие же слова уже были: новое сообщение – последнее, а в начале сцены – первое
    if (at.length > had(k)) return { key: k, a: `r:${x.type === 'insertOnArrow' && x.to === k ? at[0] : at[at.length - 1]}:text` };
  }
  return null;
}

// Вопрос перед удалением: что пропадёт – сцены, сообщения (и под удаляемой кнопкой), заметки для Claude, сцены без входа
function ask(x, m, rep) {
  const lines = [], old = m.old;
  if (rep.removed.length) lines.push(TT.lose(rep.removed.map((n) => chapterNamed(old, n)), rep.messages));
  else if (rep.messages) lines.push(TT.loseMsgs(rep.messages));
  if (rep.orphans.length) lines.push(TT.orphansWill(rep.orphans.map((n) => chapterNamed(m.parsed.story, n)))); // вопрос – до удаления: «останутся»
  const notes = m.info.comments || [];
  if (notes.length) lines.push(TT.notes(notes.length, short(notes[0].replace(/^\s*\/\/\s*/, ''), 50)));
  const title = x.what === 'branch' ? TT.delBranchQ(short(labelOf(old, x.option))) : x.what === 'option' ? TT.delOptQ(short(labelOf(old, x.option))) : TT.delSceneQ(chapterRef(old, x.scene));
  return { title, lines, yes: x.what === 'branch' ? TT.yesBranch : x.what === 'option' ? TT.yesOpt : TT.yesScene };
}
const labelOf = (story, o) => {
  const sc = story.scenes[o.scene], ch = sc && sc.items.find((n) => n.t === 'choice' && n.options.some((q) => q.line === o.line));
  const opt = ch && ch.options.find((q) => q.line === o.line);
  return opt ? opt.label : '';
};
