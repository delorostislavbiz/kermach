// Diagnostics (answers-03-s7.md §4): a vitest worker ended with code 1 while every test had passed (CI run 47465709499,
// `channel-next.test.mts`), and the job output said nothing more. A worker that ends with a code other than 0 now
// leaves a line in a file: the code, who called `process.exit`, the last uncaught error. CI prints the file when a
// job fails. Loaded as a setup file into every worker; it changes nothing of a test.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

// Not in the folder of the run (test/own-temp.cjs), which is removed with it: the file is read after the run.
const { outerTemp } = createRequire(import.meta.url)('./own-temp.cjs');
const FILE = path.join(process.env.RUNNER_TEMP || outerTemp(), 'vitest-worker-exit.log');
const KEY = Symbol.for('kermach.worker-exit');
const g = globalThis as Record<symbol, unknown>;

if (!g[KEY]) {
  g[KEY] = true;
  let asked = '';
  let thrown = '';
  const exit = process.exit.bind(process);
  process.exit = ((code?: number | string | null): never => {
    if (code !== undefined && code !== null && Number(code) !== 0)
      asked = String(new Error(`process.exit(${code})`).stack);
    return exit(code);
  }) as typeof process.exit;
  process.on('uncaughtExceptionMonitor', (e, origin) => {
    thrown = `${origin}: ${(e && (e as Error).stack) || String(e)}`;
  });
  process.on('exit', (code) => {
    if (code === 0) return;
    try {
      fs.appendFileSync(
        FILE,
        `${new Date().toISOString()} worker ${process.pid} ended with code ${code}\n` +
          `  argv: ${process.argv.slice(1).join(' ').slice(0, 300)}\n` +
          `  asked by: ${asked || '(nobody called process.exit with a code)'}\n` +
          `  last uncaught: ${thrown || '(none)'}\n`,
      );
    } catch {
      // diagnostics only
    }
  });
}
