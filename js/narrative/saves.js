// Сохранения формата 2 (сюжетный движок, этап 1): ключи, упаковка, проверка, повтор решений после правки текста.
// В базу не ходит: читает и пишет chat.js (техзадание 3.4, 5.8). Старые ключи (<id>, carry|…) здесь не трогаются.
// Чистый модуль: без страницы и DOM.
import { StoryRunner } from './runner.js';
import { hasKey, badName } from './rules.js';
import { LETTERS, letterIndex, cleanLabel, voteId } from './votes.js';

export const SAVE_SCHEMA = 1;
export const VOTE_SCHEMA = 1; // свой выбор зрителя на экране голосования (этап 2)
const MAX_SNAPSHOTS = 400; // как в engine.js
const MAX_DECISIONS = 2000;
const MAX_LOG = 20000; // длиннее лента – не наша запись (самая длинная серия – меньше 1000 строк)

// Ключи в хранилище progress
export const saveKey = (id) => 'v2|' + id;
export const prevKey = (id) => 'v2|' + id + '|prev';
export const carryKey2 = (series, n) => 'v2|carry|' + String(series).toLowerCase() + '|' + n;
// свой выбор зрителя в голосовании vN сериала (этап 2): { schema:1, letter:'Б', label:'Прячься наверху', at:'<ISO>' }.
// Сериал – NFC, без пробелов по краям, строчными; код – через voteId из votes.js (в1, V1 → v1), как у voteResult.
// null (ключа нет) – сериал пустой или с «|», код не v1…v999 (v0, v01, v1000)
export function voteKey(series, id) {
  const s = typeof series === 'string' ? series.normalize('NFC').trim().toLowerCase() : '';
  const v = voteId(id);
  if (!s || s.indexOf('|') >= 0 || !v) return null;
  return 'v2|vote|' + s + '|' + v;
}

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isInt = (x) => typeof x === 'number' && isFinite(x) && Math.floor(x) === x;
const dateOf = (s) => { const t = Date.parse(s || ''); return isFinite(t) ? t : NaN; };

// Своё поле – только с хорошим именем; значение проверяет ok
function cleanMap(o, ok) {
  const r = {};
  if (!isObj(o)) return r;
  for (const k of Object.keys(o)) if (!badName(k) && ok(o[k])) r[k] = o[k];
  return r;
}
const cleanChar = (c) => (c && c.alive === false
  ? { alive: false, at: typeof c.at === 'string' ? c.at.slice(0, 16) : '', ep: isInt(c.ep) ? c.ep : 0 }
  : { alive: true });
function cleanChars(o) {
  const r = {};
  if (!isObj(o)) return r;
  for (const k of Object.keys(o)) if (!badName(k) && isObj(o[k])) r[k] = cleanChar(o[k]);
  return r;
}
const cleanFlags = (o) => cleanMap(o, (v) => v === true);
const copyOwn = (o) => cleanMap(o, () => true);
const cleanVars = (o) => cleanMap(o, (v) => typeof v === 'number' && isFinite(v));
const cleanDirs = (o) => cleanMap(o, (v) => v === 1 || v === -1); // state.lastDir: только 1 и -1
// Необязательные поля: removed (кто удалил главного героя из группы) – есть и похоже на имя, met (незнакомцы, которые уже
// написали) – не пустое; иначе поля нет
const cleanWho = (x) => (typeof x === 'string' && !badName(x) ? x.trim().slice(0, 100) : '');
function groupPart(to, from) {
  delete to.removed;
  const who = isObj(from) && hasKey(from, 'removed') ? cleanWho(from.removed) : '';
  if (who) to.removed = who;
  delete to.met;
  const met = isObj(from) && hasKey(from, 'met') ? cleanFlags(from.met) : {};
  if (Object.keys(met).length) to.met = met;
  return to;
}
const cleanDecisions = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string').slice(0, MAX_DECISIONS) : []);

// Наибольший номер сообщения в ленте
const maxId = (log) => log.reduce((m, it) => (isInt(it.id) && it.id > m ? it.id : m), 0);

