// Тестовый режим в окне (техзадание этапа 3, раздел 6 и 12.1): «телефон» с перепиской, кнопки шага, состояние героев
// с ручными правками. Ход – editor/shared/testrun.js на настоящем StoryRunner движка. Без пауз и «печатает…», картинки –
// подписями. Ничего не сохраняется: закрыли панель – прогона нет. Всё – через textContent.
import { createTest, varRows, TestTimeout } from './shared/testrun.js';
import { bidiShow } from './shared/bidi.js';
import { badge } from './shared/mapmodel.js';
import { innerNode } from './shared/kinds.js';
import { removers } from './shared/addkinds.js';
import { chapterFull, chapterRef } from './shared/chapterwords.js';
import { icon } from './cards.js';
import { h, clear } from './dom.js';
import { nameColor } from './scene.js';
import { T } from './texts.js';

const CHAT_ROWS = 500; // столько последних строк переписки рисуем сразу, остальные – кнопкой «выше ещё N»
const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

// host – куда добавить панель; api – { StoryRunner, replay, clampVar }; e – { n, title }; from – сцена «Тест отсюда»;
// prev – null (серия 1) или { n, carry, why } – конец прошлой серии (why – почему его нет);
// limit – срок действия «Тест отсюда», которое началось с прошлых серий (deadline);
// onRun({ visited, current, moved }) – подсветить схему; → { goTo(scene), highlight(), close() }
export function openTest(host, { api, story, e, from, prev, limit, onRun, onClose }) {
  const me = story.me || 'Главный герой';
  const hasEvents = Object.values(story.scenes).some((x) => x.items.some((n) => { const q = innerNode(n); return !!q && (q.t === 'removed' || q.t === 'returned'); }));
  let start = prev && prev.carry ? 'prev' : 'before';
  let target = from || null;
  let test = null;
  let note = null;      // { text, warn }
  let shown = '';       // сцена, которая сейчас подсвечена
  let rows = CHAT_ROWS; // сколько последних строк переписки видно
  let down = false, late = false; // кнопка мыши нажата; перерисовка ждёт, пока её отпустят

  const chat = h('div', { className: 'chat phone-log', role: 'log', 'aria-label': T.testChat, tabindex: '0' });
  const opts = h('div', { className: 'phone-opts' });
  const btn = (text, cls, fn, key) => h('button', { className: 'tb' + (cls ? ' ' + cls : ''), type: 'button', onClick: fn, 'data-fk': key, text });
  const bNext = btn(T.next, 'main', () => act(() => test.step()), 'next');
  const bChoice = btn(T.toChoice, '', () => act(() => { if (test.toChoice() === 'limit') note = { text: T.noChoice, warn: true }; }), 'choice');
  const bBack = btn(T.backOne, '', () => act(() => test.back()), 'back');
  const bBackCh = btn(T.backChoice, '', () => act(() => test.backChoice()), 'backch');
  const bStart = btn(T.fromStart, '', () => { target = null; begin(); }, 'start');
  const noteEl = h('p', { className: 'test-note', role: 'status' });
  const starts = h('div', { className: 'starts', role: 'group', 'aria-label': T.startState });
  const side = h('div', { className: 'test-state' });
  const el = h('aside', { className: 'testpanel', role: 'dialog', 'aria-label': T.testTitle(e.n) },
    h('div', { className: 'panel-head' },
      h('h3', { text: T.testTitle(e.n) }), h('span', { className: 'panel-lines', text: T.testNothing }),
      h('button', { className: 'panel-close', type: 'button', 'aria-label': T.testClose, title: T.testClose, onClick: () => close(), text: '×' })),
    starts,
    h('div', { className: 'test-cols' },
      h('div', { className: 'phone' }, chat, noteEl, opts, h('div', { className: 'test-btns' }, bNext, bChoice, bBack, bBackCh, bStart)),
      side));
  el.id = 'test';

  function close() { el.remove(); onRun(null); onClose(); }

  // начать прогон: с начала серии или с места target
  function begin(until = null) {
    note = null;
    shown = '';
    rows = CHAT_ROWS;
    act(() => {
      test = createTest(api, story, start === 'prev' ? prev.carry : null);
      if (!target) return;
      const name = chapterRef(story, target);
      let r;
      try { r = test.goTo(target, until); }
      catch (err) { if (!(err instanceof TestTimeout)) throw err; note = { text: T.goSlow(name), warn: true }; return; }
      note = r === 'ok' ? { text: T.testFromNote(name) } : r === 'forced' ? { text: T.forcedNote(name), warn: true } : { text: r === 'none' ? T.unreachable(name) : r === 'crash' ? T.crashed(name) : T.blocked(name), warn: true };
    });
  }

  // действие и перерисовка; ход движка упал – понятная строка вместо пустого окна
  function act(fn) {
    note = null;
    try { fn(); } catch (err) { note = { text: err instanceof TestTimeout ? T.testSlow : T.testCrash, warn: true }; }
    draw();
  }

  // Перерисовка после ввода числа – не сразу: Tab и щелчок сначала доходят до своей кнопки, фокус остаётся на ней
  function drawLater() {
    if (down) { late = true; return; }
    setTimeout(() => { if (el.isConnected) draw(); }, 0);
  }
  el.addEventListener('pointerdown', () => {
    down = true;
    const up = () => { down = false; document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); if (late) { late = false; drawLater(); } };
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  });

  function draw() {
    // после перерисовки фокус – на той же кнопке (клавиатура); её больше нет – на кнопку ответа или «Дальше»
    const act0 = document.activeElement;
    const fk = act0 && el.contains(act0) && act0.dataset ? act0.dataset.fk : null;
    drawStarts(); drawChat(); drawOpts(); drawState();
    const busy = !!test.choice || test.ended;
    bNext.disabled = busy; bChoice.disabled = busy;
    bBack.disabled = !test.canBack; bBackCh.disabled = !test.canBackChoice;
    noteEl.textContent = bidiShow(note ? note.text : test.lost ? T.lost(chapterRef(story, test.lost)) : test.ended ? T.testEnded : '');
    noteEl.className = 'test-note' + ((note && note.warn) || (!note && test.lost) ? ' warn' : '');
    chat.scrollTop = chat.scrollHeight; // после кнопок и строки снизу: они меняют высоту переписки
    if (fk) {
      const all = [...el.querySelectorAll('[data-fk]')].filter((x) => !x.disabled);
      const by = (k) => all.find((x) => x.dataset.fk === k);
      // «+» у предела выключилась – следующая живая кнопка за ней
      const every = [...el.querySelectorAll('[data-fk]')], at = fk.startsWith('pm') ? every.findIndex((x) => x.dataset.fk === fk) : -1;
      const to = by(fk) || (at >= 0 ? every.slice(at + 1).find((x) => !x.disabled) : null) || by('opt0') || by('next') || by('back');
      if (to) to.focus({ preventScroll: true });
    }
    const current = test.state.scene;
    onRun({ visited: test.visited, current, moved: current !== shown });
    shown = current;
  }

  function drawStarts() {
    clear(starts);
    starts.hidden = !prev;
    if (!prev) return;
    const one = (key, text, off) => {
      const b = h('button', { className: 'start' + (start === key ? ' on' : ''), type: 'button', 'aria-pressed': String(start === key), 'data-fk': 'start-' + key, onClick: () => { if (start !== key) { start = key; begin(); } }, text });
      b.disabled = !!off;
      return b;
    };
    starts.append(h('span', { className: 'starts-t', text: T.startState }), one('prev', T.startPrev(prev.n), !prev.carry), one('before', T.startBefore));
    if (!prev.carry) starts.append(h('span', { className: 'starts-why', text: prev.why || T.noPrev(prev.n) }));
  }

  // ---- переписка ----
  const tagsEl = (t) => (t && (t.effects.length || t.sounds.length || t.transition)
    ? h('div', { className: 'tags' }, t.transition ? h('span', { className: 'gtag trans', text: t.transition }) : null, t.effects.map((x) => h('span', { className: 'gtag', text: T.effectTag(x) })), t.sounds.map((x) => h('span', { className: 'gtag', text: T.soundTag(x) }))) : null);
  const info = (text, cls) => h('div', { className: 'info center ' + (cls || ''), text });
  const isHidden = (it) => !!it.hidden && !(test.state.opened && test.state.opened[it.id + ':photo']);

  function mediaEl(it) {
    if (it.kind === 'deleted') return h('span', { className: 'media', text: T.deleted });
    if (!it.file) return null;
    if (isHidden(it)) {
      return h('button', { className: 'hidden-photo', type: 'button', 'data-fk': 'ph' + it.id, text: T.hiddenPhoto,
        onClick: () => act(() => { test.state.opened = Object.assign({}, test.state.opened, { [it.id + ':photo']: true }); }) });
    }
    return h('span', { className: 'media', text: it.kind === 'audio' ? T.voice(it.file) : it.kind === 'video' ? T.video(it.file) : it.kind === 'sticker' ? T.sticker(it.file) : T.photo(it.file) });
  }

  function itemEl(it, byId) {
    switch (it.t) {
      case 'msg': {
        const who = h('span', { className: 'who', text: it.who });
        if (!it.me) who.style.color = nameColor(story, it.who); // CSSOM, не атрибут style – CSP разрешает
        const m = test.metaOf(it), re = it.reply ? byId.get(it.reply) : null;
        return h('div', { className: 'bubble ' + (it.me ? 'me' : 'them') },
          who,
          it.forwarded ? h('span', { className: 'fwd', text: T.forwarded(it.forwarded) }) : null,
          re ? h('span', { className: 'fwd', text: T.replyTo(re.who, re.text || re.file || '') }) : null,
          mediaEl(it),
          it.text && !isHidden(it) ? h('span', { className: 'txt', text: it.text }) : null,
          it.vanish ? h('span', { className: 'fwd', text: T.vanish(it.vanish) }) : null,
          m && m.time ? h('span', { className: 'tm', text: m.time }) : null);
      }
      case 'date': return info(it.text, 'date');
      case 'author': return info(it.text, 'author');
      case 'system': return h('div', { className: 'info center sys' }, h('span', { text: it.text }), it.sub ? h('span', { className: 'sub', text: it.sub }) : null);
      case 'voice': return h('div', { className: 'info center voice' }, h('span', { text: '▶ ' + (it.label || it.file || '') }), it.text ? h('span', { className: 'sub', text: it.text }) : null);
      case 'end': return info(it.title && it.title !== '-' ? T.endTitle(it.title) : T.end, 'end');
      case 'react': return info(T.reacted(it.who, it.emoji), 'aux');
      case 'edit': return info(T.edited(it.who, it.text), 'aux');
      case 'clear': return info(T.cleared, 'aux');
      default: return null;
    }
  }

  function drawChat() {
    clear(chat);
    const log = test.state.log, byId = new Map(log.map((it) => [it.id, it]));
    let scene = null, room = '';
    if (!log.length) chat.append(info(T.testEmpty));
    const first = Math.max(0, log.length - rows);
    if (first) chat.append(h('button', { className: 'tb more', type: 'button', 'data-fk': 'more', text: T.moreAbove(first), onClick: more }));
    for (let i = first; i < log.length; i++) {
      const it = log[i];
      // стрелка в сцену, которой нет: это обрыв, а не конец серии – строка снизу говорит об этом
      if (it.t === 'end' && i === log.length - 1 && test.lost) continue;
      const m = test.metaOf(it);
      if (m && m.scene !== scene) {
        scene = m.scene;
        chat.append(h('div', { className: 'scene-mark', text: chapterFull(story, scene) }));
      }
      const before = m ? tagsEl(m) : null, x = itemEl(it, byId), after = m ? tagsEl(m.after) : null;
      // личный чат ([чат Аня]) и возврат в общий
      const moved = (it.room || '') !== room ? info(it.room ? T.room(it.room) : T.roomBack) : null;
      room = it.room || '';
      for (const n of [before, moved, x, after]) if (n) chat.append(n);
    }
  }

  // ещё строки сверху: видимое место не прыгает
  function more() {
    rows += CHAT_ROWS;
    const below = chat.scrollHeight - chat.scrollTop;
    drawChat();
    chat.scrollTop = chat.scrollHeight - below;
    (chat.querySelector('.more') || chat).focus({ preventScroll: true });
  }

  function drawOpts() {
    clear(opts);
    const ch = test.choice;
    if (!ch) return;
    opts.append(h('div', { className: 'choices-title', text: ch.vote ? T.voteQ(ch.vote.id, ch.vote.question || '') : T.chooses(story.me || 'Владелец телефона') }));
    const why = test.locks();
    // закрытая кнопка – как у зрителя: серая, с причиной; автор может открыть её в тесте отдельной кнопкой
    ch.options.forEach((o, i) => { opts.append(h('button', { className: 'optb' + (ch.vote ? ' vote' : '') + (why[i] ? ' shut' : ''), type: 'button', 'data-fk': 'opt' + i, 'aria-disabled': why[i] ? 'true' : null, onClick: () => { if (!why[i]) act(() => test.choose(i)); } },
      h('span', { className: 'opt-n', text: String(i + 1) }), h('span', { className: 'opt-l', text: o.label || o.text }),
      why[i] ? h('span', { className: 'opt-why' }, icon('lock'), h('span', { text: T.shutBtn(why[i]) })) : null,
      o.vote ? h('span', { className: 'tag', text: o.vote.canon ? T.canon : T.notCanon }) : null,
      (o.effects || []).map(badge).filter(Boolean).map((b) => h('span', { className: 'bdg b-' + b.tone, text: b.text }))));
    if (why[i]) opts.append(h('button', { className: 'opt-force', type: 'button', 'data-fk': 'force' + i, title: T.openAnywayTip, 'aria-label': `${o.label || o.text}: ${T.openAnyway}. ${T.openAnywayTip}`, onClick: () => act(() => test.choose(i, true)) }, icon('unlock'), h('span', { text: `${i + 1} – ${T.openAnyway}` }), h('small', { text: T.openAnywayTip }))); });
    if (ch.vote) opts.append(h('p', { className: 'vote-note', text: T.voteHere }));
  }

  // ---- состояние ----
  const hand = (key) => (test.manual.includes(key) ? h('span', { className: 'hand', title: T.byHand, text: '✎' }) : null);

  // число сейчас, а не на момент рисования: «−» могут нажать сразу после ввода, до перерисовки
  const nowOf = (r) => { const x = varRows(story, test.state).find((y) => y.key === r.key); return x ? x.value : r.value; };

  function varEl(r) {
    const input = h('input', { className: 'num', type: 'number', 'aria-label': `${r.name} ${r.who}`.trim(), 'data-fk': 'num-' + r.key });
    input.min = r.min; input.max = r.max; input.value = r.value;
    // ввели число – в пределах; не число – остаётся прежнее
    input.addEventListener('change', () => {
      note = null;
      test.setVar(r.key, input.value);
      input.value = nowOf(r);
      drawLater();
    });
    const fill = h('span', { className: 'fill' });
    fill.style.width = (r.max > r.min ? Math.round(((r.value - r.min) / (r.max - r.min)) * 100) : 0) + '%';
    const pm = (d, t, off) => {
      const b = h('button', { className: 'pm', type: 'button', 'data-fk': `pm${d}-${r.key}`, 'aria-label': `${r.name} ${r.who} ${t}1`, onClick: () => act(() => test.setVar(r.key, nowOf(r) + d)), text: t });
      b.disabled = off;
      return b;
    };
    return h('div', { className: 'vrow', 'data-var': r.key }, h('span', { className: 'vn', text: r.name }), h('span', { className: 'bar' }, fill),
      pm(-1, '−', r.value <= r.min), input, pm(1, '+', r.value >= r.max), h('span', { className: 'handbox' }, hand('var:' + r.key)));
  }

  const changeText = (c) => (c.kind === 'var' ? `${c.who ? c.who + ': ' : ''}${c.name} ${c.from} → ${c.to}`
    : c.kind === 'group' ? T.groupChange(me, c.who) : c.kind === 'met' ? T.metChange(c.who)
    : c.kind === 'char' ? `${c.who}: ${T.status(story.characters[c.who], c.alive, c.at)}` : T.flagChange(c.name, c.on));
  const changeCls = (c) => (c.kind === 'group' ? (c.who ? 'b-down' : 'b-up') : c.kind === 'char' ? (c.alive ? 'b-up' : 'b-dead') : c.kind === 'var' ? (c.to > c.from ? 'b-up' : 'b-down') : 'b-flag');

  function drawState() {
    const s = test.state, rows = varRows(story, s);
    const keep = side.scrollTop;
    clear(side);
    if (test.manual.length) side.append(h('p', { className: 'by-hand', text: '✎ ' + T.byHand }));
    side.append(h('h4', { text: T.lastStep }),
      test.last && test.last.length ? h('ul', { className: 'changes' }, test.last.map((c) => h('li', { className: changeCls(c), text: changeText(c) })))
        : h('p', { className: 'none', text: test.last ? T.lastNothing : '–' }));
    // общий чат и незнакомцы (план 16)
    const strange = test.strangers(), outBy = s.removed || '';
    if (story.isGroup && (outBy || strange.length || hasEvents)) {
      side.append(h('h4', { text: T.groupTitle }));
      const row = (cls, text, key, fk, label, go) => h('div', { className: 'chat-st ' + cls }, h('span', { text }), hand(key), h('button', { className: 'life', type: 'button', 'data-fk': fk, onClick: () => act(go), text: label }));
      const by = outBy || removers(story)[0];
      if (by) side.append(row(outBy ? 'out' : 'in', outBy ? T.outGroup(me, outBy) : T.inGroup(me), 'group', 'group', outBy ? T.takeBack : T.takeOut, () => test.setRemoved(outBy ? '' : by)));
      for (const x of strange) side.append(row(x.met ? 'in' : '', x.met ? T.known(x.who) : T.unknown(x.who), 'met:' + x.who, 'met-' + x.who, x.met ? T.makeUnknown : T.makeKnown, () => test.setMet(x.who, !x.met)));
    }
    side.append(h('h4', { text: T.heroes }));
    for (const who of Object.keys(s.chars)) {
      const c = s.chars[who];
      const name = h('span', { className: 'hn', text: who });
      name.style.color = nameColor(story, who);
      side.append(h('section', { className: 'hero' + (c.alive ? '' : ' dead'), 'data-hero': who },
        h('div', { className: 'hrow' }, name, h('span', { className: 'hs', text: T.status(story.characters[who], c.alive, c.at) }), hand('char:' + who),
          h('button', { className: 'life', type: 'button', 'data-fk': 'life-' + who, onClick: () => act(() => test.setAlive(who, !c.alive)), text: c.alive ? T.makeDead(story.characters[who]) : T.makeAlive })),
        rows.filter((r) => r.who === who).map(varEl)));
    }
    const common = rows.filter((r) => !r.who);
    if (common.length) side.append(h('h4', { text: T.commonVars }), h('section', { className: 'hero' }, common.map(varEl)));
    const flags = test.flags();
    side.append(h('h4', { text: T.flagsTitle }));
    if (!flags.length) side.append(h('p', { className: 'none', text: '–' }));
    else side.append(h('div', { className: 'flags' }, flags.map((f) => {
      const on = !!(own(s.flags, f) && s.flags[f]);
      return h('button', { className: 'flag' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), 'data-fk': 'flag-' + f, onClick: () => act(() => test.setFlag(f, !on)) },
        h('span', { text: (on ? '✓ ' : '') + String(f).replace(/_/g, ' ') }), hand('flag:' + f));
    })));
    const dec = test.decisions();
    side.append(h('h4', { text: T.decisions(dec.length) }), dec.length
      ? h('ol', { className: 'decs' }, dec.map((d) => h('li', null, h('span', { className: 'ds', text: d.scene }), h('span', { text: (d.n ? d.n + '. ' : '') + d.label }))))
      : h('p', { className: 'none', text: '–' }));
    side.scrollTop = keep;
  }

  const focusNext = () => { const b = bNext.disabled ? opts.querySelector('button') : bNext; if (b) b.focus({ preventScroll: true }); };
  host.append(el);
  begin(limit || null);
  focusNext();
  return {
    goTo(scene) { target = scene; begin(); focusNext(); },
    highlight() { onRun({ visited: test.visited, current: test.state.scene, moved: false }); },
    close,
  };
}
