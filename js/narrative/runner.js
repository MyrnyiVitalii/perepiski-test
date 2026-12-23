// Ход истории формата 2 (сюжетный движок, этап 1): Engine + кто жив, числа героев, решения, голосование.
// Всё старое (сообщения, флаги, откат, звонки, чаты) делает Engine; здесь – только новое (техзадание 5.2).
// Этап 2: карточка [итог vN] («Зрители выбрали …», «Твой выбор …») и строка [потому что …].
// Чистый модуль: без страницы и DOM, работает и в Node (тесты T3, T4, проверка сюжета).
import { Engine } from '../engine.js';
import { initState, copyNarr, heroChanges, varKey } from './state.js';
import { applyEffect, testCondition, whyNot, hasKey, CONDITIONS } from './rules.js';
import { voteResult, letterIndex, LETTERS, parseVotesFile, cleanLabel, VOTES_SCHEMA } from './votes.js';

// Серая строка после ответа Иры на кнопке с «запомнится:»
export const NOTICE_REMEMBER = 'Это решение запомнится';
// Карточка [итог vN] и строка [потому что …] (этап 2, техзадание 7, раздел 6)
export const RESULT_TEXT = 'Зрители выбрали: ';
export const RESULT_TIE = 'Голосов поровну – решил автор канала: ';
export const RESULT_LOW = 'Голосов мало – решил автор канала: ';
export const RESULT_SUB = 'Твой выбор: ';
export const BECAUSE_TEXT = 'Потому что ';
// Главного героя удалили из группы и вернули – слова как в обычных мессенджерах
const REMOVED_VERB = { 'ж': 'удалила', 'м': 'удалил', '': 'удалил(а)' };
const RETURNED_VERB = { 'ж': 'добавила', 'м': 'добавил', '': 'добавил(а)' };
export const groupText = (t, who, gender) => (t === 'removed'
  ? `${who} ${REMOVED_VERB[gender] || REMOVED_VERB['']} вас из группы` : `${who} ${RETURNED_VERB[gender] || RETURNED_VERB['']} вас в группу`);
// Чего нет на экране, пока главный герой вне группы: этого в ней не видно
const IN_GROUP = ['msg', 'react', 'edit', 'pin'];
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

// Копия своих полей объекта (числа, флаги): без унаследованных и служебных имён
const ownCopy = (o) => {
  const r = {};
  if (o && typeof o === 'object') for (const k of Object.keys(o)) if (k !== '__proto__') r[k] = o[k];
  return r;
};

export class StoryRunner extends Engine {
  // opts (этап 2): votes – итоги голосований (parseVotesFile из votes.js), picks – свои выборы зрителя { v1: { letter, label } }.
  // Нужны только карточке [итог vN]; в сохранение не попадают – повтор с теми же opts даёт ту же ленту
  constructor(story, saved, carry = null, opts = {}) {
    super(story, saved, carry);
    const o = isObj(opts) ? opts : {};
    // итогам из opts не верим: ещё раз через разбор votes.js (файл целиком или уже разобранный ответ parseVotesFile)
    const v = o.votes;
    this.votes = isObj(v) ? parseVotesFile(v.schema === VOTES_SCHEMA && isObj(v.votes) ? v : { schema: VOTES_SCHEMA, votes: v }) : {};
    this.picks = isObj(o.picks) ? o.picks : {};
    this.replays = null; // vN → кнопки повтора голосования (ищутся один раз, при первой карточке)
    // observer(node, state) – видит каждую строку сцены перед выполнением (для проверки сюжета, analyzer.js)
    this.observer = null;
    // сохранение без новых полей (повреждено) – дополняем, чтобы ход не падал
    const s = this.state;
    if (!s.chars || !s.vars || !s.flags || !Array.isArray(s.decisions)) {
      const n = initState(story, carry);
      if (!s.chars || typeof s.chars !== 'object') s.chars = n.chars;
      if (!s.vars || typeof s.vars !== 'object') s.vars = n.vars;
      if (!s.flags || typeof s.flags !== 'object') s.flags = n.flags;
      if (!Array.isArray(s.decisions)) s.decisions = [];
    }
    if (typeof s.tail !== 'number') s.tail = 0;
    if (s.voteAt === undefined) s.voteAt = null;
  }

