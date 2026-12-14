// Infrastructure (plan 03 S3): what the daemon takes from its own process and machine — the protocol version and the
// pipe name for the log, its pid, the two secrets made at the start, the key file, a folder check, the default
// folder, the wrapper scripts. One service, so that the daemon program itself names no `process`, `os` or `fs`, and
// a domain test runs it with plain values (test/domain/harness.ts).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Context } from 'effect';
import * as platform from '../../src/platform.ts';
import { CWD_WAIT_MS } from '../core/create-refusal.ts';
import { attempt, orElse } from './safe.ts';

export interface HostApi {
  readonly protocolVersion: number;
  /** The pipe, for the log line only: the pipe itself belongs to PipeServer. */
  readonly pipeName: string;
  readonly pid: number;
  /** The end of the first log line: the mode, the folder and the parent process, in Russian words. */
  readonly about: string;
  /** The channel key of this run. Never logged. */
  readonly key: string;
  /** The key of the hook receiver of this run. Never logged. */
  readonly hookToken: string;
  /** Write the channel key for the clients (`writeKeyWith`). Called only after the pipe is taken, before serving. */
  readonly writeKey: (key: string) => KeyWrite;
  /**
   * 'ok' — the folder exists; 'slow' — a network folder did not answer in CWD_WAIT_MS; anything else — it does not
   * exist. Never blocks the daemon (t1301).
   */
  readonly dirState: (dir: string) => Promise<string>;
  /** The folder of a tab that named none. */
  readonly defaultCwd: () => string;
  readonly home: string;
  /** Full paths of the wrapper scripts (claude-statusline.js, codex-hook.js) that are not on disk. */
  readonly missingScripts: () => readonly string[];
  /** The pipe is taken and the daemon serves: a failure of one command must no longer end the process. */
  readonly serving: () => void;
}

export class Host extends Context.Service<Host, HostApi>()('kermach/Host') {}

/**
 * Whether the folder exists, without stopping the daemon (t1301), as in daemon.js. A network path (\\host, //host, \\?\UNC\) is checked in a short
 * child process, and we wait for the answer no longer than CWD_WAIT_MS: an `fs.promises.stat` that hangs on a network path holds a libuv pool
 * thread for ~20 s, `process.exit` waits for it at exit, and four such tabs take the whole pool — the asynchronous fs of the daemon
 * stands in a queue. A child process costs 40–50 ms per tab, so it is used only for a network path; a mapped network drive letter
 * goes the fast way.
 */
export const dirStateWith =
  (probe: DirProbe) =>
  (dir: string): Promise<string> => {
    if (!/^[\\/]{2}/.test(dir))
      return probe.isDir(dir).then(
        (yes) => (yes ? 'ok' : 'none'),
        () => 'none',
      );
    return new Promise((resolve) => {
      probe.child(dir, (err) => resolve(!err ? 'ok' : err.killed ? 'slow' : 'none'));
    });
  };

/** The two ways to look at a folder: in this process, and in a child process with the limit of CWD_WAIT_MS. */
export interface DirProbe {
  /** `fs.promises.stat`: is it a folder. Rejects when there is nothing at the path. */
  readonly isDir: (dir: string) => Promise<boolean>;
  /** A short child process that looks at the folder. `done(null)` — a folder; `killed` — the limit came first. */
  readonly child: (dir: string, done: (err: { readonly killed?: boolean } | null) => void) => void;
}

/** The real ways; `limitMs` — how long the child process may take. */
export const liveDirProbeWith = (limitMs: number): DirProbe & { readonly limitMs: number } => ({
  limitMs,
  isDir: (dir) => fs.promises.stat(dir).then((st) => st.isDirectory()),
  child: (dir, done) => {
    const code = 'process.exit(require("fs").statSync(process.argv[1]).isDirectory() ? 0 : 2)';
    execFile(
      process.execPath,
      ['-e', code, dir],
      {
        timeout: limitMs,
        killSignal: 'SIGKILL',
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      },
      (err) => done(err),
    );
  },
});

export const liveDirProbe = liveDirProbeWith(CWD_WAIT_MS);

export const dirState = dirStateWith(liveDirProbe);

/**
 * The codes with which Windows refuses `rename` over a file that another process holds for a moment: the window that
 * reads the key (scripts/probe-key-rename.cjs: one reader in a loop fails 3 of 4 first tries with EPERM), an antivirus.
 * The same three codes graceful-fs retries. Any other code fails at once.
 */
export const KEY_RETRY_CODES: ReadonlySet<string> = new Set(['EPERM', 'EACCES', 'EBUSY']);
/** How long the retries of one key write may take in all (answers r32 §1). */
export const KEY_RETRY_MS = 2000;
/** The first pause between two tries; each next one is twice as long, at most KEY_PAUSE_MAX_MS. */
export const KEY_PAUSE_MS = 10;
export const KEY_PAUSE_MAX_MS = 500;

