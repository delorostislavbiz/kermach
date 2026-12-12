// t1463: a fake of the full-screen Claude Code. ESC[?1049h, a frame drawn by cursor positioning, then only the changed cells.
// The bottom: a rule, "> text", a rule, "· 1 shell". On the 'stray' signal a child process with a shared console prints a long path
// (like a tool run from Claude Code), and the renderer does not know about it. On resize the whole frame is drawn again.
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
  if (k === '!') { // a foreign process writes into the same console at the cursor
    spawnSync(process.execPath, ['-e', "process.stdout.write('[2105879 bytes written to file C:\\\\Users\\\\andri\\\\AppData\\\\Local\\\\Temp\\\\claude\\\\-' + 'x'.repeat(60) + '\\\\bordee-crmplatform\\\\Software\\\\Google\\\\Chrome\\\\Extensions\\\\bordee-o2-en.png]\\r\\n')"], { stdio: 'inherit' });
    return;
  }
  if (k === 'q') { out('\x1b[?1049l'); process.exit(0); }
  typed += k; draw(false);
});
