// No package.json inside a bundle (docs/answers-03-channel.md §2.1 (1)). The bundler inlines a `require`d JSON file:
// from 04.12 to 07.12.2026 dist/daemon-next.cjs carried the package.json of the repository, which has no "channel",
// and the daemon of an installed Kermach-Next took the pipe and the data folder of the stable app.
// The daemon bundle is built here, into a temporary folder and without cleaning: dist/ is read by other test files
// while this one runs (a golden scenario that starts dist/daemon-next.cjs found it missing, 13.12.2026). Main's files
// are the build in dist/main/ that CI makes before the tests (test/unit/main-build.test.mts checks it is not old).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { CLI_OUT, DAEMON_OUT } from '../../build/pack-scripts.mjs';
import { removeFolder } from '../remove-folder.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const MAIN_OUT = path.join(ROOT, 'dist', 'main');
// The bundles of Migration 04 S9 (build/pack-scripts.mjs): the CLI, the helpers and the scripts in daemon/.
const SCRIPT_OUT = [CLI_OUT, ...DAEMON_OUT].map((f) => path.join(ROOT, f));
// Keys that only a package.json of a repository has.
const MARKS = ['"packageManager"', '"devDependencies"'];

/** The files of a folder, without the source maps (they carry the sources by design). */
const codeFiles = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.endsWith('.map'))
    .map((e) => path.join(e.parentPath, e.name));

describe('the bundles in dist/', { timeout: 120000 }, () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-bundle-'));
  let files: string[] = [];
  afterAll(() => removeFolder(out));

  beforeAll(() => {
    const vp = `"${path.join(ROOT, 'node_modules', '.bin', 'vp')}"`;
    const r = spawnSync(vp, ['pack', '-F', 'daemon', '-d', `"${out}"`, '--no-clean'], {
      cwd: ROOT,
      shell: true,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (r.status !== 0) throw new Error(`vp pack failed: ${String(r.stderr || r.stdout).slice(-400)}`);
    files = [
      ...codeFiles(out),
      ...(fs.existsSync(MAIN_OUT) ? codeFiles(MAIN_OUT) : []),
      ...SCRIPT_OUT.filter((f) => fs.existsSync(f)),
    ];
  });

  it('are built', () => {
    expect(files.map((f) => path.basename(f))).toContain('daemon-next.cjs');
    expect(files).toContain(path.join(MAIN_OUT, 'main.js'));
    for (const f of SCRIPT_OUT) expect(files).toContain(f);
  });

  it('carry no package.json of the repository', () => {
    const found: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const mark of MARKS) if (text.includes(mark)) found.push(`${path.relative(ROOT, file)}: ${mark}`);
    }
    expect(found).toEqual([]);
  });
});
