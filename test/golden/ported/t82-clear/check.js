// Check t82: the new Claude conversation id after /clear comes from the status line, even before a question. The real Claude is not started.
// Its own daemon on its own channel and in its own data folder; a fake Claude (fake-sl.js) calls the status line wrapper as Claude does.
// 1. In the tab environment the receiver port is the same as in the hook url.
// 2. A line with the previous id: no updated, no hook, no state, no line in the log. A line with a new id: meta and sessions.json
//    get it, updated, the state "ready" (by clear), no hook event, and the tab's previous hook is not overwritten.
// 3. A repeat of the same id is silent; a late line of the previous conversation is dropped; a foreign tab key is dropped;
//    a hook with the new id works as before.
// 4. The wrapper on its own http server: the body and headers; outside a tab (no variables) it sends nothing; if the daemon is silent or absent,
//    the user's line comes out unchanged and fast.
// The wrapper is the shipped one, daemon\claude-statusline.js, built from daemon\src\claude-statusline.ts. Until #292 the
// check ran a copy of its own when the built file did not name KERMACH_HOOK_PORT. No built file: the check fails.
// The wrapper used is the first line of result.txt.
// Run: node spikes\t82-clear\check.js [--before] - with --before on the daemon from before the fix (spikes\before-t82\daemon.js), writes result-before.txt.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const BEFORE = process.argv.includes('--before');
const ROOT = path.join(__dirname, '..', '..', '..', '..');
// [kermach-next] --daemon <file>: the same check on another daemon file (plan 6.2).
const OTHER = process.argv.includes('--daemon') ? path.resolve(process.argv[process.argv.indexOf('--daemon') + 1]) : '';
const DAEMON = OTHER || (BEFORE ? path.join(__dirname, '..', 'before-t82', 'daemon.js') : path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'));
const SRC_WRAPPER = path.join(ROOT, 'daemon', 'claude-statusline.js');
if (!fs.existsSync(SRC_WRAPPER)) {
  console.error(`t82: no built wrapper ${SRC_WRAPPER}: build it first (vp build)`);
  process.exit(1);
}
const WRAPPER = SRC_WRAPPER;
const RESULT = path.join(__dirname, BEFORE ? 'result-before.txt' : 'result.txt');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const FAKE = path.join(__dirname, 'fake-sl.js');

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const note = (msg) => lines.push(`     ${msg}`);
const finish = (extra) => {
  if (extra) lines.push(extra);
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `Проверка t82${BEFORE ? ' на демоне ДО правки' : ''}, ${new Date().toISOString()}\nобёртка: ${path.relative(ROOT, WRAPPER)}\n${lines.join('\n')}\n`);
};

// A new data folder for every run: the old one may be held by the daemon of the previous run. Remove the old ones if they were released.
const DATAS = path.join(__dirname, 'data');
const DATA = path.join(DATAS, (BEFORE ? 'b' : 'n') + Date.now().toString(36));
try { for (const d of fs.readdirSync(DATAS)) { try { fs.rmSync(path.join(DATAS, d), { recursive: true, force: true }); } catch {} } } catch {}
fs.mkdirSync(DATA, { recursive: true });
const SESSIONS = path.join(DATA, 'sessions.json');
const LOG = path.join(DATA, 'logs', 'daemon.log');
// Its own home with ~/.claude/settings.json: the user's line is an echo script, not the owner's script.
const HOME = path.join(DATA, 'home');
fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
const USER_SL = path.join(HOME, 'user-sl.js');
fs.writeFileSync(USER_SL, "process.stdin.resume(); process.stdin.on('end', () => process.stdout.write('USER-LINE ✓')); process.stdin.on('data', () => {});\n");
fs.writeFileSync(path.join(HOME, '.claude', 'settings.json'), JSON.stringify({ statusLine: { type: 'command', command: `node "${USER_SL.replace(/\\/g, '/')}"` } }));
const homeEnv = { USERPROFILE: HOME, HOME };

