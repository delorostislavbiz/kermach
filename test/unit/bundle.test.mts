// No package.json inside a bundle (docs/answers-03-channel.md §2.1 (1)). The bundler inlines a `require`d JSON file:
// from 04.12 to 07.12.2026 dist/daemon-next.cjs carried the package.json of the repository, which has no "channel",
// and the daemon of an installed Kermach-Next took the pipe and the data folder of the stable app.
// The daemon bundle is built here (`vp pack -F daemon`: dist/main/ is left as it is, other test files read it while
// this one runs); main's files in dist/main/ are the build CI makes before the tests (test/unit/main-build.test.mts
// checks that they are not older than main/).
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
    const r = spawnSync(`"${path.join(ROOT, 'node_modules', '.bin', 'vp')}"`, ['pack', '-F', 'daemon'], {
      cwd: ROOT,
      shell: true,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (r.status !== 0) throw new Error(`vp pack failed: ${String(r.stderr || r.stdout).slice(-400)}`);
    // The files of dist/ and of dist/main/, without the source maps (they carry the sources by design).
    files = fs
      .readdirSync(DIST, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.endsWith('.map'))
      .map((e) => path.relative(DIST, path.join(e.parentPath, e.name)));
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
