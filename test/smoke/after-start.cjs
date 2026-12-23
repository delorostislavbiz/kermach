// The one repeat of the phase `after` of run-pages.cjs (#280, docs/answers-05-s8.md §3.2).
'use strict';

/** The line of pages-next.cjs: the page read null and nothing was imported, so the import is still to come. */
const EMPTY = 'info after: the page read null and nothing was imported';
/** The checks that such a start fails. */
const OWN = [
  'FAIL after: the store has the value changed on the legacy page',
  'FAIL after: the project page imports once, the changed width',
];

/**
 * Whether the start that wrote `text` may be made once more: it came to its result, it said that it read null and that
 * nothing was imported, and nothing else is wrong in it.
 * @param {string} text the result file of the start
 */
function emptyStart(text) {
  const lines = text.split(/\r?\n/);
  return (
    lines.includes(EMPTY) &&
    lines.some((l) => l.startsWith('RESULT: ')) &&
    !lines.some((l) => l.startsWith('error:') || (l.startsWith('FAIL ') && !OWN.some((own) => l.startsWith(own))))
  );
}

module.exports = { EMPTY, emptyStart };