  // Начало серии: поля Engine + кто жив, числа, флаги (из переноса или «До серии»). trust формата 1 здесь не нужен
  freshState() {
    const s = super.freshState();
    const n = initState(this.story, this.carry);
    s.chars = n.chars;
    s.vars = n.vars;
    s.flags = n.flags;
    if (n.removed) s.removed = n.removed;
    if (n.met) s.met = n.met;
    s.decisions = [];
    s.tail = 0;
    s.voteAt = null;
    return s;
  }

  // Снимок для отката: к снимку Engine добавляем своё
  pushSnap() {
    super.pushSnap();
    const snap = this.snapshots[this.snapshots.length - 1];
    const s = this.state;
    snap.chars = copyNarr(s.chars);
    snap.vars = ownCopy(s.vars);
    snap.decLen = s.decisions.length;
    snap.tail = s.tail;
    snap.voteAt = s.voteAt;
    snap.lastDir = s.lastDir ? ownCopy(s.lastDir) : null;
    if (s.removed) snap.removed = s.removed;
    if (s.met) snap.met = ownCopy(s.met);
  }

  restore(snap) {
    const s0 = this.state;
    // снимок мог прийти из памяти телефона испорченным: длина ленты и место – только в разумных пределах
    // (logLen 1e9 зависал бы на «Назад», -1 ронял бы ход). engine.js не трогаем – правим копию снимка
    const sn = Object.create(null);
    for (const k of Object.keys(snap || {})) sn[k] = snap[k];
    const int = (x) => typeof x === 'number' && isFinite(x) && Math.floor(x) === x;
    sn.logLen = int(sn.logLen) ? Math.max(0, Math.min(sn.logLen, s0.log.length)) : s0.log.length;
    if (typeof sn.scene !== 'string' || !hasKey(this.story.scenes, sn.scene) || !int(sn.index) || sn.index < 0) { sn.scene = s0.scene; sn.index = s0.index; }
    if (typeof sn.ended !== 'string') sn.ended = null;
    sn.atChoice = sn.atChoice === true;
    if (!int(sn.seq) || sn.seq < 0) sn.seq = s0.seq;
    super.restore(sn);
    const s = this.state;
    if (snap.chars) s.chars = copyNarr(snap.chars);
    if (snap.vars) s.vars = ownCopy(snap.vars);
    if (typeof snap.decLen === 'number' && snap.decLen <= s.decisions.length) s.decisions.length = snap.decLen;
    if (typeof snap.tail === 'number') s.tail = snap.tail;
    if (snap.voteAt !== undefined) s.voteAt = snap.voteAt;
    if (snap.lastDir !== undefined) s.lastDir = snap.lastDir ? ownCopy(snap.lastDir) : null;
    if (snap.removed) s.removed = snap.removed; else delete s.removed;
    if (snap.met) s.met = ownCopy(snap.met); else delete s.met;
  }

  // На экране группа, в которой главного героя нет: писать нельзя, чужие сообщения не видны
  groupClosed() { return !!this.state.removed && !this.state.room && this.story.isGroup; }

  // Знаком ли главный герой с этим: «не знакомы» – только после того, как тот написал сам
  knows(name) {
    const c = hasKey(this.story.characters, name) ? this.story.characters[name] : null;
    return !(c && c.stranger) || !!(this.state.met && hasKey(this.state.met, name) && this.state.met[name]);
  }

  // Кому главный герой может написать лично: живые герои из «Персонажи:», кроме незнакомцев
  friends() {
    const story = this.story;
    return story.charOrder.filter((n) => story.characters[n].declared && !this.isMe(n) && !this.isDead(n) && this.knows(n));
  }

  // [удалили из группы Рома], [вернули в группу Инга]: на экране – группа, строка от мессенджера. Уже удалён, не удалён
  // или писать лично некому (тупик – проверка сюжета, U2) – события нет
  groupEvent(n, ctx) {
    const s = this.state;
    if (!!s.removed === (n.t === 'removed')) return 'next'; // повтор: ничего не случилось – и чат на экране тот же
    if (s.room) { s.room = null; ctx.roomChanged = true; }
    if (n.t === 'removed' && !this.friends().length) return 'next';
    if (!applyEffect(s, n, this.story)) return 'next';
    const c = hasKey(this.story.characters, n.who) ? this.story.characters[n.who] : null;
    return this.makeItem({ t: 'system', text: groupText(n.t, n.who, (c && c.gender) || ''), notice: n.t });
  }

