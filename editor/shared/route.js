// Стрелки в обход карточек (назад и в соседнюю ветку): сетка из линий рядом с карточками, путь – самый короткий
// с наименьшим числом поворотов, через карточки нельзя. Старт – низ плашки «Назад к …», конец – верх карточки,
// сбоку от главной стрелки. Чистый модуль: только числа.
const CLEAR = 6, TURN = 40;
// Точек на все стрелки одного дерева: у серий канала их в тысячу раз меньше, дереву из 200 карточек хватает 1,2 млн; кончились (сотни сцен, где каждая ведёт в три) –
// остальные стрелки идут по краю дерева, чтобы страница не стояла секундами
export const WORK = 2e6;

const lower = (a, v) => { let l = 0, h = a.length; while (l < h) { const m = (l + h) >> 1; if (a[m] < v) l = m + 1; else h = m; } return l; };
const sorted = (l) => [...new Set(l.map((v) => Math.round(v)))].sort((a, b) => a - b);

// nodes – карточки { id, x, y, w, h, cx }; far – [{ from, to (id карточки), start: { x, y } }]
// → [{ from, to, pts, end, back, rough, job – сама задача }]; дороги нет – стрелка всё равно есть: по краю дерева, пусть и поверх карточек (rough)
export function route(nodes, far) {
  const at = new Map(nodes.map((n) => [n.id, n])), into = new Map(), jobs = [];
  for (const f of far) {
    const t = at.get(f.to);
    if (!t) continue;
    const s = { x: Math.round(f.start.x), y: Math.round(f.start.y) }, side = s.x >= t.cx ? 1 : -1, k = f.to + side, i = into.get(k) || 0;
    into.set(k, i + 1);
    jobs.push({ f, t, s, e: { x: Math.round(t.cx + side * (Math.min(150, t.w / 2 - 24) - (i % 5) * 14)), y: t.y } });
  }
  if (!jobs.length) return [];
  const L = Math.min(...nodes.map((n) => n.x)), R = Math.max(...nodes.map((n) => n.x + n.w)), edge = [];
  for (let k = 0; k <= Math.min(8, jobs.length); k++) edge.push(L - 18 - 9 * k, R + 18 + 9 * k);
  const X = sorted([...edge, ...jobs.flatMap((j) => [j.s.x, j.e.x]), ...nodes.flatMap((n) => [n.x - 10, n.x + n.w + 10])]);
  const Y = sorted([...jobs.flatMap((j) => [j.s.y + 10, j.e.y - 15]), ...nodes.flatMap((n) => [n.y - 15, n.y + n.h + 10])]);
  const nx = X.length, ny = Y.length;
  // занято карточками: H – отрезок от точки вправо, V – вниз
  const H = new Uint8Array(nx * ny), V = new Uint8Array(nx * ny), uH = new Uint8Array(nx * ny), uV = new Uint8Array(nx * ny);
  for (const n of nodes) {
    const x1 = n.x - CLEAR, x2 = n.x + n.w + CLEAR, y1 = n.y - CLEAR, y2 = n.y + n.h + CLEAR;
    for (let j = lower(Y, y1 + 1); j < ny && Y[j] < y2; j++) for (let i = Math.max(0, lower(X, x1) - 1); i < nx - 1 && X[i] < x2; i++) if (X[i + 1] > x1) H[j * nx + i] = 1;
    for (let i = lower(X, x1 + 1); i < nx && X[i] < x2; i++) for (let j = Math.max(0, lower(Y, y1) - 1); j < ny - 1 && Y[j] < y2; j++) if (Y[j + 1] > y1) V[j * nx + i] = 1;
  }
  const out = [];
  spent = 0;
  for (const { f, t, s, e } of jobs) {
    const path = shortest(X, Y, H, V, uH, uV, lower(Y, s.y + 10) * nx + lower(X, s.x), lower(Y, e.y - 15) * nx + lower(X, e.x));
    if (!path) { // обходной дороги нет: вбок к краю дерева, по краю и сверху в карточку
      const gx = s.x - L <= R - s.x ? L - 18 : R + 18, y1 = s.y + 10, y2 = e.y - 15;
      out.push({ from: f.from, to: f.to, pts: [s, { x: s.x, y: y1 }, { x: gx, y: y1 }, { x: gx, y: y2 }, { x: e.x, y: y2 }, { x: e.x, y: e.y - 1 }], end: e, back: t.y < s.y, rough: true, job: f });
      continue;
    }
    for (let k = 1; k < path.length; k++) { const a = Math.min(path[k], path[k - 1]); if (Math.abs(path[k] - path[k - 1]) === 1) uH[a] = 1; else uV[a] = 1; }
    const pts = [s];
    for (const p of path.map((q) => ({ x: X[q % nx], y: Y[(q / nx) | 0] })).concat({ x: e.x, y: e.y - 1 })) {
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      if (a && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) pts.pop();
      pts.push(p);
    }
    out.push({ from: f.from, to: f.to, pts, end: e, back: t.y < s.y, job: f });
  }
  return out;
}
export const routeWork = () => spent; // сколько ушло в последний раз – для проверки

