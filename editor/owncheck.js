// Проверка своей истории для дерева: та же, что экран «Проверка» на телефоне (author/holes.js), только каждая находка
// привязана к строке текста – так её ставит на карточку общая панель проблем. Чистый модуль: без страницы.
import { parseStory2 } from '../js/narrative/format.js';
import { findHoles, isUnwritten } from '../author/holes.js';
import { isOpenEnd } from '../author/info.js';

// куда вести: { row | sel: 'i:сцена:пункт' | 'o:сцена:пункт:кнопка:слова' | 'p:сцена', pen – номер кнопки } или { scene } – конец сцены → строка текста, 0 – вся история
export function lineOf(story, go) {
  const at = (go && (go.sel || go.row || go.top)) || '', m = /^i:([^]*?):(\d+)$/.exec(at) || /^o:([^]*?):(\d+):\d+:\d+$/.exec(at), p = /^p:([^]*)$/.exec(at);
  const key = m ? m[1] : p ? p[1] : go && go.scene, sc = typeof key === 'string' && Object.prototype.hasOwnProperty.call(story.scenes, key) ? story.scenes[key] : null;
  if (!sc) return 0;
  if (m) return (sc.items[+m[2]] || sc).line || 0;
  if (p) { const c = sc.items.find((n) => n.t === 'choice'), o = c && c.options[go.pen]; return ((o || c || sc).line) || 0; }
  return ((sc.items.find(isOpenEnd) || sc.items[sc.items.length - 1] || sc).line) || 0;
}

// media – [{ name, type }] → { problems: [{ sev, code, line, msg, open?, end? }], part – проверено не всё }
// open – история здесь просто не дописана: показать спокойно, не ошибкой; end – сцена, где можно поставить «Конец»
export function ownProblems(text, media) {
  const parsed = parseStory2(text), r = findHoles(parsed, text, media);
  const last = (go) => (go && go.scene && parsed.story.scenes[go.scene].items.some(isOpenEnd) ? { end: go.scene } : {});
  const one = (sev) => (x) => Object.assign({ sev, code: '', line: lineOf(parsed.story, x.go), msg: `${x.title}. ${x.text}`.replace(/([.!?…])\. /, '$1 ').replace(/ в телефоне/g, '') }, isUnwritten(x) ? Object.assign({ open: true }, last(x.go)) : {});
  return { problems: [...r.bad.map(one('E')), ...r.more.map(one('W'))], part: !!r.part };
}
