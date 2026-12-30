// A row of the table of the ported checks (test/golden/ported.cjs): its name and its command line.
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import path from 'node:path';

const { idOf, argsOf, unknownOf } = createRequire(import.meta.url)('../golden/ported-args.cjs');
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
  it('a name of no row is told: a run of it would check nothing and be green', () => {
    const rows = [
      ['t-warm-tab', 'electron', 'win.js'],
      ['t2059-safe', 'node', 'settings.js'],
    ];
    expect(unknownOf(rows, ['t-warm-tab', 't2059-safe/settings.js'])).toEqual([]);
    expect(unknownOf(rows, ['t-worm-tab', 't2059-safe/gone.js'])).toEqual(['t-worm-tab', 't2059-safe/gone.js']);
  });
});
