// The selectors of the window checks for the Projects window and the project window: the testids of the pages
// (renderer/next/src/shared/testids.ts).
// In a check:   const { rowOf, tabOf } = require(path.join(__dirname, '..', '_lib', 'projects-row.js'));
'use strict';

/** The row of a project, as `document.querySelector` takes it. */
const rowOf = (id) => `[data-testid="projects.row"][data-id="${id}"]`;

/** The tab of a terminal in the strip of the project window. */
const tabOf = (sid) => `[data-testid="project.tab"][data-sid="${sid}"]`;

/** An item of an open menu of the project window, by its `data-id`; `''`: any item. */
const menuItemOf = (id) => `[data-testid="menu.item"]${id ? `[data-id="${id}"]` : ''}`;

/** The item "Codex" of "+" in the project window. */
const PLUS_CODEX = '[data-testid="project.plus.codex"]';

/** The root of the project page. */
const PROJECT_ROOT = '[data-testid="project.root"]';

module.exports = { rowOf, tabOf, menuItemOf, PLUS_CODEX, PROJECT_ROOT };
