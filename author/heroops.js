// Герои своей истории вместе с тем, чего правка героев (editor/shared/peopleops.js) пока не знает: доверие, замки,
// «удалили из группы», «незнакомец». Чистый модуль: без страницы.
import { lineEdit } from './rooms.js';
import { TRUST_RE, trustLine, trusters, trustOf } from './trust.js';
import { innerNode, toLine } from '../editor/shared/kinds.js';

const HIDE = /^\s*(?:(?:меняет|нужно|замок)\s*:|\[(?:удалили|вернули)\s)/i;
const swap = (t, from, to) => (from && to && from !== to ? t.replace(new RegExp('(^|[^\\p{L}\\p{N}])' + from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'gu'), (m, a) => a + to) : t);

// Правка героев fn(text), пока строки о доверии и группе спрятаны заметками «//»; потом они возвращаются с новым именем
export function withHidden(engine, text, fn, { from = '', to = '' } = {}) {
  const kept = [];
  const rows = text.split('\n').map((t) => {
    if (!HIDE.test(t) && !TRUST_RE.test(t)) return t;
    kept.push(t);
    return `//~~${kept.length - 1}~~`;
  });
  if (!kept.length) return fn(text);
  const r = fn(rows.join('\n'));
  if (!r.ok) return r;
  let t = r.text.split('\n').map((x) => { const m = /^\/\/~~(\d+)~~$/.exec(x); return m ? swap(kept[+m[1]], from, to) : x; }).join('\n');
  // у кого есть доверие – все нынешние герои, кроме главного
  if (kept.some((x) => TRUST_RE.test(x))) { const names = trusters(engine.parseStory2(t).story); if (names.length) t = t.split('\n').map((x) => (TRUST_RE.test(x) ? trustLine(names) : x)).join('\n'); }
  const now = engine.parseStory2(t), was = engine.parseStory2(text);
  if (now.errors.length > was.errors.length) return { ok: false, code: 'used', msg: now.errors[0].msg };
  return { ok: true, text: t, parsed: now };
}

// «не знакомы» в строке героя: главный герой не пишет ему первым, в общем чате его нет
export function setStranger(engine, text, who, on) {
  return withHidden(engine, text, (t) => lineEdit(engine, t, (doc, story, items, E, spans) => {
    const top = Math.min(...[...spans.values()].map((s) => s.header));
    let at = -1, list = false;
    for (let j = 0; j < top; j++) {
      const s = doc.lines[j].text.trim();
      if (/^персонажи\s*:/i.test(s)) { list = true; continue; }
      if (list && s && !s.startsWith('-')) list = false;
      if (list && s.replace(/^-\s*/, '').split('|')[0].trim() === who) at = j;
    }
    if (at < 0) return { ok: false, code: 'stale' };
    const parts = doc.lines[at].text.split('|').map((x) => x.trim()).filter((x, k) => !k || !/^не\s+(знаком[ыа]?|в\s+чате)$/i.test(x));
    E.repl.set(at, parts.concat(on ? ['не знакомы'] : []).join(' | '));
    return null;
  }));
}
// Почему этого героя не сделать незнакомцем: '' – можно; common – он уже пишет в общем чате, trust – на его доверии замок
export function strangerProblem(story, who, rows) {
  const uses = (f) => story.sceneOrder.some((k) => story.scenes[k].items.some((n0) => { const n = innerNode(n0); return !!n && f(n); }));
  if (uses((n) => (n.t === 'removed' || n.t === 'returned') && n.who === who)) return 'common';
  if (uses((n) => n.t === 'choice' && n.options.some((o) => { const t = trustOf(o); return (t.lock && t.lock.who === who) || t.gives.some((g) => g.who === who); }))) return 'trust';
  return story.isGroup && rows.some((r) => r.who === who && r.room === '') ? 'common' : '';
}

// Строка, которой нет в таблице редактора: [удалили из группы Рома], [вернули в группу Рома]
export const groupLine = (out, who) => (out ? `[удалили из группы ${who}]` : `[вернули в группу ${who}]`);
export function insertLine(engine, text, scene, after, line) {
  return lineEdit(engine, text, (doc, story, items, E) => { const it = items(scene); E.put((after < 0 ? it.headEnd : it.items[after].end) - 1, line); });
}

// Обычные сообщения героя – слова автора, все разом: их может быть тысяча, а таблица редактора перечитывает файл на каждую
// правку. Меняется только первая строка, продолжения «| …» те же → как у правки, а ещё n – сколько стало словами автора и
// left – сколько осталось: фото, голосовые, несколько строк под «если …» (там продолжения движок не принимает)
export function toAuthor(engine, text, who) {
  let n = 0, left = 0;
  const r = lineEdit(engine, text, (doc, story, items, E) => {
    for (const k of story.sceneOrder) {
      let spans = null;
      story.scenes[k].items.forEach((x, i) => {
        const m = innerNode(x);
        if (!m || m.who !== who) return;
        const rows = m.t === 'msg' && m.kind === 'text' ? m.text.split('\n') : [], j = x.line - 1, old = doc.lines[j].text;
        const head = /^\s*(?:если\s[^:]*:\s*)*/i.exec(old)[0];
        if (!rows.length || (x.t === 'cond' && rows.length > 1) || !old.slice(head.length).startsWith(who)) { left++; return; }
        spans = spans || items(k).items;
        const more = doc.lines.slice(j + 1, spans[i].own).filter((l) => l.text.trim().startsWith('|')).length;
        if (more !== rows.length - 1) { left++; return; }
        try { E.repl.set(j, head + toLine({ t: 'author', text: rows[0] }, { story })); n++; } catch { left++; }
      });
    }
    return null;
  });
  return Object.assign(r, { n, left });
}
