// The tests of CI run in parts (test/parts.cjs, the jobs `static` and `tests` of .github/workflows/ci.yml) and are put
// together in the job `suite` (test/suite.mts). Nothing may be lost by the split: each test file runs once, the life edges are
// checked over the whole set, and the gate `checks` is red when one of these jobs is not green.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { configDefaults } from 'vite-plus/test/config';
import { describe, expect, it } from 'vite-plus/test';
import { checkSuite, type PartData } from '../suite.mts';
import { DOCUMENTS, JOBS, RESULTS, gates, job, resultsOf, ruleOf } from './ci-jobs.ts';

interface Part {
  name: string;
  folders: string[];
  files: string[];
}
const { PARTS, PATTERN, testFiles, startsPrograms, filesOf, problemsOf } = createRequire(import.meta.url)(
  '../parts.cjs',
) as {
  PARTS: Part[];
  PATTERN: string;
  testFiles: () => string[];
  startsPrograms: (text: string) => boolean;
  filesOf: (part: Part, files: string[], parts: Part[]) => string[];
  problemsOf: (parts: Part[], files: string[], starting: string[]) => string[];
};
const ROOT = path.join(import.meta.dirname, '..', '..');
const FILES = testFiles();
const problems = (parts = PARTS, files = FILES, starting: string[] = []) => problemsOf(parts, files, starting);
const QUICK = 'test/unit/core/life.test.mts';
const NAMED = 'test/unit/copy-settings.test.mts';
/** The parts with one of them changed. */
const changed = (name: string, change: (p: Part) => Partial<Part>) =>
  PARTS.map((p) => (p.name === name ? { ...p, ...change(p) } : p));

describe('the parts of the tests', () => {
  it('hold every test file of the tree, each once, and the ones that start programs are not in the job `static`', () => {
    const starting = FILES.filter((f) => startsPrograms(fs.readFileSync(path.join(ROOT, f), 'utf8')));
    expect(starting).toContain(NAMED);
    expect(problems(PARTS, FILES, starting)).toEqual([]);
  });
  it('take for a test file what vitest takes for one', () => {
    expect(configDefaults.include).toEqual([PATTERN]);
    expect(configDefaults.exclude).toEqual(['**/node_modules/**', '**/.git/**']);
    const config = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(config).not.toMatch(/^\s*(include|exclude|dir|projects):/m);
  });
  it('a file that is in no part is named', () => {
    const lost = 'test/other/new.test.mts';
    expect(problems(PARTS, [...FILES, lost])).toEqual([`in no part: ${lost}`]);
    expect(problems(changed('1', () => ({ folders: [] }))).join()).toContain('in no part: test/golden/scenarios/');
  });
  it('a file that is in two parts is named', () => {
    const twice = changed('1', (p) => ({ files: [...p.files, NAMED] }));
    expect(problems(twice)).toEqual([`in the parts 1 and 3: ${NAMED}`]);
    const folders = changed('1', (p) => ({ folders: [...p.folders, 'test/unit/core/'] }));
    expect(problems(folders)).toContain(`in the parts quick and 1: ${QUICK}`);
  });
  it('a new file that starts a program does not go into the job `static` by itself', () => {
    const fresh = 'test/unit/new-command.test.mts';
    expect(problems(PARTS, [...FILES, fresh], [fresh]).join()).toContain(
      `name it in a part of the job tests: ${fresh}`,
    );
    expect(problems(PARTS, [...FILES, fresh])).toEqual([]);
  });
  it('a name of no file, a name written twice and an empty part are named', () => {
    const gone = FILES.filter((f) => f !== NAMED);
    expect(problems(PARTS, gone)).toEqual([`the part 3 names a file that is not there: ${NAMED}`]);
    expect(problems(changed('3', () => ({ files: [] })))).toContain('the part 3 is empty');
    expect(problems(changed('3', (p) => ({ files: [...p.files, NAMED] })))).toEqual([
      `the part 3 names it twice: ${NAMED}`,
    ]);
  });
  it('a file starts programs when it loads child_process, not when it writes or types it', () => {
    for (const text of [
      `import fs from 'node:fs';\nimport { spawn } from 'node:child_process';`,
      `import {\n  execFileSync,\n  spawnSync,\n} from 'child_process';`,
      `const { spawnSync } = require('child_process');`,
      `const cp = await import('node:child_process');`,
    ])
      expect(startsPrograms(text), text).toBe(true);
    for (const text of [
      `import type { ChildProcess } from 'node:child_process';`,
      `  killTree: (c: import('node:child_process').ChildProcess) => {},`,
      `  const code = "require('child_process').spawn('git')";`,
      `// import { spawn } from 'node:child_process';`,
    ])
      expect(startsPrograms(text), text).toBe(false);
  });
});

