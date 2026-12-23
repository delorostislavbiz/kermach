// The one repeat of the phase `after` (#280, docs/answers-05-s8.md §3.2): the start is made once more on the same data
// folder only when its page read null and nothing was imported, and the two checks of the import are all that failed.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const { EMPTY, emptyStart } = require('../smoke/after-start.cjs') as {
  EMPTY: string;
  emptyStart: (text: string) => boolean;
};

const OPENED = 'ok   after: the project window loads its new page and sets data-ready';
const WIDTH = 'FAIL after: the store has the value changed on the legacy page — null';
const IMPORT = 'FAIL after: the project page imports once, the changed width — {"imported":[],"file":null}';
const result = (...lines: string[]) => [OPENED, ...lines, 'RESULT: FAILED', ''].join('\r\n');

describe('the empty start of the phase after', () => {
  it('is a start with a null read, nothing imported and only the two checks of the import red', () => {
    expect(emptyStart(result('info after: the store at the start of this launch: x', WIDTH, EMPTY, IMPORT))).toBe(true);
  });
  it('is not a null read with the import spent: the phase does not say that nothing was imported', () => {
    expect(emptyStart(result(WIDTH, IMPORT))).toBe(false);
  });
  it('is not a start with another check red', () => {
    expect(emptyStart(result(WIDTH, EMPTY, IMPORT, 'FAIL no error dialogs — boom'))).toBe(false);
  });
  it('is not a start that ended with an error', () => {
    expect(emptyStart(result(WIDTH, EMPTY, 'error: Script failed to execute'))).toBe(false);
  });
  it('is not a start that was killed before its result', () => {
    expect(emptyStart([OPENED, WIDTH, EMPTY, ''].join('\n'))).toBe(false);
    expect(emptyStart('')).toBe(false);
  });
});
