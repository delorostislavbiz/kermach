// Runner of first-picture.cjs: starts of the app on the new pages, each on its own data dir and pipe. The theme is light
// on purpose: a page that does not know its theme yet is dark, and would pass on a dark one. In the second start the left
// panel of the project is hidden.
// Usage: node test/smoke/run-first-picture.cjs   (SMOKE_LOOK=<ui>-<light|dark>[-off]: that one start;
// SMOKE_KEEP=<file>: the result and the pictures stay there)
'use strict';
const { start } = require('./one-start.cjs');

const looks = process.env.SMOKE_LOOK ? [process.env.SMOKE_LOOK] : ['kermach-light', 'kermach-light-off'];
const red = looks.filter((look) => !start('first-picture', look));
console.log(red.length ? `FIRST PICTURE: FAILED — ${red.join(', ')}` : 'FIRST PICTURE: ok');
process.exit(red.length ? 1 : 0);
