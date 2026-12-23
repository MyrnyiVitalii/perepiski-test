// Хранение на телефоне (IndexedDB): истории, прогресс, настройки, картинки.

// Чья это копия сайта (20.12.2026, после проверки безопасности – «белый список»). Все копии лежат на одном адресе
// myrnyivitalii.github.io, у каждой своя база. Прежнее имя 'perepiski' (прогресс Иры) – только у основного сайта
// (первая непустая часть пути папки ровно 'perepiski') и у запуска на компьютере (127.0.0.1, localhost) из корня.
// Любая другая копия – имя по своей первой части пути: /perepiski-test/ → 'perepiski-test', /foo/ → 'foo'.
// Пустые части пропускаем: GitHub Pages отдаёт и //perepiski-test/. Берём папку (до последнего «/»), а не файл:
// /index.html на компьютере – это корень, /editor/ (дерево своих историй) – та же копия сайта, что и корень. Та же проверка – в sw.js (SITE).
export function siteName(loc) {
  const seg = (loc.pathname.slice(0, loc.pathname.lastIndexOf('/') + 1).split('/').filter(Boolean)[0] || '').toLowerCase();
  if (seg === 'perepiski') return 'perepiski';
  if ((!seg || seg === 'editor') && ['127.0.0.1', 'localhost', '[::1]'].includes(loc.hostname)) return 'perepiski';
  return seg || 'root';
}
const DB_NAME = typeof location !== 'undefined' ? siteName(location) : 'perepiski';
const DB_VERSION = 1;
const STORES = ['stories', 'progress', 'settings', 'assets'];

let dbPromise = null;

// На iPhone база иногда «зависает»: открытие не отвечает вовсе, или связь с базой теряется
// («Connection to Indexed Database server lost»). Тогда приложение стояло белым экраном (08.12.2026).
// Поэтому: открыть базу – не дольше 4 секунд, одно действие – не дольше 10; при сбое базу открываем заново в следующий раз.
const DB_WAIT = 4000;
const withTimeout = (p, what, ms = DB_WAIT) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('База не ответила: ' + what)), ms);
  p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

let dbFailUntil = 0; // база только что не открылась – 15 секунд не ждём её снова, чтобы экран не висел
function openDb() {
  if (dbPromise) return dbPromise;
  if (Date.now() < dbFailUntil) return Promise.reject(new Error('База недоступна'));
  dbPromise = withTimeout(new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { dbPromise = null; }; // iPhone закрыл базу – в следующий раз откроем заново
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('База занята другой вкладкой'));
  }), 'открытие');
  dbPromise.catch(() => { dbPromise = null; dbFailUntil = Date.now() + 15000; });
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await openDb();
  return withTimeout(new Promise((resolve, reject) => {
    let t;
    try { t = db.transaction(store, mode); } catch (e) { dbPromise = null; reject(e); return; }
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }), store, 10000);
}

// Живой просмотр в редакторе (editor/preview.js, 22.12.2026): база этой страницы – в памяти, IndexedDB не открывается вовсе.
// Включить до первого обращения к db; назад не выключается. Значения копируются, как в настоящей базе
let memory = null; // хранилище → Map(ключ → значение)
export function useMemory() { if (!memory) memory = new Map(STORES.map((s) => [s, new Map()])); }
// то же, что tx, но в памяти: fn получает Map хранилища
const inMemory = async (store, fn) => {
  if (!memory.has(store)) throw new Error('Нет хранилища ' + store);
  return fn(memory.get(store));
};

export const db = {
  get: (store, key) => (memory ? inMemory(store, (m) => structuredClone(m.get(key))) : tx(store, 'readonly', (s) => s.get(key))),
  set: (store, key, value) => (memory ? inMemory(store, (m) => { m.set(key, structuredClone(value)); }) : tx(store, 'readwrite', (s) => s.put(value, key))),
  // Прочитать и записать одним действием (свои истории, author/store.js): fn(что лежит) → новое; undefined – не писать
  update: (store, key, fn) => {
    if (memory) return inMemory(store, (m) => { const v = fn(structuredClone(m.get(key))); if (v !== undefined) m.set(key, structuredClone(v)); });
    let bad = null;
    return tx(store, 'readwrite', (s) => {
      const r = s.get(key);
      r.onsuccess = () => { try { const v = fn(r.result); if (v !== undefined) s.put(v, key); } catch (e) { bad = e; s.transaction.abort(); } };
    }).catch((e) => { throw bad || e; });
  },
  del: (store, key) => (memory ? inMemory(store, (m) => { m.delete(key); }) : tx(store, 'readwrite', (s) => s.delete(key))),
  // только имена ключей: сами записи (тексты, фото) в память не читаем
  keys: async (store, prefix = '') => {
    if (memory) return inMemory(store, (m) => [...m.keys()].filter((key) => !prefix || String(key).startsWith(prefix)));
    return (await tx(store, 'readonly', (s) => s.getAllKeys(prefix ? IDBKeyRange.bound(prefix, prefix + '\uffff') : null))) || [];
  },
  // prefix – только ключи, что начинаются так
  all: async (store, prefix = '') => {
    if (memory) return inMemory(store, (m) => [...m].filter(([key]) => !prefix || String(key).startsWith(prefix)).map(([key, value]) => ({ key, value: structuredClone(value) })));
    const db_ = await openDb();
    return withTimeout(new Promise((resolve, reject) => {
      const out = [];
      let req;
      try { req = db_.transaction(store).objectStore(store).openCursor(prefix ? IDBKeyRange.bound(prefix, prefix + '\uffff') : null); } catch (e) { dbPromise = null; reject(e); return; }
      req.onsuccess = () => {
        const c = req.result;
        if (c) { out.push({ key: c.key, value: c.value }); c.continue(); } else resolve(out);
      };
      req.onerror = () => reject(req.error);
    }), store, 10000);
  },
};

// Просим телефон не стирать данные приложения при чистке памяти → true, если обещал
export async function askPersistent() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      const already = await navigator.storage.persisted();
      return already || !!(await navigator.storage.persist());
    }
  } catch (e) { /* не страшно */ }
  return false;
}
