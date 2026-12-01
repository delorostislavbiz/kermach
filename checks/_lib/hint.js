// t440 а): строка «В окне нет … — снимок (описание) некуда вставить» для t38 и t39 — из src, а не дословно в проверке.
// Шаблон — русский текст по умолчанию у ключа в src\plugins\browser\window.js; на месте {names} должны стоять все агенты каталога с pics (src\main\agents.js).
// Правка текста или нового агента с pics в src проверку не краснит; общее «агента, понимающего картинки» (каталог не прочитался) — краснит.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @param {string} key ключ без «browser.» (vOkneNetClaude — снимок, vOkneNetClaude2 — описание) @param {string} [root] папка src */
function noTarget(key, root = path.join(ROOT, 'src')) {
  const src = fs.readFileSync(path.join(root, 'plugins', 'browser', 'window.js'), 'utf8');
  const m = src.match(new RegExp(`I18n\\.t\\('browser\\.${esc(key)}', '((?:[^'\\\\]|\\\\.)*)'`));
  if (!m || !m[1].includes('{names}')) throw new Error(`в window.js нет шаблона browser.${key} с {names}`);
  const [head, tail] = m[1].split('{names}');
  // Каталог — при первой сверке: модуль agents.js грузится тем же порядком, что и без помощника (после main.js проверки).
  const titles = () => require(path.join(root, 'main', 'agents.js')).CATALOG.filter((a) => a.pics).map((a) => a.title);
  const re = new RegExp(`^${esc(head)}(.+)${esc(tail)}$`);
  return {
    text: m[1],
    titles,
    /** @param {string} note @returns {boolean} */
    test: (note) => { const g = re.exec(String(note || '')); return !!g && titles().every((t) => g[1].includes(t)); },
  };
}

module.exports = { noTarget };
