// Pure core (plan 03 S7, step 5.11): the size of a tab — the resize from a window, and the redraw jolt of an agent
// whose alternate screen was scrolled not by the program (t1464): the width of the process goes one column down and
// back, and the program draws its frame again. Ported from `resize`, `onAltScroll`, `jolt`, `joltBack` of
// the class Session (gone since plan 03 S7.9) (Russian comments and ticket numbers kept). No clock, no process, no screen.
// Tests: test/unit/core/redraw.test.mts; through the daemon — test/domain/tab.test.mts.
import { logLine, resizePty, resizeScreen, startTimer, type Command } from './commands.ts';
import { JOLT_CALM_MS, JOLT_QUIET_MS, JOLT_STEP_MS } from './state-rules.ts';

/** What the rules of the size read in a tab. */
export interface SizeTab {
  readonly sid: string;
  readonly cols: number;
  readonly rows: number;
  readonly ptyExited: boolean;
}

export interface SizeStep {
  readonly patch: { cols?: number; rows?: number; busyRow?: number; joltCalm?: number };
  readonly actions: readonly Command[];
}

const NONE: SizeStep = { patch: {}, actions: [] };

/** A size from the window: not less than 2×2, whole; the same size — nothing. */
export function resizeStep(t: SizeTab, cols: number, rows: number): SizeStep {
  cols = Math.max(2, Math.floor(cols));
  rows = Math.max(2, Math.floor(rows));
  if (!cols || !rows || (cols === t.cols && rows === t.rows)) return NONE;
  return {
    // The rows moved: the former "interrupted" note may now sit below the old row of the turn line (t648).
    patch: { cols, rows, busyRow: -1 },
    actions: [
      // A size change goes to the journal (d370): it shows whether the height or the width changed at the moment the screen got corrupted (t1464).
      logLine(`терминал ${t.sid}: размер ${t.cols}x${t.rows} → ${cols}x${rows}`),
      // The process has already exited but its exit has not come yet — the pty resize throws, and attach broke off without a snapshot (t88).
      ...(t.ptyExited ? [] : [resizePty(cols, rows, 'log')]),
      resizeScreen(cols, rows),
    ],
  };
}

/** The alternate-screen buffer of the agent scrolled: redraw when the output goes quiet. After a redraw there is a calm period. */
export const altScrollStep = (now: number, joltCalm: number): readonly Command[] =>
  now < joltCalm ? [] : [startTimer('jolt', JOLT_QUIET_MS)];

/**
 * The width of the pty goes one column down and back: the program draws the frame again. The copy of the screen and the windows keep their size.
 * If the process did not accept the size, there is no second half.
 */
export function joltStep(t: SizeTab, now: number): SizeStep {
  if (t.ptyExited || t.cols < 3) return NONE;
  return {
    patch: { joltCalm: now + JOLT_STEP_MS + JOLT_CALM_MS },
    actions: [
      logLine(`терминал ${t.sid}: альтернативный экран сдвинут не программой — перерисовка`),
      resizePty(t.cols - 1, t.rows, 'stop'),
      startTimer('jolt-back', JOLT_STEP_MS),
    ],
  };
}

/** The second half of the redraw: the width of the process goes back. */
export const joltBackStep = (t: SizeTab, now: number): SizeStep => ({
  patch: { joltCalm: now + JOLT_CALM_MS },
  actions: t.ptyExited ? [] : [resizePty(t.cols, t.rows, 'ignore')],
});
