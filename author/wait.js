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
// Сколько строк держать на историю: брошенные вкладки копили бы их без конца. Лишние – самые старые; строку вкладки, которая
// ещё открыта, не трогаем: в ней слова, которых больше нигде нет
const KEEP = 5, LIVE = 'own-tab|', DAY = 24 * 3600 * 1000;
const locks = () => (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.query ? navigator.locks : null);
// Пока у вкладки есть ждущие слова, она держит замок со своим именем; закрыли вкладку – браузер снимает его сам
const waiting = new Map(); // вкладка → { ids: истории, free: отпустить }
function hold(tab, id) {
  let w = waiting.get(tab);
  if (w) { w.ids.add(id); return; }
  const l = locks();
  if (!tab || !l) return;
  waiting.set(tab, w = { ids: new Set([id]), free: null });
  const till = new Promise((r) => { w.free = r; });
  try { l.request(LIVE + tab, () => till).catch(() => {}); } catch (e) { /* замков нет – живых узнаём по времени */ }
}
function release(tab, id) {
  const w = waiting.get(tab);
  if (w && w.ids.delete(id) && !w.ids.size) { waiting.delete(tab); w.free(); }
}
// Какие истории открыты во вкладке: с открытия и до закрытия страницы она держит замок own-story|история|вкладка. Файлы такой
// истории другие вкладки не стирают: их может вернуть «Шаг назад» (store.js)
const OPEN = 'own-story|';
export function holdStory(id, tab, l = locks()) {
  if (l) try { l.request(OPEN + id + '|' + tab, () => new Promise(() => {})).catch(() => {}); } catch (e) { /* замков нет – живых узнаём по времени */ }
}
// Открыта ли история в другой вкладке: true, false или null – браузер ответить не может
export async function openElsewhere(id, tab, l = locks()) {
  if (!l) return null;
  try { const q = await l.query(), pre = OPEN + id + '|'; return [...(q.held || []), ...(q.pending || [])].some((x) => x.name.startsWith(pre) && x.name !== pre + tab); } catch (e) { return null; }
}
// Убрать лишние строки истории. Кто открыт – спрашиваем у браузера; не умеет – своими считаем строки моложе суток
export async function pruneWaits(id, l = locks()) {
  try {
    const rows = keysOf(id).map((key) => [key, read(key)]).sort((a, b) => ((b[1] || {}).at || 0) - ((a[1] || {}).at || 0));
    if (rows.length <= KEEP) return;
    let live = null;
    if (l) { const q = await l.query(); live = new Set([...(q.held || []), ...(q.pending || [])].map((x) => x.name)); }
    for (const [key, w] of rows.slice(KEEP)) {
      if (w && (live ? live.has(LIVE + w.tab) : Date.now() - (w.at || 0) < DAY)) continue;
      const now = read(key);
      if (!now || (now.at || 0) === (w && w.at || 0)) localStorage.removeItem(key); // пока спрашивали, могли написать новее
    }
  } catch (e) { /* нет памяти */ }
}
// Слова этой вкладки записаны или больше не нужны; чужих не трогаем
export const dropWait = (id, tab) => { release(tab, id); try { localStorage.removeItem(waitKey(id, tab)); } catch (e) { /* нет памяти */ } };
// Историю удалили – слова всех вкладок
export const dropWaits = (id) => { try { for (const k of keysOf(id)) localStorage.removeItem(k); } catch (e) { /* нет памяти */ } };
// Найденные слова (readWait, leftWords) уже в базе; если та вкладка успела написать новее – её строка остаётся
export const dropFound = (w) => { try { const now = read(w.key); if (now && now.text === w.text) localStorage.removeItem(w.key); } catch (e) { /* нет памяти */ } };
// rev – номер записи, после которой правили; tab – чья вкладка. false – нет места, остаётся база
export const keepWait = (id, text, rev, tab) => { try { localStorage.setItem(waitKey(id, tab), JSON.stringify({ text, rev, tab, at: Date.now() })); hold(tab, id); if (keysOf(id).length > KEEP) pruneWaits(id); return true; } catch (e) { return false; } };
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
