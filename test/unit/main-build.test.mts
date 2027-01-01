// Main's build in dist/main/ (Migration 04 S4, docs/main-design.md §3; the evidence of the spike: docs/s4-build.md).
// The build is made by `pnpm run build:daemon` before the tests (CI's step; locally by hand); this file checks it and
// does not build, so it never removes files that other test files read.
// - the build is not older than main/, and has one file per source file, with the same name;
// - each built file requires the same files as its source, in the same order (a require that leaves main/ resolves to
//   the same file; one inside main/ to the built twin): no require was hoisted, inlined or lost;
// - every literal relative require of the build resolves, and none reaches the sources of main/;
// - leaf modules load without Electron, once each;
// - every fixed path of main/paths.ts exists in this tree and in the staged layout of the installer (build/app-files.mts).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { copyAppCode } from '../../build/app-files.mts';
import { removeFolder } from '../remove-folder.ts';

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
/** The code files of main/: JavaScript and, from Migration 04 S7, TypeScript (not .d.ts). */
const sources = (): string[] => listFiles(SRC).filter((f) => /\.(c?js|ts)$/.test(f) && !f.endsWith('.d.ts'));
/**
 * The name of a source file's build: a TypeScript module is built to its name with .js, and the preload (TypeScript
 * since S6) to preload.cjs, the name the windows load (build/pack-main.mjs).
 */
const builtName = (f: string): string => (f === 'preload.ts' ? 'preload.cjs' : f.replace(/\.ts$/, '.js'));
/** A built file that names its source map in its last line (the development build, `vp pack -F main --sourcemap`). */
const namesMap = (file: string): boolean =>
  /\n\/\/# sourceMappingURL=[^\n/\\]+\.map\s*$/.test(fs.readFileSync(file, 'utf8'));
/** The helper file of rolldown that the build of a TypeScript module requires (the interop of a default import). */
const RUNTIME = '_virtual/_rolldown/runtime.js';
/** The one file of Effect for main (build/effect-main.ts) and the names it gives. */
const EFFECT = path.join(ROOT, 'dist', 'effect-main.cjs');
const EFFECT_NAMES = [
  ...fs.readFileSync(path.join(ROOT, 'build', 'effect-main.ts'), 'utf8').matchAll(/^export const (\w+) = \{/gm),
].map((m) => m[1]);
const IMPORT = /^\s*(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm;
/** The imports of a TypeScript source, in order, each resolved as the build must resolve it. */
const tsTargets = (file: string): string[] =>
  [...fs.readFileSync(file, 'utf8').matchAll(IMPORT)]
    .filter((m) => !/^\s*(import|export)\s+type\s/.test(m[0]))
    .map((m) => {
      const id = m[1];
      if (/^effect(\/|$)/.test(id)) return path.relative(ROOT, EFFECT).split(path.sep).join('/');
      if (!id.startsWith('.')) return id;
      return path
        .relative(ROOT, path.resolve(path.dirname(file), id))
        .split(path.sep)
        .join('/');
    });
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
      if (r.startsWith(OUT + path.sep)) {
        r = path.join(SRC, path.relative(OUT, r));
        // The build of a TypeScript module is named by its source.
        if (!fs.existsSync(r) && fs.existsSync(r.replace(/\.js$/, '.ts'))) r = r.replace(/\.js$/, '.ts');
      }
      return path.relative(ROOT, r).split(path.sep).join('/');
    } catch {
      // A source .js that requires a TypeScript sibling without an extension (`require('./x')` of main/x.ts), or a
      // folder whose index is TypeScript (`require('./agent-limits')` of main/agent-limits/index.ts).
      for (const ts of [`${id}.ts`, `${id}/index.ts`].map((n) => path.resolve(path.dirname(file), n))) {
        if (file.startsWith(SRC + path.sep) && fs.existsSync(ts))
          return path.relative(ROOT, ts).split(path.sep).join('/');
      }
      return `UNRESOLVED ${id}`;
    }
  });
/**
 * What a source file loads, in order: its requires, or for a TypeScript module its imports (hoisted to the top of the
 * build) and then the requires it makes where it needs them (Migration 04 S8: a lazy require stays in its place).
 */
const sourceTargets = (f: string): string[] =>
  f.endsWith('.ts') ? [...tsTargets(path.join(SRC, f)), ...targets(path.join(SRC, f))] : targets(path.join(SRC, f));
