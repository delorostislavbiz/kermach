// "Check for updates" in Settings (t1623). It works only on a press: at program launch it asks and downloads nothing.
// The window sends no addresses and no paths: main remembers the release, the file and the page itself, and the window only asks for the next step.
// The answers are codes, and the window makes the labels in the needed language (renderer/next/src/shared/settings/).
// Download and install are possible only from an installed program on Windows (installLocations + canInstall): app.isPackaged does not
// tell these apart, since a working copy from sources looks the same. Others get a number and a link to the release page.
// Probes set the API address by calling setProbeApi from their own code: it cannot be turned on from outside the process, and this file reads no environment variables (t1634).
import { net, shell } from './adapters/electron/update-net-shell.ts';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as sender from './sender.ts';
// The waits of the check and the download (API_WAIT, STALL_WAIT) run on Effect's clock since Migration 04 S7, on its
// held runner: plain timers, as in 1.1.1.
import * as clock from './main-clock.ts';

const REPO = 'delorostislavbiz/kermach';
const API = `https://api.github.com/repos/${REPO}/releases?per_page=100`;
const PAGE_DEFAULT = `https://github.com/${REPO}/releases`;
const USER_AGENT = 'Kermach';
const SETUP = 'Kermach-Setup.exe';
const API_WAIT = 20000;
const API_MAX = 8 * 1024 * 1024;
/** How long to wait for the next chunk of the file, ms. */
const STALL_WAIT = 60000;
const FILE_MAX = 2 * 1024 * 1024 * 1024;

/**
 * The number from a tag: v1.0.3 and 1.0.1-mac fit, another suffix does not (such a tag is not counted as a release).
 * @param {any} tag @returns {number[] | null}
 */
function parseVersion(tag: any): number[] | null {
  const m = /^v?(\d+(?:\.\d+)*)(?:-mac)?$/i.exec(String(tag || '').trim());
  return m ? m[1]!.split('.').map(Number) : null;
}

