// Вышедшая серия (или «не узнали, вышла ли»): у зрителей сохранено, какие кнопки они нажали – по кодам решений
// (decisionIds движка: сцена, номер кнопки, куда ведёт, или своё «код:»). Ни одна правка и ни одна отмена сохранения
// не меняет решений: в каждом выборе то же число кнопок, тот же порядок (перестановку видно по надписям или по тому,
// что кнопки делают) и те же коды. Слова – надпись, ответ Иры,
// сообщения – менять можно. Одна проверка для окна, просмотра, сохранения и отмены (QA K6, безопасность T1).

const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
// выборы сцены по порядку
const choicesOf = (story, k) => (own(story.scenes, k) ? story.scenes[k].items.filter((n) => n.t === 'choice') : []);
// что делает кнопка, кроме слов: куда ведёт, свой код, что меняет и запоминает
const shape = (o) => JSON.stringify([o.target, o.code || '', o.trust || [], o.flags || [], o.remember || '', o.effects || [], !!o.vote]);
// переставили: список другой, но те же элементы (у кодов по номеру кнопки перестановку видно только так)
const permuted = (a, b) => a.length === b.length && a.some((x, i) => x !== b[i]) && [...a].sort().join('\u0001') === [...b].sort().join('\u0001') && new Set(a).size === a.length;
const sameChoice = (x, y) => {
  if ((x.ids || []).join('\u0001') !== (y.ids || []).join('\u0001') || x.options.length !== y.options.length) return false;
  return !permuted(x.options.map(shape), y.options.map(shape)) && !permuted(x.options.map((o) => o.label), y.options.map((o) => o.label));
};

// Герои: у зрителей то, что история помнит о герое (жив ли, доверие), сохранено по имени (R6) – набор имён тот же
const namesOf = (story) => Object.keys((story && story.characters) || {}).sort();

// → null – решения те же; иначе { scene: имя сцены, где решения другие } или { scene: null, people: имя героя }
export function decisionsChanged(oldStory, newStory) {
  const a = namesOf(oldStory), b = namesOf(newStory);
  if (a.join('\u0001') !== b.join('\u0001')) return { scene: null, people: a.find((n) => !b.includes(n)) || b.find((n) => !a.includes(n)) };
  // кто держит телефон («Я:») – тоже по имени
  if ((oldStory && oldStory.me) !== (newStory && newStory.me)) return { scene: null, people: (oldStory && oldStory.me) || (newStory && newStory.me) || '?', me: true };
  const keys = [...new Set([...(oldStory.sceneOrder || []), ...Object.keys(oldStory.scenes || {}), ...(newStory.sceneOrder || []), ...Object.keys(newStory.scenes || {})])];
  for (const k of keys) {
    const a = choicesOf(oldStory, k), b = choicesOf(newStory, k);
    if (a.length !== b.length || a.some((x, i) => !sameChoice(x, b[i]))) {
      const sc = (own(newStory.scenes, k) && newStory.scenes[k]) || oldStory.scenes[k];
      return { scene: (sc && sc.name) || k };
    }
  }
  return null;
}

// Отказ словами: state – 'yes' (вышла) или 'unknown'; scene – где; people – чьё имя (герои)
export function releasedMsg(state, scene, people) {
  const head = state === 'yes' ? 'Серия уже вышла: ' : 'Не узнал, вышла ли серия. Если вышла, ';
  if (people) return `${head}у зрителей сохранено, что история помнит о каждом герое, по его имени («${people}»). Имена героев и кто держит телефон («Я») здесь не меняются, героя не добавить и не убрать – цвет и фото менять можно`;
  return `${head}у зрителей сохранено, какие кнопки они нажали${scene ? ` (сцена «${String(scene).replace(/_/g, ' ')}»)` : ''}. Кнопки, их порядок и куда они ведут здесь не меняются – слова менять можно`;
}
