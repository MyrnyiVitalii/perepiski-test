// Что окно помнит между запусками: выбранный вид, масштаб, ширина переписки (prefs) и как расставлены карточки серий (places).
// Хранит помощник (var/ на диске): порт у него каждый раз новый, и localStorage начинался бы с пустого места.
// Не записалось – работаем дальше, это не правка серии.
import { cleanHand, anyHand, carry } from './shared/handplace.js';

export function makePrefs(store) {
  const p = {};
  let timer = 0;
  const send = (hide) => { clearTimeout(timer); timer = 0; store.setPrefs(p, hide).catch(() => {}); };
  window.addEventListener('pagehide', () => { if (timer) send(true); });
  return {
    async load() { try { Object.assign(p, await store.prefs()); } catch { /* помощник не помнит – как в первый раз */ } },
    get: (k) => p[k],
    set(k, v) { if (p[k] === v) return; if (v === undefined) delete p[k]; else p[k] = v; clearTimeout(timer); timer = setTimeout(send, 400); },
  };
}

// Расставленные карточки: hand – для того текста, что в окне (story); текст стал другим – карточки переезжают вместе с ним
export function makePlaces(store) {
  const all = new Map(); // id серии → { hand, draft, story, wait }
  let timer = 0, late = null, chain = Promise.resolve();
  function send(id, base, hide) {
    const r = all.get(id);
    if (!r) return;
    const same = !base || !r.story || r.story === base, hand = same ? r.hand : carry(r.hand, r.story, base);
    const body = { id, hand: anyHand(hand) ? hand : null, draft: same || !anyHand(r.hand) ? null : r.hand }, go = () => store.setPlaces(body, hide && JSON.stringify(body).length < 30000).catch(() => {});
    chain = hide ? go() : chain.then(go);
  }
  const flush = (hide) => { clearTimeout(timer); timer = 0; const f = late; late = null; if (f) send(f.id, f.base(), hide); };
  window.addEventListener('pagehide', () => flush(true));
  return {
    // раз на серию, вместе с её текстом
    load(id) {
      const r = all.get(id);
      if (r) return r.wait;
      const x = { hand: null, draft: null, story: null, wait: null };
      all.set(id, x);
      x.wait = store.places(id).then((d) => { x.hand = cleanHand(d.hand); x.draft = cleanHand(d.draft); }, () => {});
      return x.wait;
    },
    // расстановка для текста story (того, что рисуем)
    of(id, story) {
      const r = all.get(id);
      if (!r) return null;
      if (r.story !== story) { if (r.story) r.hand = carry(r.hand, r.story, story); r.story = story; }
      return anyHand(r.hand) ? r.hand : null;
    },
    // вернулись правки из черновика – с ними и карточки, которые ставили уже при этих правках
    drafted(id, story) { const r = all.get(id); if (r && r.draft) { r.hand = r.draft; r.story = story; r.draft = null; } },
    any: (id) => { const r = all.get(id); return !!r && anyHand(r.hand); },
    set(id, story, hand) { const r = all.get(id); if (r) { r.hand = hand; r.story = story; } },
    // base() – разбор текста на диске: запись и для него, и для текста с правками
    save(id, base) { if (late && late.id !== id) flush(); late = { id, base }; clearTimeout(timer); timer = setTimeout(flush, 500); },
  };
}
