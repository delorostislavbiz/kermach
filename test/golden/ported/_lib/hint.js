// t440 a): the "no agent in the window, nowhere to put the snapshot (description)" line for t38 and t39 comes from src, not word for word in the check.
// The template is the Russian text of the key in src\plugins\translate\ru.json; at {names} must stand all agents of the catalog with pics (src\main\agents.js).
// Editing the text or adding an agent with pics in src does not turn the check red; the generic "an agent that understands pictures" (the catalog was not read) does.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @param {string} key the key without the "browser." prefix (vOkneNetClaude is the snapshot, vOkneNetClaude2 the description) @param {string} [root] the src folder */
function noTarget(key, root = ROOT) {
  const text = JSON.parse(fs.readFileSync(path.join(root, 'plugins', 'translate', 'ru.json'), 'utf8'))[`browser.${key}`];
  if (typeof text !== 'string' || !text.includes('{names}')) throw new Error(`в ru.json нет шаблона browser.${key} с {names}`);
  const [head, tail] = text.split('{names}');
  // The catalog is loaded at the first comparison: agents.js loads in the same order as without this helper (after the check's main.js).
  const titles = () => require(path.join(require(path.join(__dirname, '..', '..', '..', 'app-entry.cjs')).appEntry(root).mainDir, 'agents.js')).CATALOG.filter((a) => a.pics).map((a) => a.title);
  const re = new RegExp(`^${esc(head)}(.+)${esc(tail)}$`);
  return {
    text,
    titles,
    /** @param {string} note @returns {boolean} */
    test: (note) => { const g = re.exec(String(note || '')); return !!g && titles().every((t) => g[1].includes(t)); },
  };
}

module.exports = { noTarget };
