// The updater end to end (docs/answers-04-s11.md §2): the part that runs under Node.
// It builds a stand-in installer (test/smoke/stub-installer.cs), serves fake GitHub release lists on 127.0.0.1, starts the whole
// app hidden from the tree's own build (dist/main, under electron.exe: app.isPackaged is false) with test/smoke/updater-e2e.cjs,
// and checks what the app's own update path did: the check, the download with its checksum, the launch of the installer.
// Usage: node test/smoke/run-updater.mts      (after `pnpm run build:daemon`)
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../own-temp.cjs').ownTemp();
const ROOT = path.join(import.meta.dirname, '..', '..');
const guard = require('../guard.cjs');
const electron = String(require('electron'));
const WAIT_TOTAL = 180000;

let failed = false;
const t = (name: string, cond: boolean, detail = '') => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failed = true;
};
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const same = (a: string, b: string) => {
  const real = (p: string) => {
    try {
      return fs.realpathSync.native(p);
    } catch {
      return p;
    }
  };
  return real(a).toLowerCase() === real(b).toLowerCase();
};

// The app runs from its build: a missing or old build fails here with one line, before Electron starts.
try {
  require('../app-entry.cjs').appEntry(ROOT);
} catch (e) {
  console.error(`UPDATER E2E: FAILED — ${(e as Error).message}`);
  process.exit(1);
}

const base = fs.mkdtempSync(path.join(os.tmpdir(), `kermach-upd-e2e-${process.pid}-`));
const data = path.join(base, 'data');
const project = path.join(base, 'project');
fs.mkdirSync(data);
fs.mkdirSync(project);
const pipe = guard.mintPipe('smoke');
guard.assertIsolated({ pipe, data }, 'run-updater');

/** The stand-in installer: a real exe, since spawn will not start a script under the name .exe. */
function buildStub(): Buffer {
  const csc = path.join(process.env.windir || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!fs.existsSync(csc)) throw new Error(`no ${csc}: the stub installer cannot be built`);
  const exe = path.join(base, 'stub.exe');
  const r = spawnSync(
    csc,
    ['-nologo', '-target:winexe', `-out:${exe}`, path.join(import.meta.dirname, 'stub-installer.cs')],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60000,
    },
  );
  if (r.status !== 0) throw new Error(`csc failed (${r.status}): ${String(r.stdout || '')}${String(r.stderr || '')}`);
  return fs.readFileSync(exe);
}

/** A port that nobody listens on: the closed port of the case `refused`. */
function closedPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

const CASES = ['good', 'bad-digest', 'no-digest', 'no-asset', 'prerelease', 'mac', 'mac-with-exe', 'refused', 'silent'];
// What the app does after the check, per case. Only a case with a new release may go on to download and install.
const STEPS: Record<string, string[]> = {
  good: ['download', 'install'],
  'bad-digest': ['download', 'install'],
  'no-digest': ['download', 'install'],
  'no-asset': ['download'],
};

/** Kills a process and its children by PID, never by name. */
const killTree = (pid: number) =>
  spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });

