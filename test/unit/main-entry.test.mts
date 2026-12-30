// The order of start-up of the entry (docs/main-design.md §3.5), on its build dist/main/main.js: the wrappers over
// synchronous calls (t1993) are in place before daemon/protocol loads, a branch loads no module of the app, and the app
// is required only after the branches. Each case is its own process (test/unit/main-entry-driver.cjs): the entry has
// load-time effects, and the case needs a fresh require cache and its own argv.
import { afterAll, describe, it, expect } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DRIVER = path.join(ROOT, 'test', 'unit', 'main-entry-driver.cjs');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-test-entry-'));
afterAll(() => removeFolder(data));

type Seen = {
  order: string[];
  wrappedAtProtocol: boolean | null;
  branch: string | null;
  quit: number | null;
  cached: string[];
};
function start(hide: string[], flags: string[]) {
  // D-012: a working tree names its pipe and data folder; this run connects to nothing.
  const env = {
    ...process.env,
    KERMACH_PIPE: require('../guard.cjs').mintPipe('test'),
    KERMACH_DATA: data,
    ENTRY_HIDE: hide.join(','),
  };
  delete env.KERMACH_HANG_WATCH;
  delete env.ELECTRON_RUN_AS_NODE;
  return spawnSync(process.execPath, [DRIVER, ROOT, ...flags], { env, encoding: 'utf8', timeout: 30000 });
}
const seenOf = (r: ReturnType<typeof start>): Seen => {
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout.trim().split('\n').pop() as string) as Seen;
};
const run = (...flags: string[]): Seen => seenOf(start([], flags));
// The modules of the app the branches never load (§3.5: "no module of the app is in require.cache").
const APP = ['app.js', 'terminals.js', 'projects-window.js', 'project-window.js', 'dashboard-window.js', 'plugins.js'];

describe('the entry dist/main/main.js', () => {
  it('wraps the synchronous calls first, and before daemon/protocol loads', () => {
    const s = run();
    expect(s.order.slice(0, 3)).toEqual([
      'dist/main/main.js',
      'dist/main/hang-watch-first.js',
      'dist/main/hang-watch.js',
    ]);
    expect(s.wrappedAtProtocol).toBe(true);
  });
  it('without a branch requires the app, after daemon/protocol and the stale-build check', () => {
    const s = run();
    expect(s.branch).toBe('app');
    expect(s.quit).toBeNull();
    // Every require call is in the order, a cache hit too: paths.js is required earlier by app-scheme, so its last call.
    const at = (m: string): number => s.order.lastIndexOf(m);
    expect(at('daemon/protocol.js')).toBeGreaterThan(0);
    expect(at('dist/main/paths.js')).toBeGreaterThan(at('daemon/protocol.js'));
    expect(at('dist/main/app.js')).toBeGreaterThan(at('dist/main/paths.js'));
  });
  it.each([
    ['--automation', 'automation'],
    ['--automation-batch', 'automation-batch'],
    ['--tray', 'tray'],
  ])('%s takes its branch and loads no module of the app', (flag, branch) => {
    const s = run(flag);
    expect(s.branch).toBe(branch);
    expect(s.wrappedAtProtocol).toBe(true);
    for (const m of APP) expect(s.cached).not.toContain(m);
  });

  // The owners, docs/answers-05-s10.md §3.3: without the pages the windows would open empty.
  describe('a tree without the built pages', () => {
    const PAGES = ['renderer/dist/project.html', 'renderer/dist/projects.html'];
    it.each(PAGES)('refuses to start without %s: one line that names the command, exit 1, no app', (page) => {
      const r = start([page], []);
      expect(r.stderr).toBe(`Kermach: ${page} is missing: run "pnpm run build"\n`);
      expect(r.status).toBe(1);
      // The driver prints what it saw at the end of a start: this one ended before.
      expect(r.stdout).toBe('');
    });
    it('a branch without windows does not ask for them', () => {
      expect(seenOf(start(PAGES, ['--tray'])).branch).toBe('tray');
    });
    it('a packaged app, with no main/ beside its build, has no such check', () => {
      expect(seenOf(start(['main', ...PAGES], [])).branch).toBe('app');
    });
  });
});
