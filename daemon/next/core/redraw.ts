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

/** Размер от окна: не меньше 2×2, целый; тот же размер — ничего. */
export function resizeStep(t: SizeTab, cols: number, rows: number): SizeStep {
  cols = Math.max(2, Math.floor(cols));
  rows = Math.max(2, Math.floor(rows));
  if (!cols || !rows || (cols === t.cols && rows === t.rows)) return NONE;
  return {
    // Ряды сдвинулись: прежнее «interrupted» может встать ниже старого ряда строки хода (t648).
    patch: { cols, rows, busyRow: -1 },
    actions: [
      // Смена размера — в журнал (d370): по нему видно, менялась ли высота или ширина в момент порчи экрана (t1464).
      logLine(`терминал ${t.sid}: размер ${t.cols}x${t.rows} → ${cols}x${rows}`),
      // Процесс уже вышел, а exit ещё не пришёл — resize у pty бросает ошибку, и attach обрывался без снимка (t88).
      ...(t.ptyExited ? [] : [resizePty(cols, rows, 'log')]),
      resizeScreen(cols, rows),
    ],
  };
}

/** Буфер альтернативного экрана агента прокрутился: перерисовать, когда вывод затихнет. После перерисовки — покой. */
export const altScrollStep = (now: number, joltCalm: number): readonly Command[] =>
  now < joltCalm ? [] : [startTimer('jolt', JOLT_QUIET_MS)];

/**
 * Ширина pty на столбец меньше и обратно: программа рисует кадр заново. Копия экрана и окна размер не меняют.
 * Процесс не принял размер — второй половины нет.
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
