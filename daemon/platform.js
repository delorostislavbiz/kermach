// @ts-check
// Where the daemon keeps its data, the pipe, the default terminal folder, and what node is called — depending on the system (t222-B).
// Pure functions: the system and the environment are parameters, so spikes\t222-mac\unit\check.js tests the macOS branch on Windows.
// The Windows branch returns exactly what it did before t222-B.

const path = require('path');

/** Limit of a unix socket path on macOS — 104 bytes including the trailing zero. */
const SOCK_MAX = 103;

/**
 * The data folder. Windows — %APPDATA%\Kermach (no APPDATA: the home folder), macOS — ~/Library/Application Support/Kermach (t1304).
 * name 'TERMINALUS' is the old folder that is moved from.
 * @param {{ platform: string, env: NodeJS.ProcessEnv, home: string, name?: string }} o
 */
function dataDir({ platform, env, home, name = 'Kermach' }) {
  if (platform === 'darwin') return path.posix.join(home, 'Library', 'Application Support', name);
  return path.join(env.APPDATA || home, name);
}

/**
 * Which data folder to use (t1304). The order: a data folder next to the exe (portable mode, no move) → Kermach →
 * the old TERMINALUS, if only that one exists (move — to be moved when nobody holds it) → Kermach.
 * @param {{ platform: string, env: NodeJS.ProcessEnv, home: string, execPath: string, exists: (f: string) => boolean, channel?: string }} o
 * @returns {{ dir: string, portable: boolean, move: { from: string, to: string } | null }}
 */
function pickDataDir({ platform, env, home, execPath, exists, channel = '' }) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const portable = p.join(p.dirname(execPath), 'data');
  if (execPath && exists(portable)) return { dir: portable, portable: true, move: null };
  // Channel "next" (plan 5.3): its own folder, and it never takes over the old TERMINALUS folder.
  if (channel) return { dir: dataDir({ platform, env, home, name: appName(channel) }), portable: false, move: null };
  const dir = dataDir({ platform, env, home });
  const old = dataDir({ platform, env, home, name: 'TERMINALUS' });
  if (exists(dir) || !exists(old)) return { dir, portable: false, move: null };
  return { dir: old, portable: false, move: { from: old, to: dir } };
}

/**
 * The channel to the daemon. Windows — a named pipe per user; a portable folder gets its own, with a hash of its path,
 * so that a portable copy and an installed one do not share a daemon (t1304). Other systems — a socket file in the data folder:
 * the path is absolute, otherwise a daemon and a window started from different folders would look for different files. Longer than the limit: in /tmp.
 * name is the name prefix: 'terminalus' is the daemon pipe before t1307, which the client looks for until the old daemon restarts.
 * @param {{ platform: string, user: string, dataDir: string, portable?: boolean, name?: string }} o
 */
function pipePath({ platform, user, dataDir: dir, portable = false, name = 'kermach' }) {
  if (platform === 'win32') {
    if (!portable) return `\\\\.\\pipe\\${name}-${user}`;
    const id = require('crypto').createHash('sha1').update(path.win32.resolve(dir).toLowerCase()).digest('hex').slice(0, 12);
    return `\\\\.\\pipe\\${name}-${user}-p${id}`;
  }
  const p = path.posix.join(dir, 'daemon.sock');
  return Buffer.byteLength(p) <= SOCK_MAX ? p : `/tmp/${name}-${user}.sock`;
}

/**
 * The package.json of the app, from the disk. Not `require`: the bundler puts a `require`d package.json of the
 * repository inside dist/daemon-next.cjs, and the bundled daemon of an installed Kermach-Next then took the stable
 * pipe and data folder (found 07.12.2026). Both daemon/ and dist/ are one level below the package.json of the app.
 * @returns {any}
 */