// Сохранение из базы → проверенная копия или null (нет schema, мусор). schema больше нашей – вернётся как есть
// по виду, а loadV2 откроет его только для чтения (сохранение новой версии приложения не перезаписываем)
export function migrateSave(o) {
  if (!isObj(o) || !isInt(o.schema) || o.schema < 1) return null;
  const st = o.state;
  if (!isObj(st) || typeof st.scene !== 'string' || !isInt(st.index) || st.index < 0 || !Array.isArray(st.log)) return null;
  // каждая строка ленты – объект, и лента разумной длины (проверка безопасности: иначе ход падал или зависал)
  if (st.log.length > MAX_LOG || !st.log.every(isObj)) return null;
  switch (o.schema) {
    // будущая версия: case 2 – перевод в нынешний вид
    default: {
      // поля Engine – как есть (кроме служебных имён: Object.assign с «__proto__» из JSON подменил бы прототип),
      // поля формата 2 – проверенные копии
      const state = copyOwn(st);
      state.flags = cleanFlags(st.flags);
      state.chars = cleanChars(st.chars);
      state.vars = cleanVars(st.vars);
      state.decisions = cleanDecisions(st.decisions);
      state.tail = isInt(st.tail) && st.tail >= 0 ? st.tail : 0;
      state.voteAt = typeof st.voteAt === 'string' ? st.voteAt : null;
      // стрелки «Герои» (C8b) – необязательное поле: есть – только 1 и -1 со своими ключами
      if (hasKey(st, 'lastDir')) state.lastDir = isObj(st.lastDir) ? cleanDirs(st.lastDir) : null;
      groupPart(state, st);
      // поля Engine, без которых ход читается неверно: нет ended – это «идёт», а не «кончилась»
      state.ended = typeof st.ended === 'string' ? st.ended : null;
      state.atChoice = st.atChoice === true;
      state.seq = Math.max(isInt(st.seq) && st.seq >= 0 ? st.seq : 0, maxId(st.log));
      state.time = typeof st.time === 'string' ? st.time : '';
      state.myReact = copyOwn(st.myReact);
      // снимок отката – только с разумными полями: длина ленты 1e9 зависала бы на «Назад», -1 роняла бы ход
      const snapOk = (sn) => isObj(sn) && typeof sn.scene === 'string' && isInt(sn.index) && sn.index >= 0 &&
        isInt(sn.logLen) && sn.logLen >= 0 && sn.logLen <= st.log.length;
      const snapshots = (Array.isArray(o.snapshots) ? o.snapshots.filter(snapOk).slice(-MAX_SNAPSHOTS) : []).map((sn) => {
        const r = copyOwn(sn);
        r.flags = cleanFlags(sn.flags);
        r.ended = typeof sn.ended === 'string' ? sn.ended : null;
        r.atChoice = sn.atChoice === true;
        r.seq = isInt(sn.seq) && sn.seq >= 0 ? Math.min(sn.seq, state.seq) : state.seq;
        if (hasKey(sn, 'chars')) r.chars = cleanChars(sn.chars);
        if (hasKey(sn, 'vars')) r.vars = cleanVars(sn.vars);
        if (hasKey(sn, 'lastDir')) r.lastDir = isObj(sn.lastDir) ? cleanDirs(sn.lastDir) : null;
        return groupPart(r, sn);
      });
      return {
        schema: o.schema, sig: typeof o.sig === 'string' ? o.sig : '', textDate: typeof o.textDate === 'string' ? o.textDate : '',
        state, snapshots,
      };
    }
  }
}

// Перенос из базы → { schema, from, chars, vars, flags, decisions } (и removed, met, если есть) или null. Ключи – только свои и не служебные
export function migrateCarry(o) {
  if (!isObj(o) || !isInt(o.schema) || o.schema < 1) return null;
  return groupPart({
    schema: o.schema, from: typeof o.from === 'string' ? o.from : '',
    chars: cleanChars(o.chars), vars: cleanVars(o.vars), flags: cleanFlags(o.flags), decisions: cleanDecisions(o.decisions),
  }, o);
}

// Свой выбор из базы → { schema, letter, label, at } или null. letter – 'А'…'Г' (цифра и латинская буква тоже
// принимаются и приводятся к русской), label – cleanLabel из votes.js (без управляющих знаков и смены направления,
// до 80 знаков, можно пустую), at – строка даты или ''. Запись новее VOTE_SCHEMA – null: её не читаем
// и не перезаписываем (mayOverwriteVote)
export function migrateVote(o) {
  if (!isObj(o) || !isInt(o.schema) || o.schema < 1 || o.schema > VOTE_SCHEMA) return null;
  const i = typeof o.letter === 'string' ? letterIndex(o.letter) : -1;
  if (i < 0) return null;
  return {
    schema: o.schema, letter: LETTERS[i].letter,
    label: cleanLabel(o.label),
    at: typeof o.at === 'string' && isFinite(dateOf(o.at)) ? o.at.slice(0, 40) : '',
  };
}

// Можно ли писать поверх того, что лежит в базе: запись новой версии приложения (schema больше) не трогаем
export const mayOverwrite = (existing) => !(isObj(existing) && isInt(existing.schema) && existing.schema > SAVE_SCHEMA);
// то же для своего выбора под voteKey: перед каждой записью (C16)
export const mayOverwriteVote = (existing) => !(isObj(existing) && isInt(existing.schema) && existing.schema > VOTE_SCHEMA);

// Что положить под saveKey(rec.id)
export function packSave(runner, rec) {
  const o = runner.serialize();
  return { schema: SAVE_SCHEMA, sig: rec.sig || '', textDate: rec.date || '', state: o.state, snapshots: o.snapshots };
}