/** What the build of a source file loads, in order, without the helper file of rolldown (named as a twin, main/…). */
const builtTargets = (f: string): string[] =>
  targets(path.join(OUT, builtName(f))).filter((t) => t !== `main/${RUNTIME}`);

describe("main's build in dist/main/", { timeout: 120000 }, () => {
  const staged = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-main-build-'));
  afterAll(() => removeFolder(staged));

  it('is there and not older than main/', () => {
    expect(require(path.join(ROOT, 'build', 'stale-build.cjs')).staleBuild(ROOT)).toBe('');
  });

  // The production build has no source maps (docs/main-design.md §3.7): a map in dist/main/ is an extra file below.
  // The development build (`pnpm start`, `pnpm run build:dev`) is the same code with a map beside each file, and each
  // file names its map in its last line; `vp pack` cleans dist/main/ and builds it again without them. Locally the
  // tree may hold either build, whole; on CI (GitHub sets CI) it is always the production one, the build that ships.
  it('has one file per source file, with the same name and extension, and no source map', () => {
    const built = listFiles(OUT);
    const names = sources().map(builtName);
    // Two sources may not build to one name (main/x.js beside main/x.ts).
    expect(new Set(names).size).toBe(names.length);
    const named = names.filter((f) => built.includes(f) && namesMap(path.join(OUT, f)));
    const dev = !process.env.CI && named.length > 0;
    if (process.env.CI) expect(named, 'the production build: no file names a source map').toEqual([]);
    // A build of one kind: every file names its map, or none does (a map left beside a production file is extra).
    if (dev) expect(names.filter((f) => built.includes(f) && !named.includes(f))).toEqual([]);
    for (const f of names) {
      expect(built).toContain(f);
      if (dev) expect(built).toContain(`${f}.map`);
      else expect(built).not.toContain(`${f}.map`);
    }
    // The maps of a development build: one beside each built file that names it.
    const map = (f: string) => dev && f.endsWith('.map') && built.includes(f.slice(0, -4));
    const extra = built.filter((f) => !names.includes(f) && !map(f));
    // Not code: copied beside it by build/pack-main.mjs. And rolldown's helper file, when a build requires it (the
    // default import of a CommonJS file by a TypeScript module).
    const helper = names.some((f) => code(path.join(OUT, f)).includes(RUNTIME));
    expect(extra).toEqual([...(helper ? [RUNTIME] : []), 'THIRD-PARTY-orca.txt', 'legacy-storage.html'].sort());
  });

  it('requires the same files as the sources, in the same order', () => {
    const differ = sources()
      .filter((f) => JSON.stringify(sourceTargets(f)) !== JSON.stringify(builtTargets(f)))
      .map((f) => `${f}: ${JSON.stringify(sourceTargets(f))} -> ${JSON.stringify(builtTargets(f))}`);
    expect(differ).toEqual([]);
  });

  it("imports from 'effect' only the modules of dist/effect-main.cjs, and that file is the only Effect of the build", () => {
    const bad: string[] = [];
    for (const f of sources().filter((s) => s.endsWith('.ts'))) {
      for (const m of fs.readFileSync(path.join(SRC, f), 'utf8').matchAll(IMPORT)) {
        if (!/^effect(\/|$)/.test(m[1])) continue;
        // A subpath would get the whole file in place of one module.
        if (m[1] !== 'effect') bad.push(`${f}: ${m[1]}`);
        const names = /\{([^}]*)\}/.exec(m[0])?.[1] ?? '';
        for (const n of names.split(',').map((s) =>
          s
            .replace(/^\s*type\s+/, '')
            .split(/\s+as\s+/)[0]
            .trim(),
        )) {
          if (n && !EFFECT_NAMES.includes(n)) bad.push(`${f}: ${n} is not in build/effect-main.ts`);
        }
        if (/^\s*import\s+\*/.test(m[0])) bad.push(`${f}: import * from 'effect'`);
      }
    }
    expect(bad).toEqual([]);
    for (const f of sources().filter((s) => s.endsWith('.ts'))) {
      expect(code(path.join(OUT, builtName(f)))).not.toMatch(/require\(["']effect/);
    }
    if (sources().some((f) => f.endsWith('.ts'))) expect(fs.existsSync(EFFECT)).toBe(true);
    // The names of the file are the names build/effect-main.ts lists, each a module of Effect.
    const effect = require(EFFECT);
    expect(Object.keys(effect).sort()).toEqual([...EFFECT_NAMES].sort());
    expect(EFFECT_NAMES.length).toBeGreaterThan(0);
  });

  it('dist/effect-main.cjs has every member of Effect that the build of main uses', () => {
    // Each module of the file is an object of only the members main uses (build/effect-main.ts), and tsc checks main
    // against the real `effect`: a member left out would be undefined at run time — a fiber that dies without a word,
    // and no window. The build reaches a member only as `<binding of effect-main.cjs>.<Module>.<member>`.
    const effect = require(EFFECT);
    const binding =
      /(\w+)\s*=\s*(?:require\(["'][^"']*effect-main\.cjs["']\)|__toESM\(require\(["'][^"']*effect-main\.cjs["']\)\))/g;
    const used = new Set<string>();
    const bare: string[] = [];
    for (const f of sources()
      .filter((s) => s.endsWith('.ts'))
      .map(builtName)) {
      const text = code(path.join(OUT, f));
      // A file that requires the bundle and gives it no binding (destructuring, say) would pass unseen.
      if (/effect-main\.cjs["']\)/.test(text) && ![...text.matchAll(binding)].length) bare.push(`${f}: no binding`);
      for (const b of text.matchAll(binding)) {
        const esc = b[1].replace(/\$/g, '\\$');
        for (const m of text.matchAll(new RegExp(`\\b${esc}\\b(\\.[\\w$]+)?(\\.[\\w$]+)?`, 'g'))) {
          // The binding itself: its declaration, or a whole module taken as a value (not seen by the scan below).
          if (!m[1]) continue;
          if (!m[2]) bare.push(`${f}: ${m[0]}`);
          else used.add(`${m[1].slice(1)}.${m[2].slice(1)}`);
        }
      }
    }
    expect(bare).toEqual([]);
    expect(used.size).toBeGreaterThan(0);
    const missing = [...used].sort().filter((u) => {
      const [mod, member] = u.split('.');
      return effect[mod]?.[member] === undefined;
    });
    expect(missing).toEqual([]);
  });

  it('resolves every relative require, and none reaches main/', () => {
    const bad: string[] = [];
    for (const f of sources().map(builtName)) {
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
      // Without the file that keeps the tests silent (test/silent.cjs): only the build is looked at.
      env: { ...process.env, NODE_OPTIONS: '' },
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

  it('finds every path of main/paths.ts in this tree, from the build and from the sources', async () => {
    // The source is TypeScript: loaded as a test loads main's sources, through vitest.
    for (const p of [require(path.join(OUT, 'paths.js')), await import('../../main/paths.ts')]) {
      expect(path.resolve(p.APP_ROOT)).toBe(path.resolve(ROOT));
      const missing = Object.entries(p.TARGETS as Record<string, string>).filter(([, t]) => !fs.existsSync(t));
      // From the sources, the three paths beside main are the source folder's: legacy-storage.html, preload.cjs and
      // diag-cpu.ts exist there too.
      expect(missing).toEqual([]);
    }
  });

  it('finds every path of main/paths.ts in the staged layout of the installer', () => {
    const app = path.join(staged, 'app');
    copyAppCode(ROOT, app);
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(app, 'package.json'));
    expect(fs.existsSync(path.join(app, 'main'))).toBe(false);
    // Nor build/: the entry asks build/stale-build.cjs only where main/ is (main/main.ts).
    expect(fs.existsSync(path.join(app, 'build'))).toBe(false);
    // A node process of its own: the staged paths.js, not the one of this tree in the require cache. The check of an
    // old build is this tree's build/stale-build.cjs, asked about the staged root.
    const probe =
      "const p=require(process.argv[1]);const fs=require('fs');" +
      'console.log(JSON.stringify({root:p.APP_ROOT,stale:require(process.argv[2]).staleBuild(p.APP_ROOT),' +
      'missing:Object.entries(p.TARGETS).filter(([,t])=>!fs.existsSync(t)).map(([k])=>k)}))';
    const r = spawnSync(
      process.execPath,
      ['-e', probe, path.join(app, 'dist', 'main', 'paths.js'), path.join(ROOT, 'build', 'stale-build.cjs')],
      { encoding: 'utf8', windowsHide: true },
    );
    expect(r.status, r.stderr).toBe(0);
    const v = JSON.parse(r.stdout.trim());
    expect(path.resolve(v.root)).toBe(path.resolve(app));
    expect(v.missing).toEqual([]);
    // No main/ in an installed app: the check of an old build is not made there.
    expect(v.stale).toBe('');
  });
});