describe('the parts together', () => {
  const NAMES = PARTS.map((p) => p.name);
  const EDGE = 'starting + PidKnown';
  // Every edge that no part took is listed, so the list fits the data.
  const data: PartData[] = PARTS.map((p) => ({
    part: p.name,
    files: filesOf(p, FILES, PARTS),
    edges: p.name === 'quick' ? [EDGE] : [],
  }));
  const none = checkSuite(NAMES, FILES, data, {}).problems;
  const allow = Object.fromEntries(none.map((p) => [String(/«(.*)»/.exec(p)?.[1]), 'why']));
  const suite = (over: (d: PartData) => PartData[] = (d) => [d], list = allow) =>
    checkSuite(NAMES, FILES, data.flatMap(over), list);

  it('are green when each file ran once and the edges fit the list', () => {
    expect(Object.keys(allow).length).toBeGreaterThan(20);
    const { line, problems: wrong } = suite();
    expect(wrong).toEqual([]);
    expect(line).toMatch(/^checked — 1 of \d+ legal edges/);
  });
  it('an edge that no part took and the list does not name is red', () => {
    const { 'running + Kill': _gone, ...less } = allow;
    expect(suite(undefined, less).problems).toEqual([
      'no test passes the legal edge «running + Kill», and life-edges.allow.json does not name it',
    ]);
  });
  it('an edge of the list that one part took is red, whichever part it was', () => {
    const took = (d: PartData) => [d.part === '3' ? { ...d, edges: ['running + Kill'] } : d];
    expect(suite(took).problems).toEqual([
      '«running + Kill» is in life-edges.allow.json, and a test passes it now: remove its line',
    ]);
  });
  it('a part without data is red, and the edges of the others are not taken for the whole', () => {
    const { line, problems: wrong } = suite((d) => (d.part === '3' ? [] : [d]));
    const its = PARTS.find((p) => p.name === '3')?.files ?? [];
    expect(wrong.toSorted()).toEqual(['the part 3 left no data', ...its.map((f) => `run by no part: ${f}`)].toSorted());
    expect(line).toContain('not checked');
    expect(checkSuite(NAMES, FILES, [], allow).problems).toContain('the part quick left no data');
  });
  it('a file that a part did not run, or that two ran, is red', () => {
    const without = (d: PartData) => [{ ...d, files: d.files.filter((f) => f !== QUICK) }];
    expect(suite(without).problems).toEqual([`run by no part: ${QUICK}`]);
    const twice = (d: PartData) => [d.part === '3' ? { ...d, files: [...d.files, QUICK] } : d];
    expect(suite(twice).problems).toEqual([`run by the parts quick and 3: ${QUICK}`]);
    expect(suite((d) => [d, { ...d, part: 'old' }]).problems).toContain('data of a part that is not there: old');
  });
});

