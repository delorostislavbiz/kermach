// The terminal measure (docs/migration-05-measure-desktop.md §10): the summary of scripts/perf-term-sum.cjs, the refusals of
// scripts/perf-term.cjs and the pure parts of scripts/perf-term-side.cjs. Nothing here measures: the rows are made up, and no
// app is started. The A/B of the two pages of one build went with the legacy pages (S10).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const sum = require('../../scripts/perf-term-sum.cjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-term-test-'));
afterAll(() => removeFolder(tmp));

type Row = Record<string, any>;
const MIB = 1048576;
type Side = {
  /** The echo «key -> drawn», ms. */
  echoMs?: number;
  /** MB/s of one tab, and of three tabs together. */
  mbs1?: number;
  mbs3?: number;
  cols?: number;
  rows?: number;
  renderer?: string;
  render?: string;
  /** Starts a kind: 18 are a side. */
  starts?: number;
  /** Keys that were not drawn (r = 0), pours that did not parse to the end. */
  undrawn?: number;
  shortPours?: number;
  kinds?: string[];
  error?: string;
};
/** The rows of one side: what scripts/perf-term-main.cjs writes, with the numbers chosen here. */
function rowsOf(label: string, o: Side = {}): Row[] {
  const {
    echoMs = 20,
    mbs1 = 100,
    mbs3 = 150,
    cols = 120,
    rows = 30,
    renderer = 'webgl',
    render = 'osr',
    starts = 18,
    undrawn = 0,
    shortPours = 0,
    kinds = ['echo', 'pour1', 'pour3'],
    error,
  } = o;
  const out: Row[] = [
    {
      kind: 'run',
      label,
      app_version: 'Kermach 1.3.0',
      rounds: 3,
      kinds,
      ui: 'legacy',
      keys: 4,
      pours: 3,
      mb: 4,
      render,
    },
  ];
  for (let s = 1; s <= starts; s++) {
    if (kinds.includes('echo'))
      for (let i = 1; i <= 4; i++) {
        const bad = s === 1 && i <= undrawn;
        out.push({
          kind: 'echo',
          label,
          tag: `${label}/echo:${s}`,
          scenario: 'echo',
          i,
          focused: true,
          t0: 1000,
          k: 1001,
          d: 1002,
          w: 1005,
          p: 1006,
          r: bad ? 0 : 1000 + echoMs,
          f: 1000 + echoMs + 5,
          sid: 'a',
          visible: true,
          renderer,
          cols,
          rows,
        });
      }
    for (const [kind, n, mbs] of [
      ['pour1', 1, mbs1],
      ['pour3', 3, mbs3],
    ] as const) {
      if (!kinds.includes(kind)) continue;
      for (let i = 1; i <= 3; i++) {
        const short = s === 1 && i <= shortPours;
        const parse = ((n * 4) / mbs) * 1000;
        out.push({
          kind: 'pour',
          label,
          tag: `${label}/${kind}:${s}`,
          scenario: kind,
          i,
          trig: 500,
          tabs: Array.from({ length: n }, (_, t) => ({
            sid: `t${t}`,
            start: 1000,
            chars: short ? 100 : 4 * MIB,
            end_w: 1000 + parse,
            end_p: short ? 0 : 1000 + parse,
            end_r: 0,
            visible: t === 0,
            renderer,
            cols,
            rows,
          })),
          cpu_renderer_ms: 50,
          cpu_main_ms: 20,
          cpu_gpu_ms: 10,
        });
      }
    }
  }
  if (error) out.push({ kind: 'error', label, tag: label, error });
  return out;
}

