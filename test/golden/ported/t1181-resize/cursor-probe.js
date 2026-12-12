// t1181: where the cursor is in ConPTY and in xterm after height changes. Inside the pty is child.js; ConPTY itself answers the program's ESC[6n.
// ELECTRON_RUN_AS_NODE=1 electron.exe cursor-probe.js <old|new> <short|bottom|gap> <node.exe>
process.on('uncaughtException', (e) => { console.log('СБОЙ ' + (e && e.stack || e)); process.exit(3); });
const fs = require('fs');
const path = require('path');
const NM = path.join(__dirname, '..', '..', '..', '..', 'node_modules');
const pty = require(path.join(NM, 'node-pty'));
const { Terminal } = require(path.join(NM, '@xterm', 'headless'));
const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'), 'utf8');
const pick = (name) => src.slice(src.indexOf(`function ${name}(`), src.indexOf('\n}\n', src.indexOf(`function ${name}(`)) + 2);
const fns = new Function(['rowCells', 'keepCursor', 'keepCursorNow', 'keepBottom'].map(pick).join('\n') + '\nreturn { keepCursor };')();
const [mode, kind, nodeExe] = process.argv.slice(2);
const ans = path.join(__dirname, `cur-${mode}-${kind}.txt`);
try { fs.unlinkSync(ans); } catch (e) { /* no file */ }
const term = new Terminal({ cols: 100, rows: 40, scrollback: 5000, allowProposedApi: true, reflowCursorLine: true });
const p = pty.spawn(nodeExe, [path.join(__dirname, 'child.js'), kind, ans], { name: 'xterm-256color', cols: 100, rows: 40, cwd: (process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check'), env: process.env, useConptyDll: true });
const raw = fs.createWriteStream(path.join(__dirname, `cur-raw-${mode}-${kind}.txt`));
let last = Date.now();
p.onData((d) => { raw.write(d); last = Date.now(); term.write(d); });
term.onData((d) => p.write(d));
const sleep = (ms) => new Promise((f) => setTimeout(f, ms));
const quiet = async () => { const t0 = Date.now(); while (Date.now() - last < 1500 && Date.now() - t0 < 15000) await sleep(200); await new Promise((f) => term.write('', f)); };
const conpty = async () => {
  const k = fs.existsSync(ans) ? fs.readFileSync(ans, 'utf8').split('\n').length : 1;
  p.write('q');
  for (let i = 0; i < 50 && !(fs.existsSync(ans) && fs.readFileSync(ans, 'utf8').split('\n').length > k); i++) await sleep(100);
  const L = fs.existsSync(ans) ? fs.readFileSync(ans, 'utf8').trim().split('\n') : [];
  return +L[L.length - 1] - 1;
};
const lines = () => {
  const b = term.buffer.active, L = [];
  for (let i = 0; i < b.length; i++) L.push(b.getLine(i).translateToString(true).trim());
  return L;
};
(async () => {
  await quiet();
  let ok = true;
  console.log(`${mode} ${kind}: до смен курсор conpty ${await conpty()}, xterm ${term.buffer.active.cursorY}`);
  for (const rows of [30, 40, 24, 50, 40]) {
    p.resize(100, rows);
    if (mode === 'old') term.resize(100, rows);
    else fns.keepCursor(term, () => term.resize(100, rows), () => rows);
    await quiet();
    const c = await conpty();
    const x = term.buffer.active.cursorY;
    const got = lines().filter((l) => /^строка\d+$/.test(l)).map((l) => +l.slice(6));
    const n = kind === 'short' ? 5 : 60;
    const good = c === x && got.length === n && got.every((v, i) => v === i + 1);
    ok = ok && good;
    console.log(`${good ? 'да ' : 'НЕТ'} 100×${rows}: курсор conpty ${c}, xterm ${x}; строк ${got.length}, повторов ${got.length - new Set(got).size}`);
  }
  console.log(ok ? 'итог: да' : 'итог: НЕТ');
  p.kill();
  process.exit(ok ? 0 : 1);
})();
