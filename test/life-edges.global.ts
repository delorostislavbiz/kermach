// The ratchet of the life edges (docs/answers-03-s6.md §3), the check. The table of `core/life.ts` is covered edge by
// edge in test/unit/core/life.test.mts; the ratchet asks another thing: which legal edges the rules of a tab really
// take in the unit and domain tests. Loaded as the global setup of the test run:
//
//   - before the run it makes a folder and names it in `KERMACH_LIFE_EDGES`; every worker then writes there the test
//     file it runs and every legal edge a rule takes (test/life-edges.setup.ts);
//   - after the run it compares with test/unit/core/life-edges.allow.json and fails the run when a legal edge that no
//     test passed is not in the list (cover it, or list it with a reason), or when an edge of the list was passed
//     (remove its line: the list can only shrink).
//
// It is the run itself that is counted, so nothing depends on the order of the files or on the workers. A run that
// did not take every test file of test/unit and test/domain (one file, a folder, a name filter) says nothing about
// the edges and is not checked. A part of the set, as CI runs it (test/parts.cjs), is not checked either: it leaves the files
// it ran and the edges they took in a file, and test/suite.mts checks all the parts together. `KERMACH_NO_LIFE_EDGES=1`
// switches the ratchet off (a tool that runs the suite many times with a broken source, like a mutation run).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkEdges, listed } from './life-edges.check.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const testFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return testFiles(p);
    return e.name.endsWith('.test.mts') ? [path.resolve(p)] : [];
  });

export default function setup(): (() => void) | void {
  if (process.env.KERMACH_NO_LIFE_EDGES) return;
  const filtered = process.argv.some((a) => a === '-t' || a.startsWith('--testNamePattern') || a === '--changed');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-life-edges-'));
  process.env.KERMACH_LIFE_EDGES = dir;
  // Taken out of the environment: a run that a test starts is not this part.
  const { KERMACH_TEST_PART: part, KERMACH_TEST_PART_DATA: data } = process.env;
  delete process.env.KERMACH_TEST_PART;
  delete process.env.KERMACH_TEST_PART_DATA;
  return () => {
    const lines = fs
      .readdirSync(dir)
      .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n'))
      .filter(Boolean);
    fs.rmSync(dir, { recursive: true, force: true });
    const ran = new Set(lines.filter((l) => l.startsWith('file ')).map((l) => path.resolve(l.slice(5))));
    const wanted = [...testFiles(path.join(HERE, 'unit')), ...testFiles(path.join(HERE, 'domain'))];
    // One line in the output of the run, so that a ratchet that silently checks nothing is seen (in CI too).
    const say = (text: string): void => console.log(`life edges: ${text}`);
    const missing = wanted.filter((f) => !ran.has(f));
    if (filtered) return say('not checked — the run has a name filter');
    const passed = new Set(lines.filter((l) => l.startsWith('edge ')).map((l) => l.slice(5)));
    if (part && data) {
      const files = [...ran].map((f) => path.relative(path.dirname(HERE), f).split(path.sep).join('/'));
      fs.mkdirSync(path.dirname(data), { recursive: true });
      fs.writeFileSync(data, JSON.stringify({ part, files: files.sort(), edges: [...passed].sort() }, null, 1));
      return say(`${passed.size} in the part ${part}, checked with the other parts (test/suite.mts)`);
    }
    if (missing.length)
      return say(`not checked — ${missing.length} of ${wanted.length} unit and domain test files were not in the run`);
    const { line, problems } = checkEdges(passed, listed());
    say(line);
    if (!problems.length) return;
    throw new Error(
      ['the ratchet of the life edges (test/life-edges.global.ts):', ...problems.map((p) => `  ${p}`)].join('\n'),
    );
  };
}
