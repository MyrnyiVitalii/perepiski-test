// Построчное сравнение (алгоритм Майерса, O((N+M)·D)): какие строки остались, какие ушли, какие пришли.
// Общие начало и конец отрезаются сразу – обычная правка меняет пару строк, поэтому сравнение быстрое.
// Чистый модуль: без страницы и без node:*.

// Пределы: строк в несовпавшей середине и памяти на сохранённые состояния. Больше – слишком большая правка
export const MAX_SIZE = 6000;
export const MAX_TRACE = 64 * 1024 * 1024;
export class DiffTooBig extends Error {
  constructor() { super('Слишком большая правка – откройте в VS Code'); this.name = 'DiffTooBig'; this.code = 'big'; }
}

// a, b – массивы строк. Ответ по порядку: { t: '=', i, j } | { t: '-', i } | { t: '+', j }
export function myersDiff(a, b) {
  let lo = 0;
  while (lo < a.length && lo < b.length && a[lo] === b[lo]) lo++;
  let ea = a.length, eb = b.length;
  while (ea > lo && eb > lo && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const out = [];
  for (let x = 0; x < lo; x++) out.push({ t: '=', i: x, j: x });
  const mid = middle(a, b, lo, ea, eb);
  for (const e of mid) out.push(e);
  for (let x = 0; x < a.length - ea; x++) out.push({ t: '=', i: ea + x, j: eb + x });
  return out;
}

function middle(a, b, lo, ea, eb) {
  const n = ea - lo, m = eb - lo;
  if (!n && !m) return [];
  if (!n) { const r = []; for (let y = 0; y < m; y++) r.push({ t: '+', j: lo + y }); return r; }
  if (!m) { const r = []; for (let x = 0; x < n; x++) r.push({ t: '-', i: lo + x }); return r; }
  const max = n + m;
  if (max > MAX_SIZE) throw new DiffTooBig();
  const off = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace = [];
  let done = -1;
  for (let d = 0; d <= max && done < 0; d++) {
    if ((d + 1) * (2 * max + 3) * 4 > MAX_TRACE) throw new DiffTooBig();
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[lo + x] === b[lo + y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { done = d; break; }
    }
  }
  // обратный ход по сохранённым состояниям
  const rev = [];
  let x = n, y = m;
  for (let d = done; d >= 0; d--) {
    const tv = trace[d];
    const k = x - y;
    const pk = (k === -d || (k !== d && tv[off + k - 1] < tv[off + k + 1])) ? k + 1 : k - 1;
    const px = tv[off + pk];
    const py = px - pk;
    while (x > px && y > py) { rev.push({ t: '=', i: lo + x - 1, j: lo + y - 1 }); x--; y--; }
    if (d > 0) {
      if (x === px) rev.push({ t: '+', j: lo + py });
      else rev.push({ t: '-', i: lo + px });
    }
    x = px; y = py;
  }
  return rev.reverse();
}