// Тёмный экран по эффектам ([эффект темнота-выбор] → 'choices', [эффект темнота…] → true), как в chat.js runEffects
function darkAfter(effects, dark) {
  for (const n of effects || []) {
    if (n.startsWith('темнота-выбор')) dark = 'choices';
    else if (n.startsWith('темнот')) dark = true;
  }
  return dark;
}

// Повтор решений на свежем ходу: тапы до кнопки, кнопка с тем же кодом решения; кода нет – стоп (дошли до сюда).
// Потом до tail тапов (стоп у кнопок и в конце). Ответ: { done, total, stopped }
export function replay(runner, decisions, tail) {
  const s = runner.state;
  const list = cleanDecisions(decisions);
  let done = 0, stopped = false;
  const tap = () => { const ctx = runner.step(); if (ctx) s.dark = darkAfter(ctx.effects, s.dark); return ctx; };
  outer: for (const id of list) {
    for (let guard = 0; !runner.currentChoice(); guard++) {
      if (s.ended !== null || guard > 20000 || !tap()) { stopped = true; break outer; }
    }
    const ch = runner.currentChoice();
    const i = (ch.ids || []).indexOf(id);
    if (i < 0) { stopped = true; break; }
    const ctx = runner.choose(i, undefined, true); // замок не мешает: решение уже принято раньше
    s.dark = darkAfter(ctx.effects, s.dark);
    done++;
  }
  if (!stopped) {
    const n = isInt(tail) && tail > 0 ? Math.min(tail, 20000) : 0;
    for (let k = 0; k < n; k++) {
      if (runner.currentChoice() || s.ended !== null || !tap()) break;
    }
  }
  // после повтора: всё скрытое в ленте открыто (иначе closedHidden в chat.js не даст листать),
  // свои реакции, ответы и закреп – с чистого листа (номера сообщений могли сдвинуться)
  const opened = {};
  const SPOILER = /(\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\|\|([^|]+)\|\|)/g; // как rich() в chat.js
  for (const it of s.log) {
    if (!isObj(it)) continue;
    const id = it.t === 'edit' ? it.target : it.id;
    if (it.hidden) opened[it.id + ':photo'] = true;
    if (typeof it.text === 'string') {
      let m, n = 0;
      SPOILER.lastIndex = 0;
      while ((m = SPOILER.exec(it.text))) if (m[5]) opened[id + ':' + n++] = true;
    }
  }
  s.opened = opened;
  s.myReact = {};
  delete s.myReply;
  delete s.myPin;
  return { done, total: list.length, stopped };
}

// Открыть серию формата 2: { runner, readOnly, backup, replayed }.
// saved – запись из базы под saveKey(rec.id) (или undefined), carry – запись под carryKey2 (или undefined).
//   нет сохранения                    → свежий ход
//   schema новее (даже испорченная)   → только чтение: запись новой версии приложения не перезаписываем никогда
//   мусор (не наша запись)            → свежий ход, backup = запись (chat.js кладёт её в prevKey)
//   textDate новее                    → ход из сохранения, только чтение (старый текст из памяти телефона – урок 24.11)
//   тот же sig                         → ход из сохранения (как раньше)
//   текст изменился                    → backup = сохранение (chat.js кладёт его в prevKey), свежий ход + повтор решений
// readOnly – chat.js ничего не пишет и предлагает «Начать заново» (тогда запись затирается – по просьбе зрителя)
// opts (этап 2) – { votes, picks } для карточки [итог vN], уходит в каждый StoryRunner без изменений
export function loadV2(story, rec, saved, carry, opts = {}) {
  const c = migrateCarry(carry);
  const fresh = () => new StoryRunner(story, null, c, opts);
  // решаем по самой записи, до проверки состояния: schema 99 с битым state – всё равно чужая новая запись
  const rawNewer = isObj(saved) && isInt(saved.schema) && saved.schema > SAVE_SCHEMA;
  const s = migrateSave(saved);
  if (!s) return { runner: fresh(), readOnly: rawNewer, backup: rawNewer || saved == null ? null : saved, replayed: null };
  const sceneOk = hasKey(story.scenes, s.state.scene);
  const newer = s.schema > SAVE_SCHEMA || dateOf(s.textDate) > dateOf(rec.date);
  if (newer) return { runner: sceneOk ? new StoryRunner(story, s, c, opts) : fresh(), readOnly: true, backup: null, replayed: null };
  if (s.sig === rec.sig && sceneOk) return { runner: new StoryRunner(story, s, c, opts), readOnly: false, backup: null, replayed: null };
  const runner = fresh();
  const replayed = replay(runner, s.state.decisions, s.state.tail);
  return { runner, readOnly: false, backup: saved, replayed };
}
