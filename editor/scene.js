// Панель сцены (техзадание этапа 3, 12.1): «как в чате» и текст сцены с номерами строк; правка текста – editor/edit.js.
// Картинки не показываются – подписи «фото: дом.jpg» (12.1). Всё – через textContent.
import { badge } from './shared/mapmodel.js';
import { eventWords } from './shared/chatview.js';
import { condWords as lockWords, sayCond } from './shared/condwords.js';
import { chapterFull, chapterRef } from './shared/chapterwords.js';
import { colorClass } from './shared/treecards.js';
import { h, clear, srcSpan } from './dom.js';
import { T } from './texts.js';

const COLORS = {
  'фиолетовый': '#6b4fd8', 'оранжевый': '#d9731f', 'розовый': '#c94a86', 'синий': '#3566c9', 'голубой': '#2a8fc4',
  'зелёный': '#2f8a57', 'зеленый': '#2f8a57', 'красный': '#c0392b', 'жёлтый': '#b8860b', 'желтый': '#b8860b', 'серый': '#6f6a63',
  'бирюзовый': '#1f9a8a', 'коричневый': '#8a5a2b', 'чёрный': '#333', 'черный': '#333',
};
const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
// цвет героя – только из своего списка (не из свойств объекта вроде «constructor»)
export const colorOf = (story, who) => {
  const c = own(story.characters, who) ? story.characters[who] : null;
  const name = String((c && c.color) || '').toLowerCase();
  return own(COLORS, name) ? COLORS[name] : '#6f6a63';
};

// цвет имени – светлый вариант того же цвета: на тёмном его видно (style.css)
export const nameColor = (story, who) => `var(--${colorClass(story, who)})`;

const badgeEl = (b) => h('span', { className: 'bdg b-' + b.tone, text: b.text });

function msgEl(story, n, tag) {
  const me = n.who === story.me || n.who === 'Я';
  const body = n.text || '';
  const media = n.file ? (n.kind === 'voice' ? T.voice(n.file) : T.photo(n.file)) : '';
  const who = h('span', { className: 'who', text: me ? story.me || n.who : n.who });
  if (!me) who.style.color = nameColor(story, n.who); // CSSOM, не атрибут style – CSP разрешает
  return h('div', { className: 'bubble ' + (me ? 'me' : 'them') },
    tag ? h('span', { className: 'if-tag', text: T.ifTag(tag) }) : null,
    who,
    body ? h('span', { className: 'txt', text: body }) : null,
    media ? h('span', { className: 'media', text: media }) : null,
    n.forwarded ? h('span', { className: 'fwd', text: T.forwarded(n.forwarded) }) : null);
}

const condSay = (c, story) => sayCond(c, story) || 'условие';
// Один пункт сцены → элемент «как в чате» (неизвестные команды – серой строкой с их типом)
function itemEl(story, n, tag) {
  if (!n || typeof n !== 'object') return null;
  if (n.t === 'cond') return itemEl(story, n.node, condSay(n.cond, story));
  const info = (text, cls) => h('div', { className: 'info ' + (cls || '') }, tag ? h('span', { className: 'if-tag', text: T.ifTag(tag) }) : null, text);
  switch (n.t) {
    case 'msg': return msgEl(story, n, tag);
    case 'date': return info(n.text, 'center');
    case 'time': return info(n.value, 'center');
    case 'transition': return info(n.text, 'center trans');
    case 'system': return info(n.text, 'center');
    case 'bg': return info(T.bg(n.file), 'aux');
    case 'sound': return info(T.sound(n.name), 'aux');
    case 'effect': return info(T.effect(n.name), 'aux');
    case 'typing': return info(T.typing(n.sec), 'aux');
    case 'pin': return info(T.pin(n.who), 'aux');
    case 'room': return info(T.room(n.title), 'aux');
    case 'removed': case 'returned': return info(eventWords(story, n), n.t === 'removed' ? 'dead' : 'aux');
    case 'kill': return info(T.died(n.who), 'dead');
    case 'var': { const b = badge(n); return b ? info(b.text, 'var b-' + b.tone) : null; }
    case 'jump': return info(T.jump(n.target) + (n.cond ? ' – ' + T.ifTag(condSay(n.cond, story)) : ''), 'jump');
    case 'vote': return info(T.voteQ(n.id, n.question), 'vote');
    case 'result': return info(T.result(n.id), 'vote'); // карточка [итог v1] (движок C14)
    case 'end': return info(T.end, 'center end');
    case 'choice': {
      const isVote = !!n.vote;
      return h('div', { className: 'choices' + (isVote ? ' vote' : '') },
        h('div', { className: 'choices-title', text: isVote ? T.voteQ(n.vote.id, n.vote.question || '') : T.chooses(story.me || 'Владелец телефона') }),
        n.options.map((o, i) => h('div', { className: 'opt' },
          h('span', { className: 'opt-n', text: String(i + 1) }),
          h('span', { className: 'opt-l', text: o.label || o.text }),
          o.vote ? h('span', { className: 'tag', text: o.vote.canon ? T.canon : T.notCanon }) : null,
          o.need ? h('span', { className: 'bdg b-lock', text: T.pgLock(lockWords(o.need, story), o.lock) }) : null,
          (o.effects || []).map(badge).filter(Boolean).map(badgeEl),
          (o.flags || []).length ? h('span', { className: 'bdg b-flag', text: T.remembers(o.flags.join(', ')) }) : null,
          h('span', { className: 'opt-to', text: T.jump(o.target) }))));
    }
    default: return info(T.unknown(n.t), 'aux');
  }
}

