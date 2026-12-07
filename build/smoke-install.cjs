// Install smoke test for the Kermach-Next installer (plan 5.4). CI ONLY: it installs, updates and uninstalls for real,
// writes shortcuts and an uninstall record of the current user, and kills processes started from the install folder.
// Refuses to run without CI=true. Usage: node build/smoke-install.cjs [--setup out/Kermach-Next-Setup.exe]
//
// Steps: silent install into a temp folder -> files, exe version info, shortcut AUMID, uninstall record ->
// installed exe in Node mode on an isolated data dir and pipe: daemon, shell tab, shutdown ->
// the daemon process is dist/daemon-next.cjs by default (plan 03 S1); with KERMACH_DAEMON_IMPL=legacy it is daemon.js ->
// update over a running daemon: /S must refuse with code 4, /S /CLOSEAPP must update ->
// silent uninstall -> nothing left: files, shortcuts, record, processes. The data dir must survive.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

if (process.env.CI !== 'true') {
  console.error('smoke-install: CI only (it really installs the program). Set CI=true on a throwaway machine.');
  process.exit(2);
}
const ROOT = path.resolve(__dirname, '..');
const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const SETUP = path.resolve(arg('--setup', path.join(ROOT, 'out', 'Kermach-Next-Setup.exe')));
const ID = JSON.parse(fs.readFileSync(path.join(ROOT, 'out', 'identity.json'), 'utf8'));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-inst-'));
const INST = path.join(base, 'inst');
const DATA = path.join(base, 'data');
// The shared guard of every entry point (docs/answers-03-r30.md §2): the pipe is made there, the folder is checked.
const guard = require('../test/guard.cjs');
const PIPE = guard.mintPipe('inst');
guard.assertIsolated({ pipe: PIPE, data: DATA }, 'smoke-install');
const EXE = path.join(INST, 'Kermach.exe');
const APP = path.join(INST, 'resources', 'app');
const UNKEY = `HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${ID.product}`;
const STABLE_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kermach';
const APPDATA = process.env.APPDATA || '';

const env = {
  ...process.env,
  KERMACH_DATA: DATA,
  KERMACH_PIPE: PIPE,
  KERMACH_CODEX_LIMITS: '0',
  KERMACH_AGENT_LIMITS: '0',
};
for (const k of ['ELECTRON_RUN_AS_NODE', 'KERMACH_CHANNEL']) delete env[k];