  // Куда последний раз сдвинулось каждое число героя – стрелки на экране «Герои» (C8b): state.lastDir['страх:Вики'] = 1 | -1.
  // Необязательное поле (schema не меняется): сохранение без него – «стрелок нет»; откат возвращает его из снимка
  noteDirs(before) {
    const s = this.state;
    const ch = heroChanges(this.story, before, s.vars, s.chars);
    if (!ch.length) return;
    const d = ownCopy(s.lastDir);
    for (const c of ch) d[varKey(c.name, c.hero)] = c.dir;
    s.lastDir = d;
  }

  // Условия формата 2 и флаги – через реестр (флаги – только свои поля); старое «доверие» – как в Engine
  evalCond(c) {
    if (c && (hasKey(CONDITIONS, c.type) || c.type === 'flag' || c.type === 'invalid')) return testCondition(this.state, c, this.story);
    return super.evalCond(c);
  }

  // Строка сцены. «если а: если б: …» разворачиваем циклом (глубину не задаёт текст истории)
  process(node, ctx) {
    let n = node;
    for (;;) {
      if (this.observer) this.observer(n, this.state);
      if (n.t !== 'cond') break;
      if (!this.evalCond(n.cond)) return 'next';
      n = n.node;
    }
    if (IN_GROUP.indexOf(n.t) >= 0 && this.groupClosed()) { this.state.nextTyping = null; return 'next'; }
    switch (n.t) {
      case 'removed': case 'returned':
        return this.groupEvent(n, ctx);
      case 'kill':
        if (applyEffect(this.state, n, this.story)) (ctx.deaths || (ctx.deaths = [])).push(n.who);
        return 'next';
      case 'var':
        applyEffect(this.state, n, this.story);
        return 'next';
      // [телефон Ник], [воспоминание], [голосование …] – пометки для проверки сюжета и кнопок; на ход не влияют
      case 'phone': case 'flashback': case 'vote':
        return 'next';
      // [итог vN]: карточки нет, если нет ни данных голосования, ни кнопки «канон» у повтора
      case 'result': {
        const f = this.resultFields(n.id);
        return f ? this.makeItem(f) : 'next';
      }
      case 'because':
        return this.makeItem({ t: 'system', text: BECAUSE_TEXT + n.text, notice: 'because' });
      case 'end': {
        const r = super.process(n, ctx);
        if (n.kind && r && typeof r === 'object') r.kind = n.kind;
        return r;
      }
      case 'msg': {
        // незнакомец написал сам – теперь знакомы
        const r = super.process(n, ctx);
        if (!this.knows(n.who)) this.state.met = Object.assign(ownCopy(this.state.met), { [n.who]: true });
        return r;
      }
      default:
        return super.process(n, ctx);
    }
  }

  // Тап. tail – сколько тапов с последнего решения (для повтора после правки текста, saves.js)
  step() {
    const before = ownCopy(this.state.vars);
    const ctx = super.step();
    if (!ctx) return ctx;
    if (!ctx.deaths) ctx.deaths = [];
    const s = this.state;
    this.noteDirs(before);
    s.tail += 1;
    const ch = this.currentChoice();
    if (ch && ch.vote && s.voteAt !== ch.vote.id) { s.voteAt = ch.vote.id; ctx.voteReached = true; }
    return ctx;
  }

  // Кнопки с замком («нужно: …»): причина у каждой кнопки выбора или '' – открыта. Замков нет у голосования, его повтора
  // и звонка. Закрыты все (так быть не должно – проверка сюжета, L1) – последняя открыта: тупика не бывает.
  // asIs – для проверки сюжета: все закрыты – так и сказать
  locks(node = this.currentChoice(), asIs = false) {
    const opts = (node && node.options) || [];
    const res = opts.map((o) => {
      if (!o.need || node.vote || o.vote || this.state.call || testCondition(this.state, o.need, this.story)) return '';
      return o.lock || whyNot(this.state, o.need, this.story);
    });
    if (!asIs && res.length && res.every(Boolean)) res[res.length - 1] = '';
    return res;
  }

