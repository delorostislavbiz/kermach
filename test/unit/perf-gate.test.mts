// scripts/perf-gate.cjs. Nothing here measures: the rows are made up (test/fixtures/perf-gate-rows.cjs), and the driver is
// never asked to run a block. The output of `sum` on made-up files is test/fixtures/perf-gate-three.expected.txt (its tables
// are those the script gave before S5); then the order of the blocks, the verdict (main against 1.2.0, +3 % a gate row; main's
// empty window, 100 ms) and what each side is started with. The A/B of the two pages went with the legacy pages (S10).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const GATE = path.join(ROOT, 'scripts', 'perf-gate.cjs');
const gate = require('../../scripts/perf-gate.cjs');
const { writeThree, writeSides } = require('../fixtures/perf-gate-rows.cjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-gate-test-'));
afterAll(() => removeFolder(tmp));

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

// answers-05-s10 §3.2: a person saw an empty window, so the limit outlives the comparison of the pages.
describe('perf-gate: the empty window of the new build', () => {
  let n = 0;
  const SAME = 1000;
  const sum = (paint: (side: string, kind: string) => number | null) => {
    const dir = path.join(tmp, `gap-${++n}`);
    writeSides(dir, (side: string, kind: string) => ({ window_ms: SAME, fp_ms: paint(side, kind) }));
    return spawnSync(process.execPath, [GATE, 'sum', '--dir', dir], { encoding: 'utf8' });
  };
  it('a median of exactly 100 ms passes, 101 ms does not, though every row is within +3 %', () => {
    const at = sum(() => SAME + 100);
    expect(at.stdout).toMatch(/^ok {3}the window of main is empty, cold: 100 ms, limit 100$/m);
    expect(at.stdout).toMatch(/^the gate PASSES/m);
    expect(at.status).toBe(0);
    for (const [kind, title] of [
      ['cold', 'cold'],
      ['warm', 'warm'],
      ['tabs', 'three tabs'],
    ] as const) {
      const r = sum((side, k) => SAME + (side === 'main' && k === kind ? 101 : 20));
      expect(r.stdout).toMatch(
        new RegExp(`^the gate does NOT pass: the window of main is EMPTY for over 100 ms: ${title} 101$`, 'm'),
      );
      expect(r.status).toBe(1);
    }
  });
  it('only the new build is held to it: the older ones are printed', () => {
    const r = sum((side) => SAME + (side === 'main' ? 20 : 300));
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(
      /^\| the window is empty, cold, ms \| 300 \[300\.\.300\] \| 300 \[300\.\.300\] \| 20 \[20\.\.20\] \|$/m,
    );
  });
  it('no first paint in the rows, as when the windows were not shown: not a pass', () => {
    const r = sum((side) => (side === 'main' ? null : SAME + 20));
    expect(r.stdout).toMatch(
      /^the gate does NOT pass: NOT ENOUGH first paints of main \(18\): cold 0; warm 0; three tabs 0$/m,
    );
    expect(r.status).toBe(1);
  });
});

// What perf-baseline.cjs is given on each side, besides --app, --rounds and --out (docs/answers-05-s10.md §2.2, §3.2).
describe('perf-gate: the sides', () => {
  it('every side shows its windows: one that is not shown has no first paint', () => {
    for (const side of ['v111', 'v120', 'main']) expect(gate.sideArgs(side)).toEqual(['--show']);
  });
  it('the A/B of the pages is refused with the reason, not run as three builds', () => {
    for (const args of [
      ['run', '--ab', 'pages', '--dir', path.join(tmp, 'no'), '--sitting', '1', '--app', 'a'],
      ['sum', '--ab', 'pages', '--dir', path.join(tmp, 'no')],
      ['sum', '--dir', path.join(tmp, 'no'), '--leave-out', 'three-tabs'],
    ]) {
      const r = spawnSync(process.execPath, [GATE, ...args], { encoding: 'utf8' });
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/A\/B of the pages went with the legacy pages/);
    }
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
