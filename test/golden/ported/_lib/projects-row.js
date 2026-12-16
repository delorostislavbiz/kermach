// The selector of a project's row in the Projects window, for the two pages of the window (docs/renderer-design.md §7.4).
// The legacy page has `.row[data-id]`; the new page has the testid of its rows beside it (renderer/next/src/shared/testids.ts,
// `projects.row`). The twin of a check starts the app with `--pages=projects:next,project:legacy` (ported.cjs, the last column of its
// table); the legacy page has no testid, so a twin that finds its row by the testid proves the new page is the one in the window.
// In a check:   const { rowOf } = require(path.join(__dirname, '..', '_lib', 'projects-row.js'));
'use strict';

/** Whether this launch has the projects window on its new page: `--pages=next` or `--pages=projects:next,…`. */
const projectsNext = (argv = process.argv) => {
  const arg = argv.find((a) => a.startsWith('--pages='));
  if (!arg) return false;
  return arg
    .slice('--pages='.length)
    .split(',')
    .some((part) => part === 'next' || part === 'projects:next');
};

/** The selector of the row of a project, as `document.querySelector` takes it. */
const rowOf = (id, argv = process.argv) =>
  projectsNext(argv) ? `[data-testid="projects.row"][data-id="${id}"]` : `.row[data-id="${id}"]`;

module.exports = { projectsNext, rowOf };
