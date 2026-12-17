// The cursor and size rules of the terminal on the new project page (docs/renderer-inventory.md X2). Ported from the copy of the
// window, renderer/terminal.js (`rowCells`, `keepCursor`, `keepCursorNow`, `keepBottom`, lines 250-345): the logic is verbatim.
// The same functions exist in the daemon's screen copy (daemon/next/infra/keep-cursor.ts); the two copies differ, and this one
// follows the window's:
//   - the platform is a parameter (`win`) here, `WIN` of terminal.js (`/Win/.test(navigator.platform)`) there, `process.platform` in the daemon;
//   - `to` returns an object or null only: the daemon's also takes a number (a new height), the window's never did;
//   - the daemon's `keepCursor` catches a failure of the callback and writes a journal line (t2059); the window's did not.
//     This copy does, as the daemon's (the rule of S6: every callback of `term.write` has its own try/catch), and the line is its own;
//   - the daemon's has `attempt` from infra/safe.ts to call the journal; here a plain try/catch does the same.
// Unit tests: test/unit/infra/keep-cursor.test.mts (third runner `page`, and the window's text against this copy).

/** xterm objects are used through private fields (`_core._bufferService`), so they are not typed here. */
type Term = any;
/** The new size of the terminal, or null when it is not known. */
type Size = { cols: number; rows: number } | null;

export interface KeepCursor {
  rowCells: (b: any, y: number, cols: number) => number;
  keepCursor: (term: Term, resize: () => void, to?: () => Size) => void;
  keepCursorNow: (term: Term, resize: () => void, to?: () => Size) => void;
  keepBottom: (term: Term, resize: () => void) => void;
}