describe('ci.yml', () => {
  it('starts every part once, and leaves its data for the job `suite`', () => {
    const matrix = /^ {8}part: \[(.*)\]$/m.exec(job('tests'))?.[1]?.split(', ');
    expect(['quick', ...(matrix ?? [])]).toEqual(PARTS.map((p) => p.name));
    expect(job('static')).toContain('run: node test/parts.cjs quick\n');
    expect(job('tests')).toContain('run: node test/parts.cjs ${{ matrix.part }}\n');
    expect(job('tests')).toContain('fail-fast: false');
    for (const [name, part] of [
      ['static', 'quick'],
      ['tests', '${{ matrix.part }}'],
    ])
      expect(job(String(name))).toContain(
        `        if: always()\n        uses: actions/upload-artifact@v7\n        with:\n          name: test-part-${part}\n          path: test-results/parts/\n`,
      );
    expect(job('suite')).toContain('needs: [changes, static, tests]\n');
    expect(job('suite')).toContain('pattern: test-part-*\n          path: test-results/parts\n');
    expect(job('suite')).toContain('run: node test/suite.mts test-results/parts');
  });
  it('a job of the parts runs when `static` does, and has around its tests what `static` has', () => {
    expect(ruleOf('tests')).toBe(ruleOf('static'));
    expect(ruleOf('suite')).toBe(ruleOf('static'));
    for (const step of [
      'uses: ./.github/actions/setup',
      'run: pnpm run build:daemon',
      'path: test-results/golden-logs/',
      'node scripts/leftover-guard.cjs after',
      'vitest-worker-exit.log',
    ]) {
      expect(job('static')).toContain(step);
      expect(job('tests')).toContain(step);
    }
    expect([...JOBS.values()].join().split('node scripts/guard-proof.cjs')).toHaveLength(2);
  });
  it('every job is in a required check: all in `checks`, only `ported` in `golden`', () => {
    const needs = (name: string) => /^ {4}needs: \[(.*)\]$/m.exec(job(name))?.[1]?.split(', ') ?? [];
    // `record` waits for its twenty green runs (record-twenty.yml); then it takes the place of `transcripts` in `checks`.
    expect([...needs('checks'), 'ported', 'golden', 'checks', 'record'].sort()).toEqual([...JOBS.keys()].sort());
    expect(needs('golden')).toEqual(['changes', 'ported']);
    expect([...RESULTS.keys()].sort()).toEqual(needs('checks').sort());
  });
  it('the gate is green only for green tests and a green suite, or when documents only skipped them', () => {
    expect(gates([{}, DOCUMENTS])).toEqual([0, 0]);
    const bad = ['STATIC', 'TESTS', 'SUITE'].flatMap((name): Record<string, string>[] => [
      { [name]: 'failure' },
      { [name]: 'cancelled' },
      { [name]: 'skipped' },
      { [name]: '' },
      { ...DOCUMENTS, [name]: 'failure' },
      { [name]: 'skipped', CHANGES: 'failure', CODE: '' },
    ]);
    expect(gates(bad)).toEqual(bad.map(() => 1));
    // Twenty shells: seconds on a busy laptop.
  }, 30_000);
  it('`golden` is green only for green ported checks, or when documents only skipped them', () => {
    expect([...resultsOf('golden')]).toEqual([
      ['changes', 'CHANGES'],
      ['ported', 'PORTED'],
    ]);
    expect(ruleOf('golden')).toBe('${{ always() }}');
    // The one run of the checks: with the names of the app's checks, or, where the variable is empty, with none.
    expect(job('ported')).toContain('        run: node test/golden/ported.cjs ${ONLY:+$APP_PORTED}\n');
    const skipped = { PORTED: 'skipped', CODE: 'false' };
    expect(gates([{}, skipped], 'golden')).toEqual([0, 0]);
    const bad: Record<string, string>[] = [
      { PORTED: 'failure' },
      { PORTED: 'cancelled' },
      { PORTED: '' },
      { PORTED: 'skipped' },
      { ...skipped, CODE: '' },
      { ...skipped, CHANGES: 'failure' },
      { ...skipped, PORTED: 'cancelled' },
    ];
    expect(gates(bad, 'golden')).toEqual(bad.map(() => 1));
  }, 30_000);
});
