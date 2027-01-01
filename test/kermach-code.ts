// `kermach code` for the unit tests, in two ways:
//
//   asked(root, args)      the answer of the module (plugins/roadmap/codemap/cli.js), in this process: for what an answer says;
//   started(root, args)    the built command in a process of its own (`pnpm run build` before the tests).
//
// The command only prints what the module answers. That it does is checked once for each kind of answer, in
// test/unit/roadmap-code-cli.test.mts; so a test that asks many questions asks the module.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const guard = require('./guard.cjs');
const own = path.join(os.tmpdir(), `kermach-code-command-${process.pid}`);
// Named before the module is loaded. Both ways read the answers of the person about the folders in this one data folder.
export const DATA = path.join(own, 'data');
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = DATA;
const cli = require('../plugins/roadmap/codemap/cli.js');

/** The built command. */
export const COMMAND = path.join(import.meta.dirname, '..', 'dist', 'bin', 'kermach.cjs');

export interface Said {
  status: number | null;
  out: string;
  err: string;
}
type Vars = Record<string, string>;

/** The variables of this process without those of a tab of Kermach, and these on top. */
function clean(vars: Vars): Record<string, string | undefined> {
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  return { ...env, ...vars };
}

/** The environment of the command in a process of its own. */
export function commandEnv(vars: Vars = {}) {
  return guard.childOptions({
    KERMACH_PIPE: guard.mintPipe('test'),
    KERMACH_DATA: DATA,
    ...clean({ APPDATA: path.join(own, 'appdata'), ...vars }),
  });
}

/** What the module answers to `kermach code …` called in this folder. */
export function asked(root: string, args: string[], vars: Vars = {}): Said {
  const a: Said = cli.answer(args, { cwd: () => root, env: clean(vars) });
  // As the text comes out of a pipe: half of an emoji, which a string can hold, is U+FFFD there.
  const piped = (text: string) => Buffer.from(text, 'utf8').toString('utf8');
  return { status: a.status, out: piped(a.out), err: piped(a.err) };
}

/** What the built command prints when it is started in this folder. */
export function started(root: string, args: string[], vars: Vars = {}): Said {
  const r = spawnSync(process.execPath, [COMMAND, 'code', ...args], {
    cwd: root,
    env: commandEnv(vars),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
