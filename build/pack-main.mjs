// The pack config of main (Migration 04 S4, docs/main-design.md §3.2): main/ is built file by file into dist/main/,
// one CommonJS file per source file, with the same names. vite.config.ts puts it beside the daemon bundle.
// Why every relative require is external: rolldown's unbundle mode otherwise hoists each in-tree require to the top
// of the file and runs it at load (the start-up order of §3.5 breaks: hang-watch would wrap after the modules took
// fs, and --automation would load the whole app). The spike's evidence: docs/s4-build.md.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAIN = path.join(ROOT, 'main');
export const MAIN_OUT = 'dist/main';

/**
 * Every .js, .cjs and .ts file under main/ (not .d.ts), relative to the repository root. A TypeScript module is built
 * to its name with `.js` (Migration 04 S7): `main/runtime.ts` -> `dist/main/runtime.js`.
 */
export function mainEntries() {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (/\.(c?js|ts)$/.test(e.name) && !e.name.endsWith('.d.ts')) files.push(rel);
    }
  };
  walk('main');
  return files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

const inMain = (abs) => abs.startsWith(MAIN + path.sep);

/** `./x.ts` -> `./x.js`: a TypeScript module of main/ is imported with its extension and runs as its build. */
const asBuilt = (id) => id.replace(/\.ts$/, '.js');

/**
 * The extension that Node's resolution would find for an extensionless relative require, written out in the build, or
 * ''. Node looks for `x` first, then `x.js`, `x.json`, and a folder last; each miss is a stat of the disk at the start,
 * and main makes some sixty such first requires before its first window (~10 ms in Electron 45 on Windows,
 * docs/migration-04-measure.md, "The fix"). So `require('./x')` becomes `require('./x.js')` when main/x.js or
 * main/x.ts (built to x.js) is the file it finds, and `../daemon/x` becomes `../../daemon/x.js` when daemon/x.js is.
 * A file without an extension, a folder (its index) and anything else stay as written, and Node resolves them as before.
 * @param {string} abs the absolute path of the require, from the source folder
 */
const extensionOf = (abs) => {
  if (/\.(c?js|json|node|ts)$/.test(abs) || isFile(abs)) return '';
  // daemon/platform.js and the other script builds are written by this same `vp pack` (build/pack-scripts.mjs), side
  // by side with main: whether the file is on the disk yet is a race, so they are named by the list, not by a stat.
  const built = SCRIPT_OUTS.has(path.relative(ROOT, `${abs}.js`).split(path.sep).join('/'));
  if (built || isFile(`${abs}.js`) || (inMain(abs) && isFile(`${abs}.ts`))) return '.js';
  if (isFile(`${abs}.json`)) return '.json';
  return '';
};
/** The outputs of the script builds (build/stale-build.cjs SCRIPT_BUILDS), relative to the root: `daemon/platform.js`, … */
const SCRIPT_OUTS = new Set(
  /** @type {[string, string[]][]} */ (createRequire(import.meta.url)('./stale-build.cjs').SCRIPT_BUILDS).map(
    (b) => b[0],
  ),
);
/** @param {string} p */
const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/**
 * Every relative require stays a require, in its place. A path inside main/ is kept as written: the output mirrors
 * main/. A path that leaves main/ is written from the OUTPUT file's folder, so `../daemon/x` in main/a.js becomes
 * `../../daemon/x` in dist/main/a.js. Rolldown's own `external: 'relative'` renders it from the source folder, so the
 * plugin writes the path itself. An import of a TypeScript module of main/ (`./x.ts`, as daemon/next writes them)
 * becomes the path of its build (`./x.js`); an extensionless require from a .js file (`require('./x')`) gets the
 * extension of the file Node would find (extensionOf): `./x.js`, which is `x.js` beside it in the output.
 * `effect` (and `effect/<module>`) imported by a TypeScript module becomes the path of dist/effect-main.cjs, the one
 * file of Effect for main (build/effect-main.ts says why).
 * @param {string} outDir absolute
 */
export const keepRequires = (outDir) => {
  /** @param {string} importer @param {string} abs */
  const fromOutput = (importer, abs) => {
    const outFolder = path.join(outDir, path.relative(MAIN, path.dirname(importer)));
    const rel = path.relative(outFolder, abs).split(path.sep).join('/');
    return rel.startsWith('.') ? rel : `./${rel}`;
  };
  return {
    name: 'kermach-keep-requires',
    // Before the dependency rule of the pack, which makes `effect` (a dependency in package.json) external as it is.
    resolveId: {
      order: 'pre',
      handler(id, importer) {
        if (!importer) return null;
        if (/^effect(\/|$)/.test(id) && inMain(path.resolve(importer))) {
          return { id: fromOutput(importer, EFFECT_FILE), external: true };
        }
        if (!id.startsWith('.')) return null;
        const abs = path.resolve(path.dirname(importer), id);
        const ext = extensionOf(abs);
        if (inMain(abs)) return { id: asBuilt(id) + ext, external: true };
        return { id: fromOutput(importer, abs) + ext, external: true };
      },
    },
  };
};