/** @param log the line of the journal @param win the page runs on Windows (ConPTY): the height and the width are kept as the window kept them */
export function makeKeepCursor(log: (line: string) => void, win: boolean): KeepCursor {
  /**
   * How many cells of row y are used before the wrap: the full width, except when a wide character did not fit and went to the next row (as in Orca).
   */
  function rowCells(b: any, y: number, cols: number): number {
    const last = b.getLine(y) && b.getLine(y).getCell(cols - 1);
    const next = b.getLine(y + 1) && b.getLine(y + 1).getCell(0);
    return last &&
      next &&
      b.getLine(y + 1).isWrapped &&
      last.getCode() === 0 &&
      last.getWidth() === 1 &&
      next.getWidth() === 2
      ? cols - 1
      : cols;
  }

  /**
   * Resize and put the cursor back at its old place in a long line (t451). Before reflowing, xterm presses the cursor to the new width,
   * and after narrowing it stood at the right edge instead of after the ">". conpty reflows the line together with the cursor and knows the right place.
   * The cursor is set by ESC[row;columnH inside xterm; nothing goes to the program. The alternate screen is not reflowed, and in DECOM mode the row is counted
   * from the scroll region, so it is left alone there. Probe: spikes\t451-cursor\probe.js.
   * All of it runs in the callback of an empty write (t465): xterm parses a write not at once, and a cursor read before the incoming output was parsed
   * was put where it stood before that output. Probe: spikes\t465-cursor\probe-race.js.
   * A height change on Windows goes through keepBottom (t1181). A width change, alone or together with height (a window corner, t1851): ConPTY does not reflow the visible rows
   * to the new width and redraws the screen at once, while xterm reflowed the long rows (lines, the status line); the extra rows
   * pushed the top of the screen into history, and after the redraw the rows of the Claude Code answer stood twice. So the visible rows
   * are cut to the new width and lose the wrapped flag (they are redrawn anyway), history is reflowed as usual, and the height goes through keepBottom.
   * Only when there are drawn rows under the cursor, as in keepBottom; otherwise the old path. Probe: spikes\t1851-both.
   * `to` is the new size.
   */
  function keepCursor(term: Term, resize: () => void, to?: () => Size): void {
    term.write('', () => {
      // t2059: an exception in the callback of term.write stops the parsing of output of xterm — the tab would freeze for good.
      // So everything is caught here. The size changes exactly once: after a failure before resize it changes here, after a failure past it is not repeated.
      let done = false;
      const once = (): void => {
        if (done) return;
        done = true;
        resize();
      };
      try {
        keepCursorNow(term, once, to);
      } catch (e) {
        // A failing journal must not stop the output either.
        try {
          log(
            `терминал: сбой при смене размера (${e instanceof Error ? e.message : String(e)}) — курсор не выровнен, разбор вывода идёт дальше`,
          );
        } catch {
          // nothing more can be done
        }
        // the size did not change: the next size change will fix it
        if (!done) {
          try {
            once();
          } catch {
            // the size did not change: the next size change will fix it
          }
        }
      }
    });
  }

  function keepCursorNow(term: Term, resize: () => void, to?: () => Size): void {
    const before = term.buffer.active;
    if (before.type !== 'normal' || term.modes.originMode) return resize();
    const t = win && to ? to() : null;
    if (t && t.cols !== term.cols) {
      const buf = term._core._bufferService.buffer;
      let low = term.rows - 1;
      while (low > buf.y && !buf.lines.get(buf.ybase + low).translateToString(true)) low--;
      if (low > buf.y) {
        const fill = buf.getNullCell();
        for (let y = 0; y < term.rows; y++) {
          const ln = buf.lines.get(buf.ybase + y);
          if (!ln) continue;
          ln.isWrapped = false;
          if (t.cols < term.cols) ln.replaceCells(t.cols, term.cols, fill);
        }
        keepBottom(term, resize);
        // After a width change ConPTY presses the text to the bottom: one empty row at the bottom, rows from history above (t1851, the step from 100 to 120 columns).
        let empty = 0;
        while (empty < term.rows - 1 && !buf.lines.get(buf.ybase + term.rows - 1 - empty).translateToString(true))
          empty++;
        const k = Math.min(empty - 1, buf.ybase, term.rows - 2 - buf.y);
        if (k > 0) {
          buf.lines.splice(buf.ybase + term.rows - k, k);
          buf.ybase -= k;
          buf.ydisp = buf.ybase;
          buf.y += k;
        }
        return;
      }
    }
    if (t && t.rows !== term.rows && t.cols === term.cols) return keepBottom(term, resize);
    const cols0 = term.cols;
    let y = before.baseY + before.cursorY;
    let offset = before.cursorX;
    while (y > 0 && before.getLine(y) && before.getLine(y).isWrapped) {
      y--;
      offset += rowCells(before, y, cols0);
    }
    resize();
    if (term.cols === cols0) return;
    const b = term.buffer.active;
    let row = b.baseY + b.cursorY;
    while (row > 0 && b.getLine(row) && b.getLine(row).isWrapped) row--;
    let col = offset;
    while (col >= term.cols && b.getLine(row + 1) && b.getLine(row + 1).isWrapped) {
      col -= rowCells(b, row, term.cols);
      row++;
    }
    // A cursor past the end of the line (after a tail of spaces) is left where xterm put it.
    if (col >= term.cols) return;
    const vy = row - b.baseY;
    if (vy < 0 || vy >= term.rows || (vy === b.cursorY && col === b.cursorX)) return;
    term.write(`\x1b[${vy + 1};${col + 1}H`);
  }

  /**
   * A height change on Windows (t1181). ConPTY holds the bottom of the screen: on shrinking the top rows go into its history, on growing they come back,
   * then it erases the screen and draws it again from the first row. xterm does the same only when the cursor is on the bottom row; in Claude Code the cursor is
   * above the status line, and xterm cut the rows under the cursor and added empty ones at the bottom, so the redraw landed shifted and history
   * rows vanished and repeated. So for the duration of the change the cursor goes to the bottom row, and afterwards back to its old buffer line.
   * The program itself (Claude Code) redraws; ConPTY only takes the terminal cursor (ESC[6n). If it is empty under the cursor, it is a plain
   * shell that nobody will redraw: the change is left as it was, otherwise short cmd output would go into history (spikes\t1181-resize\cmd-probe.js).
   * The cursor is set directly in the buffer, not by writing ESC: the ConPTY redraw can arrive before the write is parsed. Probe: spikes\t1181-resize.
   */
  function keepBottom(term: Term, resize: () => void): void {
    const buf = term._core._bufferService.buffer;
    const line = buf.ybase + buf.y;
    let low = term.rows - 1;
    while (low > buf.y && !buf.lines.get(buf.ybase + low).translateToString(true)) low--;
    buf.y = low > buf.y ? term.rows - 1 : buf.y;
    resize();
    buf.y = Math.max(0, Math.min(term.rows - 1, line - buf.ybase));
  }

  return { rowCells, keepCursor, keepCursorNow, keepBottom };
}
