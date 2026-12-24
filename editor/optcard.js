// Карточка варианта (K5, макеты 03A и 03B, правила экранов): все кнопки выбора рядом, у каждой – надпись, пояснение мелко,
// что отправит Ира, что изменит выбор (числа героев, «История запомнит», кто погибает, звук), сообщения только после
// этой кнопки и куда она ведёт. Каждое поле меняется и убирается; каждая правка – одна правка ядра { op: 'option' }
// (editor/shared/optionops.js); куда ведёт – правка дерева K6 через p.retarget. Голосование и повтор – только просмотр; вышедшая серия –
// только слова. Здесь же поля условия «если» для строки сцены (condFields, condOf). Всё – через textContent.
import { h, clear } from './dom.js';
import { OT } from './opt-texts.js';
import { colorOf, nameColor, lockEl } from './scene.js';
import { flagFromLabel } from './shared/optionops.js';
import { whyNot } from '../js/narrative/rules.js';
import { CT } from './card-texts.js';
import { lockWho } from './cards.js';
import { lockAt } from './shared/treecards.js';
import { autoWords, condOfLock, freshLock, lockScales, scaleOf } from './shared/locks.js';
import { chapterFull } from './shared/chapterwords.js';
import { PART_KINDS, HOW, HOW_MOST, condFromParts, partsOfCond, nameOf } from './shared/condwords.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const plain = (s) => String(s == null ? '' : s).replace(/_/g, ' ');
const asName = (s) => String(s || '').trim().replace(/\s+/g, '_');
const signed = (v) => (v > 0 ? '+' + v : v < 0 ? '−' + Math.abs(v) : '0');

// герои, которые могут писать в чат (не сама Ира)
export function heroesOf(story) {
  return (story.charOrder || []).filter((n) => n !== story.me && story.characters[n] && story.characters[n].declared && !story.characters[n].notInChat);
}
const varHeroes = (story, v) => { const d = story.vars && story.vars[v]; return d && d.per === 'char' ? (d.heroes || []).slice() : []; };

