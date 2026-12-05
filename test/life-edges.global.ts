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
// the edges and is not checked. `KERMACH_NO_LIFE_EDGES=1` switches the ratchet off (a tool that runs the suite many
// times with a broken source, like a mutation run).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { next } from '../daemon/next/core/life.ts';
import { EVENTS, STAGES, edgeName } from './life-edges.ts';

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
    if (missing.length)
      return say(`not checked — ${missing.length} of ${wanted.length} unit and domain test files were not in the run`);
    const passed = new Set(lines.filter((l) => l.startsWith('edge ')).map((l) => l.slice(5)));
    const allow: Record<string, string> = JSON.parse(
      fs.readFileSync(path.join(HERE, 'unit', 'core', 'life-edges.allow.json'), 'utf8'),
    );
    const legal = STAGES.flatMap((s) => EVENTS.filter((e) => !next(s, e).illegal).map((e) => edgeName(s, e)));
    const unlisted = legal.filter((e) => !passed.has(e) && !(e in allow));
    const stale = Object.keys(allow).filter((e) => passed.has(e));
    const taken = legal.filter((e) => passed.has(e)).length;
    say(`checked — ${taken} of ${legal.length} legal edges are passed by a test, ${Object.keys(allow).length} listed`);
    if (!unlisted.length && !stale.length) return;
    throw new Error(
      [
        'the ratchet of the life edges (test/life-edges.global.ts):',
        ...unlisted.map((e) => `  no test passes the legal edge «${e}», and life-edges.allow.json does not name it`),
        ...stale.map((e) => `  «${e}» is in life-edges.allow.json, and a test passes it now: remove its line`),
      ].join('\n'),
    );
  };
}
