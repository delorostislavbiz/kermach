// @ts-check
// Где у демона данные, канал, папка терминала по умолчанию и как зовут node — в зависимости от системы (t222-Б).
// Чистые функции: система и окружение — параметрами, поэтому ветку macOS проверяет на Windows spikes\t222-mac\unit\check.js.
// Ветка Windows отдаёт ровно то, что было до t222-Б.

const path = require('path');

/** Предел длины пути unix-сокета на macOS — 104 байта с нулём в конце. */
const SOCK_MAX = 103;

/**
 * Папка данных. Windows — %APPDATA%\Kermach (нет APPDATA — домашняя папка), macOS — ~/Library/Application Support/Kermach (t1304).
 * name 'TERMINALUS' — старая папка, из которой переезжают.
 * @param {{ platform: string, env: NodeJS.ProcessEnv, home: string, name?: string }} o
 */
function dataDir({ platform, env, home, name = 'Kermach' }) {
  if (platform === 'darwin') return path.posix.join(home, 'Library', 'Application Support', name);
  return path.join(env.APPDATA || home, name);
}

/**
 * Какую папку данных брать (t1304). Порядок: папка data рядом с exe (портативный режим, без переезда) → Kermach →
 * старая TERMINALUS, если есть только она (move — переехать, когда её никто не держит) → Kermach.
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
 * Канал к демону. Windows — именованный канал на пользователя; у портативной папки — свой, с хэшем её пути,
 * чтобы портативная копия и установленная не делили демон (t1304). Остальные — файл сокета в папке данных:
 * путь полный, иначе демон и окно, запущенные из разных папок, искали бы разные файлы. Длиннее предела — в /tmp.
 * name — приставка имени: 'terminalus' — канал демона до t1307, его клиент ищет, пока старый демон не перезапустится.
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
 * the next daemon writes «упал: …» and leaves with code 1).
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
 * Переменная программы (t1307): KERMACH_<имя>, нет её — TERMINALUS_<имя>. Старое имя остаётся у вкладок,
 * открытых демоном или окном до переименования: из них работают kermach, хуки и строка состояния.
 * @param {NodeJS.ProcessEnv} env @param {string} name без приставки, например 'PIPE' @returns {string | undefined}
 */
function envOf(env, name) {
  const v = env[`KERMACH_${name}`];
  return v !== undefined ? v : env[`TERMINALUS_${name}`];
}

/**
 * Папка терминала, когда окно её не прислало. Windows — %USERPROFILE%, нет его — C:\; остальные — домашняя папка.
 * @param {{ platform: string, env: NodeJS.ProcessEnv, home: string }} o
 */
function defaultCwd({ platform, env, home }) {
  if (platform === 'win32') return env.USERPROFILE || 'C:\\';
  return home;
}

/** Имя файла node в PATH. @param {string} platform */
const nodeFile = (platform) => (platform === 'win32' ? 'node.exe' : 'node');

/**
 * Один аргумент команды строки состояния Claude, как его разбирает оболочка (t241). Чистая функция: система — параметром.
 * Windows — как было: двойные кавычки, `\` → `/`. Иначе — sh: одинарные кавычки, `'` → `'\''`; внутри них `$`, обратная кавычка,
 * `"` и `\` оболочка не трогает, путь доходит как есть.
 * @param {string} platform
 * @param {string} p
 */
function shellArg(platform, p) {
  if (platform === 'win32') return `"${p.replace(/\\/g, '/')}"`;
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

/**
 * Начало команды строки состояния Claude — что запускает claude-statusline.js (t239). Чистая функция: система, PATH и Electron — параметрами.
 * Не Windows и демон внутри Electron: свой бинарник программы как Node — `ELECTRON_RUN_AS_NODE=1 '<execPath>'`; Node человека не нужен
 * (Claude на Mac ставится без него). Иначе (Windows, демон под обычным node) — поиск node в PATH (у Claude может быть другой PATH),
 * не нашёл — просто node; Windows — ровно та строка, что была до t239. Пути — через shellArg.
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
