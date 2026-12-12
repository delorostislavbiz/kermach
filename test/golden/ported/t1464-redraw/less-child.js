// t1464: a full-screen program that scrolls the alternate screen by itself (like less and vim).
// 'l' - a line feed in the bottom row, the whole screen moves up one row (less). 'v' - a scroll region 1..rows-2 and a line feed
// in its bottom row (vim with a status line). 'q' - exit.
const out = (s) => process.stdout.write(s);
const rows = process.stdout.rows;
let n = 0;
out('\x1b[?1049h\x1b[2J');
for (let i = 1; i <= rows; i++) out(`\x1b[${i};1Hline ${n++}`);
process.stdin.setRawMode(true);
process.stdin.on('data', (d) => {
  const k = d.toString();
  if (k === 'l') out(`\x1b[${rows};1H\r\nline ${n++}`);
  if (k === 'v') out(`\x1b[1;${rows - 2}r\x1b[${rows - 2};1H\r\nvim ${n++}\x1b[r\x1b[${rows};1H-- status --`);
  if (k === 'q') { out('\x1b[?1049l'); process.exit(0); }
});
