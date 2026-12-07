// No package.json inside a bundle (docs/answers-03-channel.md §2.1 (1)). The bundler inlines a `require`d JSON file:
// from 04.12 to 07.12.2026 dist/daemon-next.cjs carried the package.json of the repository, which has no "channel",
// and the daemon of an installed Kermach-Next took the pipe and the data folder of the stable app.
// The bundle is built here: the unit tests run before the build step of CI.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vite-plus/test';

const ROOT = path.join(import.meta.dirname, '..', '..');
const DIST = path.join(ROOT, 'dist');
// Keys that only a package.json of a repository has.
const MARKS = ['"packageManager"', '"devDependencies"'];

describe('the bundles in dist/', { timeout: 120000 }, () => {
  let files: string[] = [];

  beforeAll(() => {
    const r = spawnSync('pnpm', ['exec', 'vp', 'pack'], {
      cwd: ROOT,
      shell: true,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (r.status !== 0) throw new Error(`vp pack failed: ${String(r.stderr || r.stdout).slice(-400)}`);
    files = fs.readdirSync(DIST).filter((n) => !n.endsWith('.map'));
  });

  it('are built', () => {
    expect(files).toContain('daemon-next.cjs');
  });

  it('carry no package.json of the repository', () => {
    const found: string[] = [];
    for (const name of files) {
      const text = fs.readFileSync(path.join(DIST, name), 'utf8');
      for (const mark of MARKS) if (text.includes(mark)) found.push(`${name}: ${mark}`);
    }
    expect(found).toEqual([]);
  });
});
