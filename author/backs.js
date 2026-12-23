// Свои тёмные фоны чата: рисует сам телефон, ничего не скачивается, чужих картинок нет. Поверх ляжет переписка, поэтому
// всё тёмное и без мелкого рисунка в середине. Каждый фон – функция от холста и его размера: маленький – для выбора,
// большой – в историю.
import { toJpeg } from './photo.js';

const W = 720, H = 1560;
// одинаковые «случайные» числа: маленькая картинка в выборе и большая в истории – одно и то же
function dice(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const poly = (x, color, ...p) => { x.fillStyle = color; x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill(); };
function grad(x, a, b, ...stops) { const g = x.createLinearGradient(...a, ...b); stops.forEach(([k, c]) => g.addColorStop(k, c)); return g; }
function glow(x, cx, cy, r, color, k = 1) { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(${color},${k})`); g.addColorStop(0.35, `rgba(${color},${k * 0.38})`); g.addColorStop(1, `rgba(${color},0)`); x.fillStyle = g; x.fillRect(cx - r, cy - r, 2 * r, 2 * r); }
// зерно, как на ночном снимке
function grain(c, x, k) {
  const d = x.getImageData(0, 0, c.width, c.height), a = d.data, r = dice(7);
  for (let i = 0; i < a.length; i += 4) { const n = (r() - 0.5) * k; a[i] += n; a[i + 1] += n; a[i + 2] += n; }
  x.putImageData(d, 0, 0);
}
function shade(x, k = 0.75) { const g = x.createRadialGradient(W / 2, H * 0.45, W * 0.25, W / 2, H * 0.5, H * 0.62); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${k})`); x.fillStyle = g; x.fillRect(0, 0, W, H); }

