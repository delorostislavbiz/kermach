// The pack config of main (Migration 04 S4, docs/main-design.md §3.2): main/ is built file by file into dist/main/,
// one CommonJS file per source file, with the same names. vite.config.ts puts it beside the daemon bundle.
// Why every relative require is external: rolldown's unbundle mode otherwise hoists each in-tree require to the top
// of the file and runs it at load (the start-up order of §3.5 breaks: hang-watch would wrap after the modules took
// fs, and --automation would load the whole app). The spike's evidence: docs/s4-build.md.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAIN = path.join(ROOT, 'main');
export const MAIN_OUT = 'dist/main';

/** Every .js and .cjs file under main/, relative to the repository root. */
export function mainEntries() {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (/\.c?js$/.test(e.name)) files.push(rel);
    }
  };
  walk('main');
  return files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

const inMain = (abs) => abs.startsWith(MAIN + path.sep);

/**
 * Every relative require stays a require, in its place. A path inside main/ is kept as written: the output mirrors
 * main/. A path that leaves main/ is written from the OUTPUT file's folder, so `../daemon/x` in main/a.js becomes
 * `../../daemon/x` in dist/main/a.js. Rolldown's own `external: 'relative'` renders it from the source folder, so the
 * plugin writes the path itself.
 * @param {string} outDir absolute
 */
export const keepRequires = (outDir) => ({
  name: 'kermach-keep-requires',
  resolveId(id, importer) {
    if (!importer || !id.startsWith('.')) return null;
    const abs = path.resolve(path.dirname(importer), id);
    if (inMain(abs)) return { id, external: true };
    const outFolder = path.join(outDir, path.relative(MAIN, path.dirname(importer)));
    let rel = path.relative(outFolder, abs).split(path.sep).join('/');
    if (!rel.startsWith('.')) rel = `./${rel}`;
    return { id: rel, external: true };
  },
});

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
    sourcemap: true,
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
    // preload.cjs stays .cjs. The default on platform node is .cjs for everything.
    fixedExtension: false,
    outExtensions: () => ({ js: '.js' }),
    outputOptions: { entryFileNames: (c) => (c.facadeModuleId?.endsWith('.cjs') ? '[name].cjs' : '[name].js') },
    // The files of main/ that are not code: the page of the localStorage move and the notice of the code from Orca.
    copy: [
      { from: 'main/legacy-storage.html', to: outDir },
      { from: 'main/THIRD-PARTY-orca.txt', to: outDir },
    ],
    // CommonJS on purpose: no advice to use ESM.
    checks: { legacyCjs: false },
  };
}
