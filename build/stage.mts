// Staging and installer build (plan 5.2). Channel next: pnpm dist:win (node build/stage.mts). The stable app:
// pnpm dist:stable (node build/stage.mts --channel stable), docs/stable-release.md.
//
//   out/stage/electron/  <- node_modules/electron/dist/*, electron.exe -> Kermach.exe with icon and version info
//   out/stage/app/       <- program code, package.json with channel "next" (stable: no such field), production node_modules
//   out/Kermach-Next-Setup.exe, stable: out/Kermach-Setup.exe  <- build/make-setup.js (NSIS)
//
// Options: --channel <next|stable>, --stage-only (no installer), --version <x.y.z> (default: package.json), --out <file.exe>.
// Tools: rcedit and WinShell.dll are downloaded once into build/tools/ and checked against pinned SHA-256.
// NSIS: NSIS_DIR=<folder with Bin\makensis.exe>, or the electron-builder cache (see make-setup.js).
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyAppCode } from './app-files.mts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'out');
const STAGE = path.join(OUT, 'stage');
const APP = path.join(STAGE, 'app');
const ELECTRON = path.join(STAGE, 'electron');
const TOOLS = path.join(ROOT, 'build', 'tools');

const arg = (k: string, d = ''): string => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const say = (m: string): void => console.log(`[stage] ${m}`);
const sha256 = (file: string): string => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const fail = (m: string): never => {
  console.error(`[stage] FAILED: ${m}`);
  process.exit(1);
};

// Channel identity (plan 5.3, docs/channel-next.md). One place: the three notification IDs must agree.
// The stable names are the ones of the releases up to 1.0.9; the file name is the one main/update.js looks for.
const CHANNEL = arg('--channel', 'next');
if (CHANNEL !== 'next' && CHANNEL !== 'stable') fail(`unknown channel: ${CHANNEL}`);
const STABLE = CHANNEL === 'stable';
const PRODUCT = STABLE ? 'Kermach' : 'Kermach-Next'; // productName, ProductName of the exe, install folder, data dir
const DISPLAY = STABLE ? 'Kermach' : 'Kermach Next'; // shortcuts and the "Apps" entry
const AUMID = `electron.app.${PRODUCT}`; // what Electron derives from ProductName; the shortcut gets the same
const SETUP = path.resolve(arg('--out', path.join(OUT, `${PRODUCT}-Setup.exe`)));

// The program code that goes into resources\app is listed in build/app-files.mts.

const PINNED = {
  rcedit: {
    file: path.join(TOOLS, 'rcedit-x64.exe'),
    url: 'https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe',
    sha: '3e7801db1a5edbec91b49a24a094aad776cb4515488ea5a4ca2289c400eade2a',
  },
  // WinShell.dll (x86-unicode) from the NSIS resources of electron-builder: the same file the stable installer is built with.
  winshell: {
    file: path.join(TOOLS, 'x86-unicode', 'WinShell.dll'),
    url: 'https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-resources-3.4.1/nsis-resources-3.4.1.7z',
    sha: '9be85b986ea66a6997dde658abe82b3147ed2a1a3dcb784bb5176f41d22815a6',
  },
};