// Голосование зрителей: вопрос и варианты с номерами 1, 2 – как их видят зрители
function voteEl(v) {
  return h('div', { className: 'vote-box' },
    h('div', { className: 'vote-q', text: v.question || T.vote(v.id) }),
    h('ol', { className: 'vote-opts' }, v.options.map((o) => h('li', null,
      h('span', { className: 'vote-n', text: String(o.n) }),
      h('span', { className: 'vote-l', text: o.full || o.label }),
      o.desc ? h('span', { className: 'vote-d', text: o.desc }) : null))),
    h('p', { className: 'vote-note', text: T.voteWhere(v.scene, v.line) }));
}

// Замок вышедшей серии: пояснение, «Разблокировать» и вопрос перед этим
export function lockEl({ state, onUnlock }) {
  const box = h('div', { className: 'lock-box', role: 'group' });
  const draw = (ask) => {
    clear(box);
    if (!ask) {
      // пробел между словами и кнопкой – для чтения текста строки (на экране их разводит flex)
      box.append(h('span', { text: T.lockedNote[state] }), ' ', h('button', { className: 'tb', type: 'button', 'data-act': 'unlock', text: T.unlock, onClick: () => draw(true) }));
      return;
    }
    const no = h('button', { className: 'tb', type: 'button', 'data-act': 'unlock-no', text: T.unlockNo, onClick: () => { draw(false); box.querySelector('button').focus(); } });
    box.append(h('span', { text: T.unlockAsk[state] }), h('button', { className: 'tb danger', type: 'button', 'data-act': 'unlock-yes', text: T.unlockYes, onClick: onUnlock }), no);
    no.focus();
  };
  draw(false);
  return box;
}

// Показать сцену key; lines – строки файла (без концов строк), span – { start, end } (с 0, end – не включая);
// vote – голосование, если это сцена после него (карточка голосования на схеме)
// hl – строка файла (с 1), которую подсветить («Показать» в панели проблем); onTest – «Тест отсюда» (E6);
// onOpen – «Открыть» сцену как в чате (K1); edit (E2) – null (только просмотр) или { locked: '' | 'yes' | 'unknown', open: '' | 'yes' | 'unknown' – замок сняли, onEdit, onUnlock }; vscode – адрес файла
// → { box – место текста сцены (сюда встаёт поле правки), chat(story) – «как в чате» по другому разбору }
export function drawScene(panel, { story, key, lines, span, vote, hl, onClose, onTest, onOpen, edit, vscode }) {
  clear(panel);
  const sc = story.scenes[key];
  if (!sc) { panel.append(h('p', { className: 'msg', text: T.noScene })); return null; }
  const head = h('div', { className: 'panel-head' },
    h('h3', { text: vote ? T.vote(vote.id) : chapterFull(story, key) }),
    span ? h('span', { className: 'panel-lines', text: T.linesRange(span.start, span.end) }) : null,
    h('button', { className: 'panel-close', type: 'button', title: T.close, onClick: onClose, text: '×' }));
  const act = h('div', { className: 'panel-act' },
    onOpen ? h('button', { className: 'tb main', type: 'button', 'data-act': 'open-page', title: T.pgOpenTip, onClick: onOpen, text: T.pgOpen }) : null,
    onTest ? h('button', { className: 'run-btn', type: 'button', 'data-act': 'test-from', onClick: onTest, text: T.testFrom }) : null,
    edit && !edit.locked && span ? h('button', { className: 'tb', type: 'button', 'data-act': 'edit', onClick: edit.onEdit, text: T.edit }) : null,
    vscode ? h('a', { className: 'vs-link', href: `${vscode}:${(hl || (span ? span.start : 1))}`, 'data-act': 'vscode', text: T.vscode }) : null);
  const lock = edit && edit.locked ? lockEl({ state: edit.locked, onUnlock: edit.onUnlock }) : edit && edit.open ? h('p', { className: 'panel-note', text: T.unlocked[edit.open] }) : null;
  const chat = h('div', { className: 'chat' }, sc.items.map((n) => itemEl(story, n, '')));
  const src = h('ol', { className: 'src small' });
  if (span) {
    src.style.counterReset = 'ln ' + span.start;
    for (let i = span.start; i < span.end; i++) {
      const t = String(lines[i]).trim();
      const cls = /^==.*==$/.test(t) ? 'scene' : t.startsWith('//') ? 'comment' : t.startsWith('?') ? 'option' : t.startsWith('[') ? 'cmd' : '';
      src.append(h('li', { className: cls + (hl === i + 1 ? ' hl' : '') }, srcSpan(lines[i], T.bidiTip)));
    }
  }
  const box = h('div', { className: 'src-box' }, src);
  panel.append(head, act);
  if (lock) panel.append(lock);
  if (vote) panel.append(voteEl(vote), h('h4', { text: T.afterVote(chapterRef(story, key)) }));
  else panel.append(h('h4', { text: T.asChat }));
  panel.append(chat, h('h4', { text: T.sceneText }), box);
  if (!edit) panel.append(h('p', { className: 'panel-note', text: T.readOnlyNote }));
  panel.scrollTop = 0;
  const mark = src.querySelector('li.hl');
  if (mark) mark.scrollIntoView({ block: 'center' });
  return {
    box,
    chat(st) {
      const c = st.scenes[key];
      if (!c) return;
      // «Как в чате» выше поля правки: стало длиннее или короче – поле остаётся на месте
      const y = box.getBoundingClientRect().top;
      clear(chat).append(...c.items.map((n) => itemEl(st, n, '')).filter(Boolean));
      panel.scrollTop += box.getBoundingClientRect().top - y;
    },
  };
}
