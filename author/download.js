// Отдать файл-копию человеку. В браузере – обычная загрузка; с иконки на айфоне загрузки ненадёжны – окно «Поделиться»,
// в нём есть «Сохранить в Файлы». Сам файл никуда не отправляется.
import { toast, sheet, note, btn } from './ui.js';
import { T } from './texts.js';
import { WARN_FILE } from './copyfile.js';

export const appUrl = new URL('../', import.meta.url).href; // адрес приложения – для слов другу
// Слова рядом с файлом. Safari, если дать ему и файл, и слова, может отдать одни слова (bugs.webkit.org 251500) – там только файл
export const wordsToo = () => !!navigator.canShare && !!navigator.share && /Chrome\/|Firefox\//.test(navigator.userAgent);

// Окно «Поделиться» или загрузка → 'shared', 'saved', 'stop' – передумал, '' – не вышло
export async function handOver(f, always = true, words = '') {
  try {
    const blob = new Blob([f.text], { type: 'text/plain' });
    if (navigator.canShare && (always || navigator.standalone)) {
      const file = new File([blob], f.name, { type: 'text/plain' });
      const both = { files: [file], text: words }, x = words && wordsToo() && navigator.canShare(both) ? both : { files: [file] };
      if (navigator.canShare(x)) {
        try { await navigator.share(x); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'stop'; }
      }
    }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = f.name; a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'saved';
  } catch (e) { console.warn(e); return ''; }
}
// Файл потом не откроется – спрашиваем до скачивания: слова в нём всё равно есть → да или нет
const askShut = (f, all) => new Promise((yes) => {
  let r = false;
  const s = sheet(T.shutTitle, [note(all ? T.shutAll(f.shut.map((x) => x.title), f.count > f.shut.length) : T.shutOne(f.shut[0].code === 'many')), btn(T.shutGo, '', () => { r = true; s.close(); }), btn(T.shutNo, 'txt', () => s.close())], { onClose: () => yes(r) });
});
export async function saveCopy(f, all = false) {
  if (!f) { toast(T.copyFail); return false; }
  if (f.heavy) { toast(f.heavy === 'one' ? T.sendHeavy : T.copyHeavy); return false; }
  if (f.shut && f.shut.length && !(await askShut(f, all))) return false;
  const r = await handOver(f, false), big = new Blob([f.text]).size > WARN_FILE;
  if (r !== 'stop') toast(!r ? T.copyFail : f.lost ? T.copyLost(f.lost) : big ? T.copyBig : r === 'shared' ? T.copyShared : T.copyDone);
  return r === 'shared' || r === 'saved';
}
