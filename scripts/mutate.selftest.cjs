// The self-check of scripts/mutate.cjs (docs/answers-03-r23.md §4): node scripts/mutate.cjs scripts/mutate.selftest.cjs
// must say: red, GREEN, BROKEN, BROKEN — a mutation that is not valid code is never green.
'use strict';
module.exports = [
  ['daemon/next/core/update.ts', 'real: 39 rows', 'const SLEEP_LOOK_ROWS = 40;', 'const SLEEP_LOOK_ROWS = 39;'],
  [
    'daemon/next/core/update.ts',
    'harmless: a comment',
    'const SLEEP_LOOK_ROWS = 40;',
    'const SLEEP_LOOK_ROWS = 40; // same',
  ],
  ['daemon/next/core/update.ts', 'syntax error', 'const SLEEP_LOOK_ROWS = 40;', 'const SLEEP_LOOK_ROWS = = 40;'],
  [
    'daemon/next/core/sleep.ts',
    'syntax error in a small file',
    'export function sleepBlockOf(',
    'export function function sleepBlockOf(',
  ],
];
