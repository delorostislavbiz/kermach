// One row of the table of ported.cjs: its name in the log and the quarantine, and the command line of its process. Its own
// module, so a unit test runs it without the checks (test/unit/ported-args.test.mts).
'use strict';
const path = require('path');

/** @typedef {[name: string, runtime: string, entry: string, needs?: string, screen?: string]} Row */

/** "name/entry": the line of the log and of the quarantine. @param {Row} row */
const idOf = ([name, , entry]) => `${name}/${entry}`;

/** The arguments of the process. @param {Row} row @param {{ dir: string, daemon: string }} o `daemon`: '' for a check that takes none */
const argsOf = ([name, runtime, entry, needs], o) => [
  ...(runtime === 'electron' && needs === 'ru' ? ['--lang=ru'] : []),
  path.join(o.dir, name, entry),
  ...(o.daemon ? ['--daemon', o.daemon] : []),
];

/** The names that no row has: "name" or "name/entry". @param {Row[]} rows @param {string[]} names */
const unknownOf = (rows, names) => names.filter((n) => !rows.some((row) => n === row[0] || n === idOf(row)));

module.exports = { idOf, argsOf, unknownOf };
