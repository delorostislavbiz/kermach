// @ts-check
// Where a program (claude, codex) lives: one function for the tabs (terminals.js) and the Codex limits (codex-limits.js, t71).
// Two copies could drift apart: the Codex tab would open while the limits said "not installed".
const fs = require('fs');
const os = require('os');
const path = require('path');
// Where else to look outside Windows besides PATH (t222-B): Homebrew on Apple Silicon and Intel.
const { UNIX_EXTRA } = require('./os-rules');

/**
 * cmd.exe: ComSpec, and without it the full path from SystemRoot (t1276). Windows also looks for a short name in the current folder:
 * a cmd.exe planted in the project folder would run instead of the real one.
 * @param {NodeJS.ProcessEnv} [env]
 */
function cmdExe(env = process.env) {
  return env.ComSpec || process.env.ComSpec || path.join(env.SystemRoot || process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
}

/** @type {{ file: string, pre: string[] } | null} */
let gitFound = null;

/**
 * git by full path, once per process (t1280): execFile('git') with the project's cwd on Windows would run a git.exe or git.cmd from the project folder.
 * If not found, not the short name either (t1281): for a person without Git it would also find a fake in the project folder. A path inside the
 * program's own file cannot exist, so the launch fails with ENOENT, as before without Git. A miss is not remembered: once Git is installed, it will be found.
 * @returns {{ file: string, pre: string[] }}
 */
function gitExe() {
  if (!gitFound) gitFound = findProgram('git');
  return gitFound || { file: path.join(process.execPath, 'git'), pre: [] };
}

/**
 * For execFile: the short 'git' becomes the full path (gitExe), everything else stays as it is.
 * @param {string} file @param {string[]} args @returns {[string, string[]]}
 */
function fullGit(file, args) {
  if (file !== 'git') return [file, args];
  const g = gitExe();
  return [g.file, [...g.pre, ...args]];
}

/**
 * First <name>.exe, then <name>.cmd (an npm install, which cmd.exe runs).
 * It is searched in PATH, then in ~\.local\bin (the native Claude Code build) and %APPDATA%\npm.
 * The environment is a parameter: the limits probe replaces PATH, USERPROFILE and APPDATA to remove the real Codex from the search.
 * Outside Windows (t222-B) it is a file <name> with no extension, executable, in PATH, then in ~/.local/bin, /opt/homebrew/bin, /usr/local/bin.
 * @param {string} name @param {NodeJS.ProcessEnv} [env] @param {string} [platform] the system; the parameter lets a probe test the macOS branch on Windows
 * @returns {{ file: string, pre: string[] } | null}
 */
function findProgram(name, env = process.env, platform = process.platform) {
  if (platform !== 'win32') return findUnix(name, env);
  // The environment copy is a plain object: the PATH key in it may be spelled Path.
  const dirs = (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  dirs.push(path.join(env.USERPROFILE || os.homedir(), '.local', 'bin'));
  if (env.APPDATA) dirs.push(path.join(env.APPDATA, 'npm'));
  for (const d of dirs) {
    const exe = path.join(d, `${name}.exe`);
    if (fs.existsSync(exe)) return { file: exe, pre: [] };
  }
  for (const d of dirs) {
    const cmd = path.join(d, `${name}.cmd`);
    if (fs.existsSync(cmd)) return { file: cmdExe(env), pre: ['/d', '/c', cmd] };
  }
  return null;
}

/**
 * Searching for many programs at once without blocking the main process (t204): each PATH folder is read once (fs.promises.readdir),
 * and names are matched against an index: 50 asynchronous reads instead of 22 names x 50 folders x 2 extensions of existence checks.
 * The result for each name is the same as findProgram's: .exe in folder order, then .cmd. Outside Windows it is the synchronous findUnix (there are few folders).
 * @param {string[]} names @param {NodeJS.ProcessEnv} [env] @param {string} [platform]
 * @returns {Promise<Map<string, { file: string, pre: string[] } | null>>}
 */
async function findProgramsAsync(names, env = process.env, platform = process.platform) {
  /** @type {Map<string, { file: string, pre: string[] } | null>} */
  const out = new Map();
  if (platform !== 'win32') { for (const n of names) out.set(n, findUnix(n, env)); return out; }
  const dirs = (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  dirs.push(path.join(env.USERPROFILE || os.homedir(), '.local', 'bin'));
  if (env.APPDATA) dirs.push(path.join(env.APPDATA, 'npm'));
  // File names in lower case: existsSync on Windows is case-insensitive.
  const seen = await Promise.all(dirs.map((d) => fs.promises.readdir(d).then((l) => new Set(l.map((x) => x.toLowerCase())), () => new Set())));
  for (const name of names) {
    const low = name.toLowerCase();
    let found = null;
    const i = seen.findIndex((set) => set.has(`${low}.exe`));
    if (i >= 0) found = { file: path.join(dirs[i], `${name}.exe`), pre: [] };
    else {
      const j = seen.findIndex((set) => set.has(`${low}.cmd`));
      if (j >= 0) found = { file: cmdExe(env), pre: ['/d', '/c', path.join(dirs[j], `${name}.cmd`)] };
    }
    out.set(name, found);
  }
  return out;
}

/** Outside Windows: the PATH separator is a colon; a folder rather than a file, and a file without the execute permission, are not a program. @param {string} name @param {NodeJS.ProcessEnv} env */
function findUnix(name, env) {
  const dirs = (env.PATH || '').split(':').filter(Boolean);
  dirs.push(path.join(env.HOME || os.homedir(), '.local', 'bin'), ...UNIX_EXTRA);
  for (const d of dirs) {
    const f = path.join(d, name);
    try {
      if (!fs.statSync(f).isFile()) continue;
      fs.accessSync(f, fs.constants.X_OK);
      return { file: f, pre: [] };
    } catch {}
  }
  return null;
}

/**
 * The tail of a "not found" message: what was searched for. On Windows it says there is no claude.exe and claude.cmd in PATH, as before t222-B.
 * @param {string[]} names @param {string} [platform]
 */
function notFound(names, platform = process.platform) {
  // require is here (t258): find-program loads early, while i18n pulls in settings and plugins when called.
  const i18n = require('./i18n');
  if (platform === 'win32') return i18n.t('find.notWin', 'нет {list} в PATH', { list: names.map((c) => `${c}.exe и ${c}.cmd`).join(', ') });
  return i18n.t('find.notUnix', 'нет {list} в PATH, ~/.local/bin, {extra}', { list: names.join(', '), extra: UNIX_EXTRA.join(', ') });
}

module.exports = { cmdExe, gitExe, fullGit, findProgram, findProgramsAsync, notFound };