// Дейкстра с подсказкой (A*: к цене добавлено расстояние до конца по прямым): состояние – точка и направление
// (0 – вбок, 1 – вверх-вниз); чужая линия – втрое дороже. Массивы общие на все стрелки: свежесть – по номеру задачи
let mem = null, job = 0, spent = 0;
function shortest(X, Y, H, V, uH, uV, S, E) {
  const nx = X.length, n = nx * Y.length;
  if (!mem || mem.cost.length < n * 2) mem = { cost: new Float64Array(n * 2), prev: new Int32Array(n * 2), stamp: new Int32Array(n * 2) };
  const { cost, prev, stamp } = mem, now = ++job;
  const ex = X[E % nx], ey = Y[(E / nx) | 0];
  const heap = [], price = [];
  const push = (v, c) => {
    let i = heap.length;
    heap.push(v); price.push(c);
    while (i) { const p = (i - 1) >> 1; if (price[p] <= c) break; heap[i] = heap[p]; price[i] = price[p]; i = p; }
    heap[i] = v; price[i] = c;
  };
  const pop = () => {
    const top = heap[0], v = heap.pop(), c = price.pop();
    if (!heap.length) return top;
    let i = 0;
    for (;;) {
      let k = 2 * i + 1;
      if (k >= heap.length) break;
      if (k + 1 < heap.length && price[k + 1] < price[k]) k++;
      if (price[k] >= c) break;
      heap[i] = heap[k]; price[i] = price[k]; i = k;
    }
    heap[i] = v; price[i] = c;
    return top;
  };
  stamp[S * 2 + 1] = now; cost[S * 2 + 1] = 0; prev[S * 2 + 1] = -1; // из плашки – вниз
  push(S * 2 + 1, Math.abs(X[S % nx] - ex) + Math.abs(Y[(S / nx) | 0] - ey));
  while (heap.length) {
    if (++spent > WORK) return null;
    const f = price[0], st = pop(), c = cost[st];
    const p = st >> 1, dir = st & 1, x = p % nx, y = (p / nx) | 0;
    if (f > c + Math.abs(X[x] - ex) + Math.abs(Y[y] - ey)) continue;
    if (p === E) {
      const path = [];
      for (let k = st; k >= 0; k = prev[k]) if (path[path.length - 1] !== k >> 1) path.push(k >> 1);
      return path.reverse();
    }
    // шаг в соседнюю точку q по направлению d
    for (let m = 0; m < 4; m++) {
      let q, d, len, busy;
      if (m === 0) { if (x + 1 >= nx || H[p]) continue; q = p + 1; d = 0; len = X[x + 1] - X[x]; busy = uH[p]; }
      else if (m === 1) { if (!x || H[p - 1]) continue; q = p - 1; d = 0; len = X[x] - X[x - 1]; busy = uH[p - 1]; }
      else if (m === 2) { if (y + 1 >= Y.length || V[p]) continue; q = p + nx; d = 1; len = Y[y + 1] - Y[y]; busy = uV[p]; }
      else { if (!y || V[p - nx]) continue; q = p - nx; d = 1; len = Y[y] - Y[y - 1]; busy = uV[p - nx]; }
      const nc = c + len * (busy ? 3 : 1) + (d === dir ? 0 : TURN), k = q * 2 + d;
      if (stamp[k] !== now || nc < cost[k]) {
        stamp[k] = now; cost[k] = nc; prev[k] = st;
        const qx = m === 0 ? x + 1 : m === 1 ? x - 1 : x, qy = m === 2 ? y + 1 : m === 3 ? y - 1 : y;
        push(k, nc + Math.abs(X[qx] - ex) + Math.abs(Y[qy] - ey));
      }
    }
  }
  return null;
}
