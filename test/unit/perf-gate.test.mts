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
const { block, writeBlock, writeThree } = require('../fixtures/perf-gate-rows.cjs');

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
    expect(s.pages).toEqual({ legacy: 'legacy', next: 'projects:next,project:legacy' });
  });
  it('the pages of the next side are a parameter: next (S8) works, a wrong value is refused', () => {
    const at = (v: string) => gate.parseSides(['run', '--ab', 'pages', '--app', 'a', '--next-pages', v]);
    expect(at('next').pages.next).toBe('next');
    expect(at('projects:next,project:next').pages.next).toBe('projects:next,project:next');
    for (const bad of [
      'legacy',
      'nope',
      'projects:next',
      'projects:next,project:old',
      'projects:next,projects:next',
      '',
    ])
      expect(() => at(bad), bad).toThrow(/--next-pages/);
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

describe('perf-gate: the mixed side of S5 (projects:next,project:legacy)', () => {
  const MIXED = 'projects:next,project:legacy';
  const verdict = (rows: Row[], next = MIXED) => gate.pagesVerdict(rows, { leaveOut: [], next });
  const at = (v: any, id: string) => v.rows.find((r: any) => r.id === id);
  // The next side in S5: the projects window is new (data_ms), the project window is legacy (no data_ms, no gap_ms).
  const mixedNext = (k: string): Row =>
    k === 'tabs' ? { window_ms: 1000, three_tabs_ms: 900 } : { window_ms: 5000, data_ms: 1000, gap_ms: 40 };
  const legacy = (k: string): Row => ({ window_ms: 1000, three_tabs_ms: 900 });

  it('cold and warm compare window_ms with data_ms, tabs compares window_ms with window_ms', () => {
    const v = verdict(pagesRows(legacy, mixedNext));
    expect(v.passes).toBe(true);
    expect(at(v, 'first-cold').keyNext).toBe('data_ms');
    expect(at(v, 'first-warm').keyNext).toBe('data_ms');
    expect(at(v, 'first-tabs').keyNext).toBe('window_ms');
    expect(at(v, 'first-tabs').nNext).toBe(18);
    expect(at(v, 'first-tabs').change).toBeCloseTo(0, 5);
    expect(v.text).not.toMatch(/NOT ENOUGH/);
  });
  it('the first window of tabs is in the verdict: 11 % slower on window_ms fails it', () => {
    const v = verdict(pagesRows(legacy, (k) => (k === 'tabs' ? { ...mixedNext(k), window_ms: 1110 } : mixedNext(k))));
    expect(v.passes).toBe(false);
    expect(at(v, 'first-tabs').over).toBe(true);
    expect(at(v, 'first-cold').over).toBe(false);
  });
  it('the third tab and the memory rows count as they are', () => {
    const v = verdict(pagesRows(legacy, (k) => ({ ...mixedNext(k), three_tabs_ms: 1100, app_ws_mb: 400 })));
    expect(v.passes).toBe(false);
    const over = v.rows.filter((r: any) => r.over).map((r: any) => r.id);
    expect(over).toContain('third-tab');
    expect(over).toContain('ws-cold');
    expect(over).not.toContain('first-tabs');
  });
  it('the gap is for the kinds whose first window is new: cold and warm, not tabs', () => {
    const v = verdict(pagesRows(legacy, mixedNext));
    const tabs = v.gaps.find((g: any) => g.kind === 'tabs');
    expect(tabs.applies).toBe(false);
    expect(v.gaps.find((g: any) => g.kind === 'cold').applies).toBe(true);
    expect(v.question).toBe(false);
    expect(v.text).toMatch(/not applicable/);
    const wide = verdict(pagesRows(legacy, (k) => ({ ...mixedNext(k), gap_ms: k === 'tabs' ? 500 : 40 })));
    expect(wide.question).toBe(false);
    const wideCold = verdict(pagesRows(legacy, (k) => ({ ...mixedNext(k), gap_ms: 150 })));
    expect(wideCold.question).toBe(true);
    expect(wideCold.text).toMatch(/cold 150 ms/);
    expect(wideCold.text).not.toMatch(/three tabs 150/);
  });
  it('every row counts and nothing is left out', () => {
    const v = verdict(pagesRows(legacy, mixedNext));
    expect(v.rows.every((r: any) => r.counted)).toBe(true);
    expect(v.text).not.toMatch(/NOT COUNTED/);
  });
  it('the all-next side (S8) still compares data_ms on every first window', () => {
    const v = verdict(
      pagesRows(legacy, (k) => ({ window_ms: 5000, data_ms: 1000, gap_ms: 40, three_tabs_ms: 900 })),
      'next',
    );
    expect(v.passes).toBe(true);
    expect(at(v, 'first-tabs').keyNext).toBe('data_ms');
    expect(v.gaps.every((g: any) => g.applies)).toBe(true);
  });
});

describe('perf-gate: sum knows the pages of the run', () => {
  const MIXED = 'projects:next,project:legacy';
  const mk = (name: string, next: string | null) => {
    const dir = path.join(tmp, name);
    for (const sitting of [1, 2]) {
      const turn = sitting === 1 ? ['legacy', 'next'] : ['next', 'legacy'];
      [...turn, ...turn, ...turn].forEach((side, i) =>
        writeBlock(
          dir,
          sitting,
          `${String(i + 1).padStart(2, '0')}-${side}`,
          block((kind: string) =>
            side === 'next' && kind !== 'tabs'
              ? { window_ms: 5000, data_ms: 1000, gap_ms: 40 }
              : { window_ms: 1000, three_tabs_ms: 900 },
          ),
        ),
      );
      if (next !== null) fs.writeFileSync(path.join(dir, `s${sitting}`, 'pages.json'), JSON.stringify({ next }));
    }
    return dir;
  };
  const sum = (dir: string, ...more: string[]) =>
    spawnSync(process.execPath, [GATE, 'sum', '--ab', 'pages', '--dir', dir, ...more], { encoding: 'utf8' });

  it('a run with the default pages is summed with the default', () => {
    const r = sum(mk('sum-ok', MIXED));
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/the A.B PASSES/);
  });
  it('a run of another value is refused, not summed by the rules of the default', () => {
    const r = sum(mk('sum-other', 'next'));
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/next/);
    expect(r.stderr).toMatch(/projects:next,project:legacy/);
  });
  it('the same run is summed with its own value', () => {
    const dir = mk('sum-own', 'next');
    expect(sum(dir, '--next-pages', 'next').status).toBe(0);
  });
  it('a run with no record of its pages is refused', () => {
    const r = sum(mk('sum-none', null));
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/pages.json/);
  });
  it('a record that differs between the sittings is refused', () => {
    const dir = mk('sum-split', MIXED);
    fs.writeFileSync(path.join(dir, 's2', 'pages.json'), JSON.stringify({ next: 'next' }));
    expect(sum(dir).status).not.toBe(0);
  });
});
