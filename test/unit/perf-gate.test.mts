// scripts/perf-gate.cjs after Migration 05 S5 PR 15 (docs/migration-05-measure-desktop.md §8). Nothing here measures: the rows
// are made up (test/fixtures/perf-gate-rows.cjs), and the driver is never asked to run a block.
// - the old mode of three builds (v111, v120, main) prints what it printed before: the output of `sum` on made-up files is the one
//   the script gave before the change (test/fixtures/perf-gate-three.expected.txt), and the order of its blocks is the same;
// - the sides come from the arguments: three builds, or one build with the two pages; both together or neither is refused;
// - the order of the pages mode: A B A B A B, the reverse in sitting 2, throwaway sitting 0 is one block a side;
// - the verdict of the pages mode: window_ms of legacy against data_ms of next, +10 % a row, the gap over 100 ms is a question
//   for the owners, fewer than 18 values a side is not a verdict, and the rows left out are named and are not counted.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const GATE = path.join(ROOT, 'scripts', 'perf-gate.cjs');
const gate = require('../../scripts/perf-gate.cjs');
const { block, writeThree } = require('../fixtures/perf-gate-rows.cjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-gate-test-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

type Row = Record<string, unknown>;
/** 18 values a side: six blocks of three rounds. `legacy` and `next` give the fields of a side; a row of next also has a wrong window_ms. */
function pagesRows(legacy: (kind: string) => Row, next: (kind: string) => Row, perSide = 6): Row[] {
  const rows: Row[] = [];
  for (let b = 0; b < perSide; b++)
    for (const [side, f] of [
      ['legacy', legacy],
      ['next', next],
    ] as const)
      for (const r of block((kind: string) => f(kind)))
        rows.push({ ...r, side, sitting: 1 + (b % 2), block: `0${b}-${side}` });
  return rows;
}
const even = (kind: string): Row => ({ window_ms: 1000, three_tabs_ms: 900, data_ms: 1000, gap_ms: 40 });

describe('perf-gate: the old mode of three builds', () => {
  it('prints what it printed before', () => {
    const dir = path.join(tmp, 'three');
    writeThree(dir);
    const r = spawnSync(process.execPath, [GATE, 'sum', '--dir', dir], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    const expected = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'perf-gate-three.expected.txt'), 'utf8');
    expect(r.stdout.replaceAll(dir, 'X')).toBe(expected);
  });
  it('keeps the order of its blocks', () => {
    expect(gate.order(0)).toEqual(['v111', 'v120', 'main']);
    expect(gate.order(1)).toEqual(['v111', 'v120', 'main', 'v111', 'v120', 'main', 'v111', 'v120', 'main']);
    expect(gate.order(2)).toEqual(['main', 'v120', 'v111', 'main', 'v120', 'v111', 'main', 'v120', 'v111']);
  });
});

describe('perf-gate: the sides', () => {
  it('three builds', () => {
    const s = gate.parseSides(['run', '--dir', 'd', '--sitting', '1', '--v111', 'a', '--v120', 'b', '--main', 'c']);
    expect(s.mode).toBe('builds');
    expect(s.sides).toEqual(['v111', 'v120', 'main']);
  });
  it('one build, two pages', () => {
    const s = gate.parseSides(['run', '--dir', 'd', '--sitting', '1', '--app', 'a']);
    expect(s.mode).toBe('pages');
    expect(s.sides).toEqual(['legacy', 'next']);
    expect(s.pages).toEqual({ legacy: 'legacy', next: 'next' });
  });
  it('sum names the mode by --ab pages', () => {
    expect(gate.parseSides(['sum', '--dir', 'd', '--ab', 'pages']).mode).toBe('pages');
    expect(gate.parseSides(['sum', '--dir', 'd']).mode).toBe('builds');
  });
  it('refuses both and refuses a half', () => {
    expect(() => gate.parseSides(['run', '--app', 'a', '--v111', 'a'])).toThrow(/either/);
    expect(() => gate.parseSides(['run', '--dir', 'd', '--sitting', '1'])).toThrow(/--app|--v111/);
  });
});

describe('perf-gate: the order of the pages mode', () => {
  const A = 'legacy';
  const B = 'next';
  it('A B A B A B, then the reverse', () => {
    expect(gate.pagesOrder(1)).toEqual([A, B, A, B, A, B]);
    expect(gate.pagesOrder(2)).toEqual([B, A, B, A, B, A]);
    expect(gate.pagesOrder(0)).toEqual([A, B]);
  });
  it('is 18 values a side in the two sittings', () => {
    const all = [...gate.pagesOrder(1), ...gate.pagesOrder(2)];
    expect(all.filter((s: string) => s === A).length * 3).toBe(18);
    expect(all.filter((s: string) => s === B).length * 3).toBe(18);
  });
});

