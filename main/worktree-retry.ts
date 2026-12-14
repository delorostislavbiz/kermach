// The retry of a busy folder in main/worktree.js remove() (Migration 04 S7, docs/main-design.md §5) on Effect's clock
// (main/main-clock.ts; its held runner: the wait keeps a CLI process alive, as 1.1.1's setTimeout did): tabs that were just stopped release the folder not at once (t1083), so EBUSY or EPERM is tried
// again up to BUSY_TRIES times in all, BUSY_WAIT_MS apart, as in 1.1.1. git's own limits (GIT_MS, GIT_ADD_MS) stay
// the timeout of execFile, which kills git itself.
import { heldRunner, sleepMs, type Runner } from './main-clock.ts';

/** How many times the rename is tried in all. */
export const BUSY_TRIES = 10;
/** The wait between two tries, ms. */
export const BUSY_WAIT_MS = 300;

const codeOf = (e: unknown): unknown => (e && typeof e === 'object' && 'code' in e ? e.code : undefined);

/**
 * Runs op (a synchronous rename); a busy folder is tried again. null — it went through; else why: the error's code,
 * or the error itself when it has none (the text of 1.1.1's «папка занята: …»).
 */
export async function retryBusy(op: () => void, runner: Runner = heldRunner()): Promise<{ why: unknown } | null> {
  for (let i = 0; ; i++) {
    try {
      op();
      return null;
    } catch (e) {
      const code = codeOf(e);
      if ((code === 'EBUSY' || code === 'EPERM') && i < BUSY_TRIES - 1) {
        await sleepMs(runner, BUSY_WAIT_MS);
        continue;
      }
      return { why: code || e };
    }
  }
}