function readOwnPackage() {
  return JSON.parse(require('fs').readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
}

/**
 * Does this code lie in an installed app (`resources\app`). The same sign by which daemon/client.js ignores
 * KERMACH_DAEMON_ENTRY. @param {string} dir the folder of the code @returns {boolean}
 */
function isInstalled(dir) {
  return /[\\/]resources[\\/]app[\\/]/i.test(dir + path.sep);
}

/**
 * Build channel (plan 5.3). '' is the stable app; 'next' is the experimental build with its own install folder, data
 * dir and daemon pipe. [kermach-next] D-012 (docs/divergence-register.md, docs/answers-03-r30.md §3, §4). The order:
 *
 *   1. the command line of a daemon (`--channel next|stable`, daemon/channel-arg.js), when its entry took one;
 *   2. in a source tree only: KERMACH_CHANNEL (dev runs; a value other than 'next' means stable);
 *   3. the "channel" field of the own package.json, read from the disk (written by the installer staging). A file
 *      without the field, or with another value, is the stable app.
 *
 * An installed app never reads KERMACH_CHANNEL: nothing in the environment of the user or of a tab may send it to
 * the pipe and the data folder of the other app. In an installed app the command line and the file must agree.
 * A file that cannot be read or parsed is an error with code 'channel', never "stable": on 04–07.12.2026 a daemon
 * that read the wrong file took the stable pipe and data folder.
 * @param {NodeJS.ProcessEnv} env
 * @param {() => any} [readPackage]
 * @param {{ installed?: boolean, arg?: '' | 'next' | 'stable' }} [o] for tests: instead of the folder of this file and
 *   of what daemon/channel-arg.js took
 * @returns {'' | 'next'}
 */
function channelOf(env, readPackage = readOwnPackage, o = {}) {
  const installed = o.installed !== undefined ? o.installed : isInstalled(__dirname);
  const arg = o.arg !== undefined ? o.arg : require('./channel-arg').get();
  /** @returns {'' | 'next'} */
  const ofFile = () => {
    let pkg;
    try {
      pkg = readPackage();
    } catch (e) {
      const why = String((e && /** @type {any} */ (e).message) || e).split('\n')[0];
      throw Object.assign(new Error(`cannot read package.json: ${why}`), { code: 'channel' });
    }
    return pkg && pkg.channel === 'next' ? 'next' : '';
  };
  if (arg) {
    const named = arg === 'next' ? 'next' : '';
    if (installed) {
      const own = ofFile();
      if (own !== named) {
        const say = (/** @type {string} */ c) => c || 'stable';
        throw Object.assign(
          new Error(`the command line names the channel ${say(named)}, package.json names ${say(own)}`),
          { code: 'channel' },
        );
      }
    }
    return named;
  }
  const v = env.KERMACH_CHANNEL;
  if (!installed && v !== undefined) return v === 'next' ? 'next' : '';
  return ofFile();
}

/** What a process of a working tree says when nobody named its channel (the wording of docs/answers-03-r30-2.md §2). */
const UNNAMED = 'из рабочего дерева канал не задан: KERMACH_CHANNEL=next или stable';

/**
 * [kermach-next] D-012, the working-tree rule (docs/answers-03-r30-2.md §2). A working tree of this branch has no
 * "channel" field, so by `channelOf` it is the stable app; started with nothing in its environment, its window and
 * its daemon would take `kermach-<user>` and `%APPDATA%\Kermach` — on the machine of a user of the stable app, the
 * pipe and the data folder of his live agents. So a process of a working tree that would work out the stable pipe
 * or the stable data folder by itself refuses, unless somebody named the channel in words: KERMACH_CHANNEL is `next`
 * or `stable`, or the command line of a daemon carries `--channel`.
 *
 * Not affected: an installed app (no field is the stable app, as before); a process whose channel came out as
 * `next`; a process given both names, KERMACH_PIPE and KERMACH_DATA (tests, a start by hand). One of the two names
 * is not enough: the other one would still be the stable one.
 * @param {NodeJS.ProcessEnv} env
 * @param {'' | 'next'} channel what `channelOf` answered
 * @param {{ installed?: boolean, arg?: '' | 'next' | 'stable' }} [o] for tests, as in `channelOf`
 * @returns {boolean} true — the process must refuse
 */
function unnamedStable(env, channel, o = {}) {
  const installed = o.installed !== undefined ? o.installed : isInstalled(__dirname);
  const arg = o.arg !== undefined ? o.arg : require('./channel-arg').get();
  if (installed || channel !== '' || arg) return false;
  const v = env.KERMACH_CHANNEL;
  if (v === 'next' || v === 'stable') return false;
  return !(envOf(env, 'PIPE') && envOf(env, 'DATA'));
}

/**
 * Throws the error of `unnamedStable` (code 'channel', like the other channel errors: the window shows it and quits,
 * the next daemon writes the "crashed" line to its journal and leaves with code 1).
 * @param {NodeJS.ProcessEnv} env @param {'' | 'next'} channel
 * @param {{ installed?: boolean, arg?: '' | 'next' | 'stable' }} [o]
 */
function assertChannelNamed(env, channel, o = {}) {
  if (unnamedStable(env, channel, o)) throw Object.assign(new Error(UNNAMED), { code: 'channel' });
}

/** Folder and product name for a channel. @param {string} channel @returns {string} */
function appName(channel) { return channel === 'next' ? 'Kermach-Next' : 'Kermach'; }

/** Daemon pipe name prefix for a channel. @param {string} channel @returns {string} */
function pipeName(channel) { return channel === 'next' ? 'kermach-next' : 'kermach'; }

/**
 * A program variable (t1307): KERMACH_<name>, else TERMINALUS_<name>. The old name stays in tabs
 * opened by the daemon or the window before the rename: kermach, the hooks and the status line run from them.
 * @param {NodeJS.ProcessEnv} env @param {string} name without the prefix, for example 'PIPE' @returns {string | undefined}
 */
function envOf(env, name) {
  const v = env[`KERMACH_${name}`];
  return v !== undefined ? v : env[`TERMINALUS_${name}`];
}

/**
 * The terminal folder when the window did not send one. Windows — %USERPROFILE%, else C:\; other systems — the home folder.
 * @param {{ platform: string, env: NodeJS.ProcessEnv, home: string }} o
 */
function defaultCwd({ platform, env, home }) {
  if (platform === 'win32') return env.USERPROFILE || 'C:\\';
  return home;
}

/** The file name of node in PATH. @param {string} platform */
const nodeFile = (platform) => (platform === 'win32' ? 'node.exe' : 'node');

/**
 * One argument of the Claude status-line command, as the shell parses it (t241). A pure function: the system is a parameter.
 * Windows — as before: double quotes, `\` → `/`. Otherwise sh: single quotes, `'` → `'\''`; inside them the shell leaves `$`, the backtick,
 * `"` and `\` alone, so the path arrives as it is.
 * @param {string} platform
 * @param {string} p
 */
function shellArg(platform, p) {
  if (platform === 'win32') return `"${p.replace(/\\/g, '/')}"`;
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

/**
 * The start of the Claude status-line command — what runs claude-statusline.js (t239). A pure function: the system, PATH and Electron are parameters.
 * Not Windows and the daemon inside Electron: the program's own binary as Node — `ELECTRON_RUN_AS_NODE=1 '<execPath>'`; the user's Node is not needed
 * (Claude on Mac is installed without it). Otherwise (Windows, a daemon under plain node) — look for node in PATH (Claude may have a different PATH),
 * and if it is not found, plain node; on Windows exactly the string it was before t239. Paths go through shellArg.
 * @param {{ platform: string, pathEnv?: string, execPath?: string, electron?: boolean, exists?: (f: string) => boolean }} o
 */
function nodeCommand({ platform, pathEnv = '', execPath = '', electron = false, exists = (f) => require('fs').existsSync(f) }) {
  if (platform !== 'win32' && electron && execPath) return `ELECTRON_RUN_AS_NODE=1 ${shellArg(platform, execPath)}`;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const file = nodeFile(platform);
  for (const d of pathEnv.split(p.delimiter)) {
    if (d && exists(p.join(d, file))) return shellArg(platform, p.join(d, file));
  }
  return 'node';
}

module.exports = { channelOf, unnamedStable, assertChannelNamed, UNNAMED, isInstalled, appName, pipeName, dataDir, pickDataDir, pipePath, envOf, defaultCwd, nodeFile, nodeCommand, shellArg, SOCK_MAX };