let failed = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
};
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const ps = (script) => {
  try {
    return execFileSync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`],
      {
        encoding: 'utf8',
        windowsHide: true,
      },
    ).trim();
  } catch (e) {
    return `ERROR ${e.message}`;
  }
};
const q = (s) => s.replace(/'/g, "''");
/** Processes whose exe lies inside the install folder: "pid<TAB>command line". */
const mine = () =>
  ps(
    `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith('${q(INST.toLowerCase())}') } | ForEach-Object { "$($_.ProcessId)\`t$($_.CommandLine)" }`,
  )
    .split(/\r?\n/)
    .filter(Boolean);
const isLegacyDaemon = (line) => /[\\/]daemon[\\/]daemon\.js/i.test(line);
const isNextDaemon = (line) => /[\\/]dist[\\/]daemon-next\.cjs/i.test(line);
const shown = () => mine().join(' ; ').slice(0, 400);
const killMine = () => {
  for (const line of mine())
    spawnSync('taskkill', ['/T', '/F', '/PID', line.split('\t')[0]], { stdio: 'ignore', windowsHide: true });
};
/** Run the installer. /D= must be the last argument and must not be quoted (NSIS). */
const setup = (flags) =>
  spawnSync(SETUP, [...flags, `/D=${INST}`], { env, stdio: 'ignore', windowsVerbatimArguments: true, timeout: 600000 })
    .status;
/** Run a script by the installed exe in Node mode. */
const asNode = (file, args = [], more = {}) =>
  spawnSync(EXE, [file, ...args], {
    env: { ...env, ...more, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 120000,
    windowsHide: true,
  });
const lnkAumid = (dir, name) =>
  ps(
    `(New-Object -ComObject Shell.Application).NameSpace('${q(dir)}').ParseName('${q(name)}').ExtendedProperty('System.AppUserModel.ID')`,
  );
const startMenu = path.join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
const desktop = ps("[Environment]::GetFolderPath('Desktop')");
const LNK = `${ID.display}.lnk`;

// The client script: daemon/client.js of the installed app, executed by the installed exe.
const CLIENT = path.join(base, 'client-check.cjs');
fs.writeFileSync(
  CLIENT,
  `'use strict';
const path = require('path');
const [app, mode] = process.argv.slice(2);
const client = require(path.join(app, 'daemon', 'client.js'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const c = await client.ensureDaemon({});
  const out = { via: c.spawnedVia || 'already running', protocol: require(path.join(app, 'daemon', 'protocol.js')).CHANNEL };
  const made = await c.request('create', { kind: 'shell', file: process.env.ComSpec || 'cmd.exe', args: [], cwd: process.env.TEMP, cols: 100, rows: 30, title: 'smoke' });
  out.sid = made.session.sid;
  await c.request('write', { sid: out.sid, data: 'echo install-marker\\r' });
  let text = '';
  for (let i = 0; i < 20 && (text.match(/install-marker/g) || []).length < 2; i++) { await sleep(500); text = String((await c.request('read', { sid: out.sid })).text || ''); }
  out.answers = (text.match(/install-marker/g) || []).length >= 2;
  out.terminals = (await c.request('list', {})).sessions.length;
  if (mode === 'shutdown') { await c.request('shutdown', {}).catch(() => {}); await sleep(3000); }
  console.log(JSON.stringify(out));
  process.exit(0);
})().catch((e) => { console.log(JSON.stringify({ error: String(e && e.stack || e) })); process.exit(1); });
`,
);
const runClient = (mode, more = {}) => {
  const r = asNode(CLIENT, [APP, mode], more);
  try {
    return JSON.parse(String(r.stdout).trim().split(/\r?\n/).pop());
  } catch {
    return { error: `exit ${r.status}: ${String(r.stdout).slice(-300)} ${String(r.stderr).slice(-300)}` };
  }
};

try {
  console.log(`installer: ${SETUP}\ninstall dir: ${INST}\nidentity: ${JSON.stringify(ID)}`);
  const stableKeyBefore = ps(`Test-Path '${STABLE_KEY}'`);
  const stableDataBefore = fs.existsSync(path.join(APPDATA, 'Kermach'));

  // 1. Silent install.
  check('silent install exits with 0', setup(['/S']) === 0);
  for (const f of [
    'Kermach.exe',
    'Uninstall Kermach.exe',
    'resources/app/package.json',
    'resources/app/daemon/daemon.js',
    'resources/app/dist/daemon-next.cjs',
    // The bundled daemon reads these two wrappers from daemon/ beside dist/.
    'resources/app/daemon/claude-statusline.js',
    'resources/app/daemon/codex-hook.js',
    'resources/app/main/main.js',
    'resources/app/node_modules/node-pty/prebuilds/win32-x64/conpty.node',
    'resources/app/node_modules/@xterm/headless/package.json',
  ])
    check(`installed: ${f}`, fs.existsSync(path.join(INST, f)));
  check('default Electron app is not shipped', !fs.existsSync(path.join(INST, 'resources', 'default_app.asar')));
  const pkg = fs.existsSync(path.join(APP, 'package.json'))
    ? JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'))
    : {};
  check('package.json: channel next', pkg.channel === 'next');

  // 2. Identity: three sources of the notification ID must agree (docs/channel-next.md).
  check('package.json productName', pkg.productName === ID.product, String(pkg.productName));
  const product = ps(`(Get-Item '${q(EXE)}').VersionInfo.ProductName`);
  check('exe ProductName', product === ID.product, product);
  const aumid = lnkAumid(startMenu, LNK);
  check('Start Menu shortcut AUMID', aumid === ID.aumid && aumid === `electron.app.${product}`, aumid);
  check('desktop shortcut', fs.existsSync(path.join(desktop, LNK)), path.join(desktop, LNK));
  const rec = ps(
    `$k = Get-ItemProperty '${UNKEY}'; "$($k.DisplayName)|$($k.Publisher)|$($k.InstallLocation)|$($k.DisplayVersion)"`,
  );
  check('uninstall record', rec === `${ID.display}|Kermach|${INST}|${ID.version}`, rec);

  // 3. The installed program in Node mode: daemon, shell tab, shutdown.
  const a = runClient('shutdown');
  check('daemon started by the installed exe', !a.error && /rundll32|напрямую/.test(String(a.via)), a.error || a.via);
  check('installed code runs in channel next', a.protocol === 'next', String(a.protocol));
  check('shell tab answers', a.answers === true);
  sleep(2000);
  check('daemon gone after shutdown', mine().length === 0, mine().join(' ; ').slice(0, 300));

  // 3b. Plan 03 S1: in channel next the installed app starts the Effect daemon by default.
  const NEXT = {};
  const n = runClient('stay', NEXT);
  check('next: daemon started with a tab that answers', !n.error && n.answers === true, n.error || '');
  check('next: the daemon process is dist/daemon-next.cjs', mine().filter(isNextDaemon).length === 1, shown());
  check('next: no legacy daemon beside it', !mine().some(isLegacyDaemon), shown());
  const n2 = runClient('shutdown', NEXT);
  check('next: a second client finds it running', !n2.error && n2.via === 'already running', n2.error || n2.via);
  sleep(2000);
  check('next: daemon gone after shutdown', mine().length === 0, shown());

  // 3c. The way back: KERMACH_DAEMON_IMPL=legacy starts the legacy daemon.
  const LEGACY = { KERMACH_DAEMON_IMPL: 'legacy' };
  const l = runClient('stay', LEGACY);
  check('legacy: daemon started with a tab that answers', !l.error && l.answers === true, l.error || '');
  check('legacy: the daemon process is daemon/daemon.js', mine().filter(isLegacyDaemon).length === 1, shown());
  check('legacy: no Effect daemon beside it', !mine().some(isNextDaemon), shown());
  const l2 = runClient('shutdown', LEGACY);
  check('legacy: a second client finds it running', !l2.error && l2.via === 'already running', l2.error || l2.via);
  sleep(2000);
  check('legacy: daemon gone after shutdown', mine().length === 0, shown());

  // 4. Update over a running daemon — the most fragile part of the installer. The daemon is the default one: Effect.
  const b = runClient('stay');
  check(
    'without the switch the daemon is the Effect one',
    mine().some(isNextDaemon) && !mine().some(isLegacyDaemon),
    shown(),
  );
  check('daemon running again with a tab', !b.error && b.terminals === 1, b.error || `terminals ${b.terminals}`);
  check('processes from the install folder are running', mine().length > 0, `${mine().length}`);
  check('/S over a running program refuses with code 4', setup(['/S']) === 4);
  check('the running daemon was left alone', mine().length > 0);
  check('/S /CLOSEAPP updates, code 0', setup(['/S', '/CLOSEAPP']) === 0);
  check('Kermach.exe is in place after the update', fs.existsSync(EXE));
  check(
    'no leftovers of the swap',
    !['electron.new', 'electron.old', 'resources/app.new', 'resources/app.old'].some((d) =>
      fs.existsSync(path.join(INST, d)),
    ),
  );
  const logFile = path.join(DATA, 'update.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  check(
    'update.log: new version installed',
    log.includes(`установлена версия ${ID.version}`),
    log.split(/\r?\n/).slice(-4).join(' / ').slice(0, 400),
  );
  // After a silent update of a running program the installer starts it again.
  let restarted = 0;
  for (let i = 0; i < 30 && !restarted; i++) {
    sleep(1000);
    restarted = mine().length;
  }
  check('program started again after the update', restarted > 0, `processes: ${restarted}`);
  sleep(5000);
  killMine();
  sleep(2000);
  check('own processes stopped before uninstall', mine().length === 0, mine().join(' ; ').slice(0, 300));

  // 5. Silent uninstall. The uninstaller copies itself to TEMP and returns at once: wait for the result.
  spawnSync(path.join(INST, 'Uninstall Kermach.exe'), ['/S'], { env, stdio: 'ignore' });
  // The uninstaller deletes Kermach.exe, the shortcuts and the record FIRST and the files of the list after them
  // (kermach-setup.nsi, Section "Uninstall"), so "exe and record are gone" is not "finished": wait for the folder
  // itself, inside the same 60 s. A fixed 3 s here was a race (seen on 04.12: `resources` was still there).
  for (let i = 0; i < 60 && (fs.existsSync(INST) || ps(`Test-Path '${UNKEY}'`) === 'True'); i++) sleep(1000);
  check('uninstall: program files removed', !fs.existsSync(EXE) && !fs.existsSync(APP));
  check(
    'uninstall: install folder removed',
    !fs.existsSync(INST),
    fs.existsSync(INST) ? fs.readdirSync(INST).join(', ') : '',
  );
  if (fs.existsSync(INST)) {
    // Diagnostics only (seen once on 04.12 with node-pty 1.2.0-beta.19: `resources` stayed, a re-run was green):
    // who still points into the install folder, and which files are left.
    const holders = ps(
      `Get-CimInstance Win32_Process | Where-Object { ($_.CommandLine -and $_.CommandLine.ToLower().Contains('${q(INST.toLowerCase())}')) -or ($_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith('${q(INST.toLowerCase())}')) } | ForEach-Object { "$($_.ProcessId) parent $($_.ParentProcessId) $($_.Name) $($_.CommandLine)" }`,
    );
    console.log(`     still pointing into the install folder: ${holders.slice(0, 1200) || 'no process'}`);
    const left = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (left.length >= 40) return;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else left.push(path.relative(INST, p));
      }
    };
    try {
      walk(INST);
    } catch (e) {
      left.push(`(${e.message})`);
    }
    console.log(`     files left (first 40): ${left.join(', ')}`);
  }
  check('uninstall: record removed', ps(`Test-Path '${UNKEY}'`) === 'False');
  check(
    'uninstall: shortcuts removed',
    !fs.existsSync(path.join(startMenu, LNK)) && !fs.existsSync(path.join(desktop, LNK)),
  );
  check('uninstall: data dir kept', fs.existsSync(logFile));

  // 6. Side by side: nothing of a stable Kermach was created or changed.
  check('stable uninstall record untouched', ps(`Test-Path '${STABLE_KEY}'`) === stableKeyBefore, stableKeyBefore);
  check('stable data dir untouched', fs.existsSync(path.join(APPDATA, 'Kermach')) === stableDataBefore);
  check('default Kermach-Next data dir not created (isolated run)', !fs.existsSync(path.join(APPDATA, ID.product)));
  check(
    'no scheduled tasks created',
    !/\\Kermach/i.test(ps("schtasks /Query /FO CSV /NH 2>$null | Select-String -SimpleMatch '\\Kermach' | Out-String")),
  );
  check('no processes left', mine().length === 0);
} catch (e) {
  console.log(`error: ${(e && e.stack) || e}`);
  failed++;
} finally {
  killMine();
}
console.log(failed ? `INSTALL SMOKE: FAILED (${failed})` : 'INSTALL SMOKE: ok');
process.exit(failed ? 1 : 0);
