// t141: проба src\daemon\own-root.js на настоящих процессах — свой ли номер у корня терминала.
// Подмену номера в живом демоне управляемо не воспроизвести, поэтому подмена здесь — «запомненное время не совпадает»:
// тот же живой номер с отметками pty.spawn минуту назад — так выглядит чужой процесс, занявший номер нашего вышедшего корня.
// Запуск (нужен node-pty под Electron): ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe spikes/t141-own/probe-own.js
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const pty = require(path.join(ROOT, 'src', 'node_modules', 'node-pty'));
const ownRoot = require(path.join(ROOT, 'src', 'daemon', 'own-root.js'));

const CMD = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; };
const note = (msg) => lines.push(`     ${msg}`);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// Уборка (t217): только свои процессы и только по номеру — дети этого процесса (корни pty, OpenConsole) и дети cmd пробы (ping).
// Номер родителя Windows отдаёт повторно: у чужого процесса умерший родитель мог иметь тот же номер (t1229, как t43 tree.ps1).
// Поэтому ребёнок — только если запущен не раньше своего родителя и не раньше начала пробы.
// procs — записи { pid, ppid, name, born } (born — мс), since — начало пробы, мс.
const pickChildren = (procs, parents, name, since) => {
  const born = new Map(procs.map((x) => [x.pid, x.born]));
  return procs.filter((x) => x.name === name && parents.includes(x.ppid) && born.has(x.ppid)
    && x.born >= born.get(x.ppid) && x.born >= since).map((x) => x.pid);
};
const START = Date.now() - 2000; // запас на округление CreationDate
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
// Как демон (t909): на бете node-pty номер корня появляется позже возврата pty.spawn, поэтому to — время, когда номер стал виден.
const spawnPty = async () => {
  const from = Date.now();
  const p = pty.spawn(CMD, ['/d', '/k'], { cols: 80, rows: 24, cwd: ROOT, useConptyDll: true });
  const { at } = await ownRoot.whenPid(p);
  return { p, from, to: at };
};

(async () => {
  // 1. Свой свежий корень pty.
  const a = await spawnPty();
  let t = Date.now();
  const r1 = await ownRoot.check(a.p.pid, a.from, a.to);
  note(`корень pty ${a.p.pid}: spawn ${a.from}..${a.to} (${a.to - a.from} мс), запуск процесса ${r1.started} (от начала spawn ${r1.started - a.from} мс); сверка ${Date.now() - t} мс`);
  ok(r1.verdict === 'own', `свой свежий корень pty — own (${r1.verdict})`);

  // 2. Подмена: тот же живой номер, а запомнили минуту назад.
  const r2 = await ownRoot.check(a.p.pid, a.from - 60000, a.to - 60000);
  ok(r2.verdict === 'foreign', `тот же номер, запомненное время на минуту раньше — foreign (${r2.verdict})`);

  // 3. Процесс запущен за 5 с до pty.spawn (номер достался раньше, чем мы создали терминал).
  const old = spawn(CMD, ['/d', '/c', 'ping -n 30 127.0.0.1 >nul'], { windowsHide: true, stdio: 'ignore' });
  await sleep(5000);
  const now = Date.now();
  const r3 = await ownRoot.check(old.pid, now, now);
  ok(r3.verdict === 'foreign', `процесс запущен за 5 с до отметки — foreign (${r3.verdict})`);
  const pings = childrenOf([old.pid], 'PING.EXE');
  old.kill();
  const pingLeft = await killPids(pings);

  // 4. Вышедший номер.
  const gone = spawn(CMD, ['/d', '/c', 'exit 0'], { windowsHide: true, stdio: 'ignore' });
  const goneFrom = Date.now();
  await new Promise((r) => gone.on('exit', r));
  await sleep(300);
  const r4 = await ownRoot.check(gone.pid, goneFrom, goneFrom);
  ok(r4.verdict === 'absent', `вышедший номер — absent (${r4.verdict})`);

  // 5. PowerShell не успел — unknown (terminate тогда гасит как раньше).
  const r5 = await ownRoot.check(a.p.pid, a.from, a.to, { timeoutMs: 1 });
  ok(r5.verdict === 'unknown', `таймаут 1 мс — unknown (${r5.verdict})`);

  // 6. Время не читается (системный процесс) — foreign. Номер 4 — System.
  const r6 = await ownRoot.check(4, a.from, a.to);
  ok(r6.verdict === 'foreign' || r6.verdict === 'absent', `системный процесс 4 — не own (${r6.verdict}, время ${r6.started === undefined ? 'не читается' : r6.started})`);

  // 7. Десять корней сразу — один запуск PowerShell: время как у одного.
  const ten = [];
  ten.push(...await Promise.all(Array.from({ length: 10 }, spawnPty)));
  t = Date.now();
  const rs = await Promise.all(ten.map((x) => ownRoot.check(x.p.pid, x.from, x.to)));
  const tenMs = Date.now() - t;
  t = Date.now();
  await ownRoot.check(ten[0].p.pid, ten[0].from, ten[0].to);
  const oneMs = Date.now() - t;
  note(`10 корней сразу: ${tenMs} мс; один: ${oneMs} мс`);
  ok(rs.every((x) => x.verdict === 'own'), `10 свежих корней — все own (${rs.map((x) => x.verdict).join(',')})`);
  ok(tenMs < oneMs * 2 + 300, 'десять сверок сразу — один запуск, не в 10 раз дольше одной');

  const roots = [a, ...ten].map((x) => x.p.pid);
  for (const x of [a, ...ten]) { try { x.p.kill(); } catch {} }
  for (let i = 0; i < 40 && roots.some(alive); i++) await sleep(100);
  // OpenConsole — дети этого процесса; сами выходят после закрытия pty (убитые снаружи роняют node-pty, код 0xC0000005) — ждём.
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
