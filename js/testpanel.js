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

// Тестовая ли запись stories/index.json. Закрыто по умолчанию: всем видна только запись без «test» или с «test»: false;
// «test»: true, "true", 1, null и любое другое значение – только тестовый сайт и компьютер (ревью безопасности C8)
export const testOnly = (s) => !!s && Object.prototype.hasOwnProperty.call(s, 'test') && s.test !== false;