process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t82${BEFORE ? 'b' : ''}`;
process.env.KERMACH_DATA = DATA;
const { connect } = require(path.join(ROOT, 'daemon', 'client.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000) => {
  for (let t = 0; t < ms; t += 20) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(20); }
  return false;
};
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const readLog = () => { try { return fs.readFileSync(LOG, 'utf8'); } catch { return ''; } };
const UUID = () => crypto.randomUUID();

let daemon = null;
async function main() {
  daemon = spawn(ELECTRON, [DAEMON], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.join(ROOT, 'node_modules'), KERMACH_IDLE_MS: '120000' },
    stdio: 'ignore', windowsHide: true,
  });
  let c = null;
  for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'check', name: 't82' }).catch(() => null); if (!c) await sleep(100); }
  if (!c) throw new Error('демон не отвечает');
  // Its own settings file: the daemon's hooks, and a status line that is the wrapper under test with the same shape of arguments.
  const set = JSON.parse(fs.readFileSync(c.hooksSettings, 'utf8'));
  set.statusLine.command = set.statusLine.command.replace(/"[^"]*claude-statusline\.js"/, `"${WRAPPER.replace(/\\/g, '/')}"`);
  const SETTINGS = path.join(DATA, 't82-settings.json');
  fs.writeFileSync(SETTINGS, JSON.stringify(set, null, 2));
  const ev = [];
  for (const k of ['updated', 'hook', 'state']) c.on(k, (m) => ev.push({ k, m }));

  const id0 = UUID();
  const { session } = await c.request('create', { file: NODE, args: [FAKE, '--settings', SETTINGS], cwd: __dirname, project: 't82', cols: 140, rows: 40,
    env: homeEnv, meta: { kind: 'claude', claudeSessionId: id0 } });
  const sid = session.sid;
  let out = '';
  await c.attach(sid, { cols: 140, rows: 40 }, (d) => { out += d; });
  const flat = () => out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\s+/g, ' ');
  ok(await waitFor(() => flat().includes('fake-sl готов'), 10000), 'поддельный Claude запущен');
  const say = (s) => c.send('write', { sid, data: `${s}\r` });
  const info = async () => (await c.request('list')).sessions.find((x) => x.sid === sid);
  const count = (re) => (flat().match(re) || []).length;
  const ofTab = (k) => ev.filter((e) => e.k === k && (e.m.sid === sid || (e.m.session && e.m.session.sid === sid)));
  const changes = () => (readLog().match(new RegExp(`вкладка ${sid}: разговор Claude`, 'g')) || []).length;

  // 1. the port
  const m = /порт в окружении (\S+), в url хука (\S+)/.exec(flat());
  ok(m && /^\d+$/.test(m[1]) && m[1] === m[2], `порт приёмника в окружении вкладки = порт в url хуков: ${m ? `${m[1]} и ${m[2]}` : 'нет строки'}`);

  // 2. a status line with the previous id
  say(`sl ${id0}`);
  ok(await waitFor(() => count(/SL\[/g) >= 1, 8000), 'строка состояния с прежним номером вернула вывод');
  await sleep(500);
  ok(/SL\[USER-LINE ✓\]/.test(flat()), 'вывод строки пользователя прошёл через обёртку без изменений');
  ok(ofTab('updated').length + ofTab('hook').length + ofTab('state').length === 0 && changes() === 0, `прежний номер: событий updated/hook/state ${ofTab('updated').length}/${ofTab('hook').length}/${ofTab('state').length}, строк в логе ${changes()}`);

  // The answer ended with an error - the StopFailure hook. Not the "needs an answer" state: from there any Enter sets "ready" (onInput), and /clear is also an Enter.
  say(`hook StopFailure ${id0}`);
  ok(await waitFor(async () => (await info()).state === 'error', 5000), 'хук StopFailure: состояние «ошибка»');
  const hookBefore = JSON.stringify((await info()).hook);
  const n0 = ev.length;

  // /clear: a status line with the new id.
  const id1 = UUID();
  const t1 = Date.now();
  say(`sl ${id1}`);
  const got = await waitFor(async () => (await info()).meta.claudeSessionId === id1, 8000);
  ok(got, `строка состояния с новым номером: meta.claudeSessionId ${(await info()).meta.claudeSessionId === id1 ? 'новый' : 'прежний'}${got ? `, через ${Date.now() - t1} мс` : ''}`);
  await waitFor(() => count(/SL\[/g) >= 2, 5000);
  await sleep(1300);
  const after = ev.slice(n0);
  const st = after.filter((e) => e.k === 'state');
  ok(after.some((e) => e.k === 'updated' && e.m.session.meta.claudeSessionId === id1), 'окнам ушло updated с новым номером');
  ok(st.length === 1 && st[0].m.state === 'done' && st[0].m.by === 'clear' && (await info()).state === 'done', `состояние после /clear: ${st.map((e) => `${e.m.state} (${e.m.by})`).join(', ') || 'событий нет'}, у вкладки ${(await info()).state}`);
  ok(after.every((e) => e.k !== 'hook') && JSON.stringify((await info()).hook) === hookBefore, 'события hook нет, последний хук вкладки прежний (StopFailure)');
  const sj = readJson(SESSIONS);
  ok(sj && sj.sessions.find((x) => x.sid === sid).meta.claudeSessionId === id1, 'sessions.json: у вкладки новый номер');
  ok(changes() === 1 && /разговор Claude \S+ → \S+ \(строка состояния\)/.test(readLog()), 'в daemon.log одна строка смены номера, причина — строка состояния');

  // 3. a repeat, a late line, a foreign key, a hook
  const n1 = ev.length;
  say(`sl ${id1}`);
  await waitFor(() => count(/SL\[/g) >= 3, 5000);
  await sleep(500);
  ok(ev.length === n1 && changes() === 1, `повтор того же номера: событий ${ev.length - n1}, строк смены в логе ${changes()}`);
  say(`stale ${id0}`);
  await waitFor(() => count(/POST StatusLine/g) >= 1, 5000);
  await sleep(300);
  ok((await info()).meta.claudeSessionId === id1 && ev.length === n1, `опоздавшая строка прежнего разговора (запущена до смены): номер остался новым, событий ${ev.length - n1}`);
  const ghost = UUID();
  const id3 = UUID();
  say(`sltab ${ghost} ${id3}`);
  ok(await waitFor(() => readLog().includes(`StatusLine от вкладки ${ghost}, которой нет`), 5000) && (await info()).meta.claudeSessionId === id1,
    'строка состояния с ключом вкладки, которой нет: отброшено, номер вкладки прежний');
  const id2 = UUID();
  say(`hook Stop ${id2}`);
  ok(await waitFor(async () => (await info()).meta.claudeSessionId === id2, 5000) && ofTab('hook').some((e) => e.m.hook.sessionId === id2),
    'хук Stop с новым номером: номер сменился, событие hook есть (как раньше)');

  // 4. the wrapper on its own, on its own http server
  const reqs = [];
  let mode = 'ok';
  const srv = http.createServer((q, r) => {
    let b = '';
    q.on('data', (d) => { b += d; });
    q.on('end', () => { reqs.push({ url: q.url, h: q.headers, b }); if (mode === 'ok') { r.writeHead(200); r.end(); } });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = String(srv.address().port);
  const run = (env) => new Promise((resolve) => {
    const t = Date.now();
    const child = spawn(NODE, [WRAPPER, path.join(DATA, 'w-limits.json')], { env: { ...process.env, ...homeEnv, ...env }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let o = '';
    let line = 0;
    child.stdout.on('data', (d) => { if (!line) line = Date.now() - t; o += d; });
    // ms: from the spawn to the exit; tail: from the user's line to the exit, the part the wrapper's post can add.
    child.on('close', (code) => resolve({ code, out: o, ms: Date.now() - t, tail: Date.now() - t - (line || 0) }));
    child.stdin.end(JSON.stringify({ session_id: id1 }));
  });
  for (const k of ['KERMACH_HOOK_TOKEN', 'KERMACH_TAB_KEY', 'KERMACH_HOOK_PORT', 'KERMACH_STATUSLINE']) delete process.env[k];
  const tab = UUID();
  const full = { KERMACH_HOOK_TOKEN: 'k'.repeat(64), KERMACH_TAB_KEY: tab, KERMACH_HOOK_PORT: port };
  let r = await run(full);
  await sleep(200);
  const q = reqs[0];
  let body = {};
  try { body = JSON.parse(q.b); } catch {}
  ok(reqs.length === 1 && q.url === '/hook/claude' && q.h['x-kermach-token'] === full.KERMACH_HOOK_TOKEN && q.h['x-kermach-tab'] === tab
    && body.hook_event_name === 'StatusLine' && body.session_id === id1 && Number(body.startedAt) > 0, `обёртка: запросов ${reqs.length}, путь ${q && q.url}, заголовки и тело верные`);
  ok(r.code === 0 && r.out === 'USER-LINE ✓', `обёртка: строка пользователя без изменений «${r.out}», код ${r.code}, ${r.ms} мс`);
  reqs.length = 0;
  r = await run({ KERMACH_HOOK_TOKEN: full.KERMACH_HOOK_TOKEN, KERMACH_HOOK_PORT: port });
  await sleep(300);
  ok(reqs.length === 0 && r.out === 'USER-LINE ✓', `вне вкладки (нет ключа вкладки): запросов ${reqs.length}, строка «${r.out}»`);
  // "Fast" with a silent or absent daemon (#288). The wrapper waits for its post at most 300 ms after the user's line
  // (runUser's finish); the rest of a run is the start of two node processes and a shell, which on a CI runner took up
  // to 2.6 s (main 50325886059) while the post added nothing. So the limits are the wrapper's own: the exit comes at
  // most 800 ms after the line (300 ms of the wait, the rest the exit of the process), and the whole run is at most
  // 1000 ms longer than the same wrapper and line outside a tab, measured just above, which sends no post.
  const outside = r;
  const fast = (x) => x.tail < 800 && x.ms < outside.ms + 1000;
  const took = (x) => `выход за ${x.ms} мс, после строки ${x.tail} мс (вне вкладки ${outside.ms} мс)`;
  mode = 'hang';
  r = await run(full);
  ok(r.out === 'USER-LINE ✓' && fast(r), `демон молчит: строка «${r.out}», ${took(r)}`);
  const closed = new Promise((res) => srv.close(() => res()));
  srv.closeAllConnections();
  await closed;
  r = await run(full);
  ok(r.out === 'USER-LINE ✓' && fast(r), `демона нет (порт закрыт): строка «${r.out}», ${took(r)}`);

  await c.request('shutdown').catch(() => {});
  await waitFor(() => daemon.exitCode !== null, 8000);
  ok(!/необработанная ошибка/.test(readLog()), 'в daemon.log нет необработанных ошибок');
}

main().then(() => finish(), (e) => { bad++; finish(`НЕТ  сбой: ${e && e.stack || e}`); }).finally(() => {
  if (daemon && daemon.exitCode === null) try { daemon.kill(); } catch {}
  setTimeout(() => process.exit(bad ? 1 : 0), 300);
});