  // Кнопка: сообщения Иры, флаги и переход – Engine; потом «меняет:», «запомнится:», код решения. Закрытая – null.
  // force – повтор решений (saves.js): уже принятое решение остаётся, даже если условие потом поменяли в тексте
  choose(i, typed, force = false) {
    const node = this.currentChoice();
    if (node && !force && this.locks(node)[i]) return null;
    const before = ownCopy(this.state.vars);
    const s = this.state, len = s.log.length, seq = s.seq;
    const ctx = super.choose(i, typed);
    if (!ctx) return ctx;
    ctx.deaths = [];
    // вне группы сообщение главного героя никуда не уходит (в тексте истории так быть не должно – проверка сюжета, U1)
    if (this.groupClosed()) { s.log.length = len; s.seq = seq; ctx.items = []; ctx.item = null; }
    const opt = node.options[i];
    for (const e of opt.effects || []) {
      if (applyEffect(s, e, this.story) && e.op === 'kill') ctx.deaths.push(e.who);
    }
    if (opt.remember) {
      s.flags[opt.remember] = true;
      // после сообщений Иры, в том же чате (makeItem помнит [чат …])
      const it = this.makeItem({ t: 'system', text: NOTICE_REMEMBER, notice: 'remember' });
      s.log.push(it);
      ctx.items.push(it); // ctx.item не трогаем: это ответ Иры (к нему цепляется цитата в chat.js)
    }
    this.noteDirs(before);
    s.decisions.push(node.ids && node.ids[i] ? node.ids[i] : String(i));
    s.tail = 0;
    s.voteAt = null;
    return ctx;
  }

  // Кнопки повтора голосования vN (у выбора есть replay из format.js) или null
  replayChoice(id) {
    if (!this.replays) {
      this.replays = Object.create(null);
      for (const key of this.story.sceneOrder || []) {
        for (const n of this.story.scenes[key].items) {
          if (n.t === 'choice' && n.replay && !this.replays[n.replay.id]) this.replays[n.replay.id] = n;
        }
      }
    }
    return this.replays[id] || null;
  }

  // Подпись кнопки повтора с буквой letter: то, что Ира отвечает («текст:»), иначе надпись кнопки; нет такой – ''
  replayLabel(ch, letter) {
    const i = ch && letter ? ch.replay.letters.indexOf(letter) : -1;
    const o = i >= 0 ? ch.options[i] : null;
    return o ? cleanLabel(o.text) || cleanLabel(o.label) : '';
  }

  // Поля карточки [итог vN]: { t:'system', notice:'result', vote, text, sub } или null.
  // text – итог из votes (голосов меньше 10 или ничья – «решил автор канала», без процентов); без данных – канон
  // повтора, без процентов.
  // sub – «Твой выбор: …», если зритель голосовал на экране голосования (picks), иначе ''
  resultFields(id) {
    const r = voteResult(this.votes, this.story.series, id);
    const ch = this.replayChoice(id);
    let text = '';
    if (r) text = r.low ? RESULT_LOW + r.label : r.tie ? RESULT_TIE + r.label : RESULT_TEXT + r.label + ' · ' + r.percent.text;
    else if (ch && ch.replay.canon) {
      const c = this.replayLabel(ch, ch.replay.canon);
      if (c) text = RESULT_TEXT + c;
    }
    if (!text) return null;
    return { t: 'system', notice: 'result', vote: id, text, sub: this.pickLabel(id, r, ch) };
  }

  // «Твой выбор: …» по picks[vN]: буква должна быть среди вариантов голосования (по данным или по кнопкам повтора)
  pickLabel(id, r, ch) {
    const p = hasKey(this.picks, id) && isObj(this.picks[id]) ? this.picks[id] : null;
    const i = p && typeof p.letter === 'string' ? letterIndex(p.letter) : -1;
    if (i < 0) return '';
    const letter = LETTERS[i].letter;
    if (r && i >= r.percents.length) return '';
    if (!r && ch && ch.replay.letters.indexOf(letter) < 0) return '';
    const label = cleanLabel(p.label) || (r && letter === r.letter ? r.label : '') || this.replayLabel(ch, letter);
    return label ? RESULT_SUB + label : '';
  }

  isDead(name) {
    const c = hasKey(this.state.chars, name) ? this.state.chars[name] : null;
    return !!(c && c.alive === false);
  }

  // «ЧЧ:ММ» из [время] в момент смерти; '' – время неизвестно или герой жив
  deadAt(name) {
    return this.isDead(name) ? this.state.chars[name].at || '' : '';
  }

  // Перенос в следующую серию (ключ v2|carry|…, пишет chat.js): у голосования или в конце серии
  carryOut(from = '') {
    const s = this.state;
    const c = {
      schema: 1, from: String(from || ''),
      chars: copyNarr(s.chars), vars: ownCopy(s.vars), flags: ownCopy(s.flags), decisions: s.decisions.slice(),
    };
    if (s.removed) c.removed = s.removed; // вне группы и в следующей серии – пока не вернут
    if (s.met) c.met = ownCopy(s.met); // и знакомство не забывается
    return c;
  }
}
