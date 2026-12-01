// t1181: программа внутри ConPTY. Печатает строки по сценарию, потом на каждую клавишу «q» спрашивает у ConPTY курсор (ESC[6n)
// и дописывает ответ в файл argv[3]. Сценарий argv[2]: short — 5 строк; bottom — 60 строк, курсор на 5 рядов выше, под ним текст
// (как у Claude Code); gap — 60 строк, нижние 10 рядов стёрты, курсор над ними.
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
