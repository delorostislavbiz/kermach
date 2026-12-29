// .github/workflows/ci.yml for the tests that hold it against the lists it is split by (smoke-legs.test.mts,
// test-parts.test.mts): the text of each job, and the words of the gate `checks`, run as they are.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..', '..');
export const CI = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8').replaceAll('\r\n', '\n');

/** The text of each job without its comments: from its name to the next job. */
export const JOBS = new Map(
  CI.slice(CI.indexOf('\njobs:\n'))
    .split(/\n(?= {2}[a-z]+:\n)/)
    .slice(1)
    .map((text) => [String(/^ {2}([a-z]+):/.exec(text)?.[1]), text.replace(/^ *#.*\n/gm, '')]),
);
export const job = (name: string) => JOBS.get(name) ?? '';
/** The `if:` of a job. */
export const ruleOf = (name: string) => /^ {4}if: (.*)$/m.exec(job(name))?.[1];

const bash = ['C:\\Program Files\\Git\\bin\\bash.exe'].find((f) => fs.existsSync(f)) ?? 'bash';
const script = (/ {8}run: \|\n([^]*)$/.exec(job('checks'))?.[1] ?? '').replace(/^ {10}/gm, '');
/** The variables of the gate that hold the result of a job, by the name of the job. */
export const RESULTS = new Map(
  [...job('checks').matchAll(/^ {10}([A-Z]+): \$\{\{ needs\.([a-z]+)\.result \}\}$/gm)].map((m) => [
    String(m[2]),
    String(m[1]),
  ]),
);

/**
 * The codes the gate `checks` ends with, one for each case, all from one start of bash. In a case every job succeeded and
 * every file changed, but for what it says itself.
 */
export const gates = (cases: readonly Record<string, string>[]): number[] => {
  const all = Object.fromEntries([...RESULTS.values()].map((v) => [v, 'success']));
  const one = (over: Record<string, string>) => {
    const values = Object.entries({ ...all, CODE: 'true', DAEMON: 'true', ...over });
    return `(${values.map(([name, value]) => `${name}='${value}'`).join(' ')}; set -e\n${script}\n) >/dev/null; echo $?`;
  };
  const r = spawnSync(bash, ['-s'], { input: cases.map(one).join('\n'), encoding: 'utf8' });
  return r.stdout.trim().split('\n').map(Number);
};
export const gate = (over: Record<string, string>) => gates([over])[0];

/** What the gate gets when only documents changed: every job but `changes` is skipped. */
export const DOCUMENTS: Record<string, string> = {
  ...Object.fromEntries([...RESULTS].map(([name, v]) => [v, name === 'changes' ? 'success' : 'skipped'])),
  CODE: 'false',
  DAEMON: 'false',
};
