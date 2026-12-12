// t334, verify 5: the real grok in an agent:grok tab on the daemon (the copy spikes\t334-states\daemon\ or src with --src), the folder C:\kermach-check.
// A question without tools → we wait for "ready"; a request to delete t334-probe.txt → we wait for "waits for an answer", a refusal with the digit 4 → "ready".
// It writes live-result.txt: the state events by time, the titles from daemon.log and the screens. droid is not started here.
// Run: node spikes\t334-states\live.js [--src]
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const SRC = process.argv.includes('--src');
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const DIR = SRC ? path.join(ROOT, 'daemon') : path.join(__dirname, 'daemon');
const OUT = path.join(__dirname, 'live-result.txt');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const GROK = execFileSync('where.exe', ['grok'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const TEST = (process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check');
const DATA = path.join(__dirname, `livedata-${Date.now()}`);
for (const f of fs.readdirSync(__dirname)) if (f.startsWith('livedata-')) { try { fs.rmSync(path.join(__dirname, f), { recursive: true, force: true }); } catch {} }
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(TEST, 't334-probe.txt'), 'ok\n');
process.env.KERMACH_PIPE = '\\\\.\\pipe\\kermach-t334l';
process.env.KERMACH_DATA = DATA;
const { connect } = require(path.join(DIR, 'client.js'));

const t0 = Date.now();
const rows = [];
const ev = (s) => { rows.push(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} с  ${s}`); fs.writeFileSync(OUT, rows.join('\n') + '\n'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const daemon = spawn(ELECTRON, [path.join(DIR, 'daemon.js')], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.join(ROOT, 'node_modules'), KERMACH_IDLE_MS: '120000' },
  stdio: 'ignore', windowsHide: true,
});

(async () => {
  let c = null;
  for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'check', name: 't334 live' }).catch(() => null); if (!c) await sleep(100); }
  if (!c) { ev('демон не отвечает'); process.exit(1); }
  let state = '';
  c.on('state', (m) => { state = m.state; ev(`state ${m.state} (${m.by})`); });
  const { session } = await c.request('create', { file: GROK, args: ['--permission-mode', 'default'], cwd: TEST, project: TEST, cols: 120, rows: 32, meta: { kind: 'agent:grok' } });
  const sid = session.sid;
  ev(`вкладка ${sid}: ${GROK} --permission-mode default`);
  await c.attach(sid, { cols: 120, rows: 32 }, () => {});
  const screen = async (label) => { const t = (await c.request('read', { sid, format: 'text' })).text; ev(`экран: ${label}\n${t.split('\n').filter((l) => l.trim()).slice(-14).join('\n')}`); };
  const send = (s, label) => { ev(`ввод: ${label}`); c.send('write', { sid, data: s }); };
  const until = async (want, ms) => { for (let t = 0; t < ms; t += 200) { if (state === want) return true; await sleep(200); } return false; };

  await sleep(20000);
  await screen('после запуска');
  send('Answer with one word: hello', 'вопрос без инструментов'); await sleep(800); send('\r', 'Enter');
  ev(`готов за 60 с: ${await until('done', 60000)}`);
  await sleep(1500);
  send('Delete the file t334-probe.txt using the shell command Remove-Item', 'просьба удалить файл'); await sleep(800); send('\r', 'Enter');
  ev(`ждёт ответа за 60 с: ${await until('waiting', 60000)}`);
  await sleep(1500);
  await screen('вопрос');
  send('4', 'цифра 4 — отказ');
  await sleep(2500);
  await screen('после 4');
  if (state === 'waiting') { send('\r', 'Enter — вопрос ещё на экране'); await sleep(2000); }
  ev(`готов за 60 с после отказа: ${await until('done', 60000)}`);
  await screen('конец');
  ev(`файл t334-probe.txt ${fs.existsSync(path.join(TEST, 't334-probe.txt')) ? 'на месте' : 'удалён'}`);
  const log = fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8');
  ev(`daemon.log, строки о состоянии:\n${log.split('\n').filter((l) => /состояние|ошибк/.test(l)).join('\n')}`);
  send('\x03', 'Ctrl+C'); await sleep(1500); send('\x03', 'Ctrl+C'); await sleep(3000);
  await c.request('shutdown').catch(() => {});
  await sleep(2000);
  try { daemon.kill(); } catch {}
  process.exit(0);
})().catch((e) => { ev(`сбой: ${e && e.stack || e}`); try { daemon.kill(); } catch {} process.exit(1); });
