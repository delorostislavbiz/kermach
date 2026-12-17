// The two sides of the terminal measure (docs/migration-05-measure-desktop.md §10; Migration 05 S6, request 16b), one build:
// `legacy` is both windows on the old pages, `next` is the project window on the new page and the projects window as it was.
// The pure parts are here so that a test can reach them: perf-term.cjs starts the app with the switch of a side, and
// perf-term-main.cjs finds the window of the page and sets the size of the terminal from outside. No product code is changed.
'use strict';

/** The size of the terminal both sides are measured at. */
const WANT = { cols: 120, rows: 30 };
/** The smallest window the program allows for a project (main/project-window.ts: minWidth, minHeight). */
const MIN = { w: 640, h: 400 };

/** The switch `--pages` of a side (main/pages.ts). */
function pagesSwitch(ui) {
  if (ui === 'legacy') return '--pages=legacy';
  if (ui === 'next') return '--pages=projects:legacy,project:next';
  throw new Error(`--ui ${ui}: legacy or next`);
}

/** The project window of either side by its address: renderer/index.html (old) or dist/project.html (new); not the projects window. */
const isProjectPage = (url) => /(?:^|[\\/])(?:index|project)\.html(?:[?#]|$)/.test(String(url));

/** The cell of the terminal from the size of its screen in px and its columns and rows; null when there is nothing to divide. */
function cellOf(screen, size) {
  if (!(size.cols > 0 && size.rows > 0 && screen.w > 0 && screen.h > 0)) return null;
  return { w: screen.w / size.cols, h: screen.h / size.rows };
}

/** The content size of the window that moves the terminal to WANT, or null when it is there. Whole pixels, never under the minimum of the program. */
function sizeStep(have, cell, win) {
  if (have.cols === WANT.cols && have.rows === WANT.rows) return null;
  const move = (want, got, px) => {
    const d = Math.round((want - got) * px);
    return d === 0 && want !== got ? Math.sign(want - got) : d;
  };
  return {
    w: Math.max(MIN.w, win.w + move(WANT.cols, have.cols, cell.w)),
    h: Math.max(MIN.h, win.h + move(WANT.rows, have.rows, cell.h)),
  };
}

module.exports = { WANT, MIN, pagesSwitch, isProjectPage, cellOf, sizeStep };
