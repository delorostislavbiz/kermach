// t141: демон целиком — 10 терминалов «cmd → ping», shutdown; сколько ждали выхода демона, остались ли ping, что в журнале.
// Варианты демона: after — src\daemon (с правкой); before — копия до правки (spikes\before-t191\daemon.js);
// foreign — own-root отвечает «чужой» (подмена номера); unknown — «PowerShell не ответил».
// Свой канал \\.\pipe\t141-own и своя папка data-<вариант>\ — рабочий демон не задет.
// Запуск: node spikes/t141-own/probe-daemon.js <after|before|foreign|unknown> [прогонов, 3]
const path = require('path');
const fs = require('fs');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const VARIANT = process.argv[2] || 'after';
const RUNS = Number(process.argv[3]) || 3;
const DAEMON = VARIANT === 'after' ? path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js') : path.join(__dirname, VARIANT, 'daemon.js');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const CMD = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const DATA = path.join(__dirname, `data-${VARIANT}`);
process.env.KERMACH_PIPE = '\\\\.\\pipe\\t141-own';
process.env.KERMACH_DATA = DATA;
const { connect } = require(path.join(ROOT, 'daemon', 'client.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** ping этой пробы ещё живы: адрес 127.1.41.N есть только у них. */
const pings = () => {
  const out = execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='PING.EXE'\" | ? { $_.CommandLine -like '*127.1.41.*' } | % { $_.ProcessId }"], { encoding: 'utf8', windowsHide: true });
  return out.split(/\r?\n/).filter(Boolean).length;
};

(async () => {
  const lines = [`Проба t141, демон ${VARIANT}: ${DAEMON}, ${new Date().toISOString()}`];
  for (let run = 1; run <= RUNS; run++) {
    fs.rmSync(DATA, { recursive: true, force: true });
    fs.mkdirSync(DATA, { recursive: true });
    const d = spawn(ELECTRON, [DAEMON], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.join(ROOT, 'node_modules'), KERMACH_IDLE_MS: '120000' },
      stdio: 'ignore', windowsHide: true,
    });
    let c = null;
    for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'test', name: `t141 ${VARIANT} ${run}` }).catch(() => null); if (!c) await sleep(100); }
    if (!c) { lines.push(`прогон ${run}: демон не ответил`); break; }
    for (let i = 1; i <= 10; i++) {
      await c.request('create', { file: CMD, args: ['/d', '/c', `ping -n 600 127.1.41.${i} >nul`], cwd: __dirname, project: 't141', cols: 80, rows: 24 });
    }
    await sleep(1500);
    const before = pings();
    const t0 = Date.now();
    await c.request('shutdown').catch(() => {});
    c.close();
    for (let i = 0; i < 200 && alive(d.pid); i++) await sleep(25);
    const exitMs = Date.now() - t0;
    await sleep(500);
    const after = pings();
    const log = fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8');
    const foreign = (log.match(/занят чужим процессом/g) || []).length;
    const unknown = (log.match(/PowerShell не ответил/g) || []).length;
    lines.push(`прогон ${run}: ping до shutdown ${before}, после ${after}; демон вышел через ${exitMs} мс; строк «чужой» ${foreign}, «PowerShell не ответил» ${unknown}`);
    if (run === RUNS) lines.push('', 'журнал демона (последний прогон):', ...log.split(/\r?\n/).filter((l) => /терминал|остановк/.test(l)).slice(-14));
  }
  // Оставшиеся ping этой пробы — убрать.
  try { execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='PING.EXE'\" | ? { $_.CommandLine -like '*127.1.41.*' } | % { Stop-Process -Id $_.ProcessId -Force }"], { windowsHide: true }); } catch {}
  const text = lines.join('\n') + '\n';
  fs.writeFileSync(path.join(__dirname, `result-daemon-${VARIANT}.txt`), text);
  console.log(text);
  process.exit(0);
})().catch((e) => { console.log(`сбой пробы: ${e.stack || e}`); process.exit(1); });