/** What a key write does on disk; the live one is `liveKeyFs`, a unit test gives its own. */
export interface KeyFs {
  readonly write: (file: string, data: string) => void;
  readonly rename: (from: string, to: string) => void;
  readonly remove: (file: string) => void;
  /** The names in the folder of the key file. */
  readonly list: (dir: string) => readonly string[];
  readonly alive: (pid: number) => boolean;
  /** Blocks: nothing is served yet, the dispatcher starts only after the key is on disk. */
  readonly sleep: (ms: number) => void;
  readonly now: () => number;
}

/** What a key write did. */
export interface KeyWrite {
  /** `null` — the key is on disk; otherwise the reason it is not, `<file>: <code>`. */
  readonly fail: string | null;
  /** How many renames were tried: more than one — Windows refused some, and the journal says so. */
  readonly tries: number;
  /** The code of the last refused try; '' when none was refused. */
  readonly code: string;
}

const codeOf = (e: unknown): string => (e as NodeJS.ErrnoException)?.code || String(e);

/**
 * The key file of this run on disk (D-013). First the temporary files of daemons that are no longer alive are removed
 * (`daemon.key.<pid>.tmp`, left by a write that failed before this fix). Then `<file>.<pid>.tmp` is written and renamed
 * over the key file; a rename that fails with a code of KEY_RETRY_CODES is tried again after a growing pause, for
 * KEY_RETRY_MS in all. A write that fails removes its temporary file.
 */
export const writeKeyWith =
  (k: KeyFs) =>
  (file: string, pid: number, key: string): KeyWrite => {
    const dir = path.dirname(file);
    const base = path.basename(file);
    // A folder that cannot be read: nothing to clean, the write below says what is wrong.
    for (const n of orElse(() => k.list(dir), [] as readonly string[])) {
      const m = n.startsWith(`${base}.`) && /^(\d+)\.tmp$/.exec(n.slice(base.length + 1));
      if (!m || Number(m[1]) === pid || k.alive(Number(m[1]))) continue;
      // A leftover that cannot be removed now is tried again at the next start.
      attempt(() => k.remove(path.join(dir, n)));
    }
    const tmp = `${file}.${pid}.tmp`;
    const start = k.now();
    let pause = KEY_PAUSE_MS;
    let tries = 0;
    let code = '';
    try {
      k.write(tmp, key);
      for (;;) {
        try {
          tries++;
          k.rename(tmp, file);
          return { fail: null, tries, code };
        } catch (e) {
          code = codeOf(e);
          if (!KEY_RETRY_CODES.has(code) || k.now() - start + pause > KEY_RETRY_MS) throw e;
          k.sleep(pause);
          pause = Math.min(pause * 2, KEY_PAUSE_MAX_MS);
        }
      }
    } catch (e) {
      // The code of the write is what the journal needs; a temporary file that cannot go is removed at the next start.
      attempt(() => k.remove(tmp));
      return { fail: `${file}: ${codeOf(e)}`, tries, code: codeOf(e) };
    }
  };

const pauseCell = new Int32Array(new SharedArrayBuffer(4));

export const liveKeyFs: KeyFs = {
  write: (file, data) => fs.writeFileSync(file, data, { mode: 0o600 }),
  rename: (from, to) => fs.renameSync(from, to),
  remove: (file) => fs.rmSync(file, { force: true }),
  list: (dir) => fs.readdirSync(dir),
  alive: (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      // EPERM: the process is there, it is not ours to signal.
      return codeOf(e) === 'EPERM';
    }
  },
  sleep: (ms) => void Atomics.wait(pauseCell, 0, 0, ms),
  now: () => Date.now(),
};

export function liveHost(o: {
  readonly protocolVersion: number;
  readonly pipeName: string;
  readonly keyFile: string;
  readonly scripts: string;
  readonly key: string;
  readonly hookToken: string;
  readonly serving: () => void;
}): HostApi {
  return {
    protocolVersion: o.protocolVersion,
    pipeName: o.pipeName,
    pid: process.pid,
    // A getter: process.uptime() is read when the line «слушаю» is written, after the pipe and the key — how long the
    // process lived until it served (D-014: a hold before the daemon's code shows here as a large number).
    get about() {
      return `режим ${(process as any).type || 'node'}, папка ${process.cwd()}, родитель ${process.ppid}, процесс жил ${Math.round(process.uptime() * 1000)} мс`;
    },
    key: o.key,
    hookToken: o.hookToken,
    /**
     * The channel key goes to the file only when the pipe is already ours: a surplus daemon with EADDRINUSE does not get here and does not overwrite the key of another.
     * Through a temporary file: a client cannot read half of it. 0o600 — on a Mac others cannot read it; on Windows the rights come from the data folder.
     * The retry and the cleanup of temporary files are in writeKeyWith (D-013).
     */
    writeKey: (key) => writeKeyWith(liveKeyFs)(o.keyFile, process.pid, key),
    /** The folder is checked without a synchronous call (t1301): existsSync on a switched-off network host held the whole daemon for 21 s. */
    dirState,
    defaultCwd: () => platform.defaultCwd({ platform: process.platform, env: process.env, home: os.homedir() }),
    home: os.homedir(),
    missingScripts: () =>
      ['claude-statusline.js', 'codex-hook.js'].map((n) => path.join(o.scripts, n)).filter((f) => !fs.existsSync(f)),
    serving: o.serving,
  };
}
