// Вкладки внизу экранов своих историй – те же, что на главной (js/own.js)
import { tabBar } from '../js/own.js';
import { go, back } from './ui.js';

export const tabs = (on) => tabBar(on, (name) => (name === 'new' ? go('#own/new') : back(name === 'read' ? '#' : '#own')));
