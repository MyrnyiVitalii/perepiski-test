// Тестовый режим (техзадание этапа 3, раздел 6 и 12.1): прогон серии на настоящем движке (StoryRunner), без экрана.
// Начало, «Тест отсюда» (короткий путь по схеме → решения → replay), шаг, кнопка, назад, что изменил последний шаг,
// пройденные сцены, ручные правки состояния. Ничего не хранит и не пишет. Чистый модуль: работает и в Node.
import { exitsOf } from './mapmodel.js';

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const copy = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x));
const MAX_TAPS = 3000;     // «До выбора»: круг без кнопок не должен вешать окно
const MAX_TRIES = 100;     // «Тест отсюда»: сколько путей пробуем, если короткий закрыт условием
const MAX_QUEUE = 4000;
const TICKS = 1024;        // часы смотрим раз в столько строк сцены: и в шаге из тысяч строк без реплик
export const ACTION_MS = 2000; // одно действие в окне (кнопка, «Тест отсюда», прошлые серии) – не дольше двух секунд

// Ход не уложился в срок: похоже на круг
export class TestTimeout extends Error {
  constructor() { super('слишком долго – похоже на круг'); this.name = 'TestTimeout'; }
}
// По дороге «Тест отсюда» – кнопка, закрытая замком
class ShutButton extends Error {}
// Срок одного действия – общий для всей цепочки (прошлые серии → «Тест отсюда»); check() – исключение, когда вышел
export function deadline(ms = ACTION_MS) {
  const until = Date.now() + ms;
  let n = 0;
  return {
    get left() { return until - Date.now(); },
    check() { if (Date.now() > until) throw new TestTimeout(); },
    tick() { if (++n % TICKS === 0) this.check(); },
  };
}

// Выходы сцены с решениями: [{ to, id }] – id есть только у кнопок
function edges(story, key) {
  const ex = exitsOf(story, key);
  const out = ex.cond.map((c) => ({ to: c.target, id: null }));
  if (ex.choice) ex.choice.options.forEach((o, i) => out.push({ to: o.target, id: ex.choice.ids && ex.choice.ids[i] !== undefined ? ex.choice.ids[i] : String(i) }));
  else for (const t of ex.targets) out.push({ to: t, id: null });
  return out.filter((e) => own(story.scenes, e.to));
}

// Пути от начала серии до сцены по схеме, от коротких к длинным: [{ scenes, decisions }]; пусто – на схеме не дойти
// limit – срок (deadline) или null: на большой схеме поиск путей тоже не вешает окно
export function* pathsTo(story, target, limit = null) {
  const start = story.sceneOrder[0];
  if (!own(story.scenes, target) || start === undefined) return;
  // сколько сцен до цели – обходом назад
  const back = new Map();
  for (const k of story.sceneOrder) for (const e of edges(story, k)) { if (!back.has(e.to)) back.set(e.to, []); back.get(e.to).push(k); }
  const dist = new Map([[target, 0]]);
  for (const q = [target]; q.length;) { const k = q.shift(); for (const p of back.get(k) || []) if (!dist.has(p)) { dist.set(p, dist.get(k) + 1); q.push(p); } }
  if (!dist.has(start)) return;
  // по полной длине (пройдено + осталось): первым выходит самый короткий, дальше – обходные
  const by = [];
  const put = (n) => { const f = n.scenes.length + dist.get(n.scenes[n.scenes.length - 1]); (by[f] || (by[f] = [])).push(n); };
  put({ scenes: [start], decisions: [] });
  let left = MAX_QUEUE;
  for (let f = 0; f < by.length; f++) {
    for (let i = 0; by[f] && i < by[f].length; i++) {
      const n = by[f][i], k = n.scenes[n.scenes.length - 1];
      if (k === target) { yield n; continue; }
      if (limit) limit.check();
      for (const e of edges(story, k)) {
        if (!dist.has(e.to) || n.scenes.includes(e.to) || --left < 0) continue;
        put({ scenes: n.scenes.concat(e.to), decisions: e.id === null ? n.decisions : n.decisions.concat(e.id) });
      }
    }
  }
}

