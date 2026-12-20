// Тестовый режим (сюжетный движок, этап 1): тестовый сайт /perepiski-test/ или запуск на компьютере.
// Только там видны истории с "test": true в stories/index.json (app.js) и, с C9, панель «Тест: состояние».
// На основном сайте и у Иры – никогда. Имя сайта – то же правило, что у базы (storage.js → siteName, раздел 4.9).
import { siteName } from './storage.js';
import { badName } from './narrative/rules.js';

const LOCAL = ['127.0.0.1', 'localhost', '[::1]'];

export function testMode(loc = typeof location !== 'undefined' ? location : null) {
  if (!loc) return false;
  if (LOCAL.indexOf(loc.hostname) >= 0) return true;
  return siteName(loc) === 'perepiski-test';
}

// Тестовая ли запись stories/index.json. Закрыто по умолчанию: всем видна только запись без «test» или с «test»: false;
// «test»: true, "true", 1, null и любое другое значение – только тестовый сайт и компьютер (ревью безопасности C8)
export const testOnly = (s) => !!s && Object.prototype.hasOwnProperty.call(s, 'test') && s.test !== false;

// ---------- Панель «Тест: состояние» (C9) ----------
// Только чтение: точные числа героев, кто жив, флаги, решения по порядку. Пункт меню чата – только формат 2 и
// testMode() (chat.js); на основном сайте нет ни пункта, ни панели. Числа зритель видит только здесь (техзадание 11.10 п. 3)

// Что показать (чистая функция, тест T11): story – разобранная серия формата 2, state – runner.state, sig – подпись текста.
// chars – все объявленные герои по порядку «Персонажи:» { name, alive, at, outside, vars: [{ name, value, min, max }] };
// shared – общие числа; flags – объявленные (и пришедшие переносом) { name, on }; decisions – { id, label } по порядку
export function panelModel(story, state, sig = '') {
  const s = state || {};
  const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const vars = story.vars || {};
  const names = Object.keys(vars);
  const num = (name, key) => ({ name, value: own(s.vars, key) ? s.vars[key] : null, min: vars[name].min, max: vars[name].max });
  const chars = (story.charOrder || []).filter((n) => story.characters[n] && story.characters[n].declared).map((n) => {
    const c = own(s.chars, n) ? s.chars[n] : null;
    const dead = !!(c && c.alive === false);
    return {
      name: n, alive: !dead, at: dead ? c.at || '' : '', outside: !!story.characters[n].outside,
      vars: names.filter((v) => vars[v].per === 'char' && own(s.vars, v + ':' + n)).map((v) => num(v, v + ':' + n)),
    };
  });
  const shared = names.filter((v) => vars[v].per !== 'char').map((v) => num(v, v));
  const flagNames = (story.flagList || []).slice();
  if (s.flags && typeof s.flags === 'object') for (const f of Object.keys(s.flags)) if (!badName(f) && flagNames.indexOf(f) < 0) flagNames.push(f);
  const flags = flagNames.map((f) => ({ name: f, on: own(s.flags, f) && s.flags[f] === true }));
  // код решения → подпись кнопки (коды разные по всей серии: в них сцена и номер выбора)
  const labels = {};
  for (const key of story.sceneOrder || []) {
    for (const n of (story.scenes[key] && story.scenes[key].items) || []) {
      if (n.t === 'choice' && n.ids) n.ids.forEach((id, i) => { labels[id] = n.options[i] ? n.options[i].label : id; });
    }
  }
  const decisions = (Array.isArray(s.decisions) ? s.decisions : []).map((id) => ({ id: String(id), label: own(labels, id) ? labels[id] : String(id) }));
  // sig – подпись текста серии из app.js («длина:число», до 24 знаков): сверить, тот ли текст в сохранении
  return { chars, shared, flags, decisions, sig: String(sig || '').slice(0, 24) };
}

// Открыть панель (шторка снизу). ui.js и i18n.js – только здесь: сам модуль нужен и тестам в Node (testMode, panelModel)
export async function openTestPanel(runner, story, sig = '') {
  const [{ h, sheet }, { t }] = await Promise.all([import('./ui.js'), import('./i18n.js')]);
  const m = panelModel(story, runner.state, sig);
  const cols = [];
  for (const c of m.chars) for (const v of c.vars) if (cols.indexOf(v.name) < 0) cols.push(v.name);
  const cell = (c, name) => {
    const v = c.vars.find((x) => x.name === name);
    return h('td', { class: 'tp-num' }, v && v.value !== null ? String(v.value) : '–');
  };
  const status = (c) => (c.alive ? t('tpAlive') : c.at ? t('tpDeadAt', { time: c.at }) : t('tpDead'));
  const table = h('table', { class: 'tp-table' },
    h('thead', {}, h('tr', {}, h('th', {}, t('tpChars')), ...cols.map((n) => h('th', { class: 'tp-num' }, n)))),
    h('tbody', {}, ...m.chars.map((c) => h('tr', { class: c.alive ? '' : 'dead', 'data-who': c.name },
      h('td', {}, h('div', { class: 'tp-name' }, c.name), h('div', { class: 'tp-sub' }, status(c) + (c.outside ? ' · ' + t('tpOutside') : ''))),
      ...cols.map((n) => cell(c, n))))));
  const box = h('div', { class: 'testpanel' },
    h('div', { class: 'tp-title' }, t('testPanel'), m.sig ? h('span', { class: 'tp-sig' }, 'sig ' + m.sig) : null),
    table,
    m.shared.length ? h('div', { class: 'tp-section' }, h('div', { class: 'tp-label' }, t('tpVars')),
      ...m.shared.map((v) => h('div', { class: 'tp-line' }, `${v.name}: ${v.value === null ? '–' : v.value} (${v.min}–${v.max})`))) : null,
    h('div', { class: 'tp-section' }, h('div', { class: 'tp-label' }, t('tpFlags')),
      m.flags.length ? h('div', { class: 'tp-flags' }, ...m.flags.map((f) => h('span', { class: 'tp-flag' + (f.on ? ' on' : '') }, (f.on ? '✓ ' : '') + f.name)))
        : h('div', { class: 'tp-sub' }, '–')),
    h('div', { class: 'tp-section' }, h('div', { class: 'tp-label' }, t('tpChoices')),
      m.decisions.length ? h('ol', { class: 'tp-dec' }, ...m.decisions.map((d) => h('li', {}, d.label))) : h('div', { class: 'tp-sub' }, '–')));
  return sheet(box);
}
