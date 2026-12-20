// Тестовый режим (сюжетный движок, этап 1): тестовый сайт /perepiski-test/ или запуск на компьютере.
// Только там видны истории с "test": true в stories/index.json (app.js) и, с C9, панель «Тест: состояние».
// На основном сайте и у Иры – никогда. Имя сайта – то же правило, что у базы (storage.js → siteName, раздел 4.9).
import { siteName } from './storage.js';

const LOCAL = ['127.0.0.1', 'localhost', '[::1]'];

export function testMode(loc = typeof location !== 'undefined' ? location : null) {
  if (!loc) return false;
  if (LOCAL.indexOf(loc.hostname) >= 0) return true;
  return siteName(loc) === 'perepiski-test';
}
