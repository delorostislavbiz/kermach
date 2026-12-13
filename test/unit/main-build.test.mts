// Main's build in dist/main/ (Migration 04 S4, docs/main-design.md §3; the evidence of the spike: docs/s4-build.md).
// The build is made by `pnpm run build:daemon` before the tests (CI's step; locally by hand); this file checks it and
// does not build, so it never removes files that other test files read.
// - the build is not older than main/, and has one file per source file, with the same name;
// - each built file requires the same files as its source, in the same order (a require that leaves main/ resolves to
//   the same file; one inside main/ to the built twin): no require was hoisted, inlined or lost;
// - every literal relative require of the build resolves, and none reaches the sources of main/;
// - leaf modules load without Electron, once each;
// - every fixed path of main/paths.js exists in this tree and in the staged layout of the installer (build/app-files.mts).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { copyAppCode } from '../../build/app-files.mts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(ROOT, 'main');
const OUT = path.join(ROOT, 'dist', 'main');
const REQ = /require\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Files under a folder, relative, with forward slashes. */
const listFiles = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const sources = (): string[] => listFiles(SRC).filter((f) => /\.c?js$/.test(f));
/** The code lines of a file, without the comment lines (a require named in a comment is not a require). */
const code = (file: string): string =>
  fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n');
/** The literal requires of a file, each resolved to the file it loads; a built twin is named by its source. */
const targets = (file: string): string[] =>
  [...code(file).matchAll(REQ)].map((m) => {
    const id = m[1];
    if (!id.startsWith('.')) return id;
    try {
      let r = require.resolve(id, { paths: [path.dirname(file)] });
      if (r.startsWith(OUT + path.sep)) r = path.join(SRC, path.relative(OUT, r));
      return path.relative(ROOT, r).split(path.sep).join('/');
    } catch {
      return `UNRESOLVED ${id}`;
    }
  });

describe("main's build in dist/main/", { timeout: 120000 }, () => {
  const staged = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-main-build-'));
  afterAll(() => fs.rmSync(staged, { recursive: true, force: true }));

  it('is there and not older than main/', () => {
    expect(require(path.join(SRC, 'paths.js')).staleBuild(ROOT)).toBe('');
  });

  it('has one file per source file, with the same name and extension, and a map beside each', () => {
    const built = listFiles(OUT);
    for (const f of sources()) {
      expect(built).toContain(f);
      expect(built).toContain(`${f}.map`);
    }
    const extra = built.filter((f) => !f.endsWith('.map') && !sources().includes(f));
    // Not code: copied beside it by build/pack-main.mjs.
    expect(extra).toEqual(['THIRD-PARTY-orca.txt', 'legacy-storage.html']);
  });

  it('requires the same files as the sources, in the same order', () => {
    const differ = sources().filter(
      (f) => JSON.stringify(targets(path.join(SRC, f))) !== JSON.stringify(targets(path.join(OUT, f))),
    );
    expect(differ).toEqual([]);
  });

  it('resolves every relative require, and none reaches main/', () => {
    const bad: string[] = [];
    for (const f of sources()) {
      for (const m of code(path.join(OUT, f)).matchAll(REQ)) {
        if (!m[1].startsWith('.')) continue;
        try {
          const r = require.resolve(m[1], { paths: [path.dirname(path.join(OUT, f))] });
          if (r.startsWith(SRC + path.sep)) bad.push(`${f}: ${m[1]} -> main/`);
        } catch {
          bad.push(`${f}: ${m[1]} unresolved`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('loads leaf modules without Electron, each once', () => {
    const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'main-build-load.cjs'), OUT], {
      encoding: 'utf8',
      windowsHide: true,
    });
    expect(r.status, r.stderr).toBe(0);
    const v = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
    expect(v.refused).toEqual([]);
    expect(v.findProgramKeys).toEqual(['dist/main/find-program.js']);
    expect(v.sameInstance).toBe(true);
    expect(v.exportKeys).toEqual(v.sourceKeys);
    expect(v.outsideBuild).toEqual([]);
    expect(v.lazyRan).toBe(false);
    expect(v.ampExports).toContain('read');
  });

  it("finds every path of main/paths.js in this tree, from the build and from the sources", () => {
    for (const file of [path.join(OUT, 'paths.js'), path.join(SRC, 'paths.js')]) {
      const p = require(file);
      expect(path.resolve(p.APP_ROOT)).toBe(path.resolve(ROOT));
      const missing = Object.entries(p.TARGETS as Record<string, string>).filter(([, t]) => !fs.existsSync(t));
      // From the sources, the three paths beside main are the source folder's: legacy-storage.html, preload.cjs and
      // diag-cpu.js exist there too.
      expect(missing).toEqual([]);
    }
  });

  it('finds every path of main/paths.js in the staged layout of the installer', () => {
    const app = path.join(staged, 'app');
    copyAppCode(ROOT, app);
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(app, 'package.json'));
    expect(fs.existsSync(path.join(app, 'main'))).toBe(false);
    // A node process of its own: the staged paths.js, not the one of this tree in the require cache.
    const probe =
      "const p=require(process.argv[1]);const fs=require('fs');" +
      'console.log(JSON.stringify({root:p.APP_ROOT,stale:p.staleBuild(),' +
      'missing:Object.entries(p.TARGETS).filter(([,t])=>!fs.existsSync(t)).map(([k])=>k)}))';
    const r = spawnSync(process.execPath, ['-e', probe, path.join(app, 'dist', 'main', 'paths.js')], {
      encoding: 'utf8',
      windowsHide: true,
    });
    expect(r.status, r.stderr).toBe(0);
    const v = JSON.parse(r.stdout.trim());
    expect(path.resolve(v.root)).toBe(path.resolve(app));
    expect(v.missing).toEqual([]);
    // No main/ in an installed app: the check of an old build is not made there.
    expect(v.stale).toBe('');
  });
});