// Числа, живые и флаги «до» и «после» → [{ kind: 'var'|'char'|'flag', … }] – что изменилось
export function diffState(story, a, b) {
  const out = [];
  for (const r of varRows(story, b)) {
    const x = own(a.vars, r.key) ? a.vars[r.key] : null;
    if (x !== r.value) out.push({ kind: 'var', name: r.name, who: r.who, from: x, to: r.value });
  }
  for (const n of Object.keys(b.chars || {})) {
    const x = own(a.chars, n) ? a.chars[n].alive : true, y = b.chars[n].alive;
    if (x !== y) out.push({ kind: 'char', who: n, alive: y, at: b.chars[n].at || '' });
  }
  for (const f of new Set(Object.keys(a.flags || {}).concat(Object.keys(b.flags || {})))) {
    const x = own(a.flags, f) && !!a.flags[f], y = own(b.flags, f) && !!b.flags[f];
    if (x !== y) out.push({ kind: 'flag', name: f, on: y });
  }
  // план 16: удалили из общего чата или вернули; незнакомец написал – теперь знакомы
  if ((a.removed || '') !== (b.removed || '')) out.push({ kind: 'group', who: b.removed || '', out: !!b.removed });
  for (const n of Object.keys(b.met || {})) if (!own(a.met, n)) out.push({ kind: 'met', who: n });
  return out;
}

// Все числа серии: [{ key, name, who, value, min, max }] – сначала по героям, потом общие
export function varRows(story, state) {
  const out = [];
  for (const name of Object.keys(story.vars || {})) {
    const d = story.vars[name];
    const whos = d.per === 'char' ? d.heroes || Object.keys(state.chars || {}) : [''];
    for (const who of whos) {
      const key = who ? name + ':' + who : name;
      if (own(state.vars, key)) out.push({ key, name, who, value: state.vars[key], min: d.min, max: d.max });
    }
  }
  return out;
}