async function download(url: string, file: string): Promise<void> {
  say(`download ${url}`);
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) fail(`download ${url}: HTTP ${r.status}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}

async function tools(): Promise<void> {
  const rc = PINNED.rcedit;
  if (!fs.existsSync(rc.file)) await download(rc.url, rc.file);
  if (sha256(rc.file) !== rc.sha) fail(`rcedit checksum mismatch: ${rc.file}`);
  const ws = PINNED.winshell;
  if (!fs.existsSync(ws.file)) {
    const archive = path.join(TOOLS, 'nsis-resources.7z');
    await download(ws.url, archive);
    // 7z: on PATH in CI; SEVEN_ZIP=<7z.exe or 7za.exe> elsewhere.
    const r = spawnSync(
      process.env.SEVEN_ZIP || '7z',
      ['e', archive, `-o${path.dirname(ws.file)}`, 'plugins/x86-unicode/WinShell.dll', '-y'],
      {
        stdio: 'inherit',
      },
    );
    if (r.status !== 0) fail('7z could not extract WinShell.dll (set SEVEN_ZIP)');
    fs.rmSync(archive, { force: true });
  }
  if (sha256(ws.file) !== ws.sha) fail(`WinShell.dll checksum mismatch: ${ws.file}`);
  say(`tools ok: rcedit ${rc.sha.slice(0, 12)}, WinShell ${ws.sha.slice(0, 12)}`);
}

function stageElectron(version: string): void {
  const dist = path.join(ROOT, 'node_modules', 'electron', 'dist');
  if (!fs.existsSync(path.join(dist, 'electron.exe')))
    fail(`no Electron binary in ${dist} (run: node -e "require('electron')")`);
  fs.cpSync(dist, ELECTRON, { recursive: true });
  // The installer takes everything except resources\ from here; the default app must not ship.
  fs.rmSync(path.join(ELECTRON, 'resources'), { recursive: true, force: true });
  const exe = path.join(ELECTRON, 'Kermach.exe');
  fs.renameSync(path.join(ELECTRON, 'electron.exe'), exe);
  // Version info and icon: the rcedit calls of the TERMINALUS-era rename tool (t396, t432; removed), without its shortcut and backup steps.
  const set = (k: string, v: string): string[] => ['--set-version-string', k, v];
  execFileSync(
    PINNED.rcedit.file,
    [
      exe,
      ...set('FileDescription', DISPLAY),
      ...set('ProductName', PRODUCT),
      ...set('OriginalFilename', 'Kermach.exe'),
      ...set('InternalName', PRODUCT),
      '--set-product-version',
      version,
      '--set-icon',
      path.join(ROOT, 'build', 'icon', 'kermach.ico'),
    ],
    { windowsHide: true },
  );
  say(`electron staged: ${exe}`);
}

function stageApp(version: string): void {
  // The new pages (Migration 05 S4, docs/renderer-design.md §8.1): built here, so a staged app never carries an old
  // renderer/dist/. Main and the daemon are built before the staging, as before (copyAppCode checks them).
  const pnpm = process.env.PNPM || 'pnpm';
  say(`${pnpm} run build:renderer`);
  const built = spawnSync(`${pnpm} run build:renderer`, { cwd: ROOT, stdio: 'inherit', shell: true });
  if (built.status !== 0) fail('the renderer build failed');
  // The code, the daemon bundle, main's build and the renderer's (build/app-files.mts).
  copyAppCode(ROOT, APP);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const staged = { ...pkg, version, productName: PRODUCT, channel: 'next' };
  // No field is the stable app (daemon/platform.js channelOf).
  if (STABLE) delete staged.channel;
  delete staged.scripts;
  fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify(staged, null, 2) + '\n');

  // Production node_modules: same lockfile and the same hoisted layout as in development.
  for (const f of ['pnpm-lock.yaml', 'pnpm-workspace.yaml']) fs.copyFileSync(path.join(ROOT, f), path.join(APP, f));
  say(`${pnpm} install --prod --frozen-lockfile  (in out/stage/app)`);
  const r = spawnSync(`${pnpm} install --prod --frozen-lockfile`, { cwd: APP, stdio: 'inherit', shell: true });
  if (r.status !== 0) fail('production install failed');
  for (const f of ['pnpm-lock.yaml', 'pnpm-workspace.yaml']) fs.rmSync(path.join(APP, f), { force: true });
  if (fs.existsSync(path.join(APP, 'node_modules', 'electron')))
    fail('electron (a dev dependency) got into the staged node_modules');
  // The build of the pages takes these into renderer/dist/: the packages themselves are not shipped (docs/answers-05-s10.md §2.5).
  for (const d of ['xterm', 'addon-fit', 'addon-webgl'])
    if (fs.existsSync(path.join(APP, 'node_modules', '@xterm', d)))
      fail(`@xterm/${d} (a dev dependency) got into the staged node_modules`);
  // So their licence goes with the app in the notices, with the version that is built in.
  const dev = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).devDependencies;
  const notices = fs.readFileSync(path.join(APP, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
  for (const d of ['@xterm/xterm', '@xterm/addon-webgl'])
    if (!notices.includes(`${d} ${dev[d]}`))
      fail(`THIRD-PARTY-NOTICES.txt does not name ${d} ${dev[d]}, which is in renderer/dist`);
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'verify-layout.cjs'), APP], { stdio: 'inherit' });
  say(`app staged: ${APP}`);
}

async function main(): Promise<void> {
  if (process.platform !== 'win32') fail('Windows only');
  const version = arg('--version', JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version);
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) fail(`bad version: ${version}`);
  await tools();
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  stageElectron(version);
  stageApp(version);
  fs.writeFileSync(
    path.join(OUT, 'identity.json'),
    JSON.stringify({ channel: CHANNEL, product: PRODUCT, display: DISPLAY, aumid: AUMID, version }, null, 2) + '\n',
  );
  if (process.argv.includes('--stage-only')) return say('stage only: installer not built');

  execFileSync(
    process.execPath,
    [
      path.join(ROOT, 'build', 'make-setup.js'),
      '--name',
      PRODUCT,
      '--display',
      DISPLAY,
      '--aumid',
      AUMID,
      '--dataname',
      PRODUCT,
      '--app',
      ELECTRON,
      '--src',
      APP,
      '--out',
      SETUP,
    ],
    { stdio: 'inherit', env: { ...process.env, NSIS_PLUGINDIR: path.dirname(PINNED.winshell.file) } },
  );
  const size = (fs.statSync(SETUP).size / 1048576).toFixed(1);
  say(`installer: ${SETUP}  ${size} MB  sha256 ${sha256(SETUP)}`);
}

main().catch((e) => fail(String((e && e.stack) || e)));