// p: { story, key, item, focus, views: [optionView], rowTitle, mode: 'edit' | 'words' | 'vote' | 'view' | 'locked',
//      lock: { state, onUnlock } | null, scenes: [{ key, name }], onOp(op, mark) → { ok, msg }, onBack(), onNote(text, warn),
//      assets() → Promise<{ sounds }> }
// → { editing(), finish(), close() }
export function drawChoice(host, p) {
  const { story, key, views } = p;
  const scene = story.scenes[key].name, me = story.me || 'Владелец телефона';
  let open = null; // { done(), close() } – открытое поле
  let menu = null;
  let dead = false;
  clear(host);
  const all = p.mode === 'edit', words = all || p.mode === 'words';

  const head = h('div', { className: 'pg-head oc-head' },
    h('button', { className: 'pg-back', type: 'button', 'data-act': 'oc-back', onClick: () => { if (!open || finish()) p.onBack(); }, text: '‹ ' + chapterFull(story, key) }),
    h('h2', { className: 'pg-name', text: OT.title(nameOf(me)) }),
    h('span', { className: 'pg-gap' }));
  host.append(head);
  if (p.mode === 'locked' && p.lock) host.append(h('div', { className: 'pg-lock' }, lockEl(p.lock)));
  else if (p.mode === 'words') host.append(h('p', { className: 'pg-note', text: OT.wordsOnly }));
  else if (p.mode === 'vote') host.append(h('p', { className: 'pg-note', text: OT.vote }));
  else if (p.mode === 'view') host.append(h('p', { className: 'pg-note', text: OT.viewOnly }));

  const grid = h('div', { className: 'oc-grid', 'data-n': String(views.length) });
  host.append(grid);
  views.forEach((v, i) => grid.append(cardEl(v, i)));
  const f = grid.querySelector(`.oc-card[data-opt="${p.focus}"]`);
  if (f) { f.classList.add('on'); requestAnimationFrame(() => { if (!dead) f.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }); }

  const doOp = (op, err) => {
    if (open && !finish()) return { ok: false };
    const r = p.onOp(op, p.item);
    if (r && !r.ok) { if (err) err.textContent = r.msg || ''; else if (p.onNote) p.onNote(r.msg || '', true); }
    return r;
  };

  function cardEl(v, i) {
    const at = { scene, item: p.item, opt: i };
    const base = (act, extra) => Object.assign({ op: 'option', act, at, expect: v.expect }, extra);
    const card = h('section', { className: 'oc-card', 'data-opt': String(i), 'aria-label': OT.label + ' ' + (i + 1) });
    const err = h('p', { className: 'pg-err oc-err', role: 'status' });
    const w = words && v.can.words, more = all && v.can.more;
    const sec = (title, ...kids) => h('div', { className: 'oc-sec' }, h('h3', { className: 'oc-t', text: title }), ...kids);

    // ---- надпись и пояснение ----
    const labelBox = h('div', { className: 'oc-label' }, h('span', { className: 'pg-opt-n', text: String(i + 1) }),
      field(h('span', { className: 'oc-label-t', text: v.label }), w, { title: OT.labelTip(i + 1), value: v.label, make: (t) => base('label', { text: t }), err, act: 'oc-label' }));
    const desc = v.desc
      ? h('div', { className: 'oc-line' }, h('span', { className: 'oc-small', text: OT.desc + ': ' }),
        field(h('span', { className: 'oc-desc', text: v.desc }), w, { title: OT.descTip, value: v.desc, make: (t) => base('desc', { text: t }), err, act: 'oc-desc' }),
        w ? xBtn('oc-desc-x', () => doOp(base('desc', { text: '' }), err)) : null)
      : w ? addLink('oc-desc-add', OT.descAdd, (btn) => ask(btn, { title: OT.descTip, value: '', make: (t) => base('desc', { text: t }), err })) : null;
    card.append(sec(OT.label, labelBox, desc));

    // ---- что отправит Ира ----
    const send = v.send;
    const modes = h('div', { className: 'oc-seg', role: 'radiogroup', 'aria-label': OT.sends(me) });
    for (const [m, t] of [['label', OT.sendLabel], ['own', OT.sendOwn], ['none', OT.sendNone]]) {
      const b = h('button', { className: 'oc-seg-b' + (send.mode === m ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(send.mode === m), 'data-act': 'oc-send-' + m, text: t });
      b.disabled = !w || send.media;
      b.addEventListener('click', () => {
        if (send.mode === m) return;
        doOp(base('send', m === 'own' ? { mode: 'own', msgs: [v.label] } : { mode: m }), err);
      });
      modes.append(b);
    }
    const sendBody = [];
    if (send.mode === 'label') sendBody.push(h('p', { className: 'oc-small', text: OT.sendSame(me) }));
    else if (send.mode === 'none') sendBody.push(h('p', { className: 'oc-small', text: OT.sendNothing(me) }));
    else if (send.media) sendBody.push(h('p', { className: 'oc-small', text: OT.sendMedia }));
    else {
      send.msgs.forEach((t, k) => {
        const others = (list) => base('send', { mode: list.length ? 'own' : 'none', msgs: list });
        sendBody.push(h('div', { className: 'oc-line' },
          field(h('span', { className: 'oc-bubble me', text: t }), w, { title: OT.sendTip, value: t, make: (x) => others(send.msgs.map((y, j) => (j === k ? x : y))), err, act: 'oc-sent' }),
          w ? xBtn('oc-sent-x', () => doOp(others(send.msgs.filter((_, j) => j !== k)), err)) : null));
      });
      if (w) sendBody.push(addLink('oc-sent-add', OT.sendMore, (btn) => ask(btn, { title: OT.sendMore, value: '', make: (x) => base('send', { mode: 'own', msgs: send.msgs.concat([x]) }), err })));
    }
    card.append(sec(OT.sends(me), modes, ...sendBody));

    // ---- что изменит этот выбор ----
    const fx = v.effects, flags = v.flags, rem = v.remember, sounds = v.sounds;
    const setFx = (list) => doOp(base('effects', { effects: list }), err);
    const setMem = (fl, r) => doOp(base('memory', { flags: fl, remember: r }), err);
    const rows = [];
    fx.forEach((e, k) => {
      const swap = (patch) => setFx(fx.map((x, j) => (j === k ? Object.assign({}, x, patch) : x)));
      const drop = more ? xBtn('oc-fx-x', () => setFx(fx.filter((_, j) => j !== k))) : null;
      if (e.op === 'kill') {
        rows.push(h('div', { className: 'oc-fx kill' }, h('span', { className: 'oc-ic', 'aria-hidden': 'true', text: '†' }),
          heroPick(e.who, heroesOf(story), more, (x) => swap({ who: x }), OT.hero), h('span', { text: ' ' + OT.dies('').trim() }), h('span', { className: 'pg-gap' }), drop));
        return;
      }
      const hs = varHeroes(story, e.var);
      // «+0» нет: из +1 вниз сразу −1, из −1 вверх – +1
      const step = (d) => swap({ value: e.op === 'add' && e.value + d === 0 ? e.value + 2 * d : e.value + d });
      rows.push(h('div', { className: 'oc-fx' },
        e.who ? avatar(story, e.who) : null,
        e.who && hs.length ? heroPick(e.who, hs, more, (x) => swap({ who: x }), OT.hero) : null,
        h('span', { className: 'oc-fx-var', text: plain(e.var) + (e.op === 'set' ? ' ' + OT.becomes : '') }),
        h('span', { className: 'oc-step' },
          stepBtn('−', OT.minus, more, () => step(-1), 'oc-fx-minus'),
          h('span', { className: 'oc-step-v', 'data-act': 'oc-fx-v', text: e.op === 'set' ? String(e.value) : signed(e.value) }),
          stepBtn('+', OT.plus, more, () => step(1), 'oc-fx-plus')),
        h('span', { className: 'pg-gap' }), drop));
    });
    const memAll = flags.concat(rem ? [rem] : []);
    memAll.forEach((name) => {
      const isRem = name === rem;
      const rename = (x) => { const n = asName(x); return base('memory', { flags: flags.map((y) => (y === name ? n : y)), remember: isRem ? n : rem }); };
      rows.push(h('div', { className: 'oc-fx mem' }, h('span', { className: 'oc-ic', 'aria-hidden': 'true', text: '✎' }),
        h('span', { text: OT.remember + ' ' }),
        field(h('b', { className: 'oc-flag', text: plain(name) }), more, { title: OT.rememberTip, value: plain(name), make: rename, err, act: 'oc-flag' }),
        h('span', { className: 'pg-gap' }),
        more ? xBtn('oc-flag-x', (btn) => dropName(btn, name, () => setMem(flags.filter((y) => y !== name), isRem ? '' : rem), err)) : null));
      // «Это решение запомнится» – у одного имени
      if (isRem || !rem) {
        const tg = h('input', { className: 'oc-tg', type: 'checkbox', 'data-act': 'oc-remember-show', 'aria-label': OT.rememberShow });
        tg.checked = isRem;
        tg.disabled = !more;
        tg.addEventListener('change', () => {
          if (tg.checked) setMem(flags.filter((y) => y !== name), name);
          else setMem(flags.concat([name]), '');
        });
        rows.push(h('label', { className: 'oc-fx oc-sub' }, tg, h('span', { text: OT.rememberShow })));
      }
    });
    sounds.forEach((s, k) => {
      rows.push(h('div', { className: 'oc-fx' }, h('span', { className: 'oc-ic', 'aria-hidden': 'true', text: '▶' }), h('span', { text: OT.sound + ': ' }),
        soundPick(s, more, (x) => doOp(base('sound', { sounds: sounds.map((y, j) => (j === k ? x : y)) }), err)), h('span', { className: 'pg-gap' }),
        more ? xBtn('oc-sound-x', () => doOp(base('sound', { sounds: sounds.filter((_, j) => j !== k) }), err)) : null));
    });
    if (!rows.length) rows.push(h('p', { className: 'oc-small', text: OT.changesNone }));
    if (more) rows.push(addLink('oc-more', OT.more, (btn) => moreMenu(btn, v, base, err)));
    // вышедшая серия: что кнопка меняет, запоминает и куда ведёт, не меняется – у зрителей сохранено, что они нажали
    const why = () => (p.mode === 'words' ? h('p', { className: 'oc-small oc-why', 'data-act': 'oc-why', text: OT.releasedField }) : null);
    card.append(sec(OT.changes, ...rows, why()));

    const lock = lockPart(v, i, more, w, base, err);
    if (lock) card.append(sec(CT.lock, ...lock, v.need ? why() : null));

    // ---- только после этой кнопки ----
    const br = v.branch.map((b) => h('div', { className: 'oc-line' },
      h('span', { className: 'oc-bubble' }, h('span', { className: 'oc-who', text: b.who }), h('span', { text: b.text })),
      more && b.expect ? xBtn('oc-branch-x', () => doOp({ op: 'removeItem', at: { scene: b.scene, item: b.item }, expect: b.expect }, err)) : null));
    br.forEach((el, k) => { const who = el.querySelector('.oc-who'); if (who) who.style.color = nameColor(story, v.branch[k].who); });
    if (!br.length) br.push(h('p', { className: 'oc-small', text: OT.branchNone }));
    if (more) br.push(addLink('oc-branch-add', OT.branchAdd, (btn) => branchForm(btn, base, err)));
    card.append(sec(OT.branch, ...br, why()));

    // ---- дальше ----
    const sel = h('select', { className: 'pg-f-in oc-next', 'data-act': 'oc-next', 'aria-label': OT.nextTip });
    // сцена, из которой уже не выйти к концу серии, – серым и с причиной, как на схеме
    const cant = p.nextCant && all && v.can.more ? p.nextCant(i) : new Set();
    for (const s of p.scenes) { const o = h('option', { text: OT.nextScene(s.name) + (cant.has(s.key) ? OT.nextLoop : '') }); o.value = s.key; o.disabled = cant.has(s.key); sel.append(o); }
    sel.value = v.target;
    // p.retarget(номер варианта, ключ сцены) → { ok, op } – правка дерева K6 (editor/shared/treeops.js, act 'retarget') – или { ok: false, msg }
    sel.disabled = !all || !v.can.more || !p.retarget;
    sel.addEventListener('change', () => {
      const m = p.retarget(i, sel.value), r = m.ok ? doOp(m.op, err) : m;
      if (!m.ok) { err.textContent = m.msg; err.hidden = false; }
      if (!r || !r.ok) sel.value = v.target;
    });
    card.append(sec(OT.next, sel, why()), err);
    return card;
  }

  // ---- замок (план 16): те же правки, что на карточке схемы ----
  function lockPart(v, i, more, w, base, err) {
    const ch = story.scenes[key].items[p.item], o = ch && ch.options ? ch.options[i] : null;
    if (!o || o.vote || (!v.need && (!more || v.can.call))) return null;
    const set = (part) => doOp(base('lock', { need: part ? condOfLock(part) : null }), err);
    if (!v.need) return [addLink('oc-lock-add', CT.lockAdd, () => { const f = freshLock(story, key, p.item); if (f) set(f); else err.textContent = CT.lockNobody; })];
    const l = lockAt(story, key, p.item, o), q = l.part, rows = [], drop = more ? xBtn('oc-lock-x', () => set(null)) : null;
    if (q) {
      const d = scaleOf(story, q.var), most = q.how === 'atMost', lo = d.min + (most ? 0 : 1), hi = d.max - (most ? 1 : 0), fit = (x) => Math.max(lo, Math.min(hi, x));
      const who = h('select', { className: 'oc-pick', 'data-act': 'oc-lock-who', 'aria-label': CT.lockWho });
      lockScales(story).forEach((x) => x.heroes.forEach((n) => { const y = h('option', { text: lockWho({ var: x.var, who: n }) }); y.value = JSON.stringify([x.var, n]); who.append(y); }));
      who.value = JSON.stringify([q.var, q.who]); who.disabled = !more;
      who.addEventListener('change', () => { const [name, n] = JSON.parse(who.value), e = scaleOf(story, name); set(Object.assign({}, q, { var: name, who: n, value: Math.max(e.min + (most ? 0 : 1), Math.min(e.max - (most ? 1 : 0), q.value)) })); });
      const how = h('select', { className: 'oc-pick', 'data-act': 'oc-lock-how', 'aria-label': CT.lockHow });
      for (const [x, t] of [['atLeast', CT.atLeast], ['atMost', CT.atMost]]) { const y = h('option', { text: t }); y.value = x; how.append(y); }
      how.value = q.how; how.disabled = !more;
      how.addEventListener('change', () => set(Object.assign({}, q, { how: how.value, value: how.value === 'atMost' ? Math.min(d.max - 1, q.value) : Math.max(d.min + 1, q.value) })));
      rows.push(h('div', { className: 'oc-fx' }, who, how, h('span', { className: 'oc-step' },
        stepBtn('−', OT.minus, more && q.value > lo, () => set(Object.assign({}, q, { value: fit(q.value - 1) })), 'oc-lock-minus'), h('span', { className: 'oc-step-v', 'data-act': 'oc-lock-v', text: String(q.value) }),
        stepBtn('+', OT.plus, more && q.value < hi, () => set(Object.assign({}, q, { value: fit(q.value + 1) })), 'oc-lock-plus')), h('span', { className: 'pg-gap' }), drop));
    } else rows.push(h('div', { className: 'oc-fx', title: CT.lockHard }, h('span', { text: l.text }), h('span', { className: 'pg-gap' }), drop));
    rows.push(h('div', { className: 'oc-line' }, h('span', { className: 'oc-small', text: CT.lockSee + ' ' }),
      field(h('span', { className: 'oc-desc', text: v.lock || autoWords(story, v.need, whyNot) || CT.phLock }), w, { title: CT.phLock, value: v.lock, make: (t) => base('why', { text: t }), err, act: 'oc-lock-words' })));
    if (l.hint && l.hint.text) rows.push(h('p', { className: 'oc-small' + (l.hint.warn ? ' oc-lwarn' : ''), text: l.hint.text }));
    if (l.shut) rows.push(h('p', { className: 'oc-small oc-lwarn', text: CT.lockShut }));
    return rows;
  }

  // ---- поле на месте: щелчок – поле, Enter / «Готово» – правка, Esc / «Как было» – ничего ----
  function field(el, can, o) {
    if (!can) return el;
    el.classList.add('pg-ed', 'oc-ed');
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('title', o.title);
    el.setAttribute('data-act', o.act);
    const go = () => openField(el, o);
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === 'F2') && e.target === el) { e.preventDefault(); go(); } });
    return el;
  }
  function ask(btn, o) { openField(btn, o, true); }
  function openField(el, o, fresh) {
    if (dead) return;
    if (open && !finish()) return;
    const input = h('input', { className: 'pg-f-in oc-in', type: 'text', 'data-act': 'oc-field', 'aria-label': o.title });
    input.value = o.value;
    const box = h('span', { className: 'oc-field' }, input,
      h('button', { className: 'tb', type: 'button', 'data-act': 'oc-cancel', text: OT.cancel, onClick: () => close() }),
      h('button', { className: 'tb main', type: 'button', 'data-act': 'oc-done', text: OT.done, onClick: () => done() }));
    const close = () => { if (!open || open.box !== box) return; box.replaceWith(el); open = null; if (p.words) p.words(false); if (!fresh) el.focus({ preventScroll: true }); };
    const done = () => {
      const t = input.value.replace(/\s+/g, ' ').trim();
      if (t === o.value.trim()) { close(); return true; }
      if (!t && fresh) { close(); return true; }
      open = null; // правка перерисует карточку
      const r = p.onOp(o.make(t), p.item);
      if (r && r.ok) return true;
      open = { box, done, close };
      if (o.err) o.err.textContent = (r && r.msg) || '';
      input.focus();
      return false;
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); done(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
    input.addEventListener('input', () => { if (o.err) o.err.textContent = ''; if (p.words) p.words(input.value !== o.value); });
    el.replaceWith(box);
    open = { box, done, close };
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  function finish() { return open ? open.done() : true; }

  // ---- «Изменить ещё что-то» (макет 03B) ----
  function moreMenu(btn, v, base, err) {
    closeMenu();
    if (open && !finish()) return;
    const list = h('div', { className: 'oc-menu', role: 'menu', 'data-act': 'oc-menu' });
    const item = (act, ic, t, sub, run) => {
      const b = h('button', { className: 'oc-mi', type: 'button', role: 'menuitem', 'data-act': act },
        h('span', { className: 'oc-ic', 'aria-hidden': 'true', text: ic }), h('span', { className: 'oc-mi-t' }, h('b', { text: t }), h('span', { text: sub })));
      b.addEventListener('click', () => { closeMenu(); run(); });
      list.append(b);
    };
    const heroes = heroesOf(story);
    for (const name of Object.keys(story.vars || {})) {
      const hs = varHeroes(story, name), used = new Set(v.effects.filter((e) => e.var === name).map((e) => e.who));
      const who = hs.find((x) => !used.has(x) && x !== story.me) || hs.find((x) => !used.has(x));
      if (hs.length && !who) continue;
      item('oc-m-var', '↕', OT.mVar(name), OT.mVarSub(hs.map(nameOf).join(', ').replace(/^/, 'у ')), () => {
        doOp(base('effects', { effects: v.effects.concat([Object.assign({ op: 'add', var: name, value: 1 }, who ? { who } : {})]) }), err);
      });
    }
    item('oc-m-remember', '✎', OT.mRemember, OT.mRememberSub, () => {
      const taken = new Set((story.flagList || []).concat(Object.keys(story.vars || {}), v.flags, v.remember ? [v.remember] : []).map((x) => String(x).toLowerCase()));
      doOp(base('memory', { flags: v.flags.concat([flagFromLabel(v.label, taken)]), remember: v.remember }), err);
    });
    const killed = new Set(v.effects.filter((e) => e.op === 'kill').map((e) => e.who));
    const victim = heroes.find((x) => !killed.has(x));
    if (victim) item('oc-m-kill', '†', OT.mKill, OT.mKillSub, () => doOp(base('effects', { effects: v.effects.concat([{ op: 'kill', who: victim }]) }), err));
    item('oc-m-sound', '▶', OT.mSound, OT.mSoundSub, () => {
      Promise.resolve(p.assets ? p.assets() : {}).then((a) => {
        if (dead) return;
        const names = ((a && a.sounds) || []).map((s) => s.name).filter((n) => !v.sounds.includes(n));
        if (!names.length) { if (p.onNote) p.onNote(OT.noSounds, true); return; }
        doOp(base('sound', { sounds: v.sounds.concat([names[0]]) }), err);
      });
    });
    document.body.append(list);
    const r = btn.getBoundingClientRect();
    list.style.left = Math.max(8, Math.min(r.left, window.innerWidth - list.offsetWidth - 8)) + 'px';
    const below = r.bottom + 6, hh = list.offsetHeight;
    list.style.top = (below + hh > window.innerHeight - 8 ? Math.max(8, r.top - hh - 6) : below) + 'px';
    const outside = (e) => { if (!list.contains(e.target)) closeMenu(); };
    const key = (e) => {
      const l = [...list.querySelectorAll('.oc-mi')], k = l.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); btn.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); l[(k + 1) % l.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); l[(k - 1 + l.length) % l.length].focus(); }
    };
    document.addEventListener('mousedown', outside, true);
    list.addEventListener('keydown', key);
    menu = { close() { list.remove(); document.removeEventListener('mousedown', outside, true); menu = null; } };
    const first = list.querySelector('.oc-mi');
    if (first) first.focus();
  }
  function closeMenu() { if (menu) menu.close(); }

  // ---- новое сообщение в ветку: кто пишет и слова ----
  function branchForm(btn, base, err) {
    if (open && !finish()) return;
    const heroes = heroesOf(story);
    const pick = heroPick(heroes[0], heroes, true, () => {}, OT.branchWho);
    const input = h('input', { className: 'pg-f-in oc-in', type: 'text', 'data-act': 'oc-branch-words', 'aria-label': OT.branchWords });
    input.placeholder = OT.branchWords;
    const box = h('div', { className: 'oc-field oc-branch-form' }, pick, input,
      h('button', { className: 'tb', type: 'button', 'data-act': 'oc-cancel', text: OT.cancel, onClick: () => close() }),
      h('button', { className: 'tb main', type: 'button', 'data-act': 'oc-done', text: OT.done, onClick: () => done() }));
    const close = () => { if (!open || open.box !== box) return; box.replaceWith(btn); open = null; if (p.words) p.words(false); btn.focus({ preventScroll: true }); };
    const done = () => {
      const t = input.value.replace(/\s+/g, ' ').trim();
      if (!t) { close(); return true; }
      open = null;
      const r = p.onOp(base('branch', { who: pick.value, text: t }), p.item);
      if (r && r.ok) return true;
      open = { box, done, close };
      err.textContent = (r && r.msg) || '';
      input.focus();
      return false;
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); done(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
    input.addEventListener('input', () => { if (p.words) p.words(!!input.value.trim()); });
    btn.replaceWith(box);
    open = { box, done, close };
    input.focus();
  }

  // ---- мелкие части ----
  function xBtn(act, run) {
    const b = h('button', { className: 'oc-x', type: 'button', 'data-act': act, title: OT.remove, 'aria-label': OT.remove, text: '×' });
    b.addEventListener('click', (e) => { e.stopPropagation(); run(b); });
    return b;
  }
  // × у «История запомнит»: имя читают условия «если» в этой или следующих сериях – сначала вопрос, где слова пропадут;
  // нигде не читают – убрать сразу. p.readers(имя) → Promise<[{ episode, scenes }]>
  function dropName(btn, name, go, err) {
    if (open && !finish()) return;
    if (!p.readers) { go(); return; }
    btn.disabled = true;
    Promise.resolve(p.readers(name)).then((list) => {
      if (dead) return;
      btn.disabled = false;
      const used = (list || []).filter((x) => x.scenes.length);
      if (!used.length) { go(); return; }
      const row = btn.closest('.oc-fx');
      const box = h('div', { className: 'oc-ask', role: 'alertdialog', 'data-act': 'oc-ask', 'aria-label': OT.dropAsk(plain(name)) },
        h('p', { className: 'oc-ask-t', text: OT.dropAsk(plain(name)) }),
        h('ul', null, used.map((x) => h('li', { text: OT.dropWhere(x.episode, x.scenes) }))),
        h('p', { className: 'oc-small', text: OT.dropWhy }),
        h('div', { className: 'oc-field' },
          h('button', { className: 'tb', type: 'button', 'data-act': 'oc-ask-no', text: OT.dropNo, onClick: () => close() }),
          h('button', { className: 'tb danger', type: 'button', 'data-act': 'oc-ask-yes', text: OT.dropYes, onClick: () => { open = null; go(); } })));
      const close = () => { if (!open || open.box !== box) return; box.remove(); open = null; btn.focus({ preventScroll: true }); };
      (row || btn).after(box);
      open = { box, done: () => { close(); return true; }, close };
      box.querySelector('[data-act="oc-ask-no"]').focus();
    }, () => { btn.disabled = false; if (err) err.textContent = OT.dropFail; });
  }
  function addLink(act, text, run) {
    const b = h('button', { className: 'oc-add', type: 'button', 'data-act': act, text: '+ ' + text });
    b.addEventListener('click', (e) => { e.stopPropagation(); run(b); });
    return b;
  }
  function stepBtn(t, title, on, run, act) {
    const b = h('button', { className: 'oc-step-b', type: 'button', 'data-act': act, title, 'aria-label': title, text: t, onClick: () => run() });
    b.disabled = !on;
    return b;
  }
  function heroPick(cur, list, can, run, label) {
    const sel = h('select', { className: 'oc-pick', 'data-act': 'oc-hero', 'aria-label': label });
    for (const n of list.includes(cur) || !cur ? list : [cur].concat(list)) { const o = h('option', { text: n }); o.value = n; sel.append(o); }
    sel.value = cur || list[0] || '';
    sel.disabled = !can;
    sel.style.color = nameColor(story, sel.value);
    sel.addEventListener('change', () => { sel.style.color = nameColor(story, sel.value); run(sel.value); });
    return sel;
  }
  function soundPick(cur, can, run) {
    const sel = h('select', { className: 'oc-pick', 'data-act': 'oc-sound', 'aria-label': OT.sound });
    const o = h('option', { text: cur }); o.value = cur; sel.append(o);
    sel.value = cur;
    sel.disabled = !can;
    if (can && p.assets) {
      Promise.resolve(p.assets()).then((a) => {
        if (dead) return;
        for (const s of (a && a.sounds) || []) if (s.name !== cur) { const x = h('option', { text: s.name }); x.value = s.name; sel.append(x); }
      }, () => {});
    }
    sel.addEventListener('change', () => run(sel.value));
    return sel;
  }

  return {
    editing: () => !!open,
    finish,
    close() { dead = true; if (open && p.words) p.words(false); closeMenu(); },
  };
}

