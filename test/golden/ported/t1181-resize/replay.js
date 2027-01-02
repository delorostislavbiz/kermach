// t1181: replay of height changes over the recorded ConPTY output (spikes/t1154-lostlines, label w1), without claude.
// node replay.js [old] - old: as it was before the fix (a bare term.resize). The keepCursor… functions are taken from the legacy daemon (test/fixtures/legacy-daemon).
const fs = require('fs');
const path = require('path');
const NM = path.join(__dirname, '..', '..', '..', '..', 'node_modules');
const { Terminal } = require(path.join(NM, '@xterm', 'headless'));
const { Unicode11Addon } = require(path.join(NM, '@xterm', 'addon-unicode11'));
const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'), 'utf8');
const pick = (name) => src.slice(src.indexOf(`function ${name}(`), src.indexOf('\n}\n', src.indexOf(`function ${name}(`)) + 2);
const fns = new Function(['rowCells', 'keepCursor', 'keepCursorNow', 'keepBottom'].map(pick).join('\n') + '\nreturn { keepCursor };')();
const old = process.argv[2] === 'old';
const dir = path.join(__dirname, '..', '..', '..', 'fixtures', 'lost-lines');
const steps = ['rows30', 'rows34', 'rows24', 'rows40'].map((s) => [+s.slice(4), fs.readFileSync(path.join(dir, `step-${s}-w1.txt`))]);
const raw = fs.readFileSync(path.join(dir, 'raw-w1.txt'));
const prefix = raw.subarray(0, raw.length - steps.reduce((n, [, b]) => n + b.length, 0));
const term = new Terminal({ cols: 131, rows: 34, scrollback: 5000, allowProposedApi: true, reflowCursorLine: true });
term.loadAddon(new Unicode11Addon());
term.unicode.activeVersion = '11';
const w = (d) => new Promise((f) => term.write(d, f));
const nums = () => {
  const b = term.buffer.active, L = [];
  for (let i = 0; i < b.length; i++) L.push(b.getLine(i).translateToString(true).trim());
  return L.filter((l) => /^(● )?\d+$/.test(l)).map((l) => +l.replace('● ', ''));
};
(async () => {
  await w(prefix);
  let ok = true;
  for (const [rows, data] of steps) {
    // As in the daemon: pty.resize has already gone out, keepCursor runs in the callback of an empty write, and the ConPTY repaint follows.
    if (old) term.resize(term.cols, rows);
    else fns.keepCursor(term, () => term.resize(term.cols, rows), () => rows);
    await w(data);
    const n = nums();
    const good = n.length === 50 && n.every((v, i) => v === i + 1);
    ok = ok && good;
    console.log(`${good ? 'да ' : 'НЕТ'} 131×${rows}: ${n.join(' ')}`);
  }
  console.log(ok ? 'итог: да' : 'итог: НЕТ');
  process.exit(ok ? 0 : 1);
})();
