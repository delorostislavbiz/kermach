// The program code that goes into resources\app (plan 5.2), in one place: build/stage.mts stages it, and
// test/unit/main-build.test.mts stages the same into a temporary folder to check main's paths from the installed layout.
// Not staged: docs/, test/, build/, scripts/, dev configs, .git*, and since Migration 04 S4 the sources of main/:
// the app runs dist/main/, their build (build/pack-main.mjs).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export const CODE_DIRS = ['daemon', 'renderer', 'plugins', 'bin', 'fonts', 'icons'];
export const CODE_FILES = ['LICENSE', 'THIRD-PARTY-NOTICES.txt'];
/** Source folders inside CODE_DIRS that are not shipped: the app runs their build. */
const SOURCE_DIRS = ['daemon/next', 'daemon/src', 'bin/src', 'renderer/next'];

const require = createRequire(import.meta.url);

/** Copies the program code of `root` into `app`. Throws when a build is missing or older than its sources. */
export function copyAppCode(root: string, app: string): void {
  // The new pages are their build in renderer/dist/ (Migration 05 S4): copied with renderer/, and renderer/next/ (the
  // sources) is not. A missing or old build is an error before anything is copied.
  const staleRenderer: string = require(path.join(root, 'build', 'stale-build.cjs')).staleRenderer(root);
  if (staleRenderer) throw new Error(staleRenderer);
  for (const d of CODE_DIRS) {
    fs.cpSync(path.join(root, d), path.join(app, d), {
      recursive: true,
      // daemon/next holds TypeScript sources; the app ships dist/daemon-next.cjs instead (Phase 4). daemon/src and
      // bin/src hold the TypeScript of Migration 04 S9: the app ships their build (build/pack-scripts.mjs), and the
      // .d.ts files beside daemon/'s built helpers are for the type check only. renderer/next holds the sources of the
      // new pages (Migration 05 S4): the app ships their build, renderer/dist/, without the source maps of a
      // development build (`pnpm run build:dev`), as for main.
      filter: (src) =>
        !SOURCE_DIRS.includes(path.relative(root, src).replace(/\\/g, '/')) &&
        !/(^|[\\/])tsconfig\.json$/.test(src) &&
        !src.endsWith('.d.ts') &&
        !(src.endsWith('.map') && path.relative(root, src).replace(/\\/g, '/').startsWith('renderer/dist/')),
    });
  }
  for (const f of CODE_FILES) fs.copyFileSync(path.join(root, f), path.join(app, f));
  const next = path.join(root, 'dist', 'daemon-next.cjs');
  // The bundle is the only daemon of the app (docs/adr/0005): a missing one is an error, not a skip.
  if (!fs.existsSync(next)) throw new Error('dist/daemon-next.cjs is missing: run "pnpm run build:daemon" first');
  // Main is its build, without source maps: a development build (`pnpm run build:dev`) has them beside dist/main/, and the
  // app never takes them (docs/main-design.md §3.7; the release keeps them as a workflow artifact).
  const stale: string = require(path.join(root, 'build', 'stale-build.cjs')).staleBuild(root);
  if (stale) throw new Error(stale);
  fs.mkdirSync(path.join(app, 'dist'), { recursive: true });
  fs.copyFileSync(next, path.join(app, 'dist', 'daemon-next.cjs'));
  // The Effect of main's TypeScript modules (build/effect-main.ts); the build of main requires it by path.
  const effect = path.join(root, 'dist', 'effect-main.cjs');
  if (!fs.existsSync(effect)) throw new Error('dist/effect-main.cjs is missing: run "pnpm run build:daemon" first');
  fs.copyFileSync(effect, path.join(app, 'dist', 'effect-main.cjs'));
  // The payload check of main's IPC adapter (build/contract-main.ts), loaded by path at its first use.
  const contract = path.join(root, 'dist', 'contract-main.cjs');
  if (!fs.existsSync(contract)) throw new Error('dist/contract-main.cjs is missing: run "pnpm run build:daemon" first');
  fs.copyFileSync(contract, path.join(app, 'dist', 'contract-main.cjs'));
  fs.cpSync(path.join(root, 'dist', 'main'), path.join(app, 'dist', 'main'), {
    recursive: true,
    filter: (src) => !src.endsWith('.map'),
  });
  // The CLI (bin/kermach.cmd and bin/kermach run it) and its source map.
  fs.cpSync(path.join(root, 'dist', 'bin'), path.join(app, 'dist', 'bin'), { recursive: true });
}
