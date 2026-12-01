// t1464: полноэкранная программа, которая сама прокручивает альтернативный экран (как less и vim).
// 'l' — перевод строки в нижнем ряду, весь экран вверх на ряд (less). 'v' — область прокрутки 1..rows-2 и перевод строки
// в её нижнем ряду (vim со строкой состояния). 'q' — выход.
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
