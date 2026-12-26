// Probe t1216 (d129, d194): a second launch while the first program is still exiting.
// A opens the Projects window and closes it - no windows, the program exits, the exit is held for 3 s (like a live slow read
// or a Codex limits poll). B starts 1 s after the close. We wait for: B exited (the lock is A's), A exited, after A's exit
// a new program opened with the Projects window; A opened no new windows after closing its own (the window did not flicker or vanish).
// Its own channel terminalus-t1216 and its own data folder. Run: node spikes\t1216-launch\quit.js [old] - old: a copy of the code from before the fix.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const HERE = __dirname;
const OLD = process.argv[2] === 'old';
const SRC = OLD ? path.join(HERE, 'old') : ROOT;
const RESULT = path.join(HERE, OLD ? 'quit-old.txt' : 'quit.txt');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const DATA = path.join(HERE, 'data-quit');
const PIPE = '\\\\.\\pipe\\kermach-t1216';
const PIDS = path.join(DATA, 'pids.txt');
const CLOSE = path.join(DATA, 'close-now');
const LOG = path.join(DATA, 'logs', 'main.log');

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms) => { const t0 = Date.now(); for (;;) { try { if (await fn()) return true; } catch {} if (Date.now() - t0 > ms) return false; await sleep(100); } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
// i: the place of the note in the file. Each program appends its notes synchronously (appendFileSync in launch.js), so the order of one
// program's notes in the file is the order of its events; two notes of one millisecond have the same t.
const notes = () => read(PIDS).split(/\r?\n/).filter(Boolean).map((l, i) => { const m = /^(\d+) (\d+) (.*)$/.exec(l); return m && { i, t: +m[1], pid: +m[2], msg: m[3] }; }).filter(Boolean);
const pids = () => [...new Set(notes().map((n) => n.pid))];
const T0 = Date.now();
// A pid from the file may already belong to a foreign process: Windows reuses the pid of an exited process within seconds (d590).
// It is ours only if the process started after the probe began and its command line points to the probe's launch.js (like t1340).
const ours = (pid) => {
  let out = '';
  try { out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}"; if ($p) { [DateTimeOffset]::new($p.CreationDate).ToUnixTimeMilliseconds(); $p.CommandLine }`], { encoding: 'utf8', windowsHide: true, timeout: 20000 }); } catch { return false; }
  const [t, ...cmd] = out.split(/\r?\n/);
  return +t >= T0 - 2000 && cmd.join(' ').toLowerCase().includes(path.join(HERE, 'launch.js').toLowerCase());
};

process.env.KERMACH_PIPE = PIPE;
process.env.KERMACH_DATA = DATA;
const client = require(path.join(ROOT, 'daemon', 'client.js'));

const env = {
  ...process.env,
  KERMACH_SOUND: '0', KERMACH_CODEX_LIMITS: '0', USERPROFILE: DATA,
  PATH: ['C:\\Windows\\System32', 'C:\\Windows'].join(';'),
  T1216_SRC: SRC, T1216_CLOSE: CLOSE, T1216_PIDS: PIDS, T1216_SLOW: '3000',
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.Path;
// The switch --pages of the run (ported.cjs) goes on to the app.
const PAGES = process.argv.filter((a) => a.startsWith('--pages='));
const launch = () => spawn(ELECTRON, ['--lang=ru', path.join(HERE, 'launch.js'), ...PAGES], { cwd: ROOT, env, stdio: 'ignore' });

async function cleanup() {
  try {
    const d = await client.connect({ role: 'test', name: 't1216 cleanup' });
    const p = d.daemonPid;
    await d.request('shutdown').catch(() => {});
    d.close();
    await waitFor(() => !alive(p), 11000);
  } catch {}
  for (const p of pids().filter(alive)) { if (!ours(p)) continue; try { execFileSync('taskkill', ['/PID', String(p), '/T', '/F'], { stdio: 'ignore' }); } catch {} }
  await waitFor(() => pids().every((p) => !alive(p) || !ours(p)), 5000);
}

async function run() {
  lines.push(`Проба t1216 «второй запуск во время выхода», код: ${OLD ? 'старый (копия до правки)' : 'src'}, ${new Date().toISOString()}`);
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify({ importedFromOrca: { at: '2026-10-15T00:00:00.000Z', count: 0, note: 'проба: проекты Орки не переносить (t865)' }, v: 2, last: '', groups: [], projects: [] }, null, 1));
  fs.writeFileSync(CLOSE, '');

  const a = launch();
  const aExit = new Promise((r) => a.on('exit', () => r(Date.now())));
  ok(await waitFor(() => notes().some((n) => n.pid === a.pid && n.msg === 'закрываю окно «Проекты»'), 30000), `A (${a.pid}): окно «Проекты» открыто и закрыто`);
  ok(await waitFor(() => notes().some((n) => n.pid === a.pid && /^выход держится/.test(n.msg)), 5000), 'A выходит: окон нет, выход держится 3 с');
  const closedAt = Date.now();
  await sleep(1000);
  const b = launch();
  const bEnd = await new Promise((r) => { b.on('exit', (code) => r({ code, at: Date.now() })); setTimeout(() => r(null), 20000); });
  ok(!!bEnd, `B (${b.pid}) вышел сам${bEnd ? ` через ${bEnd.at - closedAt - 1000} мс, код ${bEnd.code}` : ' — НЕ вышел за 20 с'}`);
  const aAt = await Promise.race([aExit, sleep(20000).then(() => 0)]);
  ok(aAt > 0, `A вышел${aAt ? ` через ${aAt - closedAt} мс после закрытия окна` : ' — НЕ вышел за 20 с'}`);

  const isNew = (pid) => pid !== a.pid && pid !== b.pid;
  const opened = () => notes().find((n) => isNew(n.pid) && /^окно: .*Проекты/.test(n.msg));
  await waitFor(opened, 15000);
  await sleep(1500);
  // A and B exited by the exit event: their pid may still answer kill(0) while Node holds the child handle.
  const live = pids().filter((p) => p !== a.pid && !(bEnd && p === b.pid)).filter(alive);
  ok(live.length === 1 && isNew(live[0]), `живых программ проверки: ${live.length} (${live.join(', ') || 'нет'}), ждали одну новую`);
  const o = opened();
  ok(!!o, `после выхода A открылась программа с окном «Проекты»${o ? `: через ${o.t - aAt} мс после выхода A` : ' — НЕТ'}`);
  const aLog = read(LOG).split(/\r?\n/).filter((l) => l.includes(`[${a.pid}]`));
  ok(aLog.some((l) => /второй запуск во время выхода: отложен/.test(l)), 'main.log A: «второй запуск во время выхода: отложен»');
  ok(aLog.some((l) => /запускаю программу заново после выхода/.test(l)), 'main.log A: «запускаю программу заново после выхода»');
  const closed = notes().find((n) => n.pid === a.pid && n.msg === 'закрываю окно «Проекты»');
  // After the close by the order of A's notes, not by their time: A's own window loads and is closed within one millisecond at times,
  // and `t >= closed.t` took that window for a new one (1 red of 26 runs, 13.12).
  const aWins = closed ? notes().filter((n) => n.pid === a.pid && n.i > closed.i && /^окно: /.test(n.msg)) : [];
  ok(!!closed && aWins.length === 0, `A после закрытия окна новых окон не открывал${aWins.length ? `: ${aWins.map((n) => n.msg.slice(6)).join(', ')} — окно открылось и пропало вместе с A` : ''}`);
  lines.push('  main.log:', ...read(LOG).split(/\r?\n/).filter((l) => /второй запуск|отложен|заново|quit|окно/.test(l)).map((l) => '    ' + l));
  lines.push('  pids.txt:', ...read(PIDS).split(/\r?\n/).filter(Boolean).map((l) => '    ' + l));
}

fs.writeFileSync(RESULT, 'идёт…\n');
run().catch((e) => ok(false, `проба упала: ${e && e.stack || e}`)).finally(async () => {
  await cleanup();
  lines.push('', bad ? `ИТОГ: НЕТ (${bad})` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  process.exit(bad ? 1 : 0);
});