describe('perf-term-sum.cjs: the summary of rows files', () => {
  it('summarize prints what it printed before for one file of rows', () => {
    const lines = sum.summarize(rowsOf('legacy'));
    expect(lines[0]).toMatch(
      /^run legacy: Kermach 1\.3\.0, ui legacy, 3 rounds of echo, pour1, pour3, 4 keys, 3 pours of 4 MB, render osr$/,
    );
    expect(lines).toContain('echo: 72 of 72 keys drawn; renderer webgl; focused 72');
    expect(lines.some((l) => l.startsWith('pour3: 54 of 54 pours parsed to the end, whole'))).toBe(true);
  });
  it('a key that was not drawn, a pour that was not whole and an error row are seen in the summary', () => {
    const lines = sum.summarize(rowsOf('bad', { undrawn: 1, shortPours: 1, error: 'tabs not on the page: x' }));
    expect(lines).toContain('error bad: tabs not on the page: x');
    expect(lines).toContain('echo: 71 of 72 keys drawn; renderer webgl; focused 71');
    expect(lines).toContain('pour1: 53 of 54 pours parsed to the end, whole');
  });
  it('a row of a run without a side names none', () => {
    const rows = rowsOf('new').map((r) => (r.kind === 'run' ? { ...r, ui: undefined } : r));
    expect(sum.summarize(rows)[0]).toMatch(/^run new: Kermach 1\.3\.0, 3 rounds of/);
  });
  it('the old use is the same: rows files, the summary of each label', () => {
    const file = path.join(tmp, 'rows.jsonl');
    fs.writeFileSync(
      file,
      rowsOf('one', { starts: 2 })
        .map((r) => JSON.stringify(r))
        .join('\n') + '\n',
    );
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'perf-term-sum.cjs'), file], {
      encoding: 'utf8',
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^run one: Kermach 1\.3\.0/);
  });
});

describe('perf-term.cjs: the arguments', () => {
  const app = path.join(tmp, 'app');
  fs.mkdirSync(path.join(app, 'main'), { recursive: true });
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ channel: 'next', main: 'main/main.js' }));
  fs.writeFileSync(path.join(app, 'main', 'main.js'), '');
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'perf-term.cjs'), ...args], { encoding: 'utf8' });
  it('--ab and --ui are refused with the reason before anything is started', () => {
    for (const args of [
      ['--ab', 'pages', '--dir', path.join(tmp, 'x1'), '--sitting', '1', '--app', app],
      ['--app', app, '--ui', 'legacy'],
      ['--app', app, '--ui', 'next'],
    ]) {
      const r = run(...args);
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/went with the legacy pages/);
    }
    expect(fs.existsSync(path.join(tmp, 'x1'))).toBe(false);
  });
});

describe('perf-term: the window and the size of the terminal', () => {
  const side = require('../../scripts/perf-term-side.cjs');
  it('the window is found by its page: the project page of this build and of one before S10, not the projects window', () => {
    for (const u of [
      'file:///C:/app/renderer/index.html?project=x',
      'file:///C:/app/renderer/index.html',
      'kermach-app://app/dist/project.html',
      'kermach-app://app/dist/project.html?project=D%3A%5Cp',
    ])
      expect(side.isProjectPage(u), u).toBe(true);
    for (const u of [
      'kermach-app://app/dist/projects.html',
      'file:///C:/app/renderer/projects.html',
      'file:///C:/app/renderer/settings.html',
      '',
    ])
      expect(side.isProjectPage(u), u).toBe(false);
  });
  it('the size of the terminal is set from outside: the step of the window by the cell, to 120 x 30', () => {
    expect(side.WANT).toEqual({ cols: 120, rows: 30 });
    expect(side.sizeStep({ cols: 100, rows: 30 }, { w: 9, h: 18 }, { w: 1000, h: 700 })).toEqual({ w: 1180, h: 700 });
    expect(side.sizeStep({ cols: 130, rows: 25 }, { w: 9, h: 18 }, { w: 1000, h: 700 })).toEqual({ w: 910, h: 790 });
    expect(side.sizeStep({ cols: 120, rows: 30 }, { w: 9, h: 18 }, { w: 1000, h: 700 })).toBeNull();
  });
  it('a step is whole pixels, at least one, and never to a window smaller than the one the program allows', () => {
    expect(side.sizeStep({ cols: 119, rows: 30 }, { w: 8.4, h: 17.6 }, { w: 1000, h: 700 })).toEqual({
      w: 1008,
      h: 700,
    });
    expect(side.sizeStep({ cols: 300, rows: 30 }, { w: 9, h: 18 }, { w: 1000, h: 700 })).toEqual({ w: 640, h: 700 });
  });
  it('the cell is taken from the screen of the terminal and its size, nothing is guessed', () => {
    expect(side.cellOf({ w: 1080, h: 540 }, { cols: 120, rows: 30 })).toEqual({ w: 9, h: 18 });
    expect(side.cellOf({ w: 0, h: 0 }, { cols: 120, rows: 30 })).toBeNull();
    expect(side.cellOf({ w: 100, h: 100 }, { cols: 0, rows: 0 })).toBeNull();
  });
});
