// Схема сериала (техзадание этапа 3, раздел 5.3 и 12.1): серии слева направо полосками, голосование → канон,
// связи «запомнили в серии 1 – сработает в серии 2», кто где погиб, «До серии: …». Строится из схем серий
// (buildEpisodeMap), без перебора путей. Чистый модуль.
import { cut, lineKeys } from './mapmodel.js';
import { chapterName } from './chapters.js';

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();

// «До серии: погиб Олег, страх Аня = 4»
export function beforeText(list) {
  const parts = [];
  for (const b of list || []) {
    if (!b || typeof b !== 'object') continue;
    if (b.op === 'kill') parts.push('погиб ' + b.who);
    else if (b.op === 'set') parts.push(`${b.var}${b.who ? ' ' + b.who : ''} = ${b.value}`);
    else if (b.op === 'add') parts.push(`${b.var}${b.who ? ' ' + b.who : ''} ${b.value >= 0 ? '+' : ''}${b.value}`);
    else if (b.op === 'flag' || b.flag) parts.push(String(b.flag || b.name || ''));
  }
  return parts.map((t) => cut(t, 40)).join(', '); // длинное имя не растянет блок серии
}

// chapters – главы серии (chapters.js chaptersOf), их имена на схеме: «Лестница» у точки, «Глава 2 · Лестница» в подсказке
const shortOf = (e, key, name) => { const c = e.chapters && e.chapters.get(key); return c ? c.title || `Глава ${c.n}` : name; };
const fullOf = (e, key, name) => { const c = e.chapters && e.chapters.get(key); return c ? chapterName(c) : name; };
// eps: [{ id, n, title, model, why }] – model null: серия не открылась (блок без полоски); why – почему не открылась или не проверяется → { episodes, links, carry, deaths }
export function buildSeries(eps) {
  const list = eps.slice().sort((a, b) => (a.n || 0) - (b.n || 0));
  const episodes = list.map((e) => {
    const m = e.model;
    if (!m) return { id: e.id, n: e.n, title: e.title, published: e.published || { state: 'unknown' }, dots: [], before: '', model: null, why: e.why || '' };
    const dots = [];
    for (const s of m.steps) {
      const c = m.cards.get(s.key);
      const p = s.pocket;
      dots.push({
        key: s.key, name: shortOf(e, s.key, c ? c.name : s.key), full: fullOf(e, s.key, c ? c.name : s.key), kind: s.kind, dead: c ? c.deaths.map((d) => d.who) : [],
        pocket: p ? {
          kind: p.kind, n: p.rows.length, chain: p.keys || p.rows.flatMap((r) => r.chain), replay: !!p.replay,
          // ветки развилки (и вложенные сцены каждой) – для полоски сериала
          branches: p.rows.map((r) => ({ n: r.n, label: r.full || r.label || '', keys: lineKeys(r.sub), link: r.link || null })),
        } : null,
      });
    }
    return { id: e.id, n: e.n, title: e.title, published: e.published || { state: 'unknown' }, dots, before: e.n > 1 ? beforeText(m.before) : '', model: m, why: e.why || '', chapters: e.chapters || null };
  });

  // голосование серии n → кнопка «канон» в начале серии n+1
  const links = [];
  for (let i = 0; i + 1 < episodes.length; i++) {
    const a = episodes[i].model, b = episodes[i + 1].model;
    if (!a || !b || !a.vote) continue;
    let label = '', toKey = b.steps.length ? b.steps[0].key : null;
    if (b.replay) {
      toKey = b.replay.scene;
      const canon = b.replay.pocket.rows.find((r) => r.vote && r.vote.canon && (!a.vote.id || !r.vote.id || r.vote.id === a.vote.id));
      if (canon) {
        const opt = a.vote.options.find((o) => norm(o.full) === norm(canon.text) || norm(o.full) === norm(canon.full));
        label = 'канон: ' + cut(opt ? opt.full : canon.text || canon.full, 34);
      }
    }
    links.push({ from: i, to: i + 1, fromKey: a.vote.target || a.vote.scene, toKey, label: label || 'дальше', vote: a.vote.id });
  }

  // связи через флаги: запомнили в серии k – читается в серии m > k
  const carry = [];
  const seen = new Set();
  episodes.forEach((e, m) => {
    if (!e.model) return;
    const setHere = new Set(e.model.sets.map((s) => s.flag));
    for (const r of e.model.reads) {
      if (setHere.has(r.flag)) continue;
      for (let k = m - 1; k >= 0; k--) {
        const s = episodes[k].model && episodes[k].model.sets.find((x) => x.flag === r.flag);
        if (!s) continue;
        const id = [r.flag, k, m, r.scene].join('|');
        if (!seen.has(id)) {
          seen.add(id);
          const toName = fullOf(e, r.scene, (e.model.cards.get(r.scene) || { name: r.scene }).name);
          carry.push({
            flag: r.flag, from: { ep: k, key: s.scene, line: s.line, option: s.option }, to: { ep: m, key: r.scene, line: r.line },
            tip: `запомнили в серии ${episodes[k].n} – сработает в серии ${e.n}, «${toName}»`,
          });
        }
        break;
      }
    }
  });

  // кто где погиб: на линии и без условия – «на всех путях»
  const deaths = [];
  episodes.forEach((e) => {
    if (!e.model) return;
    for (const c of e.model.cards.values()) {
      for (const d of c.deaths) deaths.push({ who: d.who, n: e.n, ep: episodes.indexOf(e), key: c.key, scene: fullOf(e, c.key, c.name), all: !!c.onAll && !d.cond, line: d.line });
    }
    for (const p of e.model.pockets) {
      for (const r of p.rows) for (const b of r.badges) if (b.tone === 'dead') deaths.push({ who: b.who, n: e.n, ep: episodes.indexOf(e), key: p.from, scene: fullOf(e, p.from, (e.model.cards.get(p.from) || {}).name || p.from), all: false, line: r.line });
    }
  });
  return { episodes, links, carry, deaths };
}

export const deathText = (d) => `${cut(d.who, 30)} ✝ серия ${d.n}, «${cut(d.scene, 40)}» – ${d.all ? 'на всех путях' : 'на одном из путей'}`;
