// t141: a probe of daemon\own-root.js on real processes - is the pid of the terminal root ours.
// A pid swap in a live daemon cannot be reproduced in a controlled way, so the swap here is "the remembered time does not match":
// the same live pid with pty.spawn marks from a minute ago - this is what a foreign process that took the pid of our exited root looks like.
// Run (needs node-pty under Electron): ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe spikes/t141-own/probe-own.js
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const pty = require(path.join(ROOT, 'node_modules', 'node-pty'));
// The launches of PowerShell by own-root are counted (#329): the wrapper goes in before own-root is loaded, a build of it may
// take execFile by name. Not when this file is only imported (for pickChildren).
let launches = 0;
if (require.main === module) {
  const cp = require('child_process');
  const real = cp.execFile;
  cp.execFile = (file, args, ...rest) => {
    if (/powershell\.exe$/i.test(file) && /Get-Process -Id /.test(String(args && args[args.length - 1]))) launches++;
    return real(file, args, ...rest);
  };
}
const ownRoot = require(path.join(ROOT, 'daemon', 'own-root.js'));

const CMD = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; };
const note = (msg) => lines.push(`     ${msg}`);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// Cleanup (t217): only our own processes and only by pid - the children of this process (the pty roots, OpenConsole) and the children of the probe's cmd (ping).
// Windows reuses parent pids: for a foreign process the dead parent could have had the same pid (t1229, like t43 tree.ps1).
// So a child counts only if it started no earlier than its parent and no earlier than the probe's start.
// procs are records { pid, ppid, name, born } (born in ms), since is the probe's start in ms.
const pickChildren = (procs, parents, name, since) => {
  const born = new Map(procs.map((x) => [x.pid, x.born]));
  return procs.filter((x) => x.name === name && parents.includes(x.ppid) && born.has(x.ppid)
    && x.born >= born.get(x.ppid) && x.born >= since).map((x) => x.pid);
};
const START = Date.now() - 2000; // a margin for the rounding of CreationDate
const childrenOf = (parents, name) => {
  if (!parents.length) return [];
  const out = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $([DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds()) $($_.Name)" }'], { encoding: 'utf8', windowsHide: true });
  const procs = out.split(/\r?\n/).map((s) => s.trim().split(' ')).filter((a) => a.length >= 4 && a[2])
    .map(([pid, ppid, b, ...n]) => ({ pid: +pid, ppid: +ppid, born: +b, name: n.join(' ') }));
  return pickChildren(procs, parents, name, START);
};
if (require.main !== module) { module.exports = { pickChildren }; return; }
const killPids = async (pids) => {
  for (const x of pids) { try { process.kill(x); } catch {} }
  for (let i = 0; i < 40 && pids.some(alive); i++) await sleep(100);
  return pids.filter(alive);
};
// Like the daemon (t909): on the node-pty beta the root pid appears after pty.spawn returns, so to is the time when the pid became visible.
const spawnPty = async () => {
  const from = Date.now();
  const p = pty.spawn(CMD, ['/d', '/k'], { cols: 80, rows: 24, cwd: ROOT, useConptyDll: true });
  const { at } = await ownRoot.whenPid(p);
  return { p, from, to: at };
};

(async () => {
  // 1. Our own fresh pty root.
  const a = await spawnPty();
  let t = Date.now();
  const r1 = await ownRoot.check(a.p.pid, a.from, a.to);
  note(`корень pty ${a.p.pid}: spawn ${a.from}..${a.to} (${a.to - a.from} мс), запуск процесса ${r1.started} (от начала spawn ${r1.started - a.from} мс); сверка ${Date.now() - t} мс`);
  ok(r1.verdict === 'own', `свой свежий корень pty — own (${r1.verdict})`);

  // 2. The swap: the same live pid, but the remembered time is from a minute ago.
  const r2 = await ownRoot.check(a.p.pid, a.from - 60000, a.to - 60000);
  ok(r2.verdict === 'foreign', `тот же номер, запомненное время на минуту раньше — foreign (${r2.verdict})`);

  // 3. The process started 5 s before pty.spawn (the pid was taken before we created the terminal).
  const old = spawn(CMD, ['/d', '/c', 'ping -n 30 127.0.0.1 >nul'], { windowsHide: true, stdio: 'ignore' });
  await sleep(5000);
  const now = Date.now();
  const r3 = await ownRoot.check(old.pid, now, now);
  ok(r3.verdict === 'foreign', `процесс запущен за 5 с до отметки — foreign (${r3.verdict})`);
  const pings = childrenOf([old.pid], 'PING.EXE');
  old.kill();
  const pingLeft = await killPids(pings);

  // 4. An exited pid.
  const gone = spawn(CMD, ['/d', '/c', 'exit 0'], { windowsHide: true, stdio: 'ignore' });
  const goneFrom = Date.now();
  await new Promise((r) => gone.on('exit', r));
  await sleep(300);
  const r4 = await ownRoot.check(gone.pid, goneFrom, goneFrom);
  ok(r4.verdict === 'absent', `вышедший номер — absent (${r4.verdict})`);

  // 5. PowerShell did not make it - unknown (terminate then kills as before).
  const r5 = await ownRoot.check(a.p.pid, a.from, a.to, { timeoutMs: 1 });
  ok(r5.verdict === 'unknown', `таймаут 1 мс — unknown (${r5.verdict})`);

  // 6. The time cannot be read (a system process) - foreign. Pid 4 is System.
  const r6 = await ownRoot.check(4, a.from, a.to);
  ok(r6.verdict === 'foreign' || r6.verdict === 'absent', `системный процесс 4 — не own (${r6.verdict}, время ${r6.started === undefined ? 'не читается' : r6.started})`);

  // 7. Ten roots at once - one PowerShell launch. The launches are counted; the times are only written down (#329).
  const ten = [];
  ten.push(...await Promise.all(Array.from({ length: 10 }, spawnPty)));
  t = Date.now();
  const before = launches;
  const rs = await Promise.all(ten.map((x) => ownRoot.check(x.p.pid, x.from, x.to)));
  const tenMs = Date.now() - t;
  const tenLaunches = launches - before;
  t = Date.now();
  await ownRoot.check(ten[0].p.pid, ten[0].from, ten[0].to);
  const oneMs = Date.now() - t;
  note(`10 корней сразу: ${tenMs} мс; один: ${oneMs} мс`);
  ok(rs.every((x) => x.verdict === 'own'), `10 свежих корней — все own (${rs.map((x) => x.verdict).join(',')})`);
  ok(tenLaunches === 1, `десять сверок сразу — один запуск PowerShell (запусков: ${tenLaunches})`);

  const roots = [a, ...ten].map((x) => x.p.pid);
  for (const x of [a, ...ten]) { try { x.p.kill(); } catch {} }
  for (let i = 0; i < 40 && roots.some(alive); i++) await sleep(100);
  // OpenConsole processes are children of this process; they exit by themselves after the pty closes (killed from outside they crash node-pty, code 0xC0000005), so we wait.
  const hosts = childrenOf([process.pid], 'OpenConsole.exe');
  for (let i = 0; i < 50 && hosts.some(alive); i++) await sleep(100);
  const hostsLeft = hosts.filter(alive);
  note(`уборка: ping ${pings.join(',') || 'нет'}, корни pty ${roots.length}, OpenConsole ${hosts.length}; не вышли: ${[...pingLeft, ...roots.filter(alive), ...hostsLeft].join(',') || 'нет'}`);
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  const text = `Проба t141 own-root, ${new Date().toISOString()}\n${lines.join('\n')}\n`;
  fs.writeFileSync(path.join(__dirname, 'result-own.txt'), text);
  console.log(text);
  process.exit(0);
})().catch((e) => { console.log(`сбой пробы: ${e.stack || e}`); process.exit(1); });
