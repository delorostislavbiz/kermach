// Infrastructure (plan 7.1; in infra/ since plan 03 S7.8 — it works on xterm objects): resizing the screen copy
// without losing the cursor place.
// Ported from daemon/daemon.js (rowCells, keepCursor, keepCursorNow, keepBottom): the logic is verbatim, the Russian
// comments and ticket numbers are kept. The only change: `log` is a parameter instead of a module-level function.
// Unit tests: test/unit/infra/keep-cursor.test.mts runs the same cases on this module and on the legacy text.

import { attempt } from './safe.ts';

/** xterm objects are used through private fields (`_core._bufferService`), so they are not typed here. */
type Term = any;
type Size = { cols: number; rows: number } | number | null;

export interface KeepCursor {
  rowCells: (b: any, y: number, cols: number) => number;
  keepCursor: (term: Term, resize: () => void, to?: () => Size) => void;
  keepCursorNow: (term: Term, resize: () => void, to?: () => Size) => void;
  keepBottom: (term: Term, resize: () => void) => void;
}

export function makeKeepCursor(log: (line: string) => void): KeepCursor {
  /**
   * How many cells of row y are used before the wrap: the whole width, except when a wide character did not fit and moved to the next row.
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
   * Change the size of the screen copy and put the cursor back in its place in a long line (t451) — like keepCursor of the window (src\renderer\terminal.js),
   * which has the details. Otherwise the snapshot for a window that connects again puts the cursor at the right edge.
   * It runs in the callback of an empty write — after the output that has already come is parsed (t465). A height change on Windows keeps the bottom of the screen in place, as in the window (t1181).
   * A width change on Windows (t1851, a window corner) is like the window (terminal.js), which has the details: visible rows without a wrap, keepBottom, one empty row at the bottom.
   * `to` is the new size (a number is a new height).
   */
  function keepCursor(term: Term, resize: () => void, to?: () => Size): void {
    term.write('', () => {
      // t2059 (d865): an exception in the callback of term.write stops the parsing of output in @xterm/headless 6.0.0 — the screen copy of the tab would freeze for good.
      // So everything is caught here. The size changes exactly once: after a failure before resize we change it here, after a failure past it we do not repeat it.
      let done = false;
      const once = (): void => {
        if (done) return;
        done = true;
        resize();
      };
      try {
        keepCursorNow(term, once, to);
      } catch (e) {
        // A failing logger must not stop the screen copy either (as in legacy).
        attempt(() =>
          log(
            `копия экрана: сбой при смене размера (${e instanceof Error ? e.message : e}) — курсор не выровнен, разбор вывода идёт дальше`,
          ),
        );
        // the size did not change: the next size change will fix it
        if (!done) attempt(once);
      }
    });
  }

  function keepCursorNow(term: Term, resize: () => void, to?: () => Size): void {
    const before = term.buffer.active;
    if (before.type !== 'normal' || term.modes.originMode) return resize();
    // A number is a new height at the same width (probes t1181 call it so), 0 — do not touch.
    const r = process.platform === 'win32' && to ? to() : null;
    const t = typeof r === 'number' ? (r ? { cols: term.cols, rows: r } : null) : r;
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
        // After a width change ConPTY presses the text to the bottom: one empty row at the bottom, rows from the history above.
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
    if (col >= term.cols) return;
    const vy = row - b.baseY;
    if (vy < 0 || vy >= term.rows || (vy === b.cursorY && col === b.cursorX)) return;
    term.write(`\x1b[${vy + 1};${col + 1}H`);
  }

  /**
   * A height change on Windows (t1181), like keepBottom of the window (src\renderer\terminal.js), which has the details.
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
