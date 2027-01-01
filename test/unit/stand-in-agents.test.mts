// The live windows start stand-ins of the agents: test/smoke/stand-in-agents.cjs keeps the real ones out of reach, and its check stops
// a phase before its first tab when one is found. Nothing is started here, the "real" agent is an empty file.
import { afterAll, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { findProgram } from '../../main/find-program.ts';

const { away, wrong } = createRequire(import.meta.url)('../smoke/stand-in-agents.cjs');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-stand-in-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));
const put = (...p: string[]) => {
  const file = path.join(work, ...p);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  return path.dirname(file);
};
const NAMES = ['claude', 'codex'];

it.runIf(process.platform === 'win32')('a real agent in PATH is left out, one in the home folder is told of', () => {
  const bin = put('bin', 'claude.cmd');
  put('bin', 'codex.cmd');
  const real = ['claude.exe', 'codex.cmd', 'grok.exe', 'agy.exe'].map((n, i) => put(`real${i}`, n));
  const other = put('other', 'git.exe');
  const home = path.join(work, 'home');
  const env = away({ PATH: [...real, other].join(path.delimiter) }, bin, home);
  expect(env.PATH).toBe([bin, other].join(path.delimiter));
  const say = (e = env) => wrong((n: string, x: NodeJS.ProcessEnv) => findProgram(n, x, 'win32'), e, bin, NAMES);
  expect(say()).toBe('');
  for (const d of real)
    expect(say({ ...env, PATH: `${env.PATH}${path.delimiter}${d}` })).toMatch(/of the computer is in reach/);
  put('home', '.local', 'bin', 'claude.exe');
  expect(say()).toMatch(/^claude of the computer is in reach/);
  fs.rmSync(path.join(home, '.local'), { recursive: true });
  fs.rmSync(path.join(bin, 'codex.cmd'));
  expect(say()).toBe('codex is not the stand-in: null');
});
