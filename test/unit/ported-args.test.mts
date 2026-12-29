// A row of the table of the ported checks (test/golden/ported.cjs): its name and its command line.
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import path from 'node:path';

const { idOf, argsOf } = createRequire(import.meta.url)('../golden/ported-args.cjs');
const entry = path.join('dir', 't-warm-tab', 'win.js');

describe('ported checks: the row', () => {
  it('its name, and its arguments: the language for Electron only, the daemon file when it takes one', () => {
    const row = ['t-warm-tab', 'electron', 'win.js', 'ru', 'wide'];
    expect(idOf(row)).toBe('t-warm-tab/win.js');
    expect(argsOf(row, { dir: 'dir', daemon: '' })).toEqual(['--lang=ru', entry]);
    expect(argsOf(['t-warm-tab', 'node', 'win.js', 'ru'], { dir: 'dir', daemon: 'd.js' })).toEqual([
      entry,
      '--daemon',
      'd.js',
    ]);
  });
});
