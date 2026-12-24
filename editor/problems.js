// Панель проблем серии (техзадание этапа 3, раздел 7): «Ошибки – история сломается» и «Предупреждения»,
// у каждой – «Показать» (карточка, строка текста). Код правила – мелко и серым, для Claude. Всё – через textContent.
import { h, clear } from './dom.js';
import { T } from './texts.js';

// host – куда рисовать; state: { loading, error, placed, stats, skipped, notes, stopped }; onShow(p) – «Показать»
// skipped – почему эта серия не проверена (тогда placed – только ошибки в тексте, а «Проблем нет» не пишется);
// open у проблемы (своя история не дописана) – отдельным спокойным списком; onEnd(p) – поставить там «Конец»;
// notes – строки о других непроверенных сериях; stopped – проверены не все пути
export function drawProblems(host, { loading, error, placed, stats, skipped, notes, stopped, say = (t) => t, chapter = (k) => k }, onShow, onEnd) {
  clear(host);
  host.append(h('h3', { className: 'pr-title', text: T.problemsTitle }));
  if (loading) { host.append(h('p', { className: 'pr-note', text: T.checking })); return; }
  if (error) { host.append(h('p', { className: 'pr-note warn', text: T.checkFail(error) })); return; }
  if (skipped) host.append(h('p', { className: 'pr-skip', text: skipped }));
  if (stats) host.append(h('p', { className: 'pr-stats', text: stats }));
  const list = placed ? placed.list : [];
  if (!list.length && !skipped) host.append(h('p', { className: stopped ? 'pr-note warn' : 'pr-ok', text: stopped ? T.noProblemsStopped : T.noProblems }));
  for (const [sev, title] of [['E', skipped ? T.textErrors : T.errorsGroup], ['open', T.openGroup], ['W', T.warningsGroup]]) {
    const items = list.filter((p) => (p.open ? 'open' : p.sev) === sev);
    if (!items.length) continue;
    host.append(h('section', { className: 'pr-group pr-' + sev },
      h('h4', { text: `${title} · ${items.length}` }),
      h('ul', null, items.map((p) => h('li', { className: 'pr-item', 'data-addr': p.addr },
        h('span', { className: 'pr-msg', text: say(p.words || p.msg) }),
        h('span', { className: 'pr-where', text: p.line ? (p.scene ? T.inScene(chapter(p.scene), p.line) : T.lineN(p.line)) : T.wholeEpisode }),
        h('span', { className: 'pr-code', text: p.code }),
        p.end && onEnd ? h('button', { className: 'pr-show', type: 'button', 'data-act': 'own-end', onClick: () => onEnd(p), text: T.putEnd }) : null,
        p.line ? h('button', { className: 'pr-show', type: 'button', onClick: () => onShow(p), text: T.show }) : null)))));
  }
  if (placed && (placed.others.E || placed.others.W)) host.append(h('p', { className: 'pr-note', text: T.othersNote(placed.others.E, placed.others.W) }));
  for (const t of notes || []) host.append(h('p', { className: 'pr-note warn', text: t }));
}
