// Проверка своей истории – в стороне от страницы: большая история не останавливает печать (editor/device.js зовёт и гасит)
import { ownProblems } from './owncheck.js';

self.onmessage = (e) => {
  try { self.postMessage(ownProblems(e.data.text, e.data.media)); } catch (err) { self.postMessage({ error: String((err && err.message) || err) }); }
};