describe('perf-gate: the verdict of the pages mode', () => {
  const verdict = (rows: Row[], leaveOut: string[] = []) => gate.pagesVerdict(rows, { leaveOut });
  const at = (v: any, id: string) => v.rows.find((r: any) => r.id === id);

  it('equal pages pass, and the window row compares window_ms of legacy with data_ms of next', () => {
    const v = verdict(pagesRows(even, (k) => ({ ...even(k), window_ms: 9999 })));
    expect(v.passes).toBe(true);
    expect(at(v, 'first-cold').change).toBeCloseTo(0, 5);
    expect(v.text).toMatch(/within \+10 %/);
  });
  it('a next page 11 % slower on the first window fails that row only', () => {
    const v = verdict(pagesRows(even, (k) => ({ ...even(k), data_ms: k === 'cold' ? 1110 : 1000 })));
    expect(v.passes).toBe(false);
    expect(at(v, 'first-cold').over).toBe(true);
    expect(at(v, 'first-warm').over).toBe(false);
    expect(v.text).toMatch(/OVER \+10 %.*first window ready, cold/);
  });
  it('exactly +10 % is within', () => {
    const v = verdict(pagesRows(even, (k) => ({ ...even(k), data_ms: 1100 })));
    expect(v.passes).toBe(true);
  });
  it('a gap over 100 ms is a question for the owners, 100 ms is not', () => {
    const slow = verdict(pagesRows(even, (k) => ({ ...even(k), gap_ms: 101 })));
    expect(slow.question).toBe(true);
    expect(slow.text).toMatch(/QUESTION FOR THE OWNERS/);
    const edge = verdict(pagesRows(even, (k) => ({ ...even(k), gap_ms: 100 })));
    expect(edge.question).toBe(false);
    expect(edge.text).not.toMatch(/QUESTION FOR THE OWNERS/);
  });
  it('the gap is its own line and does not fail the +10 % rule', () => {
    const v = verdict(pagesRows(even, (k) => ({ ...even(k), gap_ms: 250 })));
    expect(v.passes).toBe(true);
    expect(v.question).toBe(true);
  });
  it('fewer than 18 values a side is not a verdict', () => {
    const v = verdict(pagesRows(even, even, 1));
    expect(v.passes).toBe(false);
    expect(v.text).toMatch(/NOT ENOUGH/);
  });

  const tabsSlow = (k: string): Row => (k === 'tabs' ? { ...even(k), data_ms: 1500, three_tabs_ms: 1500 } : even(k));
  it('without the key every row counts, the three-tab ones too', () => {
    const v = verdict(pagesRows(even, tabsSlow));
    expect(v.passes).toBe(false);
    expect(at(v, 'first-tabs').counted).toBe(true);
    expect(at(v, 'third-tab').counted).toBe(true);
    expect(v.text).not.toMatch(/NOT COUNTED/);
  });
  it('with the key the named rows are out of the verdict and the output says which', () => {
    const v = verdict(pagesRows(even, tabsSlow), gate.parseLeaveOut('three-tabs'));
    expect(v.passes).toBe(true);
    expect(at(v, 'first-tabs').counted).toBe(false);
    expect(at(v, 'third-tab').counted).toBe(false);
    expect(at(v, 'first-cold').counted).toBe(true);
    expect(v.text).toMatch(/NOT COUNTED.*first window ready, three tabs/s);
    expect(v.text).toMatch(/NOT COUNTED.*third tab attached/s);
  });
  it('the key leaves out nothing else: a slow cold row still fails', () => {
    const v = verdict(
      pagesRows(even, (k) => ({ ...even(k), data_ms: 1500 })),
      gate.parseLeaveOut('three-tabs'),
    );
    expect(v.passes).toBe(false);
    expect(at(v, 'first-cold').over).toBe(true);
  });
  it('the key takes a list and refuses an unknown name', () => {
    expect(gate.parseLeaveOut('first-tabs,third-tab')).toEqual(['first-tabs', 'third-tab']);
    expect(gate.parseLeaveOut('')).toEqual([]);
    expect(() => gate.parseLeaveOut('nope')).toThrow(/nope/);
  });
});
