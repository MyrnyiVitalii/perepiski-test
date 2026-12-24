// SVG без innerHTML: элементы через createElementNS, текст – только textContent (12.2)
import { bidiShow } from './shared/bidi.js';

const NS = 'http://www.w3.org/2000/svg';
// только эти атрибуты: никаких href, xlink:href, on…, style (замечания безопасности к E3, пункт 4)
const ATTRS = /^(class|id|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|width|height|viewBox|d|transform|tabindex|role|aria-label|data-[a-z]+|marker-end|refX|refY|markerWidth|markerHeight|markerUnits|orient)$/;

// s('rect', { x: 1, class: 'a' }, …дети); onClick – обработчик; title – подсказка (<title>)
// Текст и подсказки – с метками вместо невидимых знаков направления (⟨RLO⟩)
export function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'onClick') el.addEventListener('click', v);
      else if (k === 'text') el.textContent = bidiShow(v);
      else if (k === 'title') { const t = document.createElementNS(NS, 'title'); t.textContent = bidiShow(v); el.append(t); }
      else if (ATTRS.test(k)) el.setAttribute(k, String(v));
      else throw new Error('svg: атрибут не разрешён: ' + k);
    }
  }
  for (const kid of kids.flat()) if (kid) el.append(kid);
  return el;
}

// Текст из кусочков разного цвета: parts – [{ text, cls }]
export function tspans(attrs, parts) {
  const t = s('text', attrs);
  for (const p of parts) t.append(s('tspan', { class: p.cls || null, text: p.text }));
  return t;
}

// Наконечник стрелки (один на схему)
export function arrowDefs() {
  return s('defs', null,
    s('marker', { id: 'arr', viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' },
      s('path', { d: 'M0,0 L10,5 L0,10 z', class: 'arr-head' })));
}
