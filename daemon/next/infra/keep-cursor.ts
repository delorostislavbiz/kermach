// Infrastructure (plan 7.1; in infra/ since plan 03 S7.8 — it works on xterm objects): resizing the screen copy
// without losing the cursor place.
// Ported from daemon/daemon.js (rowCells, keepCursor, keepCursorNow, keepBottom): the logic is verbatim, the Russian
// comments and ticket numbers are kept. The only change: `log` is a parameter instead of a module-level function.
// Unit tests: test/unit/core/keep-cursor.test.mts runs the same cases on this module and on the legacy text.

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
   * Сколько клеток ряда y занято до переноса: вся ширина, кроме случая «широкий знак не влез и ушёл в следующий ряд».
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
   * Сменить размер копии экрана и вернуть курсор на прежнее место в длинной строке (t451) — как keepCursor окна (src\renderer\terminal.js),
   * там подробности. Иначе снимок для окна, которое подключается заново, ставит курсор у правого края.
   * В колбэке пустой записи — после разбора уже пришедшего вывода (t465). Смена высоты на Windows — низ экрана на месте, как у окна (t1181).
   * Смена ширины на Windows (t1851, угол окна) — как у окна (terminal.js), там подробности: видимые ряды без переноса, keepBottom, внизу один пустой ряд.
   * `to` — новый размер (число — новая высота).
   */
  function keepCursor(term: Term, resize: () => void, to?: () => Size): void {
    term.write('', () => {
      // t2059 (d865): исключение в колбэке term.write останавливает разбор вывода в @xterm/headless 6.0.0 — копия экрана вкладки застыла бы навсегда.
      // Поэтому здесь ловим всё. Размер меняется ровно один раз: сбой до resize — меняем его здесь, после — не повторяем.
      let done = false;
      const once = (): void => {
        if (done) return;
        done = true;
        resize();
      };
      try {
        keepCursorNow(term, once, to);
      } catch (e) {
        try {
          log(
            `копия экрана: сбой при смене размера (${e instanceof Error ? e.message : e}) — курсор не выровнен, разбор вывода идёт дальше`,
          );
        } catch {
          // a failing logger must not stop the screen copy either (as in legacy)
        }
        if (!done) {
          try {
            once();
          } catch {
            /* размер не сменился: следующая смена размера его поправит */
          }
        }
      }
    });
  }

  function keepCursorNow(term: Term, resize: () => void, to?: () => Size): void {
    const before = term.buffer.active;
    if (before.type !== 'normal' || term.modes.originMode) return resize();
    // Число — новая высота при той же ширине (так зовут пробы t1181), 0 — не трогать.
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
        // ConPTY после смены ширины прижимает текст к низу: внизу один пустой ряд, сверху — ряды из истории.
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
   * Смена высоты на Windows (t1181), как keepBottom окна (src\renderer\terminal.js), там подробности.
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
