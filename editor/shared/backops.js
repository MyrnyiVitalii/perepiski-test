// Шаг назад за сохранение: правки, которые делают из сохранённого текста base текст окна text. Тексты сцен (sceneDiff),
// переименования сцен (K4), строка «Флаги:» (K5) и число первого замка («Переменные:»): они – до сцен (новый флаг объявлен раньше, чем ставится) или
// после них (убранный флаг уже нигде не стоит). run(text, ops) – runOps; → [правки] или null. Совпадение байт – у того, кто зовёт.
// Чистый модуль: без страницы и без node:*.
import { sceneDiff, sceneRenames } from './patch.js';
import { flagLineOps, scaleOps, withHead } from './optionops.js';

const sceneOps = (engine, a, b) => sceneDiff(engine, a, withHead(engine, a, b)) || [];

export function backOps(engine, base, text, run) {
  const d = sceneDiff(engine, base, text);
  if (d) return d;
  for (const order of [[sceneRenames, flagLineOps, scaleOps, sceneOps], [sceneRenames, sceneOps, scaleOps, flagLineOps]]) {
    let pre = [], cur = base;
    for (const find of order) {
      const more = find(engine, cur, text);
      if (!more.length) continue;
      const mid = run(cur, more);
      if (!mid.ok) { pre = null; break; }
      pre = pre.concat(more); cur = mid.text;
    }
    if (pre && pre.length && cur === text) return pre;
  }
  return null;
}
