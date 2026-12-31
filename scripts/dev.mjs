// `node scripts/dev.mjs [electron arguments]`: the app of this tree on the sandbox of `pnpm start` (scripts/start.cjs), with
// its two pages from Vite. An edit in renderer/next/ is in the window at once, every page has the inspector of Effect UI,
// and agents reach it at http://127.0.0.1:4775/mcp (4774 is the workbench's, so both can run).
// KERMACH_DEV_DEVTOOLS_PORT sets another port, for two trees at once.
//
// It builds nothing. Main and the daemon run from dist/, so `pnpm run build` comes first; the app refuses to start and says
// so when dist/ is older than the sources. The pages keep their address kermach-app://app/…, the preload and their CSP,
// to which only Vite's address is added.
//
// Only the sandbox: the stable app can be started by hand with start.cjs, but not with pages that are being edited.
//
// electron-effect-ui-devtools/ is a built copy of the package of that name. It is changed there and copied again, not here.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { portOf } from '../renderer/next/vite.dev.ports.mts';
import { dev } from './electron-effect-ui-devtools/index.mjs';

const { plan } = createRequire(import.meta.url)('./start.cjs');
const p = plan({ env: process.env, electron: '', args: process.argv.slice(2) });
if ('error' in p || p.channel !== 'next') {
  process.stderr.write(`dev: ${'error' in p ? p.error : 'only the sandbox of the channel next, not stable'}\n`);
  process.exit(1);
}

// The config, the app and its packages are found from the root of the tree.
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
mkdirSync(p.data, { recursive: true });
process.stdout.write(`dev: channel next, data folder ${p.data}, pipe ${p.pipe}\n`);
process.exitCode = await dev({
  page: 'kermach-app://app/renderer/dist/',
  configFile: 'renderer/next/vite.config.ts',
  args: p.electron.args,
  env: p.electron.env,
  devtools: { port: portOf('devDevtools', process.env) },
});
