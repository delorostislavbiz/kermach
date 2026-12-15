// `pnpm start` (Migration 04, part B item 10, docs/answers-04-s10.md §3): build the development build, then start
// Electron from this tree on a sandbox, so that it touches neither the stable app nor an installed Kermach-Next.
//
//   node scripts/start.cjs [electron arguments]
//
// The sandbox, with nothing named:
// - the channel `next` (D-012: a working tree must name its channel). In channel next the window never checks for an
//   update (main/update.ts `check`), never reads or writes the Task Scheduler (plugins/automations/schedule.js
//   `schtasks`) and attaches no automations to tab events (main/app.ts);
// - its own data folder, `.sandbox/data` in this tree (ignored by git), and its own daemon pipe, named after this tree.
//   Given both, the window and its daemon use neither %APPDATA%\Kermach-Next nor the pipe kermach-next-<user>. A data
//   folder of its own also keeps the tray icon, the sound and the notifications off (main/tray.ts, sound.ts, notify.ts).
//   The pipe is the same on every start of one tree, so a second start finds the daemon of the first one: the daemon
//   outlives the window, as in the installed app.
//
// Stable from a tree is possible only by naming it by hand, as before: KERMACH_CHANNEL=stable is passed through, with
// no sandbox, and KERMACH_DATA and KERMACH_PIPE are left as they were given. Any other value of KERMACH_CHANNEL is
// refused here.
//
// KERMACH_START_HIDDEN=1 is for tests only: the app is started through test/smoke/start-hidden.cjs, which never shows
// a window; KERMACH_START_PROBE=<file> makes it write what it found there.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');

/**
 * The variables of the environment that aim a process at a daemon or a tab (test/guard.cjs `AIM_RE`). A start from a
 * tab of a running Kermach inherits some of them; the sandbox drops them all. ELECTRON_RUN_AS_NODE would start Electron
 * as plain Node.
 */
const AIM_RE =
  /^(KERMACH|TERMINALUS)_(DATA|PIPE|CARD|CHANNEL|AUTOSTART|SOUND|HOOK_TOKEN|HOOK_PORT|TAB_KEY|DAEMON_ENTRY)$/;

/** The folder of the sandbox in a tree. */
const sandboxOf = (root) => path.join(root, '.sandbox');

/**
 * The daemon pipe of a tree's sandbox: Windows — a named pipe with a hash of the tree, so two trees never meet;
 * elsewhere — a socket file in the data folder, as the app's own default.
 */
function pipeOf(root, platform, data) {
  if (platform !== 'win32') return path.join(data, 'daemon.sock');
  const id = crypto.createHash('sha1').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 12);
  return `\\\\.\\pipe\\kermach-dev-${id}`;
}

/**
 * What a start does, with nothing run. Pure: a unit test names it (test/unit/start-script.test.mts).
 * @param {{ env: Record<string, string | undefined>, root?: string, platform?: string, node?: string,
 *   electron: string, args?: string[] }} o
 *   env — the environment of the caller; node — the Node that runs the build; electron — the Electron binary.
 * @returns {{ error: string } | { channel: 'next' | 'stable', sandbox: string, data: string, pipe: string,
 *   build: [string, string[]][], electron: { file: string, args: string[], env: Record<string, string> } }}
 *   sandbox, data and pipe are '' for stable named by hand.
 */
function plan(o) {
  const root = o.root || ROOT;
  const platform = o.platform || process.platform;
  const given = o.env.KERMACH_CHANNEL;
  if (given !== undefined && given !== '' && given !== 'next' && given !== 'stable')
    return { error: `KERMACH_CHANNEL=${given}: the channel is next (the default) or stable` };
  const channel = given === 'stable' ? 'stable' : 'next';
  /** @type {Record<string, string>} */
  const env = {};
  for (const [k, v] of Object.entries(o.env)) {
    if (v === undefined || k === 'ELECTRON_RUN_AS_NODE') continue;
    // Stable named by hand keeps the data folder and the pipe it was given, as a start by hand always did.
    if (channel === 'stable' && /^(KERMACH|TERMINALUS)_(DATA|PIPE)$/.test(k)) {
      env[k] = v;
      continue;
    }
    if (AIM_RE.test(k)) continue;
    env[k] = v;
  }
  env.KERMACH_CHANNEL = channel;
  let sandbox = '';
  let data = '';
  let pipe = '';
  if (channel === 'next') {
    sandbox = sandboxOf(root);
    data = path.join(sandbox, 'data');
    pipe = pipeOf(root, platform, data);
    env.KERMACH_DATA = data;
    env.KERMACH_PIPE = pipe;
  }
  const vp = path.join(root, 'node_modules', 'vite-plus', 'bin', 'vp');
  const node = o.node || process.execPath;
  const hidden = env.KERMACH_START_HIDDEN === '1';
  const entry = hidden ? path.join(root, 'test', 'smoke', 'start-hidden.cjs') : root;
  return {
    channel,
    sandbox,
    data,
    pipe,
    // The development build, the same steps as `pnpm run build:dev` (the test holds them equal): dist/, main's source
    // maps, and the new pages of renderer/next/ (Migration 05 S4).
    build: [
      [node, [vp, 'pack']],
      [node, [vp, 'pack', '-F', 'main', '--sourcemap']],
      [node, [vp, 'build', '-c', 'renderer/next/vite.config.ts', '--sourcemap']],
    ],
    electron: { file: o.electron, args: [entry, ...(o.args || [])], env },
  };
}

function main() {
  // Outside Electron, the package `electron` is the path of its binary.
  const electron = /** @type {string} */ (/** @type {unknown} */ (require('electron')));
  const p = plan({ env: process.env, electron, args: process.argv.slice(2) });
  if ('error' in p) {
    process.stderr.write(`start: ${p.error}\n`);
    process.exit(1);
  }
  for (const [file, args] of p.build) {
    const r = spawnSync(file, args, { cwd: ROOT, stdio: 'inherit', windowsHide: true });
    if (r.status !== 0) {
      process.stderr.write(`start: the build failed (${args.slice(1).join(' ')}: exit ${r.status ?? r.signal})\n`);
      process.exit(1);
    }
  }
  if (p.channel === 'next') {
    fs.mkdirSync(p.data, { recursive: true });
    process.stdout.write(`start: channel next, data folder ${p.data}, pipe ${p.pipe}\n`);
  } else {
    process.stdout.write('start: channel stable, named by hand\n');
  }
  const child = spawn(p.electron.file, p.electron.args, { cwd: ROOT, env: p.electron.env, stdio: 'inherit' });
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}

if (require.main === module) main();

module.exports = { plan, AIM_RE };
