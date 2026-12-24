// Вход на страницу редактора: сначала – открыта ли она здесь, и только потом всё остальное. Серии канала открывает помощник
// (свой компьютер), свои истории – выключатель js/own.js. Закрыто – «Пока закрыто»: ни сам редактор (main.js и сто файлов
// за ним), ни память браузера, ни папка author/ не трогаются.
const W = { closed: 'Пока закрыто', toHome: 'На главную', fail: 'Страница не загрузилась. Попробуй обновить её.' };
// вид редактора; style.css уже в странице – по ней рисуется и «Пока закрыто». Порядок важен: дальше – сильнее
const STYLES = ['./page.css', './tree.css', './card.css', './optcard.css', './media.css', './newstory.css', './ways.css', './look.css'];

const add = (tag, props, to) => { const e = Object.assign(document.createElement(tag), props); to.append(e); return e; };
const say = (text) => { const m = document.getElementById('main'); m.textContent = ''; add('p', { className: 'msg', textContent: text }, m); return m; };
const style = (href) => new Promise((done) => { add('link', { rel: 'stylesheet', href: new URL(href, import.meta.url).href, onload: done, onerror: done }, document.head); });

async function start() {
  const here = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  if (!here || /^#own(\/|$)/.test(location.hash)) {
    const { OWN_STORIES } = await import('../js/own.js');
    if (!OWN_STORIES) {
      document.title = W.closed;
      document.getElementById('app').classList.add('own-closed');
      add('a', { href: '../', className: 'tb main own-home', textContent: W.toHome }, say(W.closed));
      return;
    }
  }
  await Promise.all(STYLES.map(style)); // сначала вид: main.js сразу меряет карточки
  await import('./main.js');
}
start().catch((e) => { console.error(e); say(W.fail); });
