// One row of the table of ported.cjs: its name in the log and the quarantine, and the command line of its process. Its own
// module, so a unit test runs it without the checks (test/unit/ported-args.test.mts).
'use strict';
const path = require('path');

/**
 * @typedef {[name: string, runtime: string, entry: string, needs?: string, screen?: string, pages?: string]} Row `pages`:
 *   the value of the app's switch `--pages` (main/pages.ts), for the twin of a window check on the new pages
 *   (docs/renderer-design.md §7.4). A row without it gets no switch. A check that opens the app in its own process passes
 *   it on by itself (`process.argv`); one that starts Electron has to hand its argument over.
 */

/** "name/entry", and the pages of a twin: a twin and its check are two lines of the log and of the quarantine. @param {Row} row */
const idOf = ([name, , entry, , , pages]) => `${name}/${entry}${pages ? ` --pages=${pages}` : ''}`;

/** The arguments of the process. @param {Row} row @param {{ dir: string, daemon: string }} o `daemon`: '' for a check that takes none */
const argsOf = ([name, runtime, entry, needs, , pages], o) => [
  ...(runtime === 'electron' && needs === 'ru' ? ['--lang=ru'] : []),
  path.join(o.dir, name, entry),
  ...(o.daemon ? ['--daemon', o.daemon] : []),
  ...(pages ? [`--pages=${pages}`] : []),
];

module.exports = { idOf, argsOf };
