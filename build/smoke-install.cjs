// Install smoke test for the installer of either channel (plan 5.4): out/identity.json says which. CI ONLY: it installs, updates and uninstalls for real,
// writes shortcuts and an uninstall record of the current user, and kills processes started from the install folder.
// Refuses to run without CI=true. Usage: node build/smoke-install.cjs [--setup <file>] [--from <older setup>]
//
// Steps: silent install into a temp folder -> files, exe version info, shortcut AUMID, uninstall record ->
// installed exe in Node mode on an isolated data dir and pipe: daemon, shell tab, shutdown ->
// the daemon process is dist/daemon-next.cjs by default (plan 03 S1); with KERMACH_DAEMON_IMPL=legacy it is daemon.js ->
// update over a running daemon: /S must refuse with code 4, /S /CLOSEAPP must update ->
// silent uninstall -> nothing left: files, shortcuts, record, processes. The data dir must survive ->
// with --from: that older build is installed, runs its legacy daemon with a tab, and is updated to this build (step 7).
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
const ID = JSON.parse(fs.readFileSync(path.join(ROOT, 'out', 'identity.json'), 'utf8'));
const SETUP = path.resolve(arg('--setup', path.join(ROOT, 'out', `${ID.product}-Setup.exe`)));
/** An older installer for step 7; '' — the step is skipped, and says so. */
const FROM = arg('--from', '') && path.resolve(arg('--from', ''));
// The two sides of the machine: this app, and the app of the other channel that must not be touched.
const STABLE = ID.channel === 'stable';
const USER = os.userInfo().username.toLowerCase();
const OWN = { word: STABLE ? 'stable' : 'next', pipe: STABLE ? `kermach-${USER}` : `kermach-next-${USER}` };
const OTHER = STABLE
  ? { product: 'Kermach-Next', pipe: `kermach-next-${USER}` }
  : { product: 'Kermach', pipe: `kermach-${USER}` };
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
const OTHER_KEY = `HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${OTHER.product}`;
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
/** The daemon this build starts by itself: the legacy one only in a stable app that still holds it (docs/adr/0005). */
const isDefaultDaemon = (line) =>
  STABLE && fs.existsSync(path.join(APP, 'daemon', 'daemon.js')) ? isLegacyDaemon(line) : isNextDaemon(line);
const shown = () => mine().join(' ; ').slice(0, 400);
const killMine = () => {
  for (const line of mine())
    spawnSync('taskkill', ['/T', '/F', '/PID', line.split('\t')[0]], { stdio: 'ignore', windowsHide: true });
};
/** Run the installer. /D= must be the last argument and must not be quoted (NSIS). */
const setup = (flags, file = SETUP) =>
  spawnSync(file, [...flags, `/D=${INST}`], { env, stdio: 'ignore', windowsVerbatimArguments: true, timeout: 600000 })
    .status;