function hall(x) {
  const L = 268, R = 452, T = 560, B = 905;
  x.fillStyle = '#05080b'; x.fillRect(0, 0, W, H);
  poly(x, grad(x, [0, 0], [0, T], [0, '#0b1116'], [1, '#141c22']), [0, 0], [W, 0], [R, T], [L, T]);
  poly(x, grad(x, [0, 0], [L, 0], [0, '#0a1015'], [1, '#1b262c']), [0, 0], [L, T], [L, B], [0, H]);
  poly(x, grad(x, [W, 0], [R, 0], [0, '#080d11'], [1, '#172127']), [W, 0], [R, T], [R, B], [W, H]);
  poly(x, grad(x, [0, H], [0, B], [0, '#070a0c'], [1, '#1a1c1b']), [0, H], [L, B], [R, B], [W, H]);
  // двери по бокам
  const side = (p, q, left) => { const at = (k) => (left ? L * k : W - (W - R) * k), top = (k) => T * k + 215 * (1 - k) * 0.9, bot = (k) => H - (H - B) * k; poly(x, 'rgba(0,0,0,.42)', [at(p), top(p) + 40], [at(q), top(q) + 24], [at(q), bot(q)], [at(p), bot(p)]); };
  side(0.18, 0.5, true); side(0.68, 0.84, true); side(0.3, 0.6, false); side(0.74, 0.88, false);
  // дверь в конце приоткрыта
  x.fillStyle = '#10181d'; x.fillRect(L, T, R - L, B - T);
  x.fillStyle = '#0a0f12'; x.fillRect(L + 42, T + 62, 100, B - T - 62);
  x.fillStyle = grad(x, [0, T + 62], [0, B], [0, '#6d5a33'], [1, '#c79a4c']); poly(x, x.fillStyle, [L + 134, T + 64], [L + 147, T + 60], [L + 147, B], [L + 134, B]);
  glow(x, L + 141, B - 90, 260, '214,160,78', 0.34);
  poly(x, 'rgba(206,158,82,.16)', [L + 130, B], [L + 152, B], [L + 236, H], [L + 20, H]);
  // тот, кто стоит в проёме
  x.fillStyle = '#030506'; x.beginPath(); x.ellipse(L + 121, B - 189, 11, 15, 0, 0, 7); x.fill(); x.beginPath(); x.moveTo(L + 116, B - 178); x.quadraticCurveTo(L + 98, B - 170, L + 98, B - 146); x.lineTo(L + 105, B - 62); x.lineTo(L + 109, B); x.lineTo(L + 132, B); x.lineTo(L + 137, B - 62); x.lineTo(L + 144, B - 146); x.quadraticCurveTo(L + 144, B - 170, L + 126, B - 178); x.fill();
  shade(x, 0.8);
}
function night(x) {
  x.fillStyle = grad(x, [0, 0], [0, H], [0, '#0a0d13'], [1, '#05070a']); x.fillRect(0, 0, W, H);
  const l = 150, t = 250, w = 420, b = 640;
  x.fillStyle = grad(x, [0, t], [0, t + b], [0, '#0d1c31'], [0.7, '#22384f'], [1, '#31445a']); x.fillRect(l, t, w, b);
  x.save(); x.beginPath(); x.rect(l, t, w, b); x.clip();
  glow(x, l + 290, t + 150, 330, '176,202,232', 0.55);
  x.fillStyle = '#dbe6f0'; x.beginPath(); x.arc(l + 290, t + 150, 38, 0, 7); x.fill();
  // крыши и голые ветки
  poly(x, '#0a1119', [l, t + b], [l, t + 500], [l + 90, t + 440], [l + 175, t + 505], [l + 175, t + 540], [l + 300, t + 540], [l + 370, t + 480], [l + w, t + 520], [l + w, t + b]);
  const r = dice(12), twig = (px, py, a, len, k) => { if (k < 1) return; const qx = px + Math.cos(a) * len, qy = py + Math.sin(a) * len; x.strokeStyle = '#070c12'; x.lineWidth = k * 1.9; x.lineCap = 'round'; x.beginPath(); x.moveTo(px, py); x.lineTo(qx, qy); x.stroke(); twig(qx, qy, a - 0.25 - r() * 0.4, len * 0.78, k - 1); twig(qx, qy, a + 0.2 + r() * 0.4, len * 0.74, k - 1); };
  twig(l - 20, t + 620, -1.15, 150, 6);
  x.restore();
  x.strokeStyle = '#06090d'; x.lineWidth = 26; x.strokeRect(l, t, w, b);
  x.lineWidth = 13; x.beginPath(); x.moveTo(l + w / 2, t); x.lineTo(l + w / 2, t + b); x.moveTo(l, t + 235); x.lineTo(l + w, t + 235); x.stroke();
  poly(x, '#0c1219', [l - 34, t + b + 12], [l + w + 34, t + b + 12], [l + w + 48, t + b + 40], [l - 48, t + b + 40]);
  // шторы и свет луны на полу
  for (const [a, c] of [[0, 1], [W, -1]]) for (let i = 0; i < 5; i++) poly(x, i % 2 ? '#0b0f16' : '#10151e', [a + c * i * 32, 190], [a + c * (i * 32 + 34), 190], [a + c * (i * 30 + 30), H * 0.78], [a + c * i * 27, H * 0.78]);
  poly(x, 'rgba(120,150,184,.10)', [l + 30, H * 0.8], [l + 200, H * 0.8], [l + 120, H], [l - 120, H]); poly(x, 'rgba(120,150,184,.10)', [l + 222, H * 0.8], [l + 400, H * 0.8], [l + 400, H], [l + 170, H]);
  shade(x, 0.7);
}
function snow(x) {
  x.fillStyle = grad(x, [0, 0], [0, H], [0, '#070c14'], [0.62, '#131f2c'], [0.72, '#1b2835'], [1, '#0e161f']); x.fillRect(0, 0, W, H);
  // дома вдалеке, одно окно горит
  for (const [a, w, t] of [[0, 170, 700], [150, 120, 790], [250, 170, 730], [540, 180, 680]]) { x.fillStyle = '#0a111a'; x.fillRect(a, t, w, 1090 - t); }
  x.fillStyle = '#a77a35'; x.fillRect(306, 830, 22, 30); glow(x, 317, 845, 90, '214,150,66', 0.35);
  x.fillStyle = grad(x, [0, 1060], [0, H], [0, '#2a3b4b'], [1, '#101922']); x.beginPath(); x.moveTo(0, 1090); x.quadraticCurveTo(230, 1040, 430, 1085); x.quadraticCurveTo(600, 1115, W, 1070); x.lineTo(W, H); x.lineTo(0, H); x.fill();
  // фонарь
  x.fillStyle = '#05080c'; x.fillRect(498, 560, 9, 560); x.fillRect(462, 556, 45, 8);
  glow(x, 468, 575, 430, '236,186,112', 0.5); poly(x, 'rgba(236,186,112,.045)', [458, 570], [480, 570], [620, 1110], [300, 1110]);
  x.fillStyle = '#ffe7bd'; x.beginPath(); x.ellipse(468, 572, 15, 8, 0, 0, 7); x.fill();
  // следы, которые кончаются под фонарём
  x.fillStyle = 'rgba(6,10,15,.55)'; for (let i = 0; i < 9; i++) { x.beginPath(); x.ellipse(250 + i * 21 + (i % 2) * 17, H - 30 - i * 46, 15 - i, 8 - i * 0.5, 0.3, 0, 7); x.fill(); }
  const r = dice(33);
  for (let i = 0; i < 520; i++) { const k = r(), s = 0.8 + k * k * 5; x.fillStyle = `rgba(226,236,246,${0.16 + 0.42 * r()})`; x.beginPath(); x.arc(r() * W, r() * H, s, 0, 7); x.fill(); }
  shade(x, 0.62);
}
function fuzz(x) {
  x.fillStyle = '#0a0f10'; x.fillRect(0, 0, W, H);
  const r = dice(5);
  for (let y = 0; y < H; y += 5) { x.fillStyle = `rgba(120,150,146,${0.02 + 0.05 * r()})`; x.fillRect(0, y, W, 2.4); }
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(190,214,208,${0.05 + r() * 0.16})`; x.fillRect(r() * W, Math.floor(r() * H / 5) * 5, 4 + r() * 26, 2.4); }
  // полосы, где картинка сорвалась, и чьё-то лицо, которое почти видно
  glow(x, W * 0.5, H * 0.4, 330, '150,178,172', 0.2);
  for (const s of [-1, 1]) { glow(x, W * 0.5 + s * 70, H * 0.375, 62, '1,4,5', 0.8); glow(x, W * 0.5 + s * 74, H * 0.375, 62, '1,4,5', 0.6); } for (const y of [0.468, 0.486]) glow(x, W * 0.5, H * y, 74, '1,4,5', 0.75);
  for (const [y, hh] of [[230, 34], [598, 12], [702, 46], [1130, 22], [1310, 60]]) { x.drawImage(x.canvas, 0, y * x.k, W * x.k, hh * x.k, 34 * (r() > 0.5 ? 1 : -1), y, W, hh); x.fillStyle = 'rgba(170,200,194,.09)'; x.fillRect(0, y, W, hh); }
  shade(x, 0.75);
}
function under(x) {
  x.fillStyle = grad(x, [0, 0], [0, H], [0, '#06080a'], [1, '#090807']); x.fillRect(0, 0, W, H);
  const l = 130, w = 460, t = 180, b = 1120;
  x.fillStyle = '#0d1012'; x.fillRect(l - 40, t - 40, w + 80, b - t + 40);
  x.fillStyle = grad(x, [l, 0], [l + w, 0], [0, '#13171a'], [0.5, '#1a1f22'], [1, '#111517']); x.fillRect(l, t, w, b - t);
  for (const [a, c] of [[70, 330], [480, 360]]) for (const dx of [50, 250]) { x.fillStyle = '#0e1214'; x.fillRect(l + dx, t + a, 160, c); x.strokeStyle = 'rgba(255,255,255,.035)'; x.lineWidth = 3; x.strokeRect(l + dx + 8, t + a + 8, 144, c - 16); }
  glow(x, l + w - 34, 690, 40, '160,140,100', 0.25); x.fillStyle = '#3b352a'; x.beginPath(); x.arc(l + w - 34, 690, 14, 0, 7); x.fill();
  // полоска света и две тени от ног
  glow(x, W / 2, b + 6, 420, '236,178,96', 0.36);
  x.fillStyle = '#ffd796'; x.fillRect(l + 4, b, w - 8, 11);
  poly(x, grad(x, [0, b + 10], [0, H], [0, 'rgba(224,164,84,.42)'], [0.55, 'rgba(150,104,52,.08)'], [1, 'rgba(0,0,0,0)']), [l, b + 11], [l + w, b + 11], [l + w + 150, H], [l - 150, H]);
  for (const a of [250, 372]) { x.fillStyle = '#0a0806'; x.fillRect(l + a - 60, b - 1, 62, 14); poly(x, grad(x, [0, b + 10], [0, b + 330], [0, 'rgba(6,4,3,.92)'], [1, 'rgba(6,4,3,0)']), [l + a - 60, b + 11], [l + a + 2, b + 11], [l + a + (a > 300 ? 62 : -4), b + 330], [l + a - 100 + (a > 300 ? 40 : 0), b + 330]); }
  shade(x, 0.7);
}
export const BACKS = [
  { id: 'коридор', title: 'Коридор', draw: hall },
  { id: 'окно', title: 'Окно ночью', draw: night },
  { id: 'дверь', title: 'Свет под дверью', draw: under },
  { id: 'снег', title: 'Снег', draw: snow },
  { id: 'помехи', title: 'Помехи', draw: fuzz },
];
// Холст шириной w с этим фоном
export function backCanvas(b, w = W) {
  const c = document.createElement('canvas'), k = w / W;
  c.width = Math.round(w); c.height = Math.round(H * k);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.k = k; x.scale(k, k);
  b.draw(x);
  grain(c, x, 9);
  return c;
}
export async function backFile(b) { const c = backCanvas(b), out = await (await toJpeg(c, 0.8)).arrayBuffer(); c.width = c.height = 0; return out; }
