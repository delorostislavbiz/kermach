// A rename over a file that another process holds for a moment. Windows refuses it with one of RETRY_CODES: a reader of the
// file, an antivirus, an indexer. The same three codes graceful-fs retries. Any other code fails at once.
import fs from 'node:fs';

export const RETRY_CODES: ReadonlySet<string> = new Set(['EPERM', 'EACCES', 'EBUSY']);
/** The first pause between two tries; each next one is twice as long, at most PAUSE_MAX_MS. */
export const PAUSE_MS = 10;
export const PAUSE_MAX_MS = 500;
/** How long a write that has no later chance may wait in all: at the start of the daemon and at its end. */
export const HELD_MS = 500;

export const codeOf = (e: unknown): string => (e as NodeJS.ErrnoException)?.code || String(e);

export interface RenameFs {
  readonly rename: (from: string, to: string) => void;
  /** Blocks the thread. */
  readonly sleep: (ms: number) => void;
  readonly now: () => number;
}

/** What the tries came to. */
export interface Renamed {
  readonly tries: number;
  /** The code of the last refused try; '' when none was refused. */
  readonly code: string;
  /** Why the file is not in its place; `null` — it is. */
  readonly error: unknown;
}

/** Rename, and while the file is held try again after a growing pause, for `ms` in all. */
export function renameHeld(k: RenameFs, from: string, to: string, ms: number): Renamed {
  const start = k.now();
  let pause = PAUSE_MS;
  let code = '';
  for (let tries = 1; ; tries++) {
    try {
      k.rename(from, to);
      return { tries, code, error: null };
    } catch (e) {
      code = codeOf(e);
      if (!RETRY_CODES.has(code) || k.now() - start + pause > ms) return { tries, code, error: e };
      k.sleep(pause);
      pause = Math.min(pause * 2, PAUSE_MAX_MS);
    }
  }
}

const pauseCell = new Int32Array(new SharedArrayBuffer(4));

export const liveRenameFs: RenameFs = {
  rename: (from, to) => fs.renameSync(from, to),
  sleep: (ms) => void Atomics.wait(pauseCell, 0, 0, ms),
  now: () => Date.now(),
};

/** The same for a caller that waits for an error: throws the error of the last try. */
export function renameWaiting(from: string, to: string, k: RenameFs = liveRenameFs): void {
  const r = renameHeld(k, from, to, HELD_MS);
  if (r.error !== null) throw r.error;
}
