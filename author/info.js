// Свои истории: что в истории есть – название, сколько сообщений и выборов. По тексту формата 2, без страницы.
import { parseStory2 } from '../js/narrative/format.js';
import { innerNode } from '../editor/shared/kinds.js';

// Конец, которого ещё нет: путь или история дописаны досюда. В файле – обычная строка «[конец …]», поэтому история
// всегда читается целиком, а редактор показывает на этом месте «Что дальше?»
export const OPEN_END = 'Дальше ещё не написано';
export const isOpenEnd = (n) => !!n && n.t === 'end' && !n.kind && (n.title || '').trim() === OPEN_END;
export const NO_TITLE = 'Без названия';
// на экранах автора история без названия – «Новая история»: «Без названия» рядом с названием чата путало
export const titleShown = (t) => (t && t !== NO_TITLE ? t : 'Новая история');

// Что уйдёт в чат от кнопки: «текст:» (их может быть несколько), без него – слова кнопки, «текст: -» – ничего
export function sentBy(opt) {
  if (opt.msgs && opt.msgs.length) return opt.msgs.map((m) => m.text || '');
  return opt.text ? [opt.text] : [];
}

export function countStory(story) {
  const c = { msgs: 0, choices: 0, sounds: 0, photos: 0 };
  for (const key of story.sceneOrder) {
    for (const raw of story.scenes[key].items) {
      const n = innerNode(raw);
      if (!n) continue;
      if (n.t === 'msg') { c.msgs++; if (n.kind === 'photo' || n.kind === 'image') c.photos++; }
      else if (n.t === 'sound') c.sounds++;
      else if (n.t === 'choice') { c.choices++; for (const o of n.options) { c.msgs += sentBy(o).length; c.sounds += (o.sounds || []).length; } }
    }
  }
  return c;
}

// Файл картинки чата, нет её – второго героя (как в шапке чата); нет – ''
const faceOf = (story) => { const other = story.charOrder.find((n) => n !== story.me); return story.chatAvatar || (other && story.characters[other].avatar) || ''; };

// Коротко об истории – для списков и файла
export function storyInfo(text, parsed = null) {
  const { story, errors } = parsed || parseStory2(text);
  return Object.assign({ title: story.title || NO_TITLE, about: story.description || '', face: faceOf(story), people: story.charOrder.length, errors: errors.length }, countStory(story));
}
