// Runs the checks of the parts on the kit (renderer/next/src/shared/kit/) in a hidden window: builds
// renderer/next/kit-probe.html with the settings of the pages into a temporary folder, then starts kit-<part>.cjs of each
// part. The app itself is not started: no daemon, no settings, no data of it. By hand: it is in no leg of CI while no page
// uses the parts.
// Usage: node test/smoke/run-kit.cjs [part…]     (after `pnpm run build`; SMOKE_SHOTS=<folder>: pictures too)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const guard = require('../guard.cjs');

const ROOT = path.join(__dirname, '..', '..');
const PARTS = ['menu', 'dialog', 'select', 'switch'];
const asked = process.argv.slice(2);
const unknown = asked.filter((p) => !PARTS.includes(p));
if (unknown.length) {
  console.error(`KIT: FAILED — no part is ${unknown.join(', ')}`);
  process.exit(1);
}

// The looks come from the build of the app (dist/main/): a missing or old build fails here with one line.
try {
  require('../app-entry.cjs').appEntry(ROOT);
} catch (e) {
  console.error(`KIT: FAILED — ${e.message}`);
  process.exit(1);
}

const main = async () => {
  const electron = String(require('electron'));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-smoke-kit-'));
  let failed = false;
  try {
    const probe = path.join(base, 'probe');
    const { build } = await import('vite-plus');
    await build({
      configFile: path.join(ROOT, 'renderer', 'next', 'vite.config.ts'),
      logLevel: 'error',
      build: {
        outDir: probe,
        rollupOptions: { input: { kit: path.join(ROOT, 'renderer', 'next', 'kit-probe.html') } },
      },
    });
    for (const part of asked.length ? asked : PARTS) {
      const data = path.join(base, `data-${part}`);
      fs.mkdirSync(data);
      const out = path.join(base, `${part}.txt`);
      const env = {
        ...guard.scrub(process.env),
        SMOKE_DATA: data,
        SMOKE_PIPE: guard.mintPipe('smoke'),
        SMOKE_OUT: out,
      };
      env.SMOKE_PROBE = probe;
      if (process.env.SMOKE_SHOTS) env.SMOKE_SHOTS = process.env.SMOKE_SHOTS;
      delete env.ELECTRON_RUN_AS_NODE;
      const r = spawnSync(electron, [path.join(__dirname, `kit-${part}.cjs`)], {
        cwd: ROOT,
        env,
        encoding: 'utf8',
        timeout: 180000,
        windowsHide: true,
      });
      const text = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : `no report\n${r.stdout}${r.stderr}`;
      console.log(`== ${part} (exit ${r.status})\n${text}`);
      if (r.status !== 0 || !/RESULT: ok/.test(text)) failed = true;
    }
  } finally {
    try {
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (e) {
      console.log(`info the folder of the run is left: ${e.message}`);
    }
  }
  console.log(failed ? 'KIT: FAILED' : 'KIT: ok');
  process.exitCode = failed ? 1 : 0;
};
void main();
