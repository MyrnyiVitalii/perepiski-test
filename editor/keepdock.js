// Safari на Mac, как и на айфоне, стирает то, что лежит на сайте, если 7 дней на него не заходить; приложение из Dock – нет.
// Поэтому слова про Dock – только там: в Chrome и других браузерах истории и так лежат, пока их не удалят. Айпад тоже
// называет себя компьютером – у него своя строка про иконку (author/keepicon.js). Чистый модуль.
export function mayWipeOnMac(ua, touch, fromDock) {
  return !fromDock && !(touch > 1) && /Macintosh/.test(ua) && /Version\/[\d.]+.* Safari\//.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Firefox|Edg|OPR/.test(ua);
}
