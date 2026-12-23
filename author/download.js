// Отдать файл-копию человеку. В браузере – обычная загрузка; с иконки на айфоне загрузки ненадёжны – окно «Поделиться»,
// в нём есть «Сохранить в Файлы». Сам файл никуда не отправляется.
import { toast } from './ui.js';
import { T } from './texts.js';
import { WARN_FILE } from './copyfile.js';

// Окно «Поделиться» или загрузка → 'shared', 'saved', 'stop' – передумал, '' – не вышло
export async function handOver(f, always = true) {
  try {
    const blob = new Blob([f.text], { type: 'text/plain' });
    if (navigator.canShare && (always || navigator.standalone)) {
      const file = new File([blob], f.name, { type: 'text/plain' });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'stop'; }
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
export async function saveCopy(f) {
  if (!f) { toast(T.copyFail); return false; }
  if (f.heavy) { toast(f.heavy === 'one' ? T.sendHeavy : T.copyHeavy); return false; }
  const r = await handOver(f, false), big = new Blob([f.text]).size > WARN_FILE;
  if (r !== 'stop') toast(!r ? T.copyFail : f.lost ? T.copyLost(f.lost) : big ? T.copyBig : r === 'shared' ? T.copyShared : T.copyDone);
  return r === 'shared' || r === 'saved';
}