function avatar(story, who) {
  const a = h('span', { className: 'pg-ava', 'aria-hidden': 'true', text: String(who || '?').slice(0, 1) });
  a.style.background = colorOf(story, who);
  return a;
}

// ---- условие «если» у строки сцены: поля для formCard (editor/form.js) ----
// values: kind0, who0, var0, how0, value0, name0, kind1… (до трёх частей)
export function condValues(cond) {
  const parts = partsOfCond(cond);
  const v = {};
  (parts || []).forEach((x, k) => {
    v['kind' + k] = x.kind;
    if (x.who) v['who' + k] = x.who;
    if (x.var) v['var' + k] = x.var;
    if (x.how) v['how' + k] = x.how;
    if (x.value !== undefined) v['value' + k] = String(x.value);
    if (x.name) v['name' + k] = x.name;
  });
  return { values: v, hard: !!cond && !parts };
}
export function condFields(story, values) {
  const heroes = (story.charOrder || []).filter((n) => story.characters[n] && story.characters[n].declared);
  const vars = Object.keys(story.vars || {}), flags = story.flagList || [];
  const out = [];
  for (let k = 0; k < 3; k++) {
    const kinds = PART_KINDS.filter((x) => (x.kind !== 'var' || vars.length)).map((x) => [x.kind, x.label]);
    const kind = values['kind' + k] || (k ? '' : 'alive');
    out.push({ name: 'kind' + k, type: 'pick', label: OT.condPart(k), options: k ? [['', OT.condNoMore]].concat(kinds) : kinds, value: kind, reform: true });
    if (!kind) break;
    if (kind === 'alive' || kind === 'dead') out.push({ name: 'who' + k, type: 'pick', label: OT.condWho, options: heroes.map((x) => [x, x]), value: values['who' + k] || heroes[0] || '' });
    else if (kind === 'var') {
      const name = vars.includes(values['var' + k]) ? values['var' + k] : vars[0];
      out.push({ name: 'var' + k, type: 'pick', label: OT.condNum, options: vars.map((x) => [x, plain(x)]), value: name, reform: true });
      const hs = varHeroes(story, name);
      if (hs.length) out.push({ name: 'who' + k, type: 'pick', label: OT.condWho, options: hs.map((x) => [x, x]), value: hs.includes(values['who' + k]) ? values['who' + k] : hs[0] });
      out.push({ name: 'how' + k, type: 'pick', label: OT.condHow, options: values['how' + k] === 'atMost' ? HOW.concat([HOW_MOST]) : HOW, value: values['how' + k] || 'atLeast' });
      out.push({ name: 'value' + k, type: 'line', label: OT.condValue, value: values['value' + k] || '3', hint: '3' });
    } else out.push({ name: 'name' + k, type: 'pick', label: OT.condName, options: flags.map((x) => [x, plain(x)]), value: values['name' + k] || flags[0] || '', empty: OT.condNoNames });
  }
  return out;
}
// значения формы → условие движка или { error }; was – условие, которое меняют
export function condOf(story, values, was = null) {
  const parts = [];
  for (let k = 0; k < 3; k++) {
    const kind = values['kind' + k] || (k ? '' : 'alive');
    if (!kind) break;
    if (kind === 'alive' || kind === 'dead') parts.push({ kind, who: values['who' + k] });
    else if (kind === 'var') {
      const s = String(values['value' + k] || '').trim().replace(/^\+/, '').replace(/^[−–]/, '-');
      if (!/^-?\d{1,3}$/.test(s)) return { error: OT.condValueBad };
      const part = { kind, var: values['var' + k], how: values['how' + k] || 'atLeast', value: Number(s) };
      if (varHeroes(story, part.var).length) part.who = values['who' + k];
      parts.push(part);
    } else {
      if (!values['name' + k]) return { error: OT.condNoNames };
      parts.push({ kind, name: values['name' + k] });
    }
  }
  const cond = condFromParts(parts, was);
  return cond ? { cond } : { error: OT.condEmpty };
}
