// The selectors of the window checks for the two pages of the Projects window and of the project window
// (docs/renderer-design.md §7.4). The legacy pages have ids and classes; the new pages have the testids beside them
// (renderer/next/src/shared/testids.ts). A twin of a check starts the app with `--pages=…` (ported.cjs, the last column of its
// table); the legacy pages have no testid, so a twin that finds its elements by the testids proves the new page is the one in
// the window.
// In a check:   const { rowOf, tabOf } = require(path.join(__dirname, '..', '_lib', 'projects-row.js'));
'use strict';

/** The parts of the switch `--pages` of this launch. @param {string[]} argv */
const partsOf = (argv) => {
  const arg = argv.find((a) => a.startsWith('--pages='));
  return arg ? arg.slice('--pages='.length).split(',') : [];
};

/** Whether this launch has the projects window on its new page: `--pages=next` or `--pages=projects:next,…`. */
const projectsNext = (argv = process.argv) => partsOf(argv).some((part) => part === 'next' || part === 'projects:next');

/** Whether this launch has the project window on its new page: `--pages=next` or `--pages=…,project:next`. */
const projectNext = (argv = process.argv) => partsOf(argv).some((part) => part === 'next' || part === 'project:next');

/** The selector of the row of a project, as `document.querySelector` takes it. */
const rowOf = (id, argv = process.argv) =>
  projectsNext(argv) ? `[data-testid="projects.row"][data-id="${id}"]` : `.row[data-id="${id}"]`;

/** The tab of a terminal in the strip of the project window. */
const tabOf = (sid, argv = process.argv) =>
  projectNext(argv) ? `[data-testid="project.tab"][data-sid="${sid}"]` : `#tabs .tab[data-sid="${sid}"]`;

/** An item of an open menu of the project window, by its `data-id`; `''`: any item. */
const menuItemOf = (id, argv = process.argv) => {
  const item = projectNext(argv) ? '[data-testid="menu.item"]' : '.dlg-menu .item';
  return id ? `${item}[data-id="${id}"]` : item;
};

/** The item "Codex" of "+" in the project window. */
const plusCodexOf = (argv = process.argv) =>
  projectNext(argv) ? '[data-testid="project.plus.codex"]' : '#addCodex';

/** The root of the new project page; `''` on the legacy page, which has none. */
const projectRootOf = (argv = process.argv) => (projectNext(argv) ? '[data-testid="project.root"]' : '');

module.exports = { projectsNext, projectNext, rowOf, tabOf, menuItemOf, plusCodexOf, projectRootOf };
