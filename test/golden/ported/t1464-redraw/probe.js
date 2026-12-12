// t1464: the daemon itself redraws a full-screen agent when a foreign process has shifted the alternate screen (d598).
// Its own daemon (src or a pre-fix copy in old\) on its own channel and data folder. An agent tab (meta.kind claude) with the fake
// t1463-input\fs-child.js: input, foreign output ('!'), input - in the "window" (a headless xterm on the attach output) the ">" is in the bottom row,
// and the foreign path is not there. With no foreign output, and for programs that scroll the screen themselves (less-child.js), there are 0 redraws.
// Run: node probe.js [old]. The result is probe-<new|old>.txt, the window stream for the snapshot is stream-<new|old>.json.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const OLD = process.argv[2] === 'old';
const TAG = OLD ? 'old' : 'new';
// [kermach-next] --daemon <file>: the same check on another daemon file (plan 6.2).
const OTHER = process.argv.includes('--daemon') ? path.resolve(process.argv[process.argv.indexOf('--daemon') + 1]) : '';
const DAEMON = OLD ? path.join(__dirname, 'old', 'daemon') : path.join(ROOT, 'daemon');
const RESULT = path.join(__dirname, `probe-${TAG}.txt`);
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const DATA = path.join(__dirname, 'data', `${TAG}-${Date.now().toString(36)}`);
const FS_CHILD = path.join(__dirname, '..', 't1463-input', 'fs-child.js');
const LESS_CHILD = path.join(__dirname, 'less-child.js');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const req = (m) => require(path.join(ROOT, 'node_modules', m));
const { Terminal } = req('@xterm/headless');

// The pre-fix copy looks for modules nearby: node_modules is a link to src.
if (OLD && !fs.existsSync(path.join(__dirname, 'old', 'node_modules'))) fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(__dirname, 'old', 'node_modules'), 'junction');
fs.mkdirSync(DATA, { recursive: true });
process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t1464-${TAG}-${process.pid}`;
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_SOUND = '0';
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_TOAST = '0';
const { connect } = require(path.join(DAEMON, 'client.js'));

const lines = [`Проба t1464, демон: ${OLD ? 'старый (копия до правки)' : 'src'}`];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COLS = 80, ROWS = 14;
const streams = {};
const jolts = (sid) => { try { return fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8').split('\n').filter((l) => l.includes(`${sid}: альтернативный экран сдвинут`)).length; } catch { return 0; } };

let daemon = null, c = null;
/** A tab: create, attach into the "window", steps [keys, pause]. Returns the window screen and the number of redraws. */
async function tab(name, kind, script, steps) {
  const r = await c.request('create', { file: NODE, args: [script], cwd: DATA, cols: COLS, rows: ROWS, title: name, meta: kind ? { kind } : {} });
  const sid = r.sid || (r.session && r.session.sid);
  const win = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true, reflowCursorLine: true });
  const stream = [];
  await c.attach(sid, { cols: COLS, rows: ROWS }, (d) => { stream.push(d); win.write(d); });
  await sleep(1500);
  for (const [keys, ms] of steps) { c.send('write', { sid, data: keys }); await sleep(ms); }
  await new Promise((res) => win.write('', res));
  const b = win.buffer.active;
  const screen = []; for (let y = 0; y < ROWS; y++) screen.push(b.getLine(b.baseY + y).translateToString(true));
  streams[name] = stream;
  const n = jolts(sid);
  lines.push(`== ${name} (${kind || 'терминал'}): буфер ${b.type}, перерисовок ${n}`, ...screen.slice(-6).map((l) => '  |' + l));
  await c.request('kill', { sid }).catch(() => {});
  return { screen, n };
}
const bottomOk = (s, typed) => s[ROWS - 3].startsWith('> ') && s[ROWS - 3].includes(typed) && s[ROWS - 1].includes('· 1 shell') && !s.some((l) => l.includes('bytes written'));

async function main() {
  daemon = spawn(ELECTRON, [OTHER || (OLD ? path.join(DAEMON, 'daemon.js') : path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'))], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore', windowsHide: true });
  for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'check', name: 't1464' }).catch(() => null); if (!c) await sleep(100); }
  if (!ok(!!c, `демон отвечает (pid ${daemon.pid})`)) return;

  const a = await tab('посторонний вывод', 'claude', FS_CHILD, [['abc', 500], ['!', 2500], ['def', 800]]);
  ok(bottomOk(a.screen, 'abcdef'), `после постороннего вывода «> abcdef» в нижнем ряду ввода, чужого пути на экране нет (перерисовок ${a.n})`);
  const a2 = await tab('посторонний вывод дважды', 'claude', FS_CHILD, [['x', 400], ['!', 2500], ['y', 400], ['!', 2500], ['z', 800]]);
  ok(bottomOk(a2.screen, 'xyz'), `два раза посторонний вывод — «> xyz» внизу (перерисовок ${a2.n})`);
  const b = await tab('без постороннего вывода', 'claude', FS_CHILD, [['abc', 400], ['def', 400], ['ghi', 400], ['\x1b[200~[Image #1]\x1b[201~', 1500]]);
  ok(b.n === 0 && bottomOk(b.screen, 'abcdefghi'), `обычный ввод и вставка — перерисовок ${b.n}, низ цел`);
  const l = await tab('less в терминале', '', LESS_CHILD, [['l', 200], ['l', 200], ['l', 200], ['v', 200], ['v', 1500]]);
  ok(l.n === 0, `less и vim (своя прокрутка) во вкладке терминала — перерисовок ${l.n}`);
  const v = await tab('vim-область у агента', 'claude', LESS_CHILD, [['v', 200], ['v', 200], ['v', 1500]]);
  ok(v.n === 0, `прокрутка области (DECSTBM) во вкладке агента — перерисовок ${v.n}`);
  fs.writeFileSync(path.join(__dirname, `stream-${TAG}.json`), JSON.stringify(streams['посторонний вывод']));
}

main().catch((e) => ok(false, `сбой: ${e.stack || e}`)).finally(async () => {
  try { if (c) c.close(); } catch {}
  if (daemon) try { execFileSync('taskkill', ['/T', '/F', '/PID', String(daemon.pid)], { stdio: 'ignore' }); } catch {}
  lines.push('', bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  process.exit(bad ? 1 : 0);
});
