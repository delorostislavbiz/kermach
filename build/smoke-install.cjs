// Install smoke test for the installer of either channel (plan 5.4): out/identity.json says which. CI ONLY: it installs, updates and uninstalls for real,
// writes shortcuts and an uninstall record of the current user, and kills processes started from the install folder.
// Refuses to run without CI=true. Usage: node build/smoke-install.cjs [--setup <file>] [--from <older setup>]... (--from may repeat)
//
// Steps: silent install into a temp folder -> files, exe version info, shortcut AUMID, uninstall record ->
// installed exe in Node mode on an isolated data dir and pipe: daemon, shell tab, shutdown ->
// the daemon process is dist/daemon-next.cjs, there is no daemon/daemon.js, KERMACH_DAEMON_IMPL changes nothing ->
// the installed exe: both pages load, hidden, on its own data dir (test/smoke/installed-pages.cjs) ->
// update over a running daemon: /S must refuse with code 4, /S /CLOSEAPP must update ->
// the same update when the daemon runs but cannot be reached (a wrong key file), and with three tabs open ->
// silent uninstall -> nothing left: files, shortcuts, record, processes. The data dir must survive ->
// with --from (repeatable): each older build is installed clean, runs its own daemon (legacy or Effect) with tabs, and is updated to this build (step 7).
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
/** Older installers for step 7 (--from may repeat), each a round of its own; none — the step is skipped, and says so. */
const FROMS = process.argv.flatMap((a, i, all) => (a === '--from' && all[i + 1] ? [path.resolve(all[i + 1])] : []));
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
/** The legacy daemon left the app with the cutover (docs/adr/0005): its file must not be there. @param {string} when */
const noLegacyFile = (when) => {
  const dir = path.join(APP, 'daemon');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  check(`${when}: no daemon/daemon.js in the app`, files.length > 0 && !files.includes('daemon.js'), files.join(', '));
};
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
    'resources/app/dist/daemon-next.cjs',
    // The bundled daemon reads these two wrappers from daemon/ beside dist/.
    'resources/app/daemon/claude-statusline.js',
    'resources/app/daemon/codex-hook.js',
    // Run by path too: the credits tab (main/terminals.js, plugins/credits/main.js), and the files the update-stop.js
    // of every later installer requires from the old install. The helpers are built from daemon/src (Migration 04 S9).
    'resources/app/daemon/credits-tab.js',
    'resources/app/daemon/protocol.js',
    'resources/app/daemon/client.js',
    'resources/app/daemon/platform.js',
    'resources/app/daemon/channel-arg.js',
    'resources/app/daemon/own-root.js',
    'resources/app/daemon/secrets.js',
    // The kermach command: the wrappers in bin/ (the tabs' PATH) run dist/bin/kermach.cjs.
    'resources/app/bin/kermach.cmd',
    'resources/app/bin/kermach',
    'resources/app/dist/bin/kermach.cjs',
    // Main is its build (Migration 04 S4): package.json `main` is dist/main/main.js.
    'resources/app/dist/main/main.js',
    // The Effect of main's TypeScript modules (build/effect-main.ts, Migration 04 S7).
    'resources/app/dist/effect-main.cjs',
    // The payload check of main's IPC adapter (build/contract-main.ts, Migration 04 S6).
    'resources/app/dist/contract-main.cjs',
    'resources/app/node_modules/node-pty/prebuilds/win32-x64/conpty.node',
    'resources/app/node_modules/@xterm/headless/package.json',
  ])
    check(`installed: ${f}`, fs.existsSync(path.join(INST, f)));
  // The build of the pages takes these into renderer/dist/: the packages themselves are not shipped (docs/answers-05-s10.md §2.5).
  for (const d of ['xterm', 'addon-fit', 'addon-webgl'])
    check(`not installed: @xterm/${d}`, !fs.existsSync(path.join(INST, 'resources/app/node_modules/@xterm', d)));
  const freshFiles = fs.readdirSync(INST).sort().join(', ');
  check('default Electron app is not shipped', !fs.existsSync(path.join(INST, 'resources', 'default_app.asar')));
  // The production build ships main without source maps (docs/main-design.md §3.7): the release keeps them beside it.
  check('main ships no source map', !fs.existsSync(path.join(INST, 'resources/app/dist/main/main.js.map')));
  // The sources of main/ are not shipped: only their build. And every fixed path main uses (main/paths.ts TARGETS, built to dist/main/paths.js)
  // exists in the installed layout, as the build test checks it in the staged one.
  check('the sources of main/ are not shipped', !fs.existsSync(path.join(APP, 'main')));
  // Nor those of Migration 04 S9: bin/src and daemon/src.
  for (const d of ['bin/src', 'daemon/src'])
    check(`the sources of ${d}/ are not shipped`, !fs.existsSync(path.join(APP, d)));
  // The pages (Migration 05 S4, docs/renderer-design.md §8.4): renderer/dist/ with their production CSP, no
  // renderer/next/, no devtools code. The same check as test/unit/renderer-build.test.mts on the staged layout.
  {
    const problems = require('./renderer-check.cjs').rendererProblems(path.join(APP, 'renderer'));
    check('the pages: built, each with its CSP, no sources, no devtools', problems.length === 0, problems.join('; '));
  }
  {
    let missing = 'paths.js not loaded';
    try {
      const { TARGETS, APP_ROOT } = require(path.join(APP, 'dist', 'main', 'paths.js'));
      missing = Object.entries(TARGETS)
        .filter(([, p]) => !fs.existsSync(p))
        .map(([k]) => k)
        .join(', ');
      if (path.resolve(APP_ROOT) !== path.resolve(APP)) missing = `app root ${APP_ROOT}`;
    } catch (e) {
      missing = String(e.message);
    }
    check("main's paths exist in the installed app", missing === '', missing);
  }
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
  check('package.json main is the build', pkg.main === 'dist/main/main.js', String(pkg.main));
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

  // 3b. The installed app starts the Effect daemon (docs/adr/0005).
  const n = runClient('stay');
  check('next: daemon started with a tab that answers', !n.error && n.answers === true, n.error || '');
  check('next: the daemon process is dist/daemon-next.cjs', mine().filter(isNextDaemon).length === 1, shown());
  check('next: no legacy daemon beside it', !mine().some(isLegacyDaemon), shown());
  const n2 = runClient('shutdown');
  check('next: a second client finds it running', !n2.error && n2.via === 'already running', n2.error || n2.via);
  sleep(2000);
  check('next: daemon gone after shutdown', mine().length === 0, shown());

  // 3c. The legacy daemon is not in the app, and the variable that started it in earlier builds changes nothing.
  noLegacyFile('installed');
  const l = runClient('stay', { KERMACH_DAEMON_IMPL: 'legacy' });
  check('KERMACH_DAEMON_IMPL=legacy: a tab answers', !l.error && l.answers === true, l.error || '');
  check(
    'KERMACH_DAEMON_IMPL=legacy: the daemon is the same Effect daemon',
    mine().filter(isNextDaemon).length === 1 && !mine().some(isLegacyDaemon),
    shown(),
  );
  const l2 = runClient('shutdown', { KERMACH_DAEMON_IMPL: 'legacy' });
  check('KERMACH_DAEMON_IMPL=legacy: it is stopped', !l2.error && l2.via === 'already running', l2.error || l2.via);
  sleep(2000);
  check('KERMACH_DAEMON_IMPL=legacy: daemon gone after shutdown', mine().length === 0, shown());

  // 3c2. The pages in the installed app (Migration 05 S4, docs/plan-migration-05.md §5): the installed exe is started
  // on a data folder and a pipe of its own, and both windows must load their page of renderer/dist/ (address,
  // production CSP, no CSP violation, data-ready, a bridge call answered): checked in the build that
  // ships. test/smoke/installed-pages.cjs does it and stops the app by its PID tree; no window is shown.
  {
    const probe = spawnSync(
      process.execPath,
      [
        path.join(ROOT, 'test', 'smoke', 'installed-pages.cjs'),
        '--exe',
        EXE,
        '--data',
        path.join(base, 'pages-data'),
        '--pipe',
        guard.mintPipe('inst'),
        '--project',
        path.join(base, 'pages-project'),
        '--root',
        INST,
        '--timeout',
        '150000',
      ],
      { encoding: 'utf8', timeout: 240000, windowsHide: true },
    );
    const out = String(probe.stdout || '');
    process.stdout.write(out.replace(/^/gm, '    '));
    const bad = out.split(/\r?\n/).filter((l) => l.startsWith('FAIL'));
    check(
      'installed: both pages load (projects window, project window)',
      probe.status === 0 && /^RESULT: ok$/m.test(out),
      probe.error ? String(probe.error.message) : bad.join(' | ').slice(0, 400) || `exit ${probe.status}`,
    );
    sleep(1000);
    check('installed, the pages: no process of the install left', mine().length === 0, shown());
    killMine();
  }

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

  // 4b. Update over a daemon that cannot be reached (docs/answers-03-r36.md §3 (1)): it runs and has a tab, but the key
  // file is not its own, so the installer gets no connection. It must still know the process as the daemon: give it
  // the wait of step 3 of update-stop.js and end it with its tree, not kill it at once as a part of the program.
  const u = runClient('stay');
  check('unreachable daemon: a tab answers', !u.error && u.answers === true, u.error || '');
  const uPid = (mine().find(isNextDaemon) || '').split('\t')[0];
  // Windows keeps the parent number of a process whose parent is gone, and gives that number to another process later: the
  // daemon once got the number of an early process of Windows, and csrss.exe and winlogon.exe looked like its children
  // (run 53229440951). Who is older than the daemon is not its child; a start that is not known still counts.
  const msOf = '$(if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds() })';
  const uStart = uPid
    ? Number(ps(`Get-CimInstance Win32_Process -Filter "ProcessId=${uPid}" | ForEach-Object { "${msOf}" }`))
    : 0;
  const children = () =>
    uPid
      ? ps(
          `Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -eq ${uPid} } | ForEach-Object { "$($_.ProcessId) $($_.Name)|${msOf}" }`,
        )
          .split(/\r?\n/)
          .map((line) => line.split('|'))
          .filter(([who, start]) => who && !(Number(start) > 0 && Number(start) < uStart))
          .map(([who]) => who)
          .join('\n')
      : '';
  const uChildren = children();
  check(
    'unreachable daemon: it holds processes of the tab',
    /cmd\.exe/i.test(uChildren),
    uChildren.replace(/\s+/g, ' '),
  );
  fs.writeFileSync(path.join(DATA, 'daemon.key'), '0'.repeat(64));
  const uFrom = fs.readFileSync(logFile, 'utf8').length;
  check('unreachable daemon: /S /CLOSEAPP updates, code 0', setup(['/S', '/CLOSEAPP']) === 0);
  const uLog = fs.readFileSync(logFile, 'utf8').slice(uFrom);
  console.log(uLog.replace(/^/gm, '     '));
  check('unreachable daemon: the installer had no connection', uLog.includes('демон не принял ключ канала'));
  check('unreachable daemon: it was known as the daemon', uLog.includes(`${uPid} демон`));
  check('unreachable daemon: it was not killed as the program', !uLog.includes(`гашу программа ${uPid}`));
  check(
    'unreachable daemon: after the wait it was ended with its tree',
    uLog.includes(`остался демон ${uPid} — гашу деревом: да`),
  );
  check(
    'unreachable daemon: it is gone, and the processes of its tab too',
    !mine().some((l) => l.startsWith(`${uPid}\t`)) && children() === '',
    children(),
  );
  // The installer starts the program again: the new daemon writes its own key.
  for (let i = 0; i < 30 && !mine().some(isNextDaemon); i++) sleep(1000);
  const v = runClient('stay');
  check('unreachable daemon: a tab answers after the update', !v.error && v.answers === true, v.error || '');
  killMine();
  sleep(2000);
  check('unreachable daemon: own processes stopped', mine().length === 0, shown());

  // 4c. Update over a running daemon with three tabs (docs/answers-03-r37.md §2): the installer leaves the consoles of
  // the tabs to the daemon, so the shutdown finds all three and their descriptions stay. One tab was kept even when the
  // consoles were killed first: the daemon had no time to see its end.
  const three = [runClient('stay'), runClient('stay'), runClient('stay')];
  check(
    'three tabs: they answer',
    three.every((t) => !t.error && t.answers === true) && three[2].terminals === 3,
    three.map((t) => t.error || t.terminals).join(', '),
  );
  const consoles = () =>
    ps(
      `Get-CimInstance Win32_Process -Filter "Name='OpenConsole.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith('${q(INST.toLowerCase())}') } | ForEach-Object { $_.ProcessId }`,
    )
      .split(/\s+/)
      .filter(Boolean);
  const before3 = consoles();
  check('three tabs: three consoles run from the program folder', before3.length === 3, before3.join(', '));
  const tFrom = fs.readFileSync(logFile, 'utf8').length;
  check('three tabs: /S /CLOSEAPP updates, code 0', setup(['/S', '/CLOSEAPP']) === 0);
  const tLog = fs.readFileSync(logFile, 'utf8').slice(tFrom);
  console.log(tLog.replace(/^/gm, '     '));
  check(
    'three tabs: no console was killed before the daemon stopped',
    before3.every((pid) => !new RegExp(`гашу [^\\n]*\\b${pid}:`).test(tLog.split('shutdown отправлен')[0])) &&
      tLog.includes('shutdown отправлен'),
  );
  // The new daemon renames the file of the old one at its start.
  const kept = () => {
    try {
      return JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.previous.json'), 'utf8')).sessions.map((s) => s.sid);
    } catch {
      return [];
    }
  };
  for (let i = 0; i < 60 && !three.every((t) => kept().includes(t.sid)); i++) sleep(1000);
  check(
    'three tabs: the descriptions of all three are kept',
    three.every((t) => kept().includes(t.sid)),
    `${three.filter((t) => kept().includes(t.sid)).length} of 3`,
  );
  check('three tabs: none of the old consoles is left', !consoles().some((pid) => before3.includes(pid)));
  killMine();
  sleep(2000);
  check('three tabs: own processes stopped', mine().length === 0, shown());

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

  // 7. An update from each published older build, with its daemon running and its tabs open: what a user goes through.
  // Every --from is a round of its own, from a clean install of that old build. For the stable app the older builds are
  // 1.0.9 (made by hand before the migration: another Electron, another node-pty, the legacy daemon daemon/daemon.js) and
  // 1.1.x (the Effect daemon dist/daemon-next.cjs). Which daemon to expect is read from the old build itself: its install
  // holds daemon/daemon.js (the legacy one) or not (the Effect one, docs/adr/0005). Its names on the machine are read from
  // what it leaves there and must be the same after the update.
  if (!FROMS.length) {
    console.log('skip the update from an older build: no --from <older setup>');
  }
  /** Processes of the install folder as "pid:start time": the same pid with another start time is another process. */
  const mineIds = () =>
    ps(
      `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith('${q(INST.toLowerCase())}') } | ForEach-Object { "$($_.ProcessId):$(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { '-' })" }`,
    )
      .split(/\r?\n/)
      .filter(Boolean);
  for (const OLD of FROMS) {
    // The name of the round: the folder of the setup file (out/from/v1.1.1/Kermach-Setup.exe), else "older".
    const dir = path.basename(path.dirname(OLD));
    const W = `from ${dir && dir !== 'from' ? dir : 'older'}`;
    const names = () => ({
      product: ps(`(Get-Item '${q(EXE)}').VersionInfo.ProductName`),
      aumid: lnkAumid(startMenu, LNK),
      desktop: fs.existsSync(path.join(desktop, LNK)),
      record: ps(
        `$k = Get-ItemProperty '${UNKEY}'; "$($k.DisplayName)|$($k.Publisher)|$($k.InstallLocation)|$($k.UninstallString)"`,
      ),
    });
    const version = () => ps(`(Get-ItemProperty '${UNKEY}').DisplayVersion`);
    // The tabs of an earlier round must not stand for the tabs of this one. Nor may its key: a legacy daemon renames its
    // own key over the file only once, and Windows refuses that while a client reads the old one (D-013). With no old
    // file there is nothing to read until the new key is there.
    for (const f of ['sessions.json', 'sessions.previous.json', 'daemon.key'])
      fs.rmSync(path.join(DATA, f), { force: true });
    check(`${W}: it is installed`, setup(['/S'], OLD) === 0);
    const before = names();
    console.log(`     older build ${version()}: ${JSON.stringify(before)}`);
    check(`${W}: it left a shortcut with an AUMID and a record`, before.desktop && before.aumid !== '');
    // The kind of daemon of the old build: by its files, the same sign the installer's own stop script relies on.
    const legacy = fs.existsSync(path.join(APP, 'daemon', 'daemon.js'));
    console.log(`     the old build holds the ${legacy ? 'legacy' : 'Effect'} daemon`);
    const isOldDaemon = legacy ? isLegacyDaemon : isNextDaemon;
    const isOtherDaemon = legacy ? isNextDaemon : isLegacyDaemon;
    // The legacy daemon needs the variable that chose it in the builds that had both; the Effect one ignores it.
    const oldEnv = legacy ? { KERMACH_DAEMON_IMPL: 'legacy' } : {};
    // One tab for the legacy build, as before; three for the Effect one (the tabs are what the update must not lose).
    const olds = [];
    for (let i = 0; i < (legacy ? 1 : 3); i++) olds.push(runClient('stay', oldEnv));
    const old = olds[0];
    check(
      `${W}: ${olds.length} tab${olds.length > 1 ? 's' : ''} answer${olds.length > 1 ? '' : 's'}`,
      olds.every((o) => !o.error && o.answers === true),
      olds.map((o) => o.error || '').join(' '),
    );
    if (olds.some((o) => o.error || o.answers !== true)) {
      const daemonLog = path.join(DATA, 'logs', 'daemon.log');
      const lines = fs.existsSync(daemonLog) ? fs.readFileSync(daemonLog, 'utf8').trimEnd().split(/\r?\n/) : [];
      console.log(`     the end of daemon.log (${lines.length} lines in all):`);
      // A daemon names the cause once, at its start, and then writes a line for each refusal: up to 50 for one client.
      for (const line of lines.slice(-200)) console.log(`     ${line}`);
    }
    check(
      `${W}: it works on the pipe and the folder of the test`,
      String(old.pipe).toLowerCase() === PIPE.toLowerCase() && path.resolve(String(old.data)) === path.resolve(DATA),
      `${old.pipe} ${old.data}`,
    );
    check(
      `${W}: the ${legacy ? 'legacy' : 'Effect'} daemon is the one that runs`,
      mine().filter(isOldDaemon).length === 1 && !mine().some(isOtherDaemon),
      shown(),
    );
    check(
      `${W}: its ${olds.length} tab${olds.length > 1 ? 's are' : ' is'} on one daemon`,
      olds.every((o) => !o.error) && olds[olds.length - 1].terminals >= olds.length,
      olds.map((o) => o.terminals).join(', '),
    );
    const oldDaemon = (mine().find(isOldDaemon) || '').split('\t')[0];
    const oldProcs = mineIds();
    check(`${W}: its processes are running`, oldProcs.length > 0, `${oldProcs.length}`);
    check(`${W}: /S refuses with code 4`, setup(['/S']) === 4);
    check(`${W}: /S /CLOSEAPP updates, code 0`, setup(['/S', '/CLOSEAPP']) === 0);
    check(`${W}: the version is the new one`, version() === ID.version, version());
    noLegacyFile(W);
    const after = names();
    check(
      `${W}: product, shortcut, AUMID and record are the same ones`,
      JSON.stringify(after) === JSON.stringify(before),
      JSON.stringify(after),
    );
    const files = fs.readdirSync(INST).sort().join(', ');
    check(`${W}: the folder holds the same files as a clean install`, files === freshFiles, files);
    // The installer starts the program again; its window starts the daemon. What the old daemon described is kept by
    // the new one in sessions.previous.json. Not checked here: the tabs coming back in the window. The window takes
    // them from its own list (main/tabs.js), and these tabs were opened by a client, not by a window.
    const previous = () => {
      try {
        return JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.previous.json'), 'utf8')).sessions.map(
          (s) => s.sid,
        );
      } catch {
        return [];
      }
    };
    const kept = () => olds.every((o) => previous().includes(o.sid));
    for (let i = 0; i < 60 && !(mine().some(isDefaultDaemon) && kept()); i++) sleep(1000);
    const daemons = mine().filter((p) => isNextDaemon(p) || isLegacyDaemon(p));
    check(
      `${W}: one daemon after the update, the default one of this build`,
      daemons.length === 1 && isDefaultDaemon(daemons[0]),
      shown(),
    );
    check(`${W}: the old daemon is gone`, !!oldDaemon && !mine().some((l) => l.startsWith(`${oldDaemon}\t`)), shown());
    const survivors = mineIds().filter((id) => oldProcs.includes(id));
    check(`${W}: no process of the old program is left`, survivors.length === 0, survivors.join(', '));
    check(
      `${W}: the new daemon kept the description of the old tab${olds.length > 1 ? 's' : ''}`,
      kept(),
      previous().join(', '),
    );
    const now = runClient('stay');
    check(`${W}: a new tab answers on the new daemon`, !now.error && now.answers === true, now.error || '');
    check(`${W}: it is the daemon the window started`, now.via === 'already running', String(now.via));
    killMine();
    sleep(2000);
    spawnSync(path.join(INST, 'Uninstall Kermach.exe'), ['/S'], { env, stdio: 'ignore' });
    for (let i = 0; i < 60 && (fs.existsSync(INST) || ps(`Test-Path '${UNKEY}'`) === 'True'); i++) sleep(1000);
    check(
      `${W}: uninstalled, the folder is gone`,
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
