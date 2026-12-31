// Runner of fallback-font.cjs: one start of the app, the default theme and the default language.
// Usage: node test/smoke/run-fallback-font.cjs   (SMOKE_LOOK=<ui>-<light|dark>: another theme; SMOKE_KEEP=<file>: the result stays there)
'use strict';
const fs = require('fs');
const path = require('path');
const { start } = require('./one-start.cjs');

/** A board with a phase that is on, one that is done, and a card in every state: Roadmap draws its buttons and signs only then. */
const board = (/** @type {string} */ project) => {
  const dir = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(dir, { recursive: true });
  const put = (/** @type {string} */ id, /** @type {string[]} */ head, /** @type {string[]} */ body) =>
    fs.writeFileSync(
      path.join(dir, `${id}.md`),
      ['---', `id: ${id}`, ...head, '---', `# ${id}`, ...body, ''].join('\n'),
    );
  const phase = (/** @type {string} */ id, /** @type {string} */ status) =>
    put(id, [`status: ${status}`], ['Goal: a phase.', 'Done criteria:', '- [x] one', '- [ ] two']);
  const card = (/** @type {string} */ id, /** @type {string} */ of, /** @type {string} */ status) =>
    put(
      id,
      [`phase: ${of}`, `status: ${status}`, 'created: 2020-01-01 09:00'],
      ['What to do: one line.', 'Why: a check.', 'Files: one.txt.', 'How to check: by eye.'],
    );
  phase('f1', 'running');
  phase('f2', 'done');
  const states = ['queued', 'queued', 'in progress', 'waiting for answer', 'in review', 'paused', 'done'];
  states.forEach((status, i) => card(`t${i + 1}`, 'f1', status));
  card('t8', 'f2', 'done');
};

const ok = start('fallback-font', process.env.SMOKE_LOOK || 'termius-dark', 'project', board);
console.log(ok ? 'FALLBACK FONT: ok' : 'FALLBACK FONT: FAILED');
process.exit(ok ? 0 : 1);
