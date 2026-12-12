// t1181: cmd.exe under node-pty (conpty.dll, like the daemon): lines 1..N, a prompt under them, empty below; height changes.
// ELECTRON_RUN_AS_NODE=1 electron.exe cmd-probe.js <old|new> <N> - N=5: the screen is almost empty, N=60: there is history.
process.on('uncaughtException', (e) => { console.log('СБОЙ ' + (e && e.stack || e)); process.exit(3); });
const fs = require('fs');
const path = require('path');
const NM = path.join(__dirname, '..', '..', '..', '..', 'node_modules');
const pty = require(path.join(NM, 'node-pty'));
const { Terminal } = require(path.join(NM, '@xterm', 'headless'));
const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'), 'utf8');
const pick = (name) => src.slice(src.indexOf(`function ${name}(`), src.indexOf('\n}\n', src.indexOf(`function ${name}(`)) + 2);
const fns = new Function(['rowCells', 'keepCursor', 'keepCursorNow', 'keepBottom'].map(pick).join('\n') + '\nreturn { keepCursor };')();
const [mode, n] = process.argv.slice(2);
const term = new Terminal({ cols: 100, rows: 40, scrollback: 5000, allowProposedApi: true, reflowCursorLine: true });
const p = pty.spawn('C:\\Windows\\System32\\cmd.exe', [], { name: 'xterm-256color', cols: 100, rows: 40, cwd: (process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check'), env: process.env, useConptyDll: true });
p.onExit((e) => console.log('выход ' + JSON.stringify(e)));
const rawOut = fs.createWriteStream(path.join(__dirname, `cmd-raw-${process.argv[2]}-${process.argv[3]}.txt`));
p.onData((d) => rawOut.write(d));
term.onData((d) => p.write(d));
console.log(`pid ${p.pid}`);
let last = Date.now();
p.onData((d) => { last = Date.now(); term.write(d); });
const sleep = (ms) => new Promise((f) => setTimeout(f, ms));
const quiet = async () => { const t0 = Date.now(); while (Date.now() - last < 1500 && Date.now() - t0 < 15000) await sleep(200); await new Promise((f) => term.write('', f)); };
const lines = () => {
  const b = term.buffer.active, L = [];
  for (let i = 0; i < b.length; i++) L.push(b.getLine(i).translateToString(true).trim());
  return L;
};
(async () => {
  await quiet();
  p.write(`for /L %i in (1,1,${n}) do @echo строка%i\r`);
  await quiet();
  let ok = true;
  for (const rows of [30, 40, 24, 40]) {
    p.resize(100, rows);
    if (mode === 'old') term.resize(100, rows);
    else fns.keepCursor(term, () => term.resize(100, rows), () => rows);
    await quiet();
    const L = lines();
    const got = L.filter((l) => /^строка\d+$/.test(l)).map((l) => +l.slice(6));
    const prompts = L.filter((l) => /^C:\\kermach-check>$/.test(l)).length;
    const b = term.buffer.active;
    const cur = b.getLine(b.baseY + b.cursorY).translateToString(true).trim();
    const good = got.length === +n && got.every((v, i) => v === i + 1) && /test>$/.test(cur);
    ok = ok && good;
    console.log(`${good ? 'да ' : 'НЕТ'} 100×${rows}: строк ${got.length}, первая ${got[0]}, повторов ${got.length - new Set(got).size}, приглашений ${prompts}, курсор «${cur}» ряд ${b.cursorY}`);
  }
  console.log(ok ? 'итог: да' : 'итог: НЕТ');
  p.kill();
  process.exit(ok ? 0 : 1);
})();
