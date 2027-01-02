// A stand-in for an agent that draws on the whole screen, for test/golden/scenarios/redraw.test.mts. It opens the alternate
// screen, draws a frame by cursor positions, and after that only the rows that changed. The bottom of the frame is a rule,
// the input line `> text`, a rule and a status line. A change of the size draws the whole frame again.
// The key `!` starts another program in the same console, which prints a long line at the cursor: the agent does not know of
// it, as with a tool that an agent runs.
'use strict';
const { spawnSync } = require('child_process');

const FOREIGN = `process.stdout.write('[2105879 bytes written to file ' + 'x'.repeat(150) + '.png]' + String.fromCharCode(13, 10))`;
let typed = '';
/** @type {string[]} */
let drawn = [];
/** @param {boolean} whole */
function draw(whole) {
  const { columns, rows } = process.stdout;
  const rule = '─'.repeat(columns);
  const frame = [...Array.from({ length: rows - 4 }, (_, i) => `history ${i}`), rule, `> ${typed}`, rule, '  ready'];
  let out = whole ? '\x1b[2J' : '';
  frame.forEach((line, i) => {
    if (whole || line !== drawn[i]) out += `\x1b[${i + 1};1H${line.slice(0, columns)}\x1b[K`;
  });
  process.stdout.write(`${out}\x1b[${rows - 2};${3 + typed.length}H`);
  drawn = frame;
}
process.stdout.write('\x1b[?1049h');
draw(true);
process.stdout.on('resize', () => draw(true));
process.stdin.setRawMode(true);
process.stdin.on('data', (d) => {
  const keys = String(d);
  if (keys === '!') return void spawnSync(process.execPath, ['-e', FOREIGN], { stdio: 'inherit' });
  typed += keys;
  draw(false);
});
