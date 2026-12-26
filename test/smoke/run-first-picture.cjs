// Runner of first-picture.cjs: starts of the app on the new pages, each on its own data dir and pipe. The theme is light
// on purpose: a page that does not know its theme yet is dark, and would pass on a dark one. In the second start the left
// panel of the project is hidden. The projects window has two starts: Light, and the settings of a person who had Studio
// Light before the program had three themes (D-090): that window must have the colours of Light, not none.
// Usage: node test/smoke/run-first-picture.cjs   (SMOKE_LOOK=<ui>-<light|dark>[-off] and SMOKE_WINDOW=<project|projects>:
// that one start; SMOKE_KEEP=<file>: the result and the pictures stay there)
'use strict';
const { start } = require('./one-start.cjs');

/** @type {(['project' | 'projects', string])[]} */
const ALL = [
  ['project', 'kermach-light'],
  ['project', 'kermach-light-off'],
  ['projects', 'kermach-light'],
  ['projects', 'studio-light'],
];
/** @type {typeof ALL} */
const starts = process.env.SMOKE_LOOK
  ? [[process.env.SMOKE_WINDOW === 'projects' ? 'projects' : 'project', process.env.SMOKE_LOOK]]
  : ALL;
const red = starts.filter(([window, look]) => !start('first-picture', look, window));
console.log(red.length ? `FIRST PICTURE: FAILED — ${red.map((s) => s.join(' ')).join(', ')}` : 'FIRST PICTURE: ok');
process.exit(red.length ? 1 : 0);
