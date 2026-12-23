// Текст своей истории, который ещё не дошёл до базы: приложение могут убить в тот же миг. Кладём его в localStorage (это
// сразу), записали в базу – строка стирается. Одни и те же слова у обоих редакторов – на телефоне (write.js) и на
// компьютере (editor/store-device.js): закрыли один – второй продолжит.
import { parseStory2 } from '../js/narrative/format.js';

const waitKey = (id) => 'own-wait|' + id;
export const dropWait = (id) => { try { localStorage.removeItem(waitKey(id)); } catch (e) { /* нет памяти */ } };
// rev – номер записи, после которой правили; tab – чья вкладка. false – нет места, остаётся база
export const keepWait = (id, text, rev, tab) => { try { localStorage.setItem(waitKey(id), JSON.stringify({ text, rev, tab, at: Date.now() })); return true; } catch (e) { return false; } };
export function readWait(id, rec) {
  try {
    const w = JSON.parse(localStorage.getItem(waitKey(id)) || 'null');
    // только продолжение того, что лежит в базе: другая вкладка успела позже – её правда новее
    if (w && typeof w.text === 'string' && w.text !== rec.text && (rec.by === w.tab || rec.rev === w.rev) && !parseStory2(w.text).errors.length) return w;
  } catch (e) { /* испорчено – обойдёмся базой */ }
  dropWait(id);
  return null;
}
// Какой текст ждёт прямо сейчас – или ничего
export const waitText = (id) => { try { return (JSON.parse(localStorage.getItem(waitKey(id)) || 'null') || {}).text; } catch (e) { return null; } };
