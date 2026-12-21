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

describe('ported checks: the project window on its two pages (S7 request 22)', () => {
  const lib = createRequire(import.meta.url)('../golden/ported/_lib/projects-row.js');
  const BOTH = 'projects:next,project:next';
  it('the project window is on its new page only with `next` or `project:next`', () => {
    for (const pages of ['next', BOTH, 'project:next']) expect(lib.projectNext(['x', `--pages=${pages}`])).toBe(true);
    for (const argv of [['x'], ['x', '--pages=legacy'], ['x', `--pages=${MIXED}`], ['x', '--pages=projects:next']])
      expect(lib.projectNext(argv)).toBe(false);
  });
  it('the legacy page: its ids and classes; the new page: the testids only it has', () => {
    const old = ['x', `--pages=${MIXED}`];
    const now = ['x', `--pages=${BOTH}`];
    expect(lib.tabOf('s1', old)).toBe('#tabs .tab[data-sid="s1"]');
    expect(lib.tabOf('s1', now)).toBe('[data-testid="project.tab"][data-sid="s1"]');
    expect(lib.menuItemOf('warm', old)).toBe('.dlg-menu .item[data-id="warm"]');
    expect(lib.menuItemOf('warm', now)).toBe('[data-testid="menu.item"][data-id="warm"]');
    expect(lib.menuItemOf('', old)).toBe('.dlg-menu .item');
    expect(lib.menuItemOf('', now)).toBe('[data-testid="menu.item"]');
    expect(lib.plusCodexOf(old)).toBe('#addCodex');
    expect(lib.plusCodexOf(now)).toBe('[data-testid="project.plus.codex"]');
    expect(lib.projectRootOf(old)).toBe('');
    expect(lib.projectRootOf(now)).toBe('[data-testid="project.root"]');
  });
});
