// Связь с помощником: ключ доступа приходит в адресе (#t=…), переезжает в sessionStorage и убирается из адреса;
// дальше – заголовок X-Editor-Token в каждом запросе к /api/*
const KEY = 'editorToken';

export function takeToken() {
  const m = location.hash.match(/^#t=([0-9a-f]{64})$/);
  if (m) {
    sessionStorage.setItem(KEY, m[1]);
    history.replaceState(null, '', location.pathname);
  } else if (location.hash) history.replaceState(null, '', location.pathname);
  const t = sessionStorage.getItem(KEY);
  return t && /^[0-9a-f]{64}$/.test(t) ? t : null;
}

// 410 – помощник уступил новой версии редактора: окно покажет полосу «Редактор обновился»
const updatedSignal = () => window.dispatchEvent(new Event('editor-updated'));

export class ApiError extends Error {
  constructor(msg, status, body) { super(msg); this.status = status; this.body = body || {}; } // body – причина и данные отказа
}

export async function get(path, token) {
  let r;
  try {
    r = await fetch(path, { headers: { 'X-Editor-Token': token }, cache: 'no-store', credentials: 'same-origin' });
  } catch {
    throw new ApiError('нет связи с редактором', 0);
  }
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  if (r.status === 410) updatedSignal();
  if (!r.ok) throw new ApiError((body && body.error) || `ошибка ${r.status}`, r.status);
  return body;
}

// POST с телом JSON (тот же ключ в заголовке; помощник принимает только application/json)
// opts.keepalive – запрос дойдёт, даже если окно сейчас закроют
export async function post(path, token, body, opts) {
  let r;
  try {
    r = await fetch(path, { method: 'POST', headers: { 'X-Editor-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', credentials: 'same-origin', ...opts });
  } catch {
    throw new ApiError('нет связи с редактором', 0);
  }
  let res = null;
  try { res = await r.json(); } catch { res = null; }
  if (r.status === 410) updatedSignal();
  if (!r.ok) throw new ApiError((res && res.error) || `ошибка ${r.status}`, r.status, res);
  return res;
}

// K8: свой файл – байты одним запросом (application/octet-stream); параметры – в адресе
export async function upload(path, token, blob) {
  let r;
  try {
    r = await fetch(path, { method: 'POST', headers: { 'X-Editor-Token': token, 'Content-Type': 'application/octet-stream' }, body: blob, cache: 'no-store', credentials: 'same-origin' });
  } catch {
    throw new ApiError('нет связи с редактором', 0);
  }
  let res = null;
  try { res = await r.json(); } catch { res = null; }
  if (r.status === 410) updatedSignal();
  if (!r.ok) throw new ApiError((res && res.error) || `ошибка ${r.status}`, r.status, res);
  return res;
}
