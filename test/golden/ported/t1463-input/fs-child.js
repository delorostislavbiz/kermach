// t1463: подделка полноэкранного Claude Code. ESC[?1049h, кадр позиционированием курсора, дальше — только изменившиеся клетки.
// Низ: черта, «> текст», черта, «· 1 shell». По сигналу 'stray' — дочерний процесс с общей консолью печатает длинный путь
// (как инструмент, запущенный из Claude Code), отрисовщик о нём не знает. По resize — кадр целиком заново.
const { spawnSync } = require('child_process');
const out = (s) => process.stdout.write(s);
let typed = '';
let prev = [];
const frame = () => {
  const cols = process.stdout.columns, rows = process.stdout.rows;
  const f = [];
  for (let i = 0; i < rows - 4; i++) f.push(`history ${i}`);
  f.push('─'.repeat(cols), '> ' + typed, '─'.repeat(cols), '  · 1 shell');
  return f.map((l) => l.slice(0, cols));
};
const draw = (full) => {
  const f = frame();
  let s = full ? '\x1b[2J' : '';
  f.forEach((l, i) => { if (full || l !== prev[i]) s += `\x1b[${i + 1};1H${l}\x1b[K`; });
  s += `\x1b[${f.length - 2};${3 + typed.length}H`;
  out(s);
  prev = f;
};
out('\x1b[?1049h');
draw(true);
process.stdout.on('resize', () => draw(true));
process.stdin.setRawMode(true);
process.stdin.on('data', (d) => {
  const k = d.toString();
  if (k === '!') { // посторонний процесс пишет в ту же консоль у курсора
    spawnSync(process.execPath, ['-e', "process.stdout.write('[2105879 bytes written to file C:\\\\Users\\\\andri\\\\AppData\\\\Local\\\\Temp\\\\claude\\\\-' + 'x'.repeat(60) + '\\\\bordee-crmplatform\\\\Software\\\\Google\\\\Chrome\\\\Extensions\\\\bordee-o2-en.png]\\r\\n')"], { stdio: 'inherit' });
    return;
  }
  if (k === 'q') { out('\x1b[?1049l'); process.exit(0); }
  typed += k; draw(false);
});
