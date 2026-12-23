// Хранилище окна, вариант с помощником: серии – файлы на диске, их читает и пишет помощник (/api/*). Второй вариант с теми же
// именами – editor/store-device.js (свои истории в этом браузере). Выбирает main.js один раз при запуске.
// Отказ – ApiError: status и body.code те же у обоих вариантов.
import { get, post, upload } from './api.js';

export function helperStore(token) {
  const q = encodeURIComponent, headers = { 'X-Editor-Token': token };
  // байты или null; ответ без файла (204) тоже читаем до конца: иначе браузер считает его оборванным
  const bytes = (path) => fetch(path, { headers, cache: 'no-store', credentials: 'same-origin' })
    .then((r) => (r.status === 200 ? r.blob() : r.arrayBuffer().then(() => null))).catch(() => null);
  return {
    kind: 'helper', device: false,
    ping: (dirty) => get('/api/ping?dirty=' + (dirty ? 1 : 0), token),
    // [{ series, episodes: [{ id, n, title, sha, dirty, bad, published, draft }] }]
    stories: () => get('/api/stories', token),
    // { text, sha, readOnly, undo, undoNo, vscode }
    file: (id) => get('/api/file?id=' + q(id), token),
    sha: (id) => get('/api/file?shaOnly=1&id=' + q(id), token),
    check: (body) => post('/api/check', token, body),
    preview: (body) => post('/api/preview', token, body),
    save: (body) => post('/api/save', token, body),
    undo: (body) => post('/api/undo', token, body),
    newStory: (body) => post('/api/new-story', token, body),
    newEpisode: (body) => post('/api/new-episode', token, body),
    // черновик, вид окна, расставленные карточки; keep – запрос дойдёт, даже если окно закрывают
    draft: (id) => get('/api/draft?id=' + q(id), token),
    setDraft: (body, keep) => post('/api/draft', token, body, { keepalive: !!keep }),
    prefs: () => get('/api/prefs', token),
    setPrefs: (body, keep) => post('/api/prefs', token, body, { keepalive: !!keep }),
    places: (id) => get('/api/places?id=' + q(id), token),
    setPlaces: (body, keep) => post('/api/places', token, body, { keepalive: !!keep }),
    // файлы серии: байты или null, списки, свой файл
    media: (id, name) => bytes('/api/media?id=' + q(id) + '&name=' + q(name)),
    sound: (name, id) => bytes('/api/sound?name=' + q(name) + (id ? '&id=' + q(id) : '')),
    assets: (id) => get('/api/assets?id=' + q(id), token),
    upload: (what, blob) => upload('/api/upload?' + new URLSearchParams(what), token, blob),
    removeMedia: (body) => post('/api/media-remove', token, body),
  };
}