/** Run a script by the installed exe in Node mode. `from` — the environment to start from (step 3d: the real names). */
const asNode = (file, args = [], more = {}, from = env) =>
  spawnSync(EXE, [file, ...args], {
    env: { ...from, ...more, ELECTRON_RUN_AS_NODE: '1' },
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
  const P = require(path.join(app, 'daemon', 'protocol.js'));
  const out = { via: c.spawnedVia || 'already running', protocol: P.CHANNEL, pipe: P.PIPE, data: P.DATA_DIR };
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
const runClient = (mode, more = {}, from = env) => {
  const r = asNode(CLIENT, [APP, mode], more, from);
  try {
    return JSON.parse(String(r.stdout).trim().split(/\r?\n/).pop());
  } catch {
    return { error: `exit ${r.status}: ${String(r.stdout).slice(-300)} ${String(r.stderr).slice(-300)}` };
  }
};

try {
  console.log(`installer: ${SETUP}\ninstall dir: ${INST}\nidentity: ${JSON.stringify(ID)}`);
  const otherKeyBefore = ps(`Test-Path '${OTHER_KEY}'`);
  const otherDataBefore = fs.existsSync(path.join(APPDATA, OTHER.product));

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
  const freshFiles = fs.readdirSync(INST).sort().join(', ');
  check('default Electron app is not shipped', !fs.existsSync(path.join(INST, 'resources', 'default_app.asar')));
  const pkg = fs.existsSync(path.join(APP, 'package.json'))
    ? JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'))
    : {};
  check(
    STABLE ? 'package.json: no channel field' : 'package.json: channel next',
    STABLE ? pkg.version === ID.version && !('channel' in pkg) : pkg.channel === 'next',
    String(pkg.channel),
  );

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
  check(`installed code runs in channel ${OWN.word}`, a.protocol === (STABLE ? '' : 'next'), String(a.protocol));
  check('shell tab answers', a.answers === true);
  sleep(2000);
  check('daemon gone after shutdown', mine().length === 0, mine().join(' ; ').slice(0, 300));

  // 3b. Plan 03 S1: in channel next the installed app starts the Effect daemon by default; a stable app is asked for it.
  const NEXT = STABLE ? { KERMACH_DAEMON_IMPL: 'next' } : {};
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

  // 3d. The real names (docs/answers-03-channel.md §2.1 (4), docs/answers-03-r30.md §5). Every step above and below
  // gives the installed app a pipe and a data folder of the test, and a test that overrides the names derived from
  // the channel cannot test the channel: the prereleases -2 … -4 passed all of it while their daemon took the pipe
  // and the folder of the stable app. Here the installed app gets NO pipe and NO data folder: it must find its own.
  // This is the one place that works on the real names of the user, so it runs only on a runner of GitHub Actions,
  // which is thrown away, and it is the one exception of the shared guard (test/guard.cjs).
  if (process.env.GITHUB_ACTIONS !== 'true') {
    console.log('skip the real names: only on a runner of GitHub Actions (the real pipe and %APPDATA% of the user)');
  } else {
    const OWN_DATA = path.join(APPDATA, ID.product);
    const OTHER_DATA = path.join(APPDATA, OTHER.product);
    const real = guard.scrub(env);
    const pipes = () => {
      try {
        return fs.readdirSync('\\\\.\\pipe\\').map((n) => n.toLowerCase());
      } catch {
        return [];
      }
    };
    const journal = () => {
      try {
        return fs.readFileSync(path.join(OWN_DATA, 'logs', 'daemon.log'), 'utf8').toLowerCase();
      } catch {
        return '';
      }
    };
    /** Every file of a folder with the sha256 of its bytes: one string to compare. */
    const hashes = (dir) => {
      const out = [];
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p);
          else
            out.push(
              `${path.relative(dir, p)} ${require('crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex')}`,
            );
        }
      };
      walk(dir);
      return out.join('\n');
    };
    const remove = (dir) => {
      for (let i = 0; i < 10 && fs.existsSync(dir); i++) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch {
          sleep(500);
        }
      }
    };
    /** One start of the installed app on the names it works out itself, a terminal, a stop. */
    const realRun = (label) => {
      const r = runClient('stay', {}, real);
      check(`${label}: a terminal opens through the installed client`, !r.error && r.answers === true, r.error || '');
      check(
        `${label}: the installed code is in channel ${OWN.word}`,
        r.protocol === (STABLE ? '' : 'next'),
        String(r.protocol),
      );
      check(
        `${label}: the client is aimed at ${OWN.pipe}`,
        String(r.pipe).toLowerCase().endsWith(`\\${OWN.pipe}`),
        String(r.pipe),
      );
      check(
        `${label}: the data folder is ${ID.product}`,
        path.resolve(String(r.data)).toLowerCase() === OWN_DATA.toLowerCase(),
        String(r.data),
      );
      const daemons = mine().filter(isDefaultDaemon);
      check(
        `${label}: one daemon, the default one, started with --channel ${OWN.word}`,
        daemons.length === 1 && new RegExp(`--channel ${OWN.word}(\\s|$)`).test(daemons[0]),
        shown(),
      );
      check(`${label}: the pipe ${OWN.pipe} is there`, pipes().includes(OWN.pipe));
      check(
        `${label}: the journal in ${ID.product} says the daemon listens there`,
        journal().includes(`слушаю \\\\.\\pipe\\${OWN.pipe}`),
        journal().split('\n').slice(-3).join(' / ').slice(0, 300),
      );
      const s = runClient('shutdown', {}, real);
      check(
        `${label}: a second client finds it running and stops it`,
        !s.error && s.via === 'already running',
        s.error || s.via,
      );
      sleep(2000);
      check(`${label}: daemon gone after shutdown`, mine().length === 0, shown());
      check(`${label}: the pipe ${OWN.pipe} is gone`, !pipes().includes(OWN.pipe));
    };

    const clean =
      !fs.existsSync(OTHER_DATA) &&
      !fs.existsSync(OWN_DATA) &&
      !pipes().some((n) => n === OTHER.pipe || n === OWN.pipe);
    check('real names: the runner has no Kermach of its own (no data folders, no pipes)', clean);
    if (clean) {
      // (a) Without the app of the other channel.
      realRun('real names, no other side');
      check('real names, no other side: its data folder was not created', !fs.existsSync(OTHER_DATA));
      check(`real names, no other side: nothing listens on ${OTHER.pipe}`, !pipes().includes(OTHER.pipe));

      // (b) With a data folder of the other app: marker files where that app keeps its own.
      fs.mkdirSync(path.join(OTHER_DATA, 'logs'), { recursive: true });
      for (const f of ['daemon.key', 'hooks-settings.json', 'sessions.json', 'logs/daemon.log', 'logs/main.log'])
        fs.writeFileSync(path.join(OTHER_DATA, f), `marker of smoke-install: ${f}\n`);
      const before = hashes(OTHER_DATA);
      realRun('real names, a data folder of the other app');
      check(
        'real names, a data folder of the other app: nothing in it changed',
        hashes(OTHER_DATA) === before,
        hashes(OTHER_DATA),
      );
      check(
        `real names, a data folder of the other app: nothing listens on ${OTHER.pipe}`,
        !pipes().includes(OTHER.pipe),
      );

      // (c) With a listener on its pipe as well: a stand-in for its daemon.
      const seen = path.join(base, 'other-listener.txt');
      const listener = path.join(base, 'other-listener.cjs');
      fs.writeFileSync(
        listener,
        `'use strict';
const fs = require('fs');
const [pipe, out] = process.argv.slice(2);
require('net')
  .createServer((sock) => {
    fs.appendFileSync(out, 'connection\\n');
    sock.on('error', () => {});
    sock.destroy();
  })
  .listen(pipe, () => fs.appendFileSync(out, 'listening\\n'));
`,
      );
      const stand = require('child_process').spawn(process.execPath, [listener, `\\\\.\\pipe\\${OTHER.pipe}`, seen], {
        stdio: 'ignore',
        windowsHide: true,
      });
      for (let i = 0; i < 40 && !fs.existsSync(seen); i++) sleep(250);
      check(
        `real names, a listener of the other app: the stand-in listens on ${OTHER.pipe}`,
        pipes().includes(OTHER.pipe),
      );
      realRun('real names, a listener of the other app');
      check('real names, a listener of the other app: nothing in its folder changed', hashes(OTHER_DATA) === before);
      check(
        'real names, a listener of the other app: nobody connected to its pipe',
        fs.readFileSync(seen, 'utf8') === 'listening\n',
        fs.readFileSync(seen, 'utf8').trim().replace(/\n/g, ' '),
      );
      spawnSync('taskkill', ['/T', '/F', '/PID', String(stand.pid)], { stdio: 'ignore', windowsHide: true });
      sleep(1000);
      check(`real names: after the run nothing listens on ${OTHER.pipe}`, !pipes().includes(OTHER.pipe));

      // Both folders were made here, on a runner that had neither.
      remove(OTHER_DATA);
      remove(OWN_DATA);
      check(
        'real names: the two folders made here are removed',
        !fs.existsSync(OTHER_DATA) && !fs.existsSync(OWN_DATA),
      );
    }
  }

  // 4. Update over a running daemon — the most fragile part of the installer. The daemon is the default one.
  const b = runClient('stay');
  check(
    'without the switch the daemon is the default one of the channel, alone',
    mine().filter(isDefaultDaemon).length === 1 &&
      mine().filter((p) => isNextDaemon(p) || isLegacyDaemon(p)).length === 1,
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

  // 6. Side by side: nothing of the app of the other channel was created or changed.
  check(
    `${OTHER.product}: uninstall record untouched`,
    ps(`Test-Path '${OTHER_KEY}'`) === otherKeyBefore,
    otherKeyBefore,
  );
  check(`${OTHER.product}: data dir untouched`, fs.existsSync(path.join(APPDATA, OTHER.product)) === otherDataBefore);
  check(`default ${ID.product} data dir not created (isolated run)`, !fs.existsSync(path.join(APPDATA, ID.product)));
  check(
    'no scheduled tasks created',
    !/\\Kermach/i.test(ps("schtasks /Query /FO CSV /NH 2>$null | Select-String -SimpleMatch '\\Kermach' | Out-String")),
  );
  check('no processes left', mine().length === 0);

  // 7. An update from a published older build whose legacy daemon is running: what a user goes through. For the stable
  // app it is 1.0.9, made by hand before the migration, with another Electron and another node-pty. Its names on the
  // machine are read from what it leaves there and must be the same after the update.
  if (!FROM) {
    console.log('skip the update from an older build: no --from <older setup>');
  } else {
    const names = () => ({
      product: ps(`(Get-Item '${q(EXE)}').VersionInfo.ProductName`),
      aumid: lnkAumid(startMenu, LNK),
      desktop: fs.existsSync(path.join(desktop, LNK)),
      record: ps(
        `$k = Get-ItemProperty '${UNKEY}'; "$($k.DisplayName)|$($k.Publisher)|$($k.InstallLocation)|$($k.UninstallString)"`,
      ),
    });
    const version = () => ps(`(Get-ItemProperty '${UNKEY}').DisplayVersion`);
    check('from older: it is installed', setup(['/S'], FROM) === 0);
    const before = names();
    console.log(`     older build ${version()}: ${JSON.stringify(before)}`);
    check('from older: it left a shortcut with an AUMID and a record', before.desktop && before.aumid !== '');
    const old = runClient('stay', { KERMACH_DAEMON_IMPL: 'legacy' });
    check('from older: a tab answers', !old.error && old.answers === true, old.error || '');
    check(
      'from older: it works on the pipe and the folder of the test',
      String(old.pipe).toLowerCase() === PIPE.toLowerCase() && path.resolve(String(old.data)) === path.resolve(DATA),
      `${old.pipe} ${old.data}`,
    );
    check(
      'from older: the legacy daemon is the one that runs',
      mine().filter(isLegacyDaemon).length === 1 && !mine().some(isNextDaemon),
      shown(),
    );
    const oldDaemon = (mine().find(isLegacyDaemon) || '').split('\t')[0];
    check('from older: /S refuses with code 4', setup(['/S']) === 4);
    check('from older: /S /CLOSEAPP updates, code 0', setup(['/S', '/CLOSEAPP']) === 0);
    check('from older: the version is the new one', version() === ID.version, version());
    const after = names();
    check(
      'from older: product, shortcut, AUMID and record are the same ones',
      JSON.stringify(after) === JSON.stringify(before),
      JSON.stringify(after),
    );
    const files = fs.readdirSync(INST).sort().join(', ');
    check('from older: the folder holds the same files as a clean install', files === freshFiles, files);
    // The installer starts the program again; its window starts the daemon. What the old daemon described is kept by
    // the new one in sessions.previous.json. Not checked here: the tabs coming back in the window. The window takes
    // them from its own list (main/tabs.js), and this tab was opened by a client, not by a window.
    const previous = () => {
      try {
        return JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.previous.json'), 'utf8')).sessions.map(
          (s) => s.sid,
        );
      } catch {
        return [];
      }
    };
    for (let i = 0; i < 60 && !(mine().some(isDefaultDaemon) && previous().includes(old.sid)); i++) sleep(1000);
    const daemons = mine().filter((p) => isNextDaemon(p) || isLegacyDaemon(p));
    check(
      'from older: one daemon after the update, the default one of this build',
      daemons.length === 1 && isDefaultDaemon(daemons[0]),
      shown(),
    );
    check(
      'from older: the old daemon is gone',
      !!oldDaemon && !mine().some((l) => l.startsWith(`${oldDaemon}\t`)),
      shown(),
    );
    check(
      'from older: the new daemon kept the description of the old tab',
      previous().includes(old.sid),
      previous().join(', '),
    );
    const now = runClient('stay');
    check('from older: a new tab answers on the new daemon', !now.error && now.answers === true, now.error || '');
    check('from older: it is the daemon the window started', now.via === 'already running', String(now.via));
    killMine();
    sleep(2000);
    spawnSync(path.join(INST, 'Uninstall Kermach.exe'), ['/S'], { env, stdio: 'ignore' });
    for (let i = 0; i < 60 && (fs.existsSync(INST) || ps(`Test-Path '${UNKEY}'`) === 'True'); i++) sleep(1000);
    check(
      'from older: uninstalled, the folder is gone',
      !fs.existsSync(INST),
      fs.existsSync(INST) ? fs.readdirSync(INST).join(', ') : '',
    );
  }
} catch (e) {
  console.log(`error: ${(e && e.stack) || e}`);
  failed++;
} finally {
  killMine();
}
console.log(failed ? `INSTALL SMOKE: FAILED (${failed})` : 'INSTALL SMOKE: ok');
process.exit(failed ? 1 : 0);
