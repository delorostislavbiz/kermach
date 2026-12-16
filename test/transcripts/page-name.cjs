// kermach-transcript: the name of a window in the records (docs/main-design.md §7.4), from the address of its page. Its
// own module, so a unit test runs it without Electron (test/unit/transcripts-second-driver.test.mts).
'use strict';
const path = require('path');

/**
 * @param {{ type: string, url: string, title: string, projectOf: (title: string) => string }} w `type` is the
 *   webContents' type, `title` the window's title, `projectOf` the project id of a title («<name> — Kermach») or ''.
 * @returns {string} the name, or 'blank' while the page is not known yet
 */
function pageName(w) {
  if (w.type === 'webview') return 'guest';
  if (w.url.startsWith('data:')) return 'foreign';
  const page = String(w.url.split(/[?#]/)[0]).replace(/\\/g, '/');
  // The new page of a window (renderer/dist/, docs/renderer-design.md §7.2) has the name of the legacy page it replaces.
  if (/\/renderer\/(dist\/)?projects\.html$/.test(page)) return 'projects';
  if (/\/renderer\/(index|dist\/project)\.html$/.test(page) || (!page && w.title.endsWith(' — Kermach'))) {
    const id = w.projectOf(w.title);
    return id ? `project:${id}` : 'blank';
  }
  if (page.endsWith('legacy-storage.html')) return 'legacy-storage';
  const pl = /\/plugins\/([^/]+)\//.exec(page);
  if (pl) return `plugin:${pl[1]}`;
  return page ? `page:${path.posix.basename(page)}` : 'blank';
}

module.exports = { pageName };
