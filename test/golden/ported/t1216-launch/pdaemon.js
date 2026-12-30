// Probe t1216: the daemon - a quoted argument with a space (d137) and the error after the node-pty folder is swapped (d276).
// A copy of the daemon (the build of the tree or the old code) with its own copy of node-pty in app-<new|old>, its own channel and data folder; the working daemon is not touched.
// 1) node -e writes its arguments to a file: "a b" (quoted, with a space) and the neighbours each arrive as one argument, unchanged.
// 2) node-pty is renamed while the daemon is alive - a new terminal: the reply says to stop the program completely, the daemon is alive.
// Run: node spikes\t1216-launch\pdaemon.js [old]
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const HERE = __dirname;
const OLD = process.argv[2] === 'old';
const TAG = OLD ? 'old' : 'new';
const SRC = OLD ? path.join(HERE, 'old') : ROOT;
const APP = path.join(HERE, `app-${TAG}`);
const RESULT = path.join(HERE, `daemon-${TAG}.txt`);
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const DATA = path.join(HERE, `data-d-${TAG}-${Date.now().toString(36)}`);

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Its own copy: the daemon from SRC, node-pty as a real copy (we will rename it), @xterm as a link.
fs.rmSync(APP, { recursive: true, force: true });
fs.mkdirSync(path.join(APP, 'node_modules'), { recursive: true });
fs.cpSync(path.join(SRC, 'daemon'), path.join(APP, 'daemon'), { recursive: true });
// [kermach-next] The daemon is the one bundle dist/daemon-next.cjs. It takes node-pty from the node_modules above it: the copy here.
const FILE = OLD ? path.join(APP, 'daemon', 'daemon.js') : path.join(APP, 'dist', 'daemon-next.cjs');
if (!OLD) fs.cpSync(path.join(ROOT, 'dist', 'daemon-next.cjs'), FILE);
// [kermach-next] D-012: the daemon tells its channel by the package.json one level above it, and a file that cannot
// be read is an error, not "stable". The copy gets the file of the tree it was copied from.
if (!OLD) fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(APP, 'package.json'));
fs.cpSync(path.join(ROOT, 'node_modules', 'node-pty'), path.join(APP, 'node_modules', 'node-pty'), { recursive: true });
fs.symlinkSync(path.join(ROOT, 'node_modules', '@xterm'), path.join(APP, 'node_modules', '@xterm'), 'junction');
fs.mkdirSync(DATA, { recursive: true });

process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t1216-d-${TAG}`;
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_SOUND = '0';
process.env.KERMACH_CODEX_LIMITS = '0';
const { connect } = require(path.join(APP, 'daemon', 'client.js'));
const NP = path.join(APP, 'node_modules', 'node-pty');

let daemon = null;
let c = null;
async function main() {
  lines.push(`Проба t1216 демона, код: ${OLD ? 'старый (копия до правки)' : 'dist/daemon-next.cjs'}, ${new Date().toISOString()}`);
  daemon = spawn(ELECTRON, [FILE], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore', windowsHide: true });
  for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'check', name: 't1216' }).catch(() => null); if (!c) await sleep(100); }
  if (!ok(!!c, `демон копии отвечает (pid ${daemon.pid})`)) return;

  // 1) Arguments.
  const script = "require('fs').writeFileSync(process.argv[1], JSON.stringify(process.argv.slice(2)))";
  const cases = [
    { name: 'аргумент "a b" в кавычках с пробелом и соседи', args: ['"a b"', 'c d', 'e"f', 'g\\', '"h"'] },
    { name: 'обычные аргументы (путь без кавычек, как раньше)', args: ['x y', 'z', ''] },
  ];
  for (const [i, k] of cases.entries()) {
    const out = path.join(DATA, `args-${i}.json`);
    const r = await c.request('create', { file: process.execPath, args: ['-e', script, out, ...k.args], cwd: DATA, cols: 80, rows: 24, title: 'args', meta: {} }).catch((e) => ({ error: String(e.message || e) }));
    if (!ok(!r.error, `${k.name}: терминал открыт${r.error ? ` — ${r.error}` : ''}`)) continue;
    for (let j = 0; j < 50 && !fs.existsSync(out); j++) await sleep(100);
    let got = null;
    try { got = JSON.parse(fs.readFileSync(out, 'utf8')); } catch {}
    ok(JSON.stringify(got) === JSON.stringify(k.args), `${k.name}: программа получила ${JSON.stringify(got)}, ждали ${JSON.stringify(k.args)}`);
  }

  // 2) Swapping node-pty.
  try { fs.renameSync(NP, NP + '.old'); ok(true, 'node-pty переименована при живом демоне'); } catch (e) { ok(false, `node-pty не переименовать: ${e.message}`); return; }
  const cmd = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
  let err = '';
  try { await c.request('create', { file: cmd, args: ['/d', '/k'], cwd: DATA, cols: 80, rows: 24, title: 'after', meta: {} }); } catch (e) { err = String(e.message || e); }
  ok(/Остановите программу полностью/.test(err), `новый терминал после подмены: понятная ошибка — «${err.slice(0, 160)}»`);
  const l = await c.request('list').catch(() => null);
  ok(!!l, 'демон после ошибки отвечает');
  try { fs.renameSync(NP + '.old', NP); } catch {}
}

fs.writeFileSync(RESULT, 'идёт…\n');
main().catch((e) => ok(false, `проба упала: ${e && e.stack || e}`)).finally(async () => {
  if (c) { await c.request('shutdown').catch(() => {}); c.close(); }
  await sleep(1500);
  if (daemon && daemon.exitCode === null) { try { require('child_process').execFileSync('taskkill', ['/PID', String(daemon.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }
  lines.push('', bad ? `ИТОГ: НЕТ (${bad})` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  process.exit(bad ? 1 : 0);
});
