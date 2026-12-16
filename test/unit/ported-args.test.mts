// A row of the table of the ported checks (test/golden/ported.cjs): its name and its command line. The last column is the
// app's switch `--pages`, for the twins of the window checks on the new pages (docs/renderer-design.md §7.4).
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import path from 'node:path';

const { idOf, argsOf } = createRequire(import.meta.url)('../golden/ported-args.cjs');
const entry = path.join('dir', 't-warm-tab', 'win.js');
const MIXED = 'projects:next,project:legacy';

describe('ported checks: the row', () => {
  it('without pages: as before, no switch', () => {
    const row = ['t-warm-tab', 'electron', 'win.js', 'ru', 'wide'];
    expect(idOf(row)).toBe('t-warm-tab/win.js');
    expect(argsOf(row, { dir: 'dir', daemon: '' })).toEqual(['--lang=ru', entry]);
    expect(argsOf(['t-warm-tab', 'node', 'win.js', 'ru'], { dir: 'dir', daemon: 'd.js' })).toEqual([
      entry,
      '--daemon',
      'd.js',
    ]);
  });
  it('with pages: the switch goes to the check, and the twin has a name of its own', () => {
    const row = ['t-warm-tab', 'electron', 'win.js', 'ru', 'wide', MIXED];
    expect(idOf(row)).toBe(`t-warm-tab/win.js --pages=${MIXED}`);
    expect(argsOf(row, { dir: 'dir', daemon: '' })).toEqual(['--lang=ru', entry, `--pages=${MIXED}`]);
  });
});

describe('ported checks: the row of a project in the Projects window', () => {
  const { rowOf, projectsNext } = createRequire(import.meta.url)('../golden/ported/_lib/projects-row.js');
  it('the legacy page has `.row[data-id]`, the new one is found by its testid', () => {
    expect(rowOf('p1', ['electron', 'win.js'])).toBe('.row[data-id="p1"]');
    expect(rowOf('p1', ['electron', 'win.js', '--pages=legacy'])).toBe('.row[data-id="p1"]');
    expect(rowOf('p1', ['electron', 'win.js', '--pages=project:next'])).toBe('.row[data-id="p1"]');
    for (const pages of ['next', MIXED, 'project:legacy,projects:next'])
      expect(rowOf('p1', ['x', `--pages=${pages}`])).toBe('[data-testid="projects.row"][data-id="p1"]');
    expect(projectsNext(['x', '--pages=projects:legacy'])).toBe(false);
  });
});
