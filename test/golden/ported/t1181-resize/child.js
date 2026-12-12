// t1181: a program inside ConPTY. It prints lines by a scenario, then on every "q" key asks ConPTY for the cursor (ESC[6n)
// and appends the answer to the file argv[3]. The scenario argv[2]: short - 5 lines; bottom - 60 lines, the cursor 5 rows higher with text under it
// (like Claude Code); gap - 60 lines, the bottom 10 rows erased, the cursor above them.
const fs = require('fs');
const [kind, file] = process.argv.slice(2);
const n = kind === 'short' ? 5 : 60;
let s = '';
for (let i = 1; i <= n; i++) s += `строка${i}\r\n`;
if (kind === 'bottom') s += 'низ1\r\nниз2\r\nниз3\r\nниз4\r\nниз5\x1b[5A\r';
if (kind === 'gap') s += '\x1b[10A\x1b[J';
process.stdout.write(s);
process.stdin.setRawMode(true);
process.stdin.on('data', (d) => {
  const t = d.toString();
  if (t.includes('q')) process.stdout.write('\x1b[6n');
  const m = /\x1b\[(\d+);(\d+)R/.exec(t);
  if (m) fs.appendFileSync(file, `${m[1]}\n`);
});
