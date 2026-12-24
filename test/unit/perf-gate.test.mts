// scripts/perf-gate.cjs after Migration 05 S5 PR 15 (docs/migration-05-measure-desktop.md §8). Nothing here measures: the rows
// are made up (test/fixtures/perf-gate-rows.cjs), and the driver is never asked to run a block.
// - the mode of three builds (v111, v120, main): the output of `sum` on made-up files is test/fixtures/perf-gate-three.expected.txt
//   (its tables are those the script gave before S5), the order of its blocks, and its verdict: main against 1.2.0, +3 % a gate row;
// - the sides come from the arguments: three builds, or one build with the two pages; both together or neither is refused;
// - the order of the pages mode: A B A B A B, the reverse in sitting 2, throwaway sitting 0 is one block a side;
// - the verdict of the pages mode: the later of window_ms and fcp_ms on both sides, +50 % a row (answers-05-s9 §3); the gap,
//   fp_ms − window_ms of the new page (its first paint), over 100 ms is not a pass (the owners, 24.12.2026), and the time to
//   fcp_ms is printed only; fewer than 18 values of a row or of a gap is not a pass; the rows left out are named and are not
//   counted; the exit code of `sum` says the same as its last line.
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
const { block, writeBlock, writeThree, writeSides } = require('../fixtures/perf-gate-rows.cjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-gate-test-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

type Row = Record<string, unknown>;
/** 18 values a side: six blocks of three rounds. `legacy` and `next` give the fields of a side. */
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
const even = (kind: string): Row => ({
  window_ms: 1000,
  three_tabs_ms: 900,
  data_ms: 1000,
  fp_ms: 1000,
  fcp_ms: 1000,
});

describe('perf-gate: the mode of three builds', () => {
  it('prints the verdict, the tables and the report of 1.1.1', () => {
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

// answers-05-s5 §4: the gate is main against 1.2.0, +3 % a gate row, both sittings pooled (answers-05-gate §2).
describe('perf-gate: the verdict of three builds', () => {
  let n = 0;
  /** `sum` on made-up sittings: the milliseconds of the first window by side, and other fields of a side. */
  const sum = (ms: Record<string, number>, more: (side: string, kind: string) => Row = () => ({})) => {
    const dir = path.join(tmp, `builds-${++n}`);
    writeSides(dir, (side: string, kind: string) => ({ window_ms: ms[side], ...more(side, kind) }));
    return spawnSync(process.execPath, [GATE, 'sum', '--dir', dir], { encoding: 'utf8' });
  };
  const PASSES = /^the gate PASSES: main is within \+3 % of 1\.2\.0 on every gate row$/m;
  const FAILS = /^the gate does NOT pass: main is OVER \+3 % of 1\.2\.0: (.*)$/m;

  it('the old rule was green, the new one is red: main is +3.7 % against 1.2.0 on the cold start', () => {
    // Cold: 1.2.0 is +6 % of 1.1.1 and main +9.9 %; warm and three tabs: both +7 %. So the machine counted, and main was
    // within +10 % of 1.1.1.
    const r = sum({ v111: 1000, v120: 1070, main: 1070 }, (side, kind) =>
      kind === 'cold' ? { window_ms: { v111: 1000, v120: 1060, main: 1099 }[side] } : {},
    );
    expect(r.stdout).toMatch(/main vs 1\.1\.1 is within \+10 % on every gate row/);
    expect(FAILS.exec(r.stdout)?.[1]).toBe('first window ready, cold, ms +3.7 %');
    expect(r.status).toBe(1);
  });
  it('the old rule was red, the new one is green: main is +13.1 % of 1.1.1, as 1.2.0 is (16.12.2026)', () => {
    const r = sum({ v111: 1000, v120: 1129, main: 1131 });
    expect(r.stdout).toMatch(/main vs 1\.1\.1 is OVER \+10 %/);
    expect(r.stdout).toMatch(PASSES);
    expect(r.status).toBe(0);
  });
  it('the verdict is the first thing printed, and the only one', () => {
    for (const main of [1000, 1040]) {
      const r = sum({ v111: 1000, v120: 1000, main });
      expect(r.stdout.split('\n')[0]).toMatch(/^## Verdict: main vs 1\.2\.0/);
      const at = r.stdout.search(main === 1000 ? PASSES : FAILS);
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(r.stdout.indexOf('## Pooled'));
      expect(r.stdout.match(/the gate (PASSES|does NOT pass)/g)).toHaveLength(1);
      expect(r.stdout).toMatch(/^## Report, not the gate: 1\.1\.1/m);
    }
  });
  it('exactly +3 % is within, and main may be faster', () => {
    expect(sum({ v111: 1000, v120: 1000, main: 1030 }).status).toBe(0);
    expect(sum({ v111: 1000, v120: 1000, main: 1031 }).status).toBe(1);
    expect(sum({ v111: 1000, v120: 1000, main: 500 }).status).toBe(0);
  });
  it('every gate row counts, the rows that do not gate never do', () => {
    const same = { v111: 1000, v120: 1000, main: 1000 };
    const onMain = (kind: string, fields: Row) => sum(same, (side, k) => (side === 'main' && k === kind ? fields : {}));
    const rows: [string, Row, string][] = [
      ['warm', { window_ms: 1040 }, 'first window ready, warm, ms +4.0 %'],
      ['tabs', { window_ms: 1040 }, 'first window ready, three tabs, ms +4.0 %'],
      ['tabs', { three_tabs_ms: 936 }, 'third tab attached, ms +4.0 %'],
      ['cold', { app_ws_mb: 312 }, 'app memory, cold, working set, MB +4.0 %'],
      ['tabs', { app_private_mb: 208 }, 'app memory, three tabs, private, MB +4.0 %'],
    ];
    for (const [kind, fields, name] of rows) {
      const r = onMain(kind, fields);
      expect(FAILS.exec(r.stdout)?.[1], name).toBe(name);
      expect(r.status, name).toBe(1);
    }
    expect(onMain('warm', { connected_ms: 800, before_js_ms: 900 }).status).toBe(0);
  });
  it('the sittings are pooled: one of them over +3 % is not a verdict of its own', () => {
    const dir = path.join(tmp, 'builds-pooled');
    writeThree(dir);
    const r = spawnSync(process.execPath, [GATE, 'sum', '--dir', dir], { encoding: 'utf8' });
    // Warm: +3.3 % in sitting 1, +2.4 % pooled.
    expect(r.stdout).toMatch(/first window ready, warm, ms .* \+3\.3 % \|/);
    expect(r.stdout).toMatch(PASSES);
    expect(r.status).toBe(0);
  });
  it('a row with fewer than 18 values of a side is not a pass', () => {
    const r = sum({ v111: 1000, v120: 1000, main: 1000 }, (side, kind) =>
      side === 'main' && kind === 'cold' ? { app_ws_mb: null } : {},
    );
    expect(r.stdout).toMatch(
      /^the gate does NOT pass: NOT ENOUGH values \(18 a side\): app memory, cold, working set, MB 18\/0$/m,
    );
    expect(r.status).toBe(1);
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
  /** The first paint `ms` after the window, and the texts with it, or `texts` ms after the window. */
  const gapOf =
    (ms: number, texts = ms) =>
    (k: string): Row => ({ ...even(k), fp_ms: 1000 + ms, fcp_ms: 1000 + texts });

  it('equal pages pass, and the window row compares the later of window_ms and fcp_ms on both sides', () => {
    const v = verdict(pagesRows(even, (k) => ({ ...even(k), window_ms: 960 })));
    expect(v.passes).toBe(true);
    expect(at(v, 'first-cold').change).toBeCloseTo(0, 5);
    expect(v.text).toMatch(/within \+50 %/);
  });
  // docs/answers-05-s9.md §3: only a row more than 50 % worse stops; from over +10 % to +50 % it is named. The window
  // of the slow row is as late as its paint, so the gap has no part in it.
  const cold = (ms: number) =>
    verdict(
      pagesRows(even, (k) => ({ ...even(k), ...(k === 'cold' ? { window_ms: ms, fp_ms: ms, fcp_ms: ms } : {}) })),
    );
  const NAMED = /over \+10 % and up to \+50 %[^\n]*/;
  it('exactly +10 % passes and is not named', () => {
    const v = cold(1100);
    expect(v.passes).toBe(true);
    expect(v.text).not.toMatch(NAMED);
  });
  it('just over +10 % passes, and the row is named with both numbers', () => {
    const v = cold(1101);
    expect(v.passes).toBe(true);
    expect(at(v, 'first-cold').over).toBe(false);
    expect(at(v, 'first-warm').named).toBe(false);
    expect(v.text.match(NAMED)?.[0]).toMatch(/first window ready, cold, ms \+10\.1 % \(legacy 1000, next 1101\)/);
  });
  it('exactly +50 % passes and is named', () => {
    const v = cold(1500);
    expect(v.passes).toBe(true);
    expect(v.text.match(NAMED)?.[0]).toMatch(/cold, ms \+50\.0 % \(legacy 1000, next 1500\)/);
  });
  it('just over +50 % stops that row only, with both numbers', () => {
    const v = cold(1501);
    expect(v.passes).toBe(false);
    expect(at(v, 'first-cold').over).toBe(true);
    expect(at(v, 'first-cold').named).toBe(false);
    expect(at(v, 'first-warm').over).toBe(false);
    expect(v.text).toMatch(/OVER \+50 %: first window ready, cold, ms \+50\.1 % \(legacy 1000, next 1501\)/);
    expect(v.text).toMatch(/does NOT pass/);
  });
  // The owners, 24.12.2026, in place of answers-05-s9 §3.4: the window must not stand empty for more than 100 ms.
  it('a gap of exactly 100 ms passes', () => {
    const v = verdict(pagesRows(gapOf(100), gapOf(100)));
    expect(v.passes).toBe(true);
    expect(v.text).toMatch(/the gap is within 100 ms on every counted kind/);
  });
  it('a gap over 100 ms stops the flip, also when every row is even, and each kind is named', () => {
    const v = verdict(pagesRows(gapOf(101), gapOf(101)));
    expect(v.rows.every((r: any) => !r.over)).toBe(true);
    expect(v.passes).toBe(false);
    expect(v.text).toMatch(/\| cold \| yes \| 101 \| 18 \| 101 \|/);
    expect(v.text).toMatch(/the gap is OVER 100 ms: cold 101; warm 101/);
  });
  // The gap guards against an empty window. Before D-065 the first paint of the project page came together with its texts,
  // long after the window; since D-065 the frame makes it (the owners, 24.12.2026).
  it('the old fault stops the flip: the first paint comes together with the texts, long after the window', () => {
    const v = verdict(pagesRows(gapOf(400), gapOf(400)));
    expect(v.rows.every((r: any) => !r.over)).toBe(true);
    expect(v.passes).toBe(false);
    expect(v.text).toMatch(/the gap is OVER 100 ms: cold 400; warm 400/);
  });
  it('a frame in time passes, however late the texts: the time to them is printed only', () => {
    const v = verdict(pagesRows(gapOf(20, 400), gapOf(20, 400)));
    expect(v.passes).toBe(true);
    expect(v.text).toMatch(/\| cold \| yes \| 20 \| 18 \| 400 \|/);
    expect(v.text).toMatch(/the gap is within 100 ms on every counted kind/);
  });
  it('a start with no first paint is a missing gap, not a pass: the texts do not stand in for it', () => {
    const v = verdict(pagesRows(even, (k) => ({ ...even(k), fp_ms: undefined })));
    expect(v.rows.every((r: any) => r.enough && !r.over)).toBe(true);
    expect(v.passes).toBe(false);
    expect(v.text).toMatch(/NOT ENOUGH gaps \(need 18\): cold 0; warm 0/);
  });
  it('the gap of a row that is left out stops nothing', () => {
    const v = verdict(pagesRows(gapOf(900), gapOf(900)), ['first-cold', 'first-warm', 'first-tabs']);
    expect(v.passes).toBe(true);
    expect(v.text).not.toMatch(/the gap is/);
  });
  it('a start with no gap is a missing value of its row: not a pass', () => {
    const v = verdict(pagesRows(even, (k) => ({ ...even(k), fcp_ms: k === 'cold' ? undefined : 1000 })));
    expect(v.passes).toBe(false);
    expect(v.text).toMatch(/NOT ENOUGH values[^\n]*first window ready, cold, ms 18\/0/);
  });
  it('fewer than 18 values a side is not a verdict', () => {
    const v = verdict(pagesRows(even, even, 1));
    expect(v.passes).toBe(false);
    expect(v.text).toMatch(/NOT ENOUGH/);
  });

  const tabsSlow = (k: string): Row => (k === 'tabs' ? { ...even(k), fcp_ms: 1600, three_tabs_ms: 1600 } : even(k));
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
      pagesRows(even, (k) => ({ ...even(k), fcp_ms: 1600 })),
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
  // The next side in S5: the projects window is new (window_ms, data_ms, fcp_ms), the project window is legacy (no data_ms).
  const mixedNext = (k: string): Row =>
    k === 'tabs'
      ? { window_ms: 1000, fp_ms: 1000, fcp_ms: 1000, three_tabs_ms: 900 }
      : { window_ms: 960, data_ms: 990, fp_ms: 970, fcp_ms: 1000 };
  const legacy = (k: string): Row => ({ window_ms: 1000, fcp_ms: 1000, three_tabs_ms: 900 });

  it('every first window compares the later of window_ms and fcp_ms, whichever page it loads', () => {
    const v = verdict(pagesRows(legacy, mixedNext));
    expect(v.passes).toBe(true);
    for (const id of ['first-cold', 'first-warm', 'first-tabs']) {
      expect(at(v, id).keyNext).toBe('later of window_ms and fcp_ms');
      expect(at(v, id).keyLegacy).toBe('later of window_ms and fcp_ms');
    }
    expect(at(v, 'first-tabs').nNext).toBe(18);
    expect(at(v, 'first-tabs').change).toBeCloseTo(0, 5);
    expect(v.text).not.toMatch(/NOT ENOUGH/);
  });
  it('the first window of tabs is in the verdict: 51 % slower on window_ms fails it', () => {
    const v = verdict(pagesRows(legacy, (k) => (k === 'tabs' ? { ...mixedNext(k), window_ms: 1510 } : mixedNext(k))));
    expect(v.passes).toBe(false);
    expect(at(v, 'first-tabs').over).toBe(true);
    expect(at(v, 'first-cold').over).toBe(false);
  });
  it('the third tab and the memory rows count as they are', () => {
    const v = verdict(pagesRows(legacy, (k) => ({ ...mixedNext(k), three_tabs_ms: 1400, app_ws_mb: 460 })));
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
    expect(v.text).toMatch(/not applicable/);
    // The median of a new page's gap is printed for cold, not for the legacy project window.
    const wideCold = verdict(
      pagesRows(
        (k) => ({ ...legacy(k), fcp_ms: 1110 }),
        (k) => (k === 'tabs' ? mixedNext(k) : { ...mixedNext(k), fp_ms: 1110, fcp_ms: 1110 }),
      ),
    );
    expect(wideCold.text).toMatch(/\| cold \| yes \| 150 \| 18 \| 150 \|/);
    // It stops the flip; the legacy window of `tabs` has no gap to stop it.
    expect(wideCold.passes).toBe(false);
    expect(wideCold.text).toMatch(/the gap is OVER 100 ms: cold 150; warm 150\n/);
  });
  // docs/answers-05-pages-ab.md §2 and §4: the window is shown at ready-to-show, so the person sees the content at the
  // later of ready-to-show and the first contentful paint.
  const shownLate = (k: string): Row =>
    k === 'tabs'
      ? { window_ms: 1000, fcp_ms: 1000, three_tabs_ms: 900 }
      : { window_ms: 1520, data_ms: 1460, fcp_ms: 1480 };
  it('an fcp_ms 40 ms before a window_ms 52 % over legacy is not a pass (§4.4)', () => {
    const v = verdict(pagesRows(legacy, shownLate));
    expect(v.passes).toBe(false);
    expect(at(v, 'first-cold').over).toBe(true);
    expect(at(v, 'first-cold').change).toBeCloseTo(52, 5);
    expect(at(v, 'first-warm').over).toBe(true);
    expect(v.text).toMatch(/OVER \+50 %.*first window ready, cold/);
  });
  it('the later of the two is taken per start, and the median of those', () => {
    // Half the starts show the window later, half the content: per start the later is always 1600, each median is 1300.
    const n: Record<string, number> = { cold: 0, warm: 0 };
    const v = verdict(
      pagesRows(legacy, (k) =>
        k === 'tabs'
          ? mixedNext(k)
          : n[k]++ % 2
            ? { window_ms: 1600, fcp_ms: 1000 }
            : { window_ms: 1000, fcp_ms: 1600 },
      ),
    );
    expect(at(v, 'first-cold').mNext).toBe(1600);
    expect(at(v, 'first-cold').over).toBe(true);
  });
  it('the table prints the three marks of each side beside the key (§4.2, answers-05-s7 §5)', () => {
    const v = verdict(pagesRows(legacy, shownLate));
    const line = v.text.split('\n').find((l: string) => l.startsWith('| first window ready, cold'));
    expect(line).toMatch(/window_ms 1520, data_ms 1460, fcp_ms 1480/);
    expect(line).toMatch(/window_ms 1000, data_ms NaN, fcp_ms 1000/);
  });
  it('every row counts and nothing is left out', () => {
    const v = verdict(pagesRows(legacy, mixedNext));
    expect(v.rows.every((r: any) => r.counted)).toBe(true);
    expect(v.text).not.toMatch(/NOT COUNTED/);
  });
  it('the all-next side (S8) takes the later of window_ms and fcp_ms on every first window, and every gap applies', () => {
    const v = verdict(
      pagesRows(legacy, () => ({ window_ms: 960, data_ms: 990, fp_ms: 970, fcp_ms: 1000, three_tabs_ms: 900 })),
      'next',
    );
    expect(v.passes).toBe(true);
    expect(at(v, 'first-tabs').keyNext).toBe('later of window_ms and fcp_ms');
    expect(v.gaps.every((g: any) => g.applies)).toBe(true);
  });
  it('a run without fcp_ms (before §5, e21189c) has no value of a first window, so it is not a pass', () => {
    const v = verdict(
      pagesRows(
        () => ({ window_ms: 1000, three_tabs_ms: 900 }),
        (k) => (k === 'tabs' ? { window_ms: 1000, three_tabs_ms: 900 } : { window_ms: 960, data_ms: 1000, gap_ms: 40 }),
      ),
    );
    expect(v.passes).toBe(false);
    expect(at(v, 'first-cold').nNext).toBe(0);
    expect(v.text).toMatch(/NOT ENOUGH/);
  });
});

describe('perf-gate: the first contentful paint is the mark of the first window (answers-05-s7 §5)', () => {
  const verdict = (rows: Row[], next = 'next') => gate.pagesVerdict(rows, { leaveOut: [], next });
  const at = (v: any, id: string) => v.rows.find((r: any) => r.id === id);
  const legacy = (_k: string): Row => ({ window_ms: 1000, fcp_ms: 1000, three_tabs_ms: 900 });
  // The window and the data are ready at 1480 (+48 %), the first frame with content comes 40 ms after both (+52 %).
  const late = (_k: string): Row => ({ window_ms: 1480, data_ms: 1480, fp_ms: 1490, fcp_ms: 1520, three_tabs_ms: 900 });
  it('an fcp_ms of the new page 40 ms after both other marks is the value of the start', () => {
    const v = verdict(pagesRows(legacy, late));
    expect(at(v, 'first-cold').mNext).toBe(1520);
    expect(at(v, 'first-cold').change).toBeCloseTo(52, 5);
    expect(at(v, 'first-cold').over).toBe(true);
    expect(v.passes).toBe(false);
  });
  it('the legacy side is the later of its window_ms and fcp_ms too', () => {
    const v = verdict(pagesRows((k) => ({ ...legacy(k), fcp_ms: 1520 }), late));
    expect(at(v, 'first-cold').mLegacy).toBe(1520);
    expect(at(v, 'first-cold').change).toBeCloseTo(0, 5);
  });
  it('the gap is fp_ms − window_ms of the new page, the time to fcp_ms stands beside it, and the table prints the three marks', () => {
    const v = verdict(pagesRows(legacy, late));
    expect(v.gaps.find((g: any) => g.kind === 'cold')).toMatchObject({ m: 10, texts: 40 });
    const line = v.text.split('\n').find((l: string) => l.startsWith('| first window ready, cold'));
    expect(line).toMatch(/window_ms 1480, data_ms 1480, fcp_ms 1520/);
  });
});

describe('perf-gate: sum knows the pages of the run', () => {
  const MIXED = 'projects:next,project:legacy';
  /** Adds to or overrides the fields of a row: its side, its kind, and whether it is the first row of its side and kind. */
  type More = (side: string, kind: string, first: boolean) => Row;
  const mk = (name: string, next: string | null, more: More = () => ({})) => {
    const dir = path.join(tmp, name);
    for (const sitting of [1, 2]) {
      const turn = sitting === 1 ? ['legacy', 'next'] : ['next', 'legacy'];
      [...turn, ...turn, ...turn].forEach((side, i) =>
        writeBlock(
          dir,
          sitting,
          `${String(i + 1).padStart(2, '0')}-${side}`,
          block((kind: string, round: number) => ({
            ...(side === 'next' && kind !== 'tabs'
              ? { window_ms: 960, data_ms: 990, fp_ms: 970, fcp_ms: 1000 }
              : { window_ms: 1000, fp_ms: 1000, fcp_ms: 1000, three_tabs_ms: 900 }),
            ...more(side as string, kind, sitting === 1 && i < 2 && round === 1),
          })),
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
    // Both windows are new here, so the tabs start has data_ms too.
    const dir = mk('sum-own', 'next', (side, kind) => (side === 'next' && kind === 'tabs' ? { data_ms: 990 } : {}));
    const r = sum(dir, '--next-pages', 'next');
    expect(r.stdout).toMatch(/the A\/B PASSES/);
    expect(r.status).toBe(0);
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

  // The exit code of the process, not the value of a function: a script that runs `sum` reads only this.
  const ends = (name: string, code: number, last: RegExp, more: More, ...args: string[]) => {
    const r = sum(mk(name, MIXED, more), ...args);
    expect(r.stderr).toBe('');
    expect(r.stdout.trimEnd().split('\n').at(-1)).toMatch(last);
    expect(r.status).toBe(code);
  };
  const PASSES = /^the A\/B PASSES/;
  const NOT = /^the A\/B does NOT pass/;
  const coldNext =
    (row: Row): More =>
    (side, kind) =>
      side === 'next' && kind === 'cold' ? row : {};
  const oneColdNext =
    (row: Row): More =>
    (side, kind, first) =>
      first ? coldNext(row)(side, kind, first) : {};

  it('exit 1: one row just over +50 %', () => ends('code-slow', 1, NOT, coldNext({ fcp_ms: 1501 })));
  it('exit 0: exactly +50 %', () =>
    ends('code-edge', 0, PASSES, coldNext({ window_ms: 1500, fp_ms: 1500, fcp_ms: 1500 })));
  // The window of the new page is at 960: an fcp_ms of 1400 is a gap of 440 ms, and +40 % on the row.
  it('exit 1: a gap over 100 ms, the row itself within the limit', () =>
    ends('code-gap', 1, NOT, coldNext({ fp_ms: 1400, fcp_ms: 1400 })));
  it('exit 1: one value of a row is not there', () => ends('code-short', 1, NOT, oneColdNext({ fcp_ms: null })));
  it('exit 1, and the start is named: a start without fcp_ms (answers-05-fcp §2.3)', () => {
    const r = sum(mk('code-no-fcp', MIXED, oneColdNext({ fcp_ms: null })));
    expect(r.stdout).toMatch(/^NO fcp_ms[^\n]*sitting 1 02-next round 1 cold/m);
    expect(r.status).toBe(1);
  });
  it('exit 1: one value of the window is not there', () =>
    ends('code-window-short', 1, NOT, oneColdNext({ window_ms: null })));
  it('a row that is left out does not change the code', () => {
    const slowTab: More = (side, kind) => (side === 'next' && kind === 'tabs' ? { three_tabs_ms: 1500 } : {});
    ends('code-left-in', 1, NOT, slowTab);
    ends('code-left-out', 0, PASSES, slowTab, '--leave-out', 'third-tab');
  });
});

// answers-05-fcp §2.2 and §3: what perf-baseline.cjs is given on each side, besides --app, --rounds and --out.
describe('perf-gate: the arguments of each side (answers-05-fcp §2.2, §3)', () => {
  const pages = gate.parseSides(['run', '--ab', 'pages', '--app', 'a']);
  const builds = gate.parseSides(['run', '--v111', 'a', '--v120', 'b', '--main', 'c']);
  it('the pages A/B passes --show to both sides, beside the page of the side', () => {
    expect(gate.sideArgs(pages, 'legacy')).toEqual(['--pages', 'legacy', '--show']);
    expect(gate.sideArgs(pages, 'next')).toEqual(['--pages', 'projects:next,project:legacy', '--show']);
    const all = gate.parseSides(['run', '--ab', 'pages', '--app', 'a', '--next-pages', 'next']);
    expect(gate.sideArgs(all, 'next')).toEqual(['--pages', 'next', '--show']);
  });
  it('the three builds never pass --show, and only main is pinned to the legacy page', () => {
    expect(gate.sideArgs(builds, 'v111')).toEqual([]);
    expect(gate.sideArgs(builds, 'v120')).toEqual([]);
    expect(gate.sideArgs(builds, 'main')).toEqual(['--pages', 'legacy']);
  });
});

// answers-05-fcp §2.3: a start without fcp_ms is an error of the run, not a missing value.
describe('perf-gate: a start without fcp_ms (answers-05-fcp §2.3)', () => {
  const rows = (drop: (r: Row) => boolean) =>
    pagesRows(even, even).map((r) => (drop(r) ? { ...r, fcp_ms: undefined } : r));
  it('the verdict names each such start and does not pass', () => {
    const v = gate.pagesVerdict(
      rows((r) => (r.side === 'next' && r.kind === 'cold' && r.round === 1 && r.block === '00-next') as boolean),
    );
    expect(v.passes).toBe(false);
    expect(v.text).toMatch(/^NO fcp_ms[^\n]*sitting 1 00-next round 1 cold/m);
  });
  it('a start of a row left out by --leave-out is named too: the error is of the run', () => {
    const v = gate.pagesVerdict(
      rows((r) => (r.side === 'legacy' && r.kind === 'tabs' && r.round === 2 && r.block === '01-legacy') as boolean),
      { leaveOut: ['first-tabs', 'third-tab'] },
    );
    expect(v.passes).toBe(false);
    expect(v.text).toMatch(/^NO fcp_ms[^\n]*sitting 2 01-legacy round 2 tabs/m);
  });
  it('every start with fcp_ms: no such line', () => {
    const v = gate.pagesVerdict(pagesRows(even, even));
    expect(v.passes).toBe(true);
    expect(v.text).not.toMatch(/NO fcp_ms/);
  });
});

// answers-05-fcp §2.1: PB_SHOW=1 leaves the window methods of Electron alone; the tray and the dialogs stay stubs. The
// entry runs under plain Node with a made-up electron module and a made-up app that reports what it sees: no window.
describe('perf-baseline-main: the switch that shows the windows (answers-05-fcp §2.1)', () => {
  const METHODS = ['show', 'showInactive', 'focus', 'restore', 'maximize', 'moveTop', 'flashFrame'];
  const dir = path.join(tmp, 'pb-show');
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
  const fake = path.join(dir, 'fake-electron.cjs');
  fs.writeFileSync(
    fake,
    `const Module = require('node:module');
class BrowserWindow {}
const own = {};
for (const k of ${JSON.stringify(METHODS)}) own[k] = BrowserWindow.prototype[k] = function () {};
function Tray() {}
const dialog = {};
const electron = { app: { on() {}, exit() {}, quit() {} }, BrowserWindow, Tray, dialog };
globalThis.__own = own;
globalThis.__Tray = Tray;
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest);
};
`,
  );
  fs.writeFileSync(path.join(dir, 'app', 'package.json'), JSON.stringify({ main: 'm.js' }));
  fs.writeFileSync(
    path.join(dir, 'app', 'm.js'),
    `const e = require('electron');
const left = Object.keys(globalThis.__own).filter((k) => e.BrowserWindow.prototype[k] === globalThis.__own[k]);
console.log(JSON.stringify({ left, tray: e.Tray !== globalThis.__Tray, dialog: typeof e.dialog.showErrorBox }));
process.exit(0);
`,
  );
  const run = (show: Record<string, string>) => {
    const r = spawnSync(process.execPath, ['-r', fake, path.join(ROOT, 'scripts', 'perf-baseline-main.cjs')], {
      encoding: 'utf8',
      env: { ...process.env, PB_APP: path.join(dir, 'app'), PB_NOTES: path.join(dir, 'notes.txt'), ...show },
    });
    expect(r.stderr).toBe('');
    return JSON.parse(r.stdout.trim());
  };
  it('without it every method of the list is a stub', () => {
    expect(run({})).toEqual({ left: [], tray: true, dialog: 'function' });
  });
  it('with PB_SHOW=1 every method of the list is the one of Electron, and the tray and dialogs are still stubs', () => {
    expect(run({ PB_SHOW: '1' })).toEqual({ left: METHODS, tray: true, dialog: 'function' });
  });
});
