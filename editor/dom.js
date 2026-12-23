// Построение страницы без innerHTML: текст истории попадает в окно только через textContent (12.2, пункт 7 раздела 8)
// Текст и подсказки – с метками вместо невидимых знаков направления (⟨RLO⟩), вживую они не работают
import { bidiShow, bidiSplit } from './shared/bidi.js';

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'className') el.className = v;
      else if (k === 'text') el.textContent = bidiShow(v);
      else if (k === 'onClick') el.addEventListener('click', v);
      else if (k === 'title' || k === 'aria-label') el.setAttribute(k, bidiShow(v));
      // ссылка – только «Открыть в VS Code» с адресом от помощника
      else if (k === 'href') { if (/^vscode:\/\/file\/[A-Za-z]:\/[^\s"'<>\\]+$/.test(v)) el.setAttribute('href', v); }
      else if (/^(role|type|tabindex|aria-[a-z]+|data-[a-z-]+)$/.test(k)) el.setAttribute(k, String(v));
    }
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(bidiShow(kid)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// Строка текста серии: невидимые знаки направления – серыми значками «⟨RLO⟩»
export function srcSpan(text, tip) {
  const t = String(text == null ? '' : text);
  return h('span', null, t.length ? bidiSplit(t).map((p) => (p.mark ? h('span', { className: 'bidi', title: tip, text: `⟨${p.mark}⟩` }) : p.text)) : '\u00a0');
}
