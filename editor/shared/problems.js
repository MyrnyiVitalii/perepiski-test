// Панель проблем (техзадание этапа 3, раздел 7): проблема проверки { code, sev, file, line, msg } → место на схеме.
// Строка → сцена (по разметке sceneSpans) → пункт или кнопка сцены → карточка или карман; line 0 – вся серия;
// строка вне сцен (шапка файла) – только в тексте. Адрес проблемы не меняется, когда строки сдвигаются:
// (код, ошибка/предупреждение, сцена, пункт|кнопка|'header', текст без чисел). Чистый модуль.

import { plainWords } from './problemwords.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

// Пункт сцены по строке: кнопка (её строка и уточнения под ней – до следующей кнопки или следующего пункта)
// или сам пункт; → { kind: 'opt'|'item', item, opt } или null
function itemAt(story, key, line) {
  const sc = own(story.scenes, key) ? story.scenes[key] : null;
  const items = sc && Array.isArray(sc.items) ? sc.items : [];
  for (let i = 0; i < items.length; i++) {
    const n = items[i];
    if (!n || typeof n !== 'object') continue;
    if (n.t === 'choice' && Array.isArray(n.options)) {
      const after = items[i + 1] && Number.isInteger(items[i + 1].line) ? items[i + 1].line : Infinity;
      for (let j = 0; j < n.options.length; j++) {
        const end = n.options[j + 1] ? n.options[j + 1].line : after;
        if (line >= n.options[j].line && line < end) return { kind: 'opt', item: i, opt: j };
      }
    }
    if (n.line === line) return { kind: 'item', item: i };
  }
  return null;
}

// Проблемы всего сериала (V2 – флаг ставится или проверяется в одной серии, а нужен в другой; P3 – серия без
// голосования): к сцене не относятся, хотя у них бывает строка, – на значках карточек не считаются (ревью E5, QA 5).
// P3-ошибка со строкой («кнопка голосования не должна писать в чат») – это место в сцене, её значок остаётся
export const seriesWide = (p) => p.code === 'V2' || (p.code === 'P3' && !(p.sev === 'E' && p.line > 0));

export const problemAddr = (p, scene, where) => [p.code, p.sev, scene || '', where || '', String(p.msg || '').replace(/\d+/g, '#')].join('|');

// problems – все проблемы сериала; id – эта серия; spans – sceneSpans(splitDoc(text)); story – разобранная серия;
// model – buildEpisodeMap (для карманов) или null.
// → { list: [{ ...p, scene, where, place: 'card'|'chip'|'episode'|'text', row, rowKey, optLine, addr }], byScene: Map(key → { E, W }) – без проблем всего сериала,
//     rowKey – карточка, где подписана кнопка (своя линия кнопки), optLine – строка кнопки на карточке-кнопке;
//     others: { E, W } – в других сериях сериала }
export function placeProblems(problems, id, { story, spans, model }) {
  const list = [];
  const byScene = new Map();
  const others = { E: 0, W: 0 };
  for (const p of problems || []) {
    if (!p || typeof p !== 'object') continue;
    const sev = p.sev === 'E' ? 'E' : 'W';
    if (p.file !== id) { others[sev]++; continue; }
    const line = Number.isInteger(p.line) && p.line > 0 ? p.line : 0;
    const out = Object.assign({}, p, { sev, line, scene: null, where: '', place: 'episode', row: null, rowKey: null, optLine: null });
    if (line) {
      const L = line - 1;
      const sp = (spans || []).find((s) => s.header <= L && L < s.end) || null;
      if (!sp || !story || !own(story.scenes, sp.key)) out.place = 'text';
      else {
        out.scene = sp.key;
        out.place = 'card';
        if (L === sp.header) out.where = 'header';
        else {
          const it = itemAt(story, sp.key, line);
          if (it && it.kind === 'opt') {
            out.where = `o${it.item}.${it.opt}`;
            out.row = it.opt + 1;
            // кнопка кармана: карман-строка или карточка-кнопка («сразу в …») – обвести её; кнопка со своей
            // линией – первую карточку этой линии (на ней подпись кнопки)
            const optLine = story.scenes[sp.key].items[it.item].options[it.opt].line;
            const pk = model ? model.pockets.find((x) => x.from === sp.key) : null;
            const r = pk ? pk.rows.find((x) => x.line === optLine) : null;
            if (pk && pk.kind === 'inline') out.place = 'chip';
            else if (r && r.sub && r.sub.steps.length) out.rowKey = r.sub.steps[0].key;
            else if (r) { out.place = 'chip'; out.optLine = optLine; }
          } else if (it) out.where = 'i' + it.item;
        }
        if (!seriesWide(out) && !p.open) { // недописанное в своей истории (editor/owncheck.js) – не ошибка: без кружка
          const c = byScene.get(sp.key) || { E: 0, W: 0 };
          c[sev]++;
          byScene.set(sp.key, c);
        }
      }
    }
    out.addr = problemAddr(out, out.scene, out.where);
    out.words = plainWords(out, story); // словами автора; '' – показать слова проверки
    list.push(out);
  }
  // по порядку: ошибки, потом предупреждения; внутри – по строке (вся серия – в начале)
  list.sort((a, b) => (a.sev === b.sev ? a.line - b.line : a.sev === 'E' ? -1 : 1));
  return { list, byScene, others };
}

// «серия 1: путей 512 · 0,1 с» (+ «проверены не все пути», если проверка остановилась на пределе)
export function statsLine(stats, id, n, ms) {
  const ep = stats && Array.isArray(stats.episodes) ? stats.episodes.find((e) => e && e.file === id) : null;
  const sec = (Math.max(0, ms || 0) / 1000).toFixed(1).replace('.', ',');
  const parts = [`серия ${n || '?'}: путей ${ep ? String(ep.paths).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') : '–'}`, `${sec} с`];
  if (ep && ep.stopped) parts.push('проверены не все пути');
  return parts.join(' · ');
}