/** A part-by-part number comparison: 1.0.10 is newer than 1.0.9. @param {number[]} a @param {number[]} b */
function compareVersions(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** The release file for this system. Windows has Kermach-Setup.exe, Mac has .dmg, and other systems have no releases. @param {any} rel @param {string} platform */
function assetFor(rel: any, platform: string) {
  const list = Array.isArray(rel && rel.assets) ? rel.assets : [];
  if (platform === 'win32') return list.find((a: any) => a && a.name === SETUP) || null;
  if (platform === 'darwin') return list.find((a: any) => a && /\.dmg$/i.test(String(a.name))) || null;
  return null;
}

/**
 * The newest release for the system. releases/latest does not work: the latest one may be another system's release.
 * @param {any} releases @param {string} platform
 * @returns {{ version: string, parts: number[], page: string, asset: any } | null}
 */
function pickRelease(
  releases: any,
  platform: string,
): { version: string; parts: number[]; page: string; asset: any } | null {
  let best: { version: string; parts: number[]; page: string; asset: any } | null = null;
  for (const rel of Array.isArray(releases) ? releases : []) {
    if (!rel || rel.draft || rel.prerelease) continue;
    const parts = parseVersion(rel.tag_name);
    // A -mac tag is the Mac release (D-030): Windows ignores it by the tag, whatever files it carries.
    if (platform === 'win32' && /-mac$/i.test(String(rel.tag_name || '').trim())) continue;
    const asset = assetFor(rel, platform);
    if (!parts || !asset) continue;
    if (!best || compareVersions(parts, best.parts) > 0)
      best = { version: parts.join('.'), parts, page: pageOf(rel.html_url), asset };
  }
  return best;
}

/**
 * Where downloading is allowed from. The first file address is only our repository's releases: https://github.com/<REPO>/releases/…
 * Redirects (first = false) may also go to *.githubusercontent.com: GitHub itself leads there from the release address (t1650).
 * @param {any} url @param {boolean} [first]
 */
function downloadAllowed(url: any, first: boolean = true) {
  try {
    const u = new URL(String(url));
    const host = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (!first && host.endsWith('.githubusercontent.com')) return true;
    if (host !== 'github.com') return false;
    return !first || u.pathname.startsWith(`/${REPO}/releases/`);
  } catch {
    return false;
  }
}

/** The address leads to our repository's pages. A similar name (kermach-evil) does not pass. @param {any} url */
function pageAllowed(url: any) {
  try {
    const u = new URL(String(url));
    const base = `/${REPO}`;
    return (
      u.protocol === 'https:' &&
      u.hostname.toLowerCase() === 'github.com' &&
      !u.port &&
      !u.username &&
      !u.password &&
      (u.pathname === base || u.pathname.startsWith(`${base}/`))
    );
  } catch {
    return false;
  }
}

/** The release page: a foreign address in the answer is replaced by the general releases page. @param {any} url */
const pageOf = (url: any) => (pageAllowed(url) ? String(url) : PAGE_DEFAULT);

/** A path for comparison: letter case and a trailing slash do not matter. @param {string} p */
const samePath = (p: string) => path.win32.normalize(String(p)).replace(/\\+$/, '').toLowerCase();

/**
 * This program was installed by the installer: the system is Windows and the exe folder equals the InstallLocation of one of the registry entries.
 * @param {{ platform: string, execDir: string, locations: string[] }} o
 */
function canInstall(o: { platform: string; execDir: string; locations: string[] }) {
  if (o.platform !== 'win32' || !o.execDir) return false;
  const want = samePath(o.execDir);
  return o.locations.some((l) => !!l && samePath(l) === want);
}

/**
 * The InstallLocation of the HKCU …\Uninstall entries with the publisher Kermach (kermach-setup.nsi writes it). A trial build's entry name
 * is its own (--name), so we do not look at the name; an entry of a foreign program with the same folder does not enable the button.
 * PowerShell and not reg.exe: reg.exe output is in the OEM encoding, and a user folder with Cyrillic letters would not match.
 * @returns {Promise<string[]>}
 */
function installLocations(): Promise<string[]> {
  const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.Publisher -eq 'Kermach' } | ForEach-Object { $_.InstallLocation }`;
  return new Promise((resolve) => {
    execFile(
      (require('./processes') as typeof import('./processes.ts')).POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { encoding: 'utf8', windowsHide: true, timeout: 15000 },
      (err, out) => {
        if (err) log(`обновление: реестр не прочитан: ${err.message}`);
        resolve(
          err
            ? []
            : String(out)
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean),
        );
      },
    );
  });
}

let log: (m: string) => void = () => {};
let dataDir = '';
/** The release from the last check. */
let last: { version: string; page: string; asset: any; installable: boolean } | null = null;
/** The download in progress. */
let busy: { cancel: () => void } | null = null;
/** The downloaded and verified file and the release it came from. */
let ready: { file: string; sha: string; version: string; digest: string } | null = null;
/** A new check removed the downloaded file, while a window may still ask about installing this file (t1647). */
let superseded = false;
/** What download() and install() answer: `{ ok: true }`, or `{ error }` with the reason (contract/ipc/app.ts). */
type Done = import('./update-net.ts').DownloadDone;
/** The installer launch in progress: two calls in a row wait for one launch. */
let installing: Promise<Done> | null = null;
/** The installer is already running: the program is about to close, and a second launch is not needed. */
let launched = false;
/** The windows where Settings may ask about installing the downloaded file: they downloaded it, or the check answered "already downloaded" (t1648). */
const holders = new Set<number>();
/** The window the download runs from: only it can cancel it (t1648). */
let busyOwner = 0;

const updatesDir = () => path.join(dataDir, 'updates');
const current = () => require('../package.json').version;
/** The probe's API address. While it is set, the download address check is lifted. The ordinary program does not set it: the window and the settings cannot reach it. */
let probeApi = '';
/** For probe code only. An empty string restores the real address and the check. @param {string} url */
const setProbeApi = (url: string) => {
  probeApi = String(url || '');
};
const apiUrl = () => probeApi || API;
const urlOk = (u: string, first = true) => !!probeApi || downloadAllowed(u, first);

/** Removes what was downloaded earlier. It does not touch anything during a download. */
function dropOld() {
  if (busy) return;
  ready = null;
  try {
    fs.rmSync(updatesDir(), { recursive: true, force: true });
  } catch (e) {
    log(`обновление: старый файл не удалён: ${e}`);
  }
}

/** The downloaded file came from this release: the same number and the same checksum. @param {{ version: string, asset: any, installable: boolean } | null} rel */
const fileFits = (rel: { version: string; asset: any; installable: boolean } | null) =>
  !!ready &&
  !!rel &&
  rel.installable &&
  ready.version === rel.version &&
  ready.digest === String(rel.asset.digest || '');

/**
 * Remembers the check result. A check that did not reach GitHub does not come here: it says nothing about the file, and a window may ask about installing it.
 * A verified file of the same release stays: another window could ask about installing it. Everything else is removed.
 * @param {{ version: string, page: string, asset: any, installable: boolean } | null} rel @returns {boolean} this release's file is already downloaded
 */
function settle(rel: { version: string; page: string; asset: any; installable: boolean } | null): boolean {
  last = rel;
  launched = false;
  if (fileFits(rel)) return true;
  if (!installing) {
    if (ready) superseded = true;
    dropOld();
  }
  return false;
}

/**
 * The updater's network (main/update-net.ts, Migration 04 S7): the Updater service on ElectronNet. In the app process it is
 * MainRuntime's, acquired after ready (decision 11); without MainRuntime (the update smoke, a probe) the same layer runs on
 * the held runner of main-clock.ts.
 * @returns {import('./update-net').Updater['Service']}
 */
function updater(): import('./update-net.ts').Updater['Service'] {
  const u = require('./update-net') as typeof import('./update-net.ts');
  return clock.readyServiceOf(
    u.Updater,
    u.UpdaterLayer,
    u.netLayer((o) => net.request(o) as unknown as import('./update-net.ts').NetRequest),
    'held',
  );
}

/** @param {string} url @returns {Promise<{ status: number, headers: Record<string, any>, body: string }>} */
function getText(url: string): Promise<{ status: number; headers: Record<string, any>; body: string }> {
  return updater().getText(url, {
    userAgent: USER_AGENT,
    accept: 'application/vnd.github+json',
    waitMs: API_WAIT,
    maxBytes: API_MAX,
  });
}

/**
 * A check on a press. The answer: { state: 'latest' | 'new' | 'none', current, version?, canInstall?, fetched? } or { state: 'error', kind: 'net' | 'limit' | 'http' | 'bad', code? }.
 * @param {{ platform?: string, locations?: string[] }} [o] only for probes: the window cannot reach them (the IPC handler calls check() with no argument).
 * platform: process.platform cannot be replaced for the whole process, since themes depend on it.
 * locations: the InstallLocation list instead of the registry read, so a probe run from a source tree can be "installed"; canInstall still compares it with the real process.execPath.
 */
async function check(o: { platform?: string; locations?: string[] } = {}) {
  const platform = o.platform || process.platform;
  const cur = current();
  // Channel "next" (plan 5.3): no in-app update. The stable release would be offered as an "update" otherwise;
  // experimental builds come as GitHub pre-releases and are installed by hand.
  if (require('../daemon/protocol').CHANNEL === 'next') {
    log('update: off in channel next');
    return { state: 'none', current: cur };
  }
  let r: { status: number; headers: Record<string, any>; body: string };
  try {
    r = await getText(apiUrl());
  } catch (e) {
    log(`обновление: запрос не прошёл: ${e instanceof Error ? e.message : e}`);
    return { state: 'error', kind: 'net', current: cur };
  }
  if (r.status === 429 || (r.status === 403 && String(r.headers['x-ratelimit-remaining']) === '0')) {
    log(`обновление: лимит GitHub, код ${r.status}`);
    return { state: 'error', kind: 'limit', current: cur };
  }
  if (r.status !== 200) {
    log(`обновление: GitHub ответил кодом ${r.status}`);
    return { state: 'error', kind: 'http', code: r.status, current: cur };
  }
  let list;
  try {
    list = JSON.parse(r.body);
  } catch {
    list = null;
  }
  if (!Array.isArray(list)) {
    log('обновление: ответ GitHub не список выпусков');
    return { state: 'error', kind: 'bad', current: cur };
  }
  const best = pickRelease(list, platform);
  const here = parseVersion(cur) || [0];
  if (!best) {
    settle(null);
    log(`обновление: выпуска для ${platform} нет`);
    return { state: 'none', current: cur };
  }
  if (compareVersions(best.parts, here) <= 0) {
    settle(null);
    log(`обновление: последняя версия ${cur} (новейший выпуск ${best.version})`);
    return { state: 'latest', current: cur, version: best.version };
  }
  const installable =
    platform === 'win32' &&
    canInstall({
      platform,
      execDir: path.dirname(process.execPath),
      locations: o.locations ?? (await installLocations()),
    });
  const fetched = settle({ version: best.version, page: best.page, asset: best.asset, installable });
  log(
    `обновление: есть ${best.version}, сейчас ${cur}, установка из программы: ${installable ? 'да' : 'нет'}, уже скачана: ${fetched ? 'да' : 'нет'}`,
  );
  return { state: 'new', current: cur, version: best.version, canInstall: installable, fetched };
}

/**
 * Downloads the release file and checks SHA-256 against assets[].digest. An unverified file lies under the name .part and does not become the exe.
 * The answer: { ok: true } or { error: 'busy' | 'nofile' | 'url' | 'net' | 'http' | 'cancel' | 'nodigest' | 'digest' }.
 * @param {(pct: number) => void} progress
 * @returns {Promise<{ ok?: boolean, error?: string }>}
 */
function download(progress: (pct: number) => void): Promise<Done> {
  if (busy) return Promise.resolve({ error: 'busy' });
  if (!last || !last.installable) return Promise.resolve({ error: 'nofile' });
  // This release is already downloaded, for example from another window. Downloading again would erase the file whose installation that window asks about.
  if (fileFits(last)) return Promise.resolve({ ok: true });
  const { asset, version } = last;
  superseded = false;
  launched = false;
  const url = String(asset.browser_download_url || '');
  if (!urlOk(url)) {
    log(`обновление: адрес скачивания отклонён: ${url.slice(0, 200)}`);
    return Promise.resolve({ error: 'url' });
  }
  ready = null;
  try {
    fs.rmSync(updatesDir(), { recursive: true, force: true });
    fs.mkdirSync(updatesDir(), { recursive: true });
  } catch (e) {
    log(`обновление: папка не готова: ${e}`);
    return Promise.resolve({ error: 'net' });
  }
  const part = path.join(updatesDir(), `${SETUP}.part`);
  const out = fs.createWriteStream(part);
  const hash = crypto.createHash('sha256');
  // The request, the stall watchdog and the checks are main/update-net.ts (download); the part file's end is here.
  let ended = false;
  const d = updater().download({
    url,
    userAgent: USER_AGENT,
    stallMs: STALL_WAIT,
    fileMax: FILE_MAX,
    digest: String(asset.digest || ''),
    size: Number(asset.size) || 0,
    out,
    hash,
    urlOk: (to) => urlOk(to, false),
    log,
    progress,
    after: (error, sha) => {
      ended = true;
      busy = null;
      if (error) {
        try {
          fs.rmSync(part, { force: true });
        } catch (e) {
          log(`обновление: файл не удалён: ${e}`);
        }
        log(`обновление: скачивание ${version} не вышло: ${error}`);
        return { error };
      }
      const file = path.join(updatesDir(), SETUP);
      try {
        fs.renameSync(part, file);
        ready = { file, sha: String(sha), version, digest: String(asset.digest || '') };
      } catch (e) {
        log(`обновление: файл не переименован: ${e}`);
        try {
          fs.rmSync(part, { force: true });
        } catch {}
        return { error: 'net' };
      }
      log(`обновление: ${version} скачана, сумма совпала`);
      return { ok: true };
    },
  });
  if (!ended) busy = { cancel: d.cancel };
  return d.done;
}

/** Cancel of the download in progress: the file is deleted. */
function cancel() {
  if (busy) busy.cancel();
}

/** The checksum of the file on disk. @param {string} file @returns {Promise<string>} */
function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (c) => h.update(c))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });
}

/**
 * The installer launch after a confirmation in the window. /S /CLOSEAPP: silently, and the installer itself shuts this program down and starts the new version.
 * Before the launch the checksum is computed again: the file could have changed while the person read the question.
 * Two calls give one launch. The answer: { ok: true } or { error: 'stale' | 'nofile' | 'digest' | 'run' }; stale means another release came out, and the old file is not run.
 * @returns {Promise<{ ok?: boolean, error?: string }>}
 */
function install(): Promise<Done> {
  if (launched) return Promise.resolve({ ok: true });
  if (!installing)
    installing = runInstaller().finally(() => {
      installing = null;
      releaseIfFree();
    });
  return installing;
}

/** @returns {Promise<{ ok?: boolean, error?: string }>} */
async function runInstaller(): Promise<Done> {
  if (superseded) return { error: 'stale' };
  // The file finished downloading after a check that found another release.
  if (ready && !fileFits(last)) {
    log(`обновление: файл версии ${ready.version} не запущен: последняя проверка нашла другой выпуск`);
    dropOld();
    return { error: 'stale' };
  }
  if (!ready || !last || !last.installable) return { error: 'nofile' };
  const { file, sha } = ready;
  let now = '';
  try {
    now = await sha256(file);
  } catch (e) {
    log(`обновление: файл не прочитан: ${e}`);
    return { error: 'nofile' };
  }
  // While the checksum was being computed, another window could find a new release.
  if (!fileFits(last)) {
    log('обновление: файл не запущен: пока считалась сумма, проверка нашла другой выпуск');
    dropOld();
    return { error: 'stale' };
  }
  if (now !== sha) {
    ready = null;
    try {
      fs.rmSync(file, { force: true });
    } catch {}
    log('обновление: файл изменился после сверки, удалён');
    return { error: 'digest' };
  }
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve) => {
    let child: import('child_process').ChildProcess;
    try {
      child = spawn(file, ['/S', '/CLOSEAPP'], { detached: true, stdio: 'ignore', env, windowsHide: true });
    } catch (e) {
      log(`обновление: установщик не запустился: ${e}`);
      resolve({ error: 'run' });
      return;
    }
    child.once('error', (e) => {
      log(`обновление: установщик не запустился: ${e.message}`);
      resolve({ error: 'run' });
    });
    child.once('spawn', () => {
      child.unref();
      launched = true;
      ready = null;
      log(`обновление: установщик запущен, номер ${child.pid}`);
      resolve({ ok: true });
    });
  });
}

/** The release page from the last check in an ordinary browser. The window sends no address. */
async function openPage() {
  const page = last ? last.page : PAGE_DEFAULT;
  if (!pageAllowed(page)) return { error: 'url' };
  await shell.openExternal(page);
  log(`обновление: открыта страница ${page}`);
  return { ok: true };
}

/**
 * The downloaded file (about 120 MB) is needed by nobody: no window asks about it. It is deleted at once and not at the next check (t1648).
 * It does not touch a download in progress, an installer launch in progress and the file of a launched installer.
 */
function releaseIfFree() {
  if (holders.size || busy || installing || launched || !ready) return;
  log(`обновление: «Настройки» закрыты без установки, файл ${ready.version} удалён`);
  dropOld();
}

/** The window no longer asks about installing: Settings or the window itself was closed. @param {number} id */
function release(id: number) {
  holders.delete(id);
  releaseIfFree();
}

/** The window may ask about installing the file. When the window is closed, the mark is removed. @param {Electron.WebContents} wc */
function hold(wc: Electron.WebContents) {
  if (holders.has(wc.id)) return;
  holders.add(wc.id);
  wc.once('destroyed', () => release(wc.id));
}

let registered = false;

/** Called by settings.register. @param {{ dataDir: string, log: (m: string) => void }} c */
function register(c: { dataDir: string; log: (m: string) => void }) {
  if (registered) return;
  registered = true;
  dataDir = c.dataDir;
  log = c.log;
  // The update channels (group app, contract/ipc/app.ts) go through main's IPC adapter (Migration 04 S6).
  const serveApp = (require('./ipc/adapter') as typeof import('./ipc/adapter.ts')).part('app');
  serveApp('update:check', async (e) => {
    if (!sender.allowed(e, 'update:check')) return sender.refused();
    const r = await check();
    if (r.state === 'new' && r.fetched && !e.sender.isDestroyed()) hold(e.sender);
    return r;
  });
  serveApp('update:download', (e) => {
    if (!sender.allowed(e, 'update:download')) return sender.refused();
    const wc = e.sender;
    // The window was closed: there is no one to show the download to and no one to confirm the installation with.
    const gone = () => cancel();
    wc.once('destroyed', gone);
    const start = download((pct) => {
      if (!wc.isDestroyed())
        (require('./ipc/adapter') as typeof import('./ipc/adapter.ts')).emit(wc, 'update:progress', pct);
    }).then((r) => {
      if (!wc.isDestroyed()) {
        wc.removeListener('destroyed', gone);
        if (r.ok) hold(wc);
      }
      return r;
    });
    if (busy && busyOwner === 0) {
      busyOwner = wc.id;
      start.finally(() => {
        busyOwner = 0;
      });
    }
    return start;
  });
  // Download cancel and the closing of Settings: the window will no longer ask about installing, and the unneeded file is deleted (t1648).
  serveApp('update:cancel', (e) => {
    if (!sender.allowed(e, 'update:cancel')) return sender.refused();
    if (busyOwner === e.sender.id) cancel();
    release(e.sender.id);
    return {};
  });
  serveApp('update:install', (e) => (sender.allowed(e, 'update:install') ? install() : sender.refused()));
  serveApp('update:open', (e) => (sender.allowed(e, 'update:open') ? openPage() : sender.refused()));
}

export {
  register,
  check,
  download,
  cancel,
  install,
  openPage,
  parseVersion,
  compareVersions,
  pickRelease,
  downloadAllowed,
  pageAllowed,
  canInstall,
  installLocations,
  setProbeApi,
};
