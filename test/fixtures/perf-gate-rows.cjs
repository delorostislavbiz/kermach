// Made-up rows for test/unit/perf-gate.test.mts: nothing here was measured. Same shape as the rows of
// scripts/perf-baseline.cjs: three rounds of cold, warm and tabs make one block of nine rows.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const KINDS = ['cold', 'warm', 'tabs'];

/** One block: 9 rows. `f(kind, round)` gives the fields that differ from a side to a side. */
function block(f) {
  const rows = [];
  for (let round = 1; round <= 3; round++)
    for (const kind of KINDS) {
      const row = {
        kind,
        round,
        app_ws_mb: 300,
        app_private_mb: 200,
        connected_ms: 400,
        before_js_ms: 500,
        ...f(kind, round),
      };
      // The page's first paint, 20 ms after the window.
      if (row.fp_ms === undefined) row.fp_ms = row.window_ms + 20;
      if (kind === 'tabs') {
        row.tabs_attached = 3;
        row.three_tabs_ms = row.three_tabs_ms ?? 900;
      }
      rows.push(row);
    }
  return rows;
}

function writeBlock(dir, sitting, name, rows) {
  const folder = path.join(dir, `s${sitting}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `${name}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

/** The three-build layout: v111, v120, main, three times, and the reverse. Window times differ a little by side. */
function writeThree(dir) {
  const base = { v111: 1000, v120: 910, main: 930 };
  for (const sitting of [1, 2]) {
    const turn = sitting === 1 ? ['v111', 'v120', 'main'] : ['main', 'v120', 'v111'];
    const names = [...turn, ...turn, ...turn];
    names.forEach((side, i) => {
      const jitter = (i % 3) * 7;
      writeBlock(
        dir,
        sitting,
        `${String(i + 1).padStart(2, '0')}-${side}`,
        block((kind, round) => ({ window_ms: base[side] + jitter + round + (kind === 'warm' ? -100 : 0) })),
      );
    });
  }
}

/** The same layout with the fields that `f(side, kind)` gives: every value of a side is the same. */
function writeSides(dir, f) {
  for (const sitting of [1, 2]) {
    const turn = sitting === 1 ? ['v111', 'v120', 'main'] : ['main', 'v120', 'v111'];
    [...turn, ...turn, ...turn].forEach((side, i) =>
      writeBlock(
        dir,
        sitting,
        `${String(i + 1).padStart(2, '0')}-${side}`,
        block((kind) => f(side, kind)),
      ),
    );
  }
}

module.exports = { block, writeBlock, writeThree, writeSides };