let server: http.Server | undefined;
let child: ReturnType<typeof spawn> | undefined;
try {
  const stub = buildStub();
  const stubSha = sha(stub);
  const otherSha = sha(Buffer.from('some other bytes'));
  const dead = await closedPort();

  let origin = '';
  const asset = (name: string, digest: string | null, urlPath: string) => ({
    name,
    size: stub.length,
    digest,
    browser_download_url: `${origin}${urlPath}`,
  });
  const release = (tag: string, assets: object[], extra: object = {}) => ({
    tag_name: tag,
    draft: false,
    prerelease: false,
    html_url: `https://github.com/delorostislavbiz/kermach/releases/tag/${tag}`,
    assets,
    ...extra,
  });
  const lists: Record<string, () => object[]> = {
    good: () => [release('v99.0.0', [asset('Kermach-Setup.exe', `sha256:${stubSha}`, '/good/file')])],
    'bad-digest': () => [release('v99.0.0', [asset('Kermach-Setup.exe', `sha256:${otherSha}`, '/bad-digest/file')])],
    'no-digest': () => [release('v99.0.0', [asset('Kermach-Setup.exe', null, '/no-digest/file')])],
    'no-asset': () => [
      release('v99.0.0', []),
      release('v1.0.0', [asset('Kermach-Setup.exe', `sha256:${stubSha}`, '/no-asset/file')]),
    ],
    prerelease: () => [
      release('v99.0.0', [asset('Kermach-Setup.exe', `sha256:${stubSha}`, '/prerelease/file')], { prerelease: true }),
    ],
    mac: () => [release('v99.0.0-mac', [asset('Kermach-99.0.0.dmg', `sha256:${stubSha}`, '/mac/file')])],
    'mac-with-exe': () => [
      release('v99.0.0-mac', [asset('Kermach-Setup.exe', `sha256:${stubSha}`, '/mac-with-exe/file')]),
    ],
  };

  const open = new Set<http.ServerResponse>();
  server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://x');
    const [, name, what] = url.pathname.split('/');
    if (name === 'silent') {
      // accepted and never answered: the app's 20 s limit ends it
      open.add(res);
      return;
    }
    if (what === 'releases' && name && lists[name]) {
      const body = Buffer.from(JSON.stringify(lists[name]!()));
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': body.length });
      res.end(body);
      return;
    }
    if (what === 'file' && name === 'good') {
      // as GitHub does: the release address answers with a redirect to the storage
      res.writeHead(302, { location: '/good/blob/Kermach-Setup.exe' });
      res.end();
      return;
    }
    if ((what === 'file' || what === 'blob') && name) {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': stub.length });
      res.end(stub);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;

  const out = path.join(base, 'result.json');
  const stubOut = path.join(base, 'stub-out.json');
  const env = {
    ...guard.scrub(process.env),
    KERMACH_CHANNEL: '',
    KERMACH_DATA: data,
    KERMACH_PIPE: pipe,
    KERMACH_STUB_OUT: stubOut,
    KERMACH_CODEX_LIMITS: '0',
    KERMACH_AGENT_LIMITS: '0',
    SMOKE_OUT: out,
    UPD_BASE: origin,
    UPD_REFUSED_BASE: `http://127.0.0.1:${dead}`,
    UPD_CASES: CASES.join(','),
    UPD_STEPS: JSON.stringify(STEPS),
    UPD_PROJECT: project,
  } as Record<string, string | undefined>;
  delete env.ELECTRON_RUN_AS_NODE;

  // spawn and wait for 'exit': spawnSync would stop this process's event loop and the server would not answer.
  const code = await new Promise<number | string>((resolve) => {
    child = spawn(electron, [path.join(import.meta.dirname, 'updater-e2e.cjs')], {
      cwd: ROOT,
      env: env as NodeJS.ProcessEnv,
      stdio: 'ignore',
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      if (child?.pid) killTree(child.pid);
      resolve('timeout');
    }, WAIT_TOTAL);
    child.once('exit', (c, s) => {
      clearTimeout(timer);
      resolve(c ?? `signal ${s}`);
    });
    child.once('error', (e) => {
      clearTimeout(timer);
      resolve(`error ${e.message}`);
    });
  });

  let r: any = null;
  try {
    r = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch {
    // reported below
  }
  t('the app ended with 0 and wrote its result', code === 0 && !!r, `exit ${code}`);
  if (r) {
    t('app.isPackaged is false (the tree runs under electron.exe)', r.isPackaged === false);
    t('the first window loaded, and no window is visible', r.windowLoaded === true && r.visibleWindows === 0);
    t('the app registered the update channels', r.registered === true);
    t('the app and the probe use the same data dir', same(r.dataDir, data), r.dataDir);
    t('no error and no error box in the app', r.errors.length === 0, r.errors.join(' | ').slice(0, 400));
    const by = (n: string) => r.cases.find((c: any) => c.name === n);
    const logHas = (c: any, s: string) => (c.log || []).some((l: string) => l.includes(s));
    const noStub = (c: any) => c.stub === null;
    const mustHave = (n: string) => {
      const c = by(n);
      if (!c) t(`case ${n} ran`, false);
      return c;
    };

    let c = mustHave('good');
    if (c) {
      const k = c.check;
      t('good: check finds the new release', k.state === 'new' && k.version === '99.0.0', JSON.stringify(k));
      t('good: the program may install itself (the seam says this folder is installed)', k.canInstall === true);
      t('good: download ok', c.download && c.download.ok === true, JSON.stringify(c.download));
      t('good: progress reached 100', c.progress.at(-1) === 100, c.progress.join(','));
      t(
        'good: the updates folder holds only the verified file',
        JSON.stringify(c.afterDownload) === '["Kermach-Setup.exe"]',
        JSON.stringify(c.afterDownload),
      );
      t('good: the file on disk has the sum of the served bytes', c.fileSha === stubSha);
      t('good: install ok', c.install && c.install.ok === true, JSON.stringify(c.install));
      t(
        'good: the installer got exactly /S /CLOSEAPP',
        !!c.stub && JSON.stringify(c.stub.args) === '["/S","/CLOSEAPP"]',
        JSON.stringify(c.stub),
      );
      t(
        'good: the installer is the downloaded file',
        !!c.stub && same(c.stub.exe, path.join(data, 'updates', 'Kermach-Setup.exe')),
        c.stub && c.stub.exe,
      );
      t(
        'good: the journal says downloaded and started',
        logHas(c, 'скачана, сумма совпала') && logHas(c, 'установщик запущен'),
        c.log.join(' | ').slice(0, 300),
      );
    }
    c = mustHave('bad-digest');
    if (c) {
      t('bad-digest: check finds the release', c.check.state === 'new');
      t('bad-digest: download answers digest', c.download && c.download.error === 'digest', JSON.stringify(c.download));
      t(
        'bad-digest: nothing is left in the updates folder',
        JSON.stringify(c.afterDownload) === '[]',
        JSON.stringify(c.afterDownload),
      );
      t('bad-digest: install answers nofile', c.install && c.install.error === 'nofile', JSON.stringify(c.install));
      t('bad-digest: the installer did not run', noStub(c), JSON.stringify(c.stub));
    }
    c = mustHave('no-digest');
    if (c) {
      t(
        'no-digest: download answers nodigest',
        c.download && c.download.error === 'nodigest',
        JSON.stringify(c.download),
      );
      t(
        'no-digest: nothing is left in the updates folder',
        JSON.stringify(c.afterDownload) === '[]',
        JSON.stringify(c.afterDownload),
      );
      t(
        'no-digest: install answers nofile and the installer did not run',
        c.install && c.install.error === 'nofile' && noStub(c),
        JSON.stringify(c.install),
      );
    }
    c = mustHave('no-asset');
    if (c) {
      t(
        'no-asset: check answers latest with 1.0.0',
        c.check.state === 'latest' && c.check.version === '1.0.0',
        JSON.stringify(c.check),
      );
      t('no-asset: download answers nofile', c.download && c.download.error === 'nofile', JSON.stringify(c.download));
    }
    c = mustHave('prerelease');
    if (c) t('prerelease: check answers none', c.check.state === 'none', JSON.stringify(c.check));
    c = mustHave('mac');
    if (c) t('mac: a -mac release with a .dmg gives none', c.check.state === 'none', JSON.stringify(c.check));
    // divergence: D-030
    c = mustHave('mac-with-exe');
    if (c)
      t(
        'mac-with-exe: a -mac release is not offered on Windows even with Kermach-Setup.exe',
        c.check.state === 'none',
        JSON.stringify(c.check),
      );
    c = mustHave('refused');
    if (c)
      t(
        'refused: a closed port gives error/net at once',
        c.check.state === 'error' && c.check.kind === 'net' && c.checkMs < 5000,
        `${JSON.stringify(c.check)} in ${c.checkMs} ms`,
      );
    c = mustHave('silent');
    if (c) {
      t(
        'silent: no answer gives error/net after about 20 s',
        c.check.state === 'error' && c.check.kind === 'net' && c.checkMs >= 19000 && c.checkMs < 40000,
        `${JSON.stringify(c.check)} in ${c.checkMs} ms`,
      );
      t('silent: the journal says «нет ответа»', logHas(c, 'нет ответа'), c.log.join(' | ').slice(0, 300));
    }
  }
} catch (e) {
  console.log(`FAIL the test itself: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
  failed = true;
} finally {
  for (const s of [server]) {
    try {
      (s as any)?.closeAllConnections();
      s?.close();
    } catch {
      // closed already
    }
  }
  // Cleanup, step 1: ask the daemon of this run to stop on its own pipe (its data dir and pipe are in its environment, not on its command line).
  {
    const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'stop-daemon.cjs')], {
      env: { ...process.env, KERMACH_DATA: data, KERMACH_PIPE: pipe, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    console.log(`daemon of the run: ${String(r.stdout || '').trim() || `no answer (exit ${r.status})`}`);
  }
  // Step 2: what is found by the temporary folder on the command line, killed as a tree by PID. Never by name.
  if (child?.pid) killTree(child.pid);
  try {
    const q = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${base.replace(/'/g, "''")}*' } | ForEach-Object { $_.ProcessId }`;
    const pids = execFileSync('powershell', ['-NoProfile', '-Command', q], { encoding: 'utf8', windowsHide: true })
      .split(/\s+/)
      .filter(Boolean);
    for (const pid of pids) killTree(Number(pid));
    console.log(`left after the run and killed: ${pids.length}`);
  } catch (e) {
    console.log(`cleanup query failed: ${(e as Error).message}`);
  }
  try {
    fs.rmSync(base, { recursive: true, force: true });
  } catch {
    // a file still held: the system cleans its temp folder
  }
}
console.log(failed ? 'UPDATER E2E: FAILED' : 'UPDATER E2E: ok');
process.exit(failed ? 1 : 0);
