// Фото и звуки открытой истории на этом телефоне: адреса для показа, длина звука, размер картинки, новое имя.
// Удалили из истории – файл ещё сутки лежит (шаг назад вернёт), потом его стирает store.media.tidy.
import { usedMedia, ownSounds, isSound, freshName, namesIn, fits } from './media.js';
import { soundUrls } from './soundlist.js';
import { soundSeconds } from './soundlen.js';
import { imageHead } from '../editor/shared/mediause.js';
import { soundName } from '../js/storysounds.js';

export async function makeShelf(store, id) {
  const list = new Map(); // имя → { name, type, size, url, sec, w, h, at }
  const put = (m) => {
    const x = { name: m.name, type: m.type, size: m.size || m.bytes.byteLength, at: m.at || 0, url: URL.createObjectURL(new Blob([m.bytes], { type: m.type })), sec: 0, w: 0, h: 0 };
    if (isSound(m)) x.sec = soundSeconds(m.bytes) || 0; else { const q = imageHead(new Uint8Array(m.bytes)); x.w = q.w; x.h = q.h; }
    list.set(m.name, x);
    return x;
  };
  for (const m of await store.media.list(id).catch(() => [])) put(m);
  const all = () => [...list.values()];
  return {
    get: (name) => list.get(name) || null,
    url: (name) => (list.get(name) || { url: '' }).url,
    // свои звуки этой истории – новые сверху
    mine: () => ownSounds(all()).sort((a, b) => b.at - a.at),
    // чем играть [звук имя]: список разрешённых звуков и свои
    soundUrl(name) { const n = soundName(name), mine = {}; for (const m of ownSounds(all())) mine[m.name.replace(/\.[^.]+$/, '')] = m.url; return soundUrls([n], mine)[n] || ''; },
    // kind – «фото», «голос», «мой звук», «фон» → { ok, name } | { ok: false, code: full | space | db }
    async add(story, kind, { bytes, type, ext }) {
      if (fits(usedMedia(story, all()), bytes.byteLength)) return { ok: false, code: 'full' };
      const n = namesIn(story), r = await store.media.put(id, bytes, { name: freshName(kind, ext, [...list.keys(), ...n.files, ...n.sounds]), type });
      if (!r.ok) return r;
      if (!list.has(r.name)) put({ name: r.name, type, bytes, at: Date.now() });
      return { ok: true, name: r.name };
    },
    close() { for (const x of list.values()) URL.revokeObjectURL(x.url); list.clear(); },
  };
}
