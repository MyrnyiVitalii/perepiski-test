// Рисунки кнопок: линии 24×24, как в приложении. Только свои строки – слова людей сюда не попадают.
const I = {
  back: '<path d="M15 18l-6-6 6-6"/>', again: '<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 3.5v5h5"/>', next: '<path d="M9 6l6 6-6 6"/>', down: '<path d="M6 9l6 6 6-6"/>',
  dots: '<g fill="currentColor"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></g>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>', redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 1h13v-3"/>', mine: '<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/><path d="M9 12h8M9 9h5"/>',
  edit: '<path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>', trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6"/>',
  up1: '<path d="M4 20h16M12 15V4M7 9l5-5 5 5"/>', dn1: '<path d="M4 4h16M12 9v11M7 15l5 5 5-5"/>', move: '<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M4 18l5.5-5 4 3.5L16 14l4.5 4"/>',
  sound: '<path d="M11 5L6 9H2v6h4l5 4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  fork: '<circle cx="12" cy="4.5" r="2"/><circle cx="5.5" cy="19.5" r="2"/><circle cx="18.5" cy="19.5" r="2"/><path d="M12 6.5V9c0 3-6.5 3-6.5 8.5M12 9c0 3 6.5 3 6.5 8.5"/>',
  one: '<circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>', group: '<circle cx="9" cy="8" r="3.6"/><path d="M2 20.5a7 7 0 0 1 14 0M16 4.6a3.6 3.6 0 0 1 0 6.8M18.5 14a7 7 0 0 1 3.5 6"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v4"/>',
  call: '<path d="M21 16.5v3a2 2 0 0 1-2.2 2A18 18 0 0 1 2.6 5.2 2 2 0 0 1 4.6 3h3l1.7 4.5-2 1.6a14 14 0 0 0 5.7 5.7l1.6-2z"/>',
  gone: '<circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/>', shake: '<rect x="7" y="4" width="10" height="16" rx="2"/><path d="M3 9v6M21 9v6"/>',
  bg: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 16l5-5 5 5 3-3 5 5"/><path d="M15.5 8h.01"/>', pause: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>', door: '<path d="M5 21V3h11v18M3 21h18M12.5 12h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>', exit: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>', text: '<path d="M4 6h16M4 11h16M4 16h9"/>', flag: '<path d="M5 21V4h13l-2.5 4.5L18 13H5"/>',
  bits: '<path d="M4 7h10M4 12h16M4 17h7"/><path d="M18 4v6M15 7h6"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  save: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>', share: '<path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>', file: '<path d="M6 2h8l5 5v15H6z"/><path d="M14 2v6h5"/>',
  warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>', home: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>', eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  key: '<circle cx="8" cy="15" r="4.5"/><path d="M11.3 11.7L20 3M16.5 6.5l3 3"/><path d="M4.5 21.5c1.2.7 2.3.7 3.5 0s2.3-.7 3.5 0 2.3.7 3.5 0"/>',
  cam: '<circle cx="12" cy="10" r="7"/><circle cx="12" cy="10" r="2.6"/><path d="M8 20h8M12 17v3"/><path d="M6 4L5 1.5M18 4l1-2.5"/>', spk: '<rect x="6" y="2.5" width="12" height="19" rx="4"/><circle cx="12" cy="14.5" r="3.5"/><path d="M12 6.5h.01"/>',
  play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>', stop: '<rect x="7" y="6" width="3.5" height="12" fill="currentColor"/><rect x="13.5" y="6" width="3.5" height="12" fill="currentColor"/>',
  smile: '<circle cx="12" cy="12" r="9.5"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>', clip: '<path d="M21 11l-9 9a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9.2 9.1a2 2 0 0 1-2.8-2.8l8.3-8.3"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', pin: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>', off: '<path d="M2 8a16 16 0 0 1 20 0M5.5 12a11 11 0 0 1 13 0M9 16a5 5 0 0 1 6 0M3 3l18 18"/>',
  send: '<path fill="currentColor" stroke="none" d="M3.4 20.4l17.45-7.48a1 1 0 0 0 0-1.84L3.4 3.6a.99.99 0 0 0-1.39.91L2 9.12c0 .5.37.93.87.99L17 12 2.87 13.88c-.5.07-.87.5-.87 1l.01 4.61c0 .71.73 1.2 1.39.91z"/>',
};
const svg = (d, w, box = '0 0 24 24', h = w) => {
  const t = document.createElement('template');
  t.innerHTML = `<svg width="${w}" height="${h}" viewBox="${box}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  return t.content.firstChild;
};
export const ic = (name, w = 24) => svg(I[name] || '', w);
export const hasIcon = (name) => Object.prototype.hasOwnProperty.call(I, name);
export const wave = () => { const s = svg('<path d="M2 8v4M8 5v10M14 9v2M20 3v14M26 7v6M32 9v2M38 6v8M44 2v16M50 7v6M56 9v2M62 4v12M68 8v4M74 6v8M80 9v2M86 3v14M92 7v6M98 9v2M104 6v8" stroke-width="2.5"/>', 110, '0 0 110 20', 20); s.setAttribute('class', 'o-wave'); return s; };
