// Runner of fallback-font.cjs: one start of the app, the default theme and the default language.
// Usage: node test/smoke/run-fallback-font.cjs   (SMOKE_LOOK=<ui>-<light|dark>: another theme; SMOKE_KEEP=<file>: the result stays there)
'use strict';
const { start } = require('./one-start.cjs');

const ok = start('fallback-font', process.env.SMOKE_LOOK || 'termius-dark');
console.log(ok ? 'FALLBACK FONT: ok' : 'FALLBACK FONT: FAILED');
process.exit(ok ? 0 : 1);
