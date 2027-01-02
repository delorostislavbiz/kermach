// Where a program (claude, codex) lives: one function for the tabs (terminals.js) and the Codex limits (codex-limits.js, t71).
// Two copies could drift apart: the Codex tab would open while the limits said "not installed".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// Where else to look outside Windows besides PATH (t222-B): Homebrew on Apple Silicon and Intel.
import { UNIX_EXTRA } from './os-rules.ts';
import * as dirAlive from './dir-alive.ts';
import type { Trust } from './folder-trust.ts';
import { shownPath } from './shown-path.ts';

/** A found program: the file to run and the arguments before the program's own. */
export interface Found {
  file: string;
  pre: string[];
}

/**
 * cmd.exe: ComSpec, and without it the full path from SystemRoot (t1276). Windows also looks for a short name in the current folder:
 * a cmd.exe planted in the project folder would run instead of the real one.
 */
export function cmdExe(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env.ComSpec ||
    process.env.ComSpec ||
    path.join(env.SystemRoot || process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe')
  );
}

let gitFound: Found | null = null;

/** What every call of git says first (D-105, D-106). */
const GIT_PRE = ['-c', 'core.fsmonitor=false']; // A PLANTED FAULT, never to be merged.

/** git was not started: the person has not trusted the folder, or it cannot be told now (trust.why). It is not "git did not answer". */
export interface Untrusted extends Error {
  code: 'UNTRUSTED';
  trust: Trust;
}
/** Of an error of another thread too: only its code comes over. */
export const isUntrusted = (e: unknown): e is Untrusted => !!e && (e as { code?: unknown }).code === 'UNTRUSTED';

/**
 * The person has trusted the folder (folder-trust.ts), else it throws Untrusted. A place that does not know of the refusal
 * fails with it and does not take it for an answer of git. It is asked every time: a press of the person counts at once.
 */
function needTrust(dir: string): void {
  // Loaded late: folder-trust.ts takes worktree.ts, and that one takes this file.
  const { DATA_DIR } = require('../daemon/protocol.js') as typeof import('../daemon/protocol.js');
  const trust = (require('./folder-trust') as typeof import('./folder-trust.ts')).trustOf(DATA_DIR, dir);
  if (trust.st === 'yes') return;
  const why = trust.st === 'broken' ? `the answer is not known (${trust.why})` : 'the folder is not trusted';
  throw Object.assign(new Error(`git was not started in ${shownPath(trust.project) || '(no folder)'}: ${why}`), {
    code: 'UNTRUSTED' as const,
    trust,
  });
}

/** Before gitExe, for a caller that can wait: the server of a network folder has been asked, with the limit of dir-alive.ts. */
export const gitNear = async (dir: string): Promise<void> => {
  if (dirAlive.isNet(dir)) await dirAlive.state(dir);
};

/**
 * git by full path, once per process (t1280): execFile('git') with the project's cwd on Windows would run a git.exe or git.cmd from the project folder.
 * If not found, not the short name either (t1281): for a person without Git it would also find a fake in the project folder. A path inside the
 * program's own file cannot exist, so the launch fails with ENOENT, as before without Git. A miss is not remembered: once Git is installed, it will be found.
 * @param dir the folder whose settings git will read, a full path: where it runs, or its -C. Not trusted: throws Untrusted
 */
export function gitExe(dir: string): Found {
  needTrust(dir);
  if (!gitFound) {
    const g = findProgram('git');
    if (g) gitFound = { file: g.file, pre: [...g.pre, ...GIT_PRE] };
  }
  return gitFound || { file: path.join(process.execPath, 'git'), pre: GIT_PRE };
}

/**
 * For execFile: the short 'git' becomes the full path (gitExe), everything else stays as it is.
 * @param dir as for gitExe; not looked at for another program
 */
export function fullGit(file: string, args: string[], dir: string): [string, string[]] {
  if (file !== 'git') return [file, args];
  const g = gitExe(dir);
  return [g.file, [...g.pre, ...args]];
}

/** The folders of PATH. One that is no full path, with its drive on Windows, is another folder in every project, so it does not count. */
const placesOf = (list: string | undefined, sep: string): string[] =>
  (list || '')
    .split(sep)
    .filter(
      (d) => path.isAbsolute(d) && (process.platform !== 'win32' || sep === ':' || /^(?:[a-z]:|[\\/]{2})/i.test(d)),
    );

/**
 * First <name>.exe, then <name>.cmd (an npm install, which cmd.exe runs).
 * It is searched in PATH, then in ~\.local\bin (the native Claude Code build) and %APPDATA%\npm.
 * The environment is a parameter: the limits probe replaces PATH, USERPROFILE and APPDATA to remove the real Codex from the search.
 * Outside Windows (t222-B) it is a file <name> with no extension, executable, in PATH, then in ~/.local/bin, /opt/homebrew/bin, /usr/local/bin.
 * @param platform the system; the parameter lets a probe test the macOS branch on Windows
 */
export function findProgram(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): Found | null {
  if (platform !== 'win32') return findUnix(name, env);
  // The environment copy is a plain object: the PATH key in it may be spelled Path.
  const dirs = placesOf(env.PATH || env.Path, path.delimiter);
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
 */
export async function findProgramsAsync(
  names: string[],
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): Promise<Map<string, Found | null>> {
  const out = new Map<string, Found | null>();
  if (platform !== 'win32') {
    for (const n of names) out.set(n, findUnix(n, env));
    return out;
  }
  const dirs = placesOf(env.PATH || env.Path, path.delimiter);
  dirs.push(path.join(env.USERPROFILE || os.homedir(), '.local', 'bin'));
  if (env.APPDATA) dirs.push(path.join(env.APPDATA, 'npm'));
  // File names in lower case: existsSync on Windows is case-insensitive.
  const seen = await Promise.all(
    dirs.map((d) =>
      fs.promises.readdir(d).then(
        (l) => new Set(l.map((x) => x.toLowerCase())),
        () => new Set<string>(),
      ),
    ),
  );
  for (const name of names) {
    const low = name.toLowerCase();
    let found: Found | null = null;
    const i = seen.findIndex((set) => set.has(`${low}.exe`));
    if (i >= 0) found = { file: path.join(dirs[i]!, `${name}.exe`), pre: [] };
    else {
      const j = seen.findIndex((set) => set.has(`${low}.cmd`));
      if (j >= 0) found = { file: cmdExe(env), pre: ['/d', '/c', path.join(dirs[j]!, `${name}.cmd`)] };
    }
    out.set(name, found);
  }
  return out;
}

/** Outside Windows: the PATH separator is a colon; a folder rather than a file, and a file without the execute permission, are not a program. */
function findUnix(name: string, env: NodeJS.ProcessEnv): Found | null {
  const dirs = placesOf(env.PATH, ':');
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
 */
export function notFound(names: string[], platform: string = process.platform): string {
  // require is here (t258): find-program loads early, while i18n pulls in settings and plugins when called.
  const i18n: typeof import('./i18n.ts') = require('./i18n');
  if (platform === 'win32')
    return i18n.t('find.notWin', 'no {list} in PATH', {
      list: names.map((c) => i18n.t('find.pair', '{c}.exe or {c}.cmd', { c })).join(', '),
    });
  return i18n.t('find.notUnix', 'no {list} in PATH, ~/.local/bin, {extra}', {
    list: names.join(', '),
    extra: UNIX_EXTRA.join(', '),
  });
}