/** The one file of Effect for main's TypeScript modules (build/effect-main.ts). */
export const EFFECT_OUT = 'dist/effect-main.cjs';
const EFFECT_FILE = path.join(ROOT, EFFECT_OUT);

/** The pack config of dist/effect-main.cjs: Effect bundled, nothing else. */
export function effectPack() {
  return {
    name: 'effect-main',
    entry: { 'effect-main': 'build/effect-main.ts' },
    outDir: 'dist',
    format: ['cjs'],
    platform: 'node',
    target: 'node24',
    sourcemap: false,
    dts: false,
    report: false,
    // Its own file only, like the daemon bundle: the configs build side by side.
    clean: [EFFECT_OUT],
    deps: { alwaysBundle: [/^effect(\/|$)/], onlyBundle: ['effect'] },
    checks: { legacyCjs: false },
    // tsc follows a plugin's require of dist/main/exec-worker.js into this bundle (checkJs of main's baseline project):
    // it is generated code, so tsc does not check it (2,250 errors of the bundle in the count «pulled in» otherwise).
    outputOptions: { banner: '// @ts-nocheck' },
  };
}

/** The payload check of main's IPC adapter (build/contract-main.ts): the contract and its Effect, loaded lazily. */
export const CONTRACT_OUT = 'dist/contract-main.cjs';

/**
 * The pack config of dist/contract-main.cjs: the contract with the Effect it needs, bundled, nothing else. Its own copy
 * of Effect, apart from dist/effect-main.cjs: only plain values cross between them (build/contract-main.ts says why).
 */
export function contractPack() {
  return {
    ...effectPack(),
    name: 'contract-main',
    entry: { 'contract-main': 'build/contract-main.ts' },
    clean: [CONTRACT_OUT],
  };
}

/** The preload's source (Migration 04 S6): TypeScript, built to dist/main/preload.cjs. */
const PRELOAD_SRC = path.join(MAIN, 'preload.ts');
/** A source built to `.cjs`: a `.cjs` file, and the preload. @param {string | null | undefined} id */
const isCjsOut = (id) => !!id && (id.endsWith('.cjs') || path.resolve(id) === PRELOAD_SRC);

/** @param {string} [outDir] relative to the repository root */
export function mainPack(outDir = MAIN_OUT) {
  return {
    name: 'main',
    entry: mainEntries(),
    root: 'main',
    outDir,
    format: ['cjs'],
    platform: 'node',
    target: 'node24',
    unbundle: true,
    // No maps in the production build: `vp pack`, what CI tests and the installer ships (docs/main-design.md §3.7).
    // The development build (`pnpm run build:dev`) builds main again with `--sourcemap`: the same code, line for line,
    // with a map beside each file; the entry turns the maps on when they are there (main/hang-watch-first.ts).
    sourcemap: false,
    dts: false,
    clean: true,
    report: false,
    treeshake: false,
    // The default 'dce-only' folds constants and moves single-use variables into their use: S4 changes the build, not
    // the code, so the output keeps the source's statements.
    minify: false,
    deps: { neverBundle: ['electron', 'node-pty'] },
    plugins: [keepRequires(path.join(ROOT, outDir))],
    // `.js` as in main/ (package.json has no "type"; agent-limits/index.js lists its providers by `.js`);
    // the preload is dist/main/preload.cjs (from main/preload.ts since S6: the windows load it by that name, paths.ts).
    // The default on platform node is .cjs for everything.
    fixedExtension: false,
    outExtensions: () => ({ js: '.js' }),
    outputOptions: { entryFileNames: (c) => (isCjsOut(c.facadeModuleId) ? '[name].cjs' : '[name].js') },
    // The files of main/ that are not code: the page of the localStorage move and the notice of the code from Orca.
    copy: [
      { from: 'main/legacy-storage.html', to: outDir },
      { from: 'main/THIRD-PARTY-orca.txt', to: outDir },
    ],
    // CommonJS on purpose: no advice to use ESM.
    checks: { legacyCjs: false },
  };
}
