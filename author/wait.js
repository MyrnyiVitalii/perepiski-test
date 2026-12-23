// Текст своей истории, который ещё не дошёл до базы: приложение могут убить в тот же миг. Кладём его в localStorage (это
// сразу), записали в базу – строка стирается. Одни и те же слова у обоих редакторов – на телефоне (write.js) и на
// компьютере (editor/store-device.js): закрыли один – второй продолжит.
// Строка у каждой вкладки своя (own-wait|история|вкладка): две вкладки не стирают слова друг друга. Строки прежних версий –
// без вкладки в имени – читаются так же.
import { parseStory2 } from '../js/narrative/format.js';

const waitKey = (id, tab) => 'own-wait|' + id + (tab ? '|' + tab : '');
const keysOf = (id) => { const out = [], one = waitKey(id); for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k === one || (k && k.startsWith(one + '|'))) out.push(k); } return out; };
const read = (key) => { try { const w = JSON.parse(localStorage.getItem(key) || 'null'); return w && typeof w.text === 'string' ? Object.assign(w, { key }) : null; } catch (e) { return null; } };
const all = (id) => { try { return keysOf(id).map(read).filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0)); } catch (e) { return []; } };
// Слова этой вкладки записаны или больше не нужны; чужих не трогаем
export const dropWait = (id, tab) => { try { localStorage.removeItem(waitKey(id, tab)); } catch (e) { /* нет памяти */ } };
// Историю удалили – слова всех вкладок
export const dropWaits = (id) => { try { for (const k of keysOf(id)) localStorage.removeItem(k); } catch (e) { /* нет памяти */ } };
// Найденные слова (readWait, leftWords) уже в базе; если та вкладка успела написать новее – её строка остаётся
export const dropFound = (w) => { try { const now = read(w.key); if (now && now.text === w.text) localStorage.removeItem(w.key); } catch (e) { /* нет памяти */ } };
// rev – номер записи, после которой правили; tab – чья вкладка. false – нет места, остаётся база
export const keepWait = (id, text, rev, tab) => { try { localStorage.setItem(waitKey(id, tab), JSON.stringify({ text, rev, tab, at: Date.now() })); return true; } catch (e) { return false; } };
// Слова, с которых продолжать: только продолжение того, что лежит в базе, самое новое. Испорченные и уже записанные стираем
export function readWait(id, rec) {
  let best = null;
  try {
    for (const k of keysOf(id)) {
      const w = read(k);
      if (!w || w.text === rec.text || parseStory2(w.text).errors.length) { localStorage.removeItem(k); continue; }
      if ((rec.by === w.tab || rec.rev === w.rev) && (!best || (w.at || 0) > (best.at || 0))) best = w;
    }
  } catch (e) { /* нет памяти – обойдёмся базой */ }
  return best;
}
// Слова других вкладок, которые в базу уже не лягут: позже записала другая вкладка, а эту закрыли. Сами их не пишем и не
// стираем – редактор спросит. skip – ключ строки, с которой уже продолжили
export const leftWords = (id, tab, skip = '') => all(id).filter((w) => w.key !== waitKey(id, tab) && w.key !== skip)[0] || null;
// Какой текст этой вкладки ждёт прямо сейчас – или ничего
export const waitText = (id, tab) => { const w = read(waitKey(id, tab)); return w ? w.text : undefined; };
// Все ждущие тексты истории: фото и звуки из них не убираем
export const waitTexts = (id) => all(id).map((w) => w.text);