// Прогон. api – { StoryRunner, replay, clampVar } движка; carry – перенос из прошлой серии или null.
// shared – общий срок (deadline) на весь прогон; без него у каждого действия свои две секунды. Срок вышел – TestTimeout
export function createTest(api, story, carry = null, shared = null) {
  let runner = null, clock = 0;
  let limit = shared || deadline();
  let visited = new Map();   // сцена → номер шага, на котором в неё вошли
  let manual = [];           // ручные правки: [{ key, no }]
  let meta = new WeakMap();  // строка ленты → { scene, effects, sounds, transition, after, time }
  let last = null;           // что изменил последний шаг (null – ещё не было)
  let scene = '';
  let strict = false;        // «Тест отсюда»: закрытую кнопку не нажимаем – ищем дорогу, которой пройдёт и зритель

  // шаг движка с пометками: номер шага на снимке отката, сцены, эффекты и звуки
  function wrap(name) {
    const base = api.StoryRunner.prototype[name];
    runner[name] = function (...args) {
      const len = runner.state.log.length, no = ++clock;
      const from = runner.state.scene, top = runner.snapshots[runner.snapshots.length - 1];
      let ctx;
      limit.check();
      if (strict && name === 'choose' && runner.locks()[args[0]]) throw new ShutButton();
      try { ctx = base.apply(runner, args); }
      catch (e) {
        // шаг упал на середине – возвращаем место до него (снимок уже сделан), иначе ход остаётся поломанным
        if (runner.snapshots.length && runner.snapshots[runner.snapshots.length - 1] !== top) runner.backOne();
        throw e;
      }
      if (!ctx) return ctx;
      const snap = runner.snapshots[runner.snapshots.length - 1];
      if (snap && snap.no === undefined) snap.no = no;
      const log = runner.state.log;
      const tags = { effects: ctx.effects || [], sounds: ctx.sounds || [], transition: ctx.transition || '' };
      for (let i = len; i < log.length; i++) meta.set(log[i], Object.assign({ scene: name === 'choose' ? from : scene || runner.state.scene, effects: [], sounds: [], transition: '', after: null, time: runner.state.time || '' }, i === len ? tags : null));
      // эффекты без новой строки (перед кнопками) – после последней
      if (log.length === len && len && (tags.effects.length || tags.sounds.length || tags.transition)) { const m = meta.get(log[len - 1]); if (m) m.after = tags; }
      enter(runner.state.scene, no);
      return ctx;
    };
  }
  function enter(key, no) { if (own(story.scenes, key) && !visited.has(key)) visited.set(key, no); }
  function fresh() {
    runner = new api.StoryRunner(story, null, carry, {});
    clock = 0; visited = new Map(); manual = []; meta = new WeakMap(); last = null; scene = '';
    // видит каждую строку до выполнения – так видны и сцены, которые пролетают без реплик
    runner.observer = () => { limit.tick(); scene = runner.state.scene; enter(scene, clock); };
    wrap('step'); wrap('choose');
    enter(runner.state.scene, 0);
  }
  const snap = () => ({ vars: copy(runner.state.vars), chars: copy(runner.state.chars), flags: copy(runner.state.flags), removed: runner.state.removed || '', met: copy(runner.state.met || {}) });
  // действие: свой срок (если нет общего) и что оно изменило – и тогда, когда ход упал на полпути
  const change = (fn) => {
    limit = shared || deadline();
    const a = snap();
    let r = true;
    try { r = fn(); } finally { if (r) last = diffState(story, a, runner.state); }
    return r;
  };

  // откат на шаг: сцены и ручные правки, которые были после него, – убираются
  function back(fn) {
    const before = runner.snapshots.map((s) => s.no);
    if (!fn()) return false;
    const no = before[runner.snapshots.length];
    if (no !== undefined) {
      for (const [k, v] of visited) if (v >= no) visited.delete(k);
      manual = manual.filter((m) => m.no < no);
    }
    enter(runner.state.scene, no || 0);
    const log = runner.state.log, m = log.length ? meta.get(log[log.length - 1]) : null;
    if (m) m.after = null;
    last = null;
    return true;
  }

  fresh();
  const t = {
    story, carry,
    get state() { return runner.state; },
    get choice() { return runner.currentChoice(); },
    get ended() { return runner.state.ended !== null; },
    // ход пришёл в сцену, которой нет (кнопка или стрелка с опечаткой)
    get lost() { return own(story.scenes, runner.state.scene) ? '' : runner.state.scene; },
    get visited() { return [...visited.keys()]; },
    get last() { return last; },
    get manual() { return [...new Set(manual.map((m) => m.key))]; },
    get canBack() { return runner.snapshots.length > 0; },
    get canBackChoice() { return runner.snapshots.some((s) => s.atChoice); },
    metaOf: (it) => meta.get(it) || null,
    restart() { fresh(); },
    step() { return !!change(() => runner.step()); },
    // листать до кнопок или конца; → 'choice' | 'end' | 'limit' (столько сообщений без кнопок – похоже на круг)
    toChoice() {
      let r = 'limit';
      change(() => {
        for (let i = 0; i < MAX_TAPS; i++) {
          if (runner.currentChoice()) { r = 'choice'; break; }
          if (runner.state.ended !== null || !runner.step()) { r = 'end'; break; }
        }
        return true;
      });
      return r;
    },
    // закрытую замком кнопку зритель не нажмёт; force – автор открыл её в тесте сам
    choose(i, force = false) {
      const ch = runner.currentChoice();
      if (!ch || !ch.options[i] || (!force && runner.locks(ch)[i])) return false;
      return !!change(() => runner.choose(i, undefined, force));
    },
    // причина на каждой кнопке, как у зрителя; '' – открыта
    locks: () => runner.locks(),
    back: () => back(() => runner.backOne()),
    backChoice: () => back(() => runner.backChoice()),
    // «Тест отсюда»: → 'ok' | 'none' (на схеме нет пути) | 'blocked' (пути есть, но их закрывают условия «если …»)
    // | 'forced' (зрителю сюда не попасть: по дороге закрытая кнопка – тест её открыл) | 'crash' (на каждом пути ход упал). until – срок действия, начатого раньше (прошлые серии); срок вышел –
    // TestTimeout, прогон при этом с начала
    goTo(target, until = null) {
      limit = shared || until || deadline();
      let tries = 0, crashed = 0, shut = 0;
      try {
        for (strict = true; ; strict = false) {
        for (const p of pathsTo(story, target, limit)) {
          if (tries++ >= MAX_TRIES) { tries--; break; }
          fresh();
          try {
            if (p.scenes.length > 1) {
              if (api.replay(runner, p.decisions, 0).stopped) continue;
              for (let i = 0; i < MAX_TAPS && !visited.has(target) && !runner.currentChoice() && runner.state.ended === null; i++) if (!runner.step()) break;
            }
          } catch (e) {
            if (e instanceof TestTimeout) throw e;
            if (e instanceof ShutButton) { shut++; continue; }
            crashed++; // этот путь упал – другой может дойти
            continue;
          }
          if (visited.has(target)) { last = null; return strict ? 'ok' : 'forced'; }
        }
        if (!strict || !shut) break;
        tries = 0; crashed = 0;
        }
      } catch (e) { fresh(); throw e; } finally { strict = false; }
      fresh();
      return !tries ? 'none' : crashed === tries ? 'crash' : 'blocked';
    },
    // ручные правки состояния – только в этом прогоне
    setVar(key, value) {
      const r = varRows(story, runner.state).find((x) => x.key === key);
      const n = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
      if (!r || !isFinite(n)) return false;
      const v = api.clampVar(story, r.name, n);
      if (v !== r.value) { runner.state.vars[key] = v; manual.push({ key: 'var:' + key, no: clock + 0.5 }); }
      return true;
    },
    setAlive(who, alive) {
      if (!own(runner.state.chars, who) || runner.state.chars[who].alive === !!alive) return false;
      runner.state.chars[who] = alive ? { alive: true } : { alive: false, at: runner.state.time || '', ep: story.episode || 0 };
      manual.push({ key: 'char:' + who, no: clock + 0.5 });
      return true;
    },
    setFlag(name, on) {
      if (!t.flags().includes(name)) return false;
      if (on) runner.state.flags[name] = true; else delete runner.state.flags[name];
      manual.push({ key: 'flag:' + name, no: clock + 0.5 });
      return true;
    },
    // вне общего чата: who – кто удалил, '' – снова в чате
    setRemoved(who) {
      if (!story.isGroup || (runner.state.removed || '') === who || (who && !own(runner.state.chars, who) && !own(story.characters, who))) return false;
      if (who) { runner.state.removed = who; runner.state.room = null; } else delete runner.state.removed;
      manual.push({ key: 'group', no: clock + 0.5 });
      return true;
    },
    // незнакомцы серии: [{ who, met }]; setMet – уже написал или ещё нет
    strangers: () => Object.keys(story.characters || {}).filter((n) => story.characters[n].stranger).map((who) => ({ who, met: runner.knows(who) })),
    setMet(who, on) {
      if (!t.strangers().some((x) => x.who === who && x.met !== !!on)) return false;
      const met = Object.assign(Object.create(null), runner.state.met || {});
      if (on) met[who] = true; else delete met[who];
      if (Object.keys(met).length) runner.state.met = met; else delete runner.state.met;
      manual.push({ key: 'met:' + who, no: clock + 0.5 });
      return true;
    },
    // объявленные флаги серии и пришедшие из прошлой
    flags: () => [...new Set((story.flagList || []).concat(Object.keys(runner.state.flags)))],
    // решения с подписями кнопок: [{ scene, n, label }]
    decisions() {
      const byId = new Map();
      for (const k of story.sceneOrder) for (const n of story.scenes[k].items) {
        if (n.t !== 'choice') continue;
        n.options.forEach((o, i) => { const id = n.ids && n.ids[i]; if (id !== undefined && !byId.has(id)) byId.set(id, { scene: story.scenes[k].name, n: i + 1, label: o.label || o.text || '' }); });
      }
      return runner.state.decisions.map((id) => byId.get(id) || { scene: '', n: 0, label: id });
    },
    carryOut: () => runner.carryOut('редактор'),
    voteReached: () => runner.state.voteAt !== null,
  };
  return t;
}

