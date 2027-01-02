// Probe t2099: Russian letters do not turn into the replacement character at the join of data chunks.
// 1) window → daemon: a raw socket sends an update with a 300 KB Cyrillic title, the bytes cut in the middle of a letter by two writes with a pause;
//    the daemon answers session.title - we compare it with what was sent (the answer is read by the real DaemonClient).
// 2) daemon → window: a fake server sends the real DaemonClient a 300 KB answer cut in the middle of a letter.
// 3) the grader's review: grader.grade with a fake claude (KERMACH_GRADER), stdout and stderr cut in the middle of a letter.
// Its own channel \\.\pipe\t2099-utf8 and its own data folder - the working daemon is not touched. Run: ELECTRON_RUN_AS_NODE=1 electron.exe probe.js [result file]
process.on('uncaughtException', (e) => { finish([`ИСКЛЮЧЕНИЕ: ${e && e.stack || e}`]); });
const path = require('path');
const fs = require('fs');
const net = require('net');
const DATA = path.join(__dirname, `data-${process.pid}`);
const PIPE = '\\\\.\\pipe\\t2099-utf8';
process.env.KERMACH_PIPE = PIPE;
process.env.KERMACH_DATA = DATA;
fs.mkdirSync(DATA, { recursive: true });
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const SRC = path.join(ROOT, process.env.T2099_SRC || '.');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'probe-result.txt'));
const { ensureDaemon, DaemonClient } = require(path.join(SRC, 'daemon', 'client.js'));
const { PROTOCOL_VERSION, KEY_FILE } = require(path.join(SRC, 'daemon', 'protocol.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [`Проба t2099, ${new Date().toISOString()}, код из ${path.relative(ROOT, SRC)}`];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; };
/** 300 KB of Cyrillic and box-drawing characters. */
const BIG = ('Съешь ещё этих мягких французских булок, да выпей же чаю. ║═╗ ').repeat(3000).slice(0, 150000);
/** The bytes of buf cut in the middle of a multi-byte letter near at. */
function cutMid(buf, at) {
  let i = at;
  while (i < buf.length && (buf[i] & 0xc0) !== 0x80) i++;
  return [buf.subarray(0, i), buf.subarray(i)];
}
const bads = (s) => (String(s).match(/\uFFFD/g) || []).length;
let done = false;
function finish(extra = []) {
  if (done) return;
  done = true;
  for (const l of extra) { lines.push(l); bad++; }
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch {}
  process.exit(bad ? 1 : 0);
}

async function toDaemon() {
  const d = await ensureDaemon({ role: 'test', name: 't2099' });
  const pid = d.daemonPid;
  try {
    const r = await d.request('create', { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/k'], cwd: ROOT, cols: 80, rows: 24, title: 't2099' });
    const sid = r.session.sid;
    // A raw socket: its own hello, then an update cut in the middle of a letter.
    const raw = net.connect(PIPE);
    await new Promise((res, rej) => { raw.once('connect', res); raw.once('error', rej); });
    const c = new DaemonClient(raw);
    await c.request('hello', { v: PROTOCOL_VERSION, role: 'test', name: 't2099 raw', key: fs.readFileSync(KEY_FILE, 'utf8').trim() });
    const id = 999;
    const got = new Promise((res) => c.pending.set(id, { resolve: res, reject: res }));
    const bytes = Buffer.from(JSON.stringify({ id, cmd: 'update', sid, title: BIG }) + '\n');
    const [a, b] = cutMid(bytes, 65536);
    raw.write(a);
    await sleep(300);
    raw.write(b);
    const rep = /** @type {any} */ (await got);
    const t = rep && rep.session ? rep.session.title : '';
    ok(t === BIG, `окно → демон: заголовок ${bytes.length} байт, разрез на байте ${a.length} посреди буквы — дошёл без «�» (знаков «�»: ${bads(t)}, длина ${t.length} из ${BIG.length})`);
    // The normal path: the same text through the real client there and back.
    const r2 = await d.request('update', { sid, title: BIG + 'ё' });
    ok(r2.session.title === BIG + 'ё', `туда и обратно настоящим DaemonClient: «�» ${bads(r2.session.title)}`);
    c.close();
    await d.request('kill', { sid });
  } finally {
    await d.request('shutdown').catch(() => {});
    d.close();
    for (let k = 0; k < 100; k++) { try { process.kill(pid, 0); } catch { break; } await sleep(100); }
    try { process.kill(pid, 0); require('child_process').spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)]); lines.push(`демон ${pid} погашен taskkill`); } catch {}
  }
}

async function fromDaemon() {
  const pipe = '\\\\.\\pipe\\t2099-utf8-fake';
  const server = net.createServer((sock) => {
    sock.once('data', async () => {
      const bytes = Buffer.from(JSON.stringify({ id: 1, ok: true, text: BIG }) + '\n');
      const [a, b] = cutMid(bytes, 65536);
      sock.write(a);
      await sleep(300);
      sock.write(b);
    });
  });
  await new Promise((r) => server.listen(pipe, r));
  const sock = net.connect(pipe);
  await new Promise((r) => sock.once('connect', r));
  const c = new DaemonClient(sock);
  const rep = await c.request('read', {});
  ok(rep.text === BIG, `демон → окно: ответ разрезан посреди буквы — DaemonClient получил без «�» (знаков «�»: ${bads(rep.text)})`);
  c.close();
  server.close();
}

async function grader() {
  const fake = path.join(__dirname, 'fake-grader.js');
  process.env.KERMACH_GRADER = fake;
  delete process.env.TERMINALUS_GRADER;
  // The grader is started only in a folder the person has answered for.
  require(path.join(ROOT, 'test', 'trusted.cjs')).trustFolders(DATA, ROOT);
  const g = require(path.join(SRC, 'plugins', 'roadmap', 'grader.js'));
  process.env.T2099_MODE = 'ok';
  const r = await g.grade(ROOT, 'задание пробы t2099');
  ok(r.verdict === 'выполнено' && r.remarks === BIG, `отзыв проверяющего (stdout разрезан посреди буквы): «�» ${bads(r.remarks)}, ${r.error ? `ошибка: ${String(r.error).slice(0, 120)}` : 'разобран'}`);
  process.env.T2099_MODE = 'fail';
  const r2 = await g.grade(ROOT, 'задание пробы t2099');
  const e = String(r2.error || '');
  ok(/ж{20}/.test(e) && bads(e) === 0, `ошибка проверяющего (stderr разрезан посреди буквы): «�» ${bads(e)}`);
}

(async () => {
  const step = async (name, fn) => { try { await fn(); } catch (e) { ok(false, `${name}: ${e && e.stack || e}`); } };
  await step('окно → демон', toDaemon);
  await step('демон → окно', fromDaemon);
  await step('проверяющий', grader);
  finish();
})();