// Конец серии «кнопками по умолчанию» → перенос в следующую или null (серия не дошла до голосования и конца).
// По умолчанию – кнопка «канон» (повтор голосования), иначе первая кнопка, которую в этом ходе ещё не нажимали
// (круг «кнопка назад» не держит). Перенос – у голосования, как в приложении, или в конце серии.
// limit – общий срок цепочки серий (deadline); срок вышел – TestTimeout
export function defaultCarry(api, story, carry = null, limit = null) {
  const t = createTest(api, story, carry, limit || deadline());
  const used = new Set();
  for (let i = 0; i < 300; i++) {
    const r = t.toChoice();
    if (r === 'limit') return null;
    if (r === 'end' || t.choice.vote || t.voteReached()) return t.carryOut();
    const ch = t.choice;
    const key = (k) => ch.line + ':' + k;
    const shut = t.locks(); // закрытую кнопку зритель не нажмёт
    let pick = ch.options.findIndex((o) => o.vote && o.vote.canon);
    if (pick < 0) pick = ch.options.findIndex((o, k) => !shut[k] && !used.has(key(k)));
    if (pick < 0) pick = Math.max(0, shut.findIndex((x) => !x));
    used.add(key(pick));
    if (!t.choose(pick)) return null;
  }
  return null;
}
