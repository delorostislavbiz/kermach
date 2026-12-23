// The A/B of the terminal measure (docs/migration-05-measure-desktop.md §10, m05 S6 request 16a): scripts/perf-term.cjs `--ab pages`,
// scripts/perf-term-ab.cjs and the verdict of scripts/perf-term-sum.cjs. Nothing here measures: the rows are made up, and no
// app is started. The sides are one build, started with the old page and with the new one; the gate is the pooled median of the
// new side, not more than 50 % worse on the echo «key -> drawn» and on the throughput of one and of three tabs; a row over
// 10 % worse is named (docs/answers-05-s9.md §3).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const ab = require('../../scripts/perf-term-ab.cjs');
const sum = require('../../scripts/perf-term-sum.cjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-term-test-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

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
const pair = (legacy: Side, next: Side) => sum.verdict(rowsOf('legacy', legacy), rowsOf('next', next));

describe('perf-term --ab pages: the order of the blocks', () => {
  it('A B A B A B in sitting 1, the reverse in sitting 2, one block a side in sitting 0', () => {
    expect(ab.order(0)).toEqual(['legacy', 'next']);
    expect(ab.order(1)).toEqual(['legacy', 'next', 'legacy', 'next', 'legacy', 'next']);
    expect(ab.order(2)).toEqual(['next', 'legacy', 'next', 'legacy', 'next', 'legacy']);
  });
  it('is 18 starts a side and a kind in the two sittings: three blocks, three rounds, two sittings', () => {
    const sides = [...ab.order(1), ...ab.order(2)];
    for (const s of ['legacy', 'next']) expect(sides.filter((x) => x === s).length * ab.ROUNDS).toBe(18);
  });
  it('names a block by its place and side', () => {
    expect([ab.blockName(0, 'legacy'), ab.blockName(5, 'next')]).toEqual(['01-legacy', '06-next']);
  });
});

describe('perf-term --ab pages: the arguments', () => {
  const ok = ['--ab', 'pages', '--dir', 'D', '--sitting', '1', '--app', 'A'];
  it('takes the folder, the sitting, the app, the rounds and the kinds', () => {
    const a = ab.parseAb(ok);
    expect([a.sitting, a.rounds, a.kinds, a.from]).toEqual([1, 3, ['echo', 'pour1', 'pour3'], 1]);
    const b = ab.parseAb([...ok, '--rounds', '3', '--kinds', 'echo,pour3', '--from', '4']);
    expect([b.rounds, b.kinds, b.from]).toEqual([3, ['echo', 'pour3'], 4]);
  });
  it('refuses a missing or a wrong value', () => {
    expect(() => ab.parseAb(['--ab', 'builds', '--dir', 'D', '--sitting', '1', '--app', 'A'])).toThrow(/--ab/);
    expect(() => ab.parseAb(ok.slice(0, 4).concat(['--app', 'A']))).toThrow(/--sitting/);
    expect(() => ab.parseAb([...ok.slice(0, 5), '3', '--app', 'A', '--dir', 'D'])).toThrow(/--sitting/);
    expect(() => ab.parseAb(['--ab', 'pages', '--sitting', '1', '--app', 'A'])).toThrow(/--dir/);
    expect(() => ab.parseAb(['--ab', 'pages', '--dir', 'D', '--sitting', '1'])).toThrow(/--app/);
    expect(() => ab.parseAb([...ok, '--kinds', 'echo,nothing'])).toThrow(/--kinds/);
    expect(() => ab.parseAb([...ok, '--rounds', '0'])).toThrow(/--rounds/);
  });
  it('each side is its own page: the block of the new side is `--ui next`, of the old one `--ui legacy`', () => {
    const o = { app: 'A', rounds: 3, kinds: ['echo'], label: 'L', out: 'O' };
    expect(ab.blockArgs('legacy', o)).toEqual(expect.arrayContaining(['--app', 'A', '--ui', 'legacy', '--label', 'L']));
    expect(ab.blockArgs('next', o)).toEqual(expect.arrayContaining(['--app', 'A', '--ui', 'next', '--label', 'L']));
  });
  it('the quiet rule is the one of perf-gate.cjs: under 15 % for 60 s, over 9000 MB free, 15 minutes at most', () => {
    expect(ab.QUIET).toEqual({ everyS: 5, samples: 12, loadBelow: 15, availAbove: 9000, limitS: 900 });
  });
});

describe('perf-term --ab pages: the verdict', () => {
  it('equal sides are within +50 % on every row', () => {
    const v = pair({}, {});
    expect(v.verdict).toBe('within');
    expect(v.lines.join('\n')).toMatch(/verdict: within \+50 % on every row/);
  });
  const NAMED = /over 10 % and up to 50 % worse/;
  it.each([
    ['echo 10 % slower', { echoMs: 100 }, { echoMs: 110 }, 'within', false],
    ['echo just over 10 % slower', { echoMs: 1000 }, { echoMs: 1101 }, 'within', true],
    ['echo 50 % slower', { echoMs: 100 }, { echoMs: 150 }, 'within', true],
    ['echo just over 50 % slower', { echoMs: 1000 }, { echoMs: 1501 }, 'not-within', false],
    ['one tab 10 % less', { mbs1: 100 }, { mbs1: 90 }, 'within', false],
    ['one tab just over 10 % less', { mbs1: 100 }, { mbs1: 89.9 }, 'within', true],
    ['one tab 50 % less', { mbs1: 100 }, { mbs1: 50 }, 'within', true],
    ['one tab just over 50 % less', { mbs1: 100 }, { mbs1: 49.9 }, 'not-within', false],
    ['three tabs just over 10 % less', { mbs3: 100 }, { mbs3: 89.9 }, 'within', true],
    ['three tabs 50 % less', { mbs3: 100 }, { mbs3: 50 }, 'within', true],
    ['three tabs just over 50 % less', { mbs3: 100 }, { mbs3: 49.9 }, 'not-within', false],
  ])('%s', (_name, legacy, next, verdict, named) => {
    const v = pair(legacy, next);
    expect(v.verdict).toBe(verdict);
    expect(NAMED.test(v.lines.join('\n'))).toBe(named);
  });
  it('a named row is in its own line with both numbers', () => {
    const text = pair({ echoMs: 100 }, { echoMs: 111 }).lines.join('\n');
    expect(text).toMatch(/over 10 % and up to 50 % worse[^\n]*echo, key → drawn, ms \(legacy 100, next 111\)/);
  });
  it('a faster new side is within, and a faster echo does not hide a slow pour', () => {
    expect(pair({ echoMs: 100, mbs1: 100, mbs3: 100 }, { echoMs: 50, mbs1: 200, mbs3: 200 }).verdict).toBe('within');
    const v = pair({ echoMs: 100, mbs1: 100 }, { echoMs: 50, mbs1: 40 });
    expect(v.verdict).toBe('not-within');
    expect(v.failed).toEqual(['pour1']);
  });
  it('names each row with both medians, the change and the limit; the CPU of the page is printed with no verdict', () => {
    const text = pair({ echoMs: 100 }, { echoMs: 151 }).lines.join('\n');
    expect(text).toMatch(/echo, key → drawn, ms: legacy 100, next 151, \+51 %.*NOT WITHIN/);
    expect(text).toMatch(/pour1, MB\/s: legacy 100, next 100, 0 %.*within/);
    expect(text).toMatch(/renderer CPU ms per MB.*legacy.*next/);
  });
  it('different sizes of the terminal are no verdict, and the answer says which', () => {
    const v = pair({ cols: 120, rows: 30 }, { cols: 131, rows: 34 });
    expect(v.verdict).toBe('none');
    expect(v.lines.join('\n')).toMatch(/no verdict: .*size.*legacy 120x30.*next 131x34/);
  });
  it('a side that has two sizes is no verdict either', () => {
    const next = rowsOf('next');
    next.find((r) => r.kind === 'echo')!.cols = 100;
    const v = sum.verdict(rowsOf('legacy'), next);
    expect(v.verdict).toBe('none');
    expect(v.lines.join('\n')).toMatch(/size.*next.*100x30.*120x30/);
  });
  it('an echo that was not drawn leaves the side out of the verdict, not just the key', () => {
    const v = pair({}, { undrawn: 1 });
    expect(v.verdict).toBe('none');
    expect(v.lines.join('\n')).toMatch(/no verdict: .*next.*1 of 72 keys not drawn/);
  });
  it('a pour that did not parse to the end leaves the side out', () => {
    const v = pair({ shortPours: 1 }, {});
    expect(v.verdict).toBe('none');
    expect(v.lines.join('\n')).toMatch(/no verdict: .*legacy.*pour1.*1 of 54 pours/);
  });
  it('another way of drawing leaves the sides without a verdict: webgl against dom, or another render mode', () => {
    const a = pair({ renderer: 'webgl' }, { renderer: 'dom' });
    expect(a.verdict).toBe('none');
    expect(a.lines.join('\n')).toMatch(/no verdict: .*drawing.*legacy webgl.*next dom/);
    const b = pair({ render: 'osr' }, { render: 'hidden' });
    expect(b.verdict).toBe('none');
    expect(b.lines.join('\n')).toMatch(/no verdict: .*render.*legacy osr.*next hidden/);
  });
  it('fewer than 18 starts a side and a kind is not enough, and a kind missing on a side is no verdict', () => {
    const a = pair({ starts: 17 }, {});
    expect(a.verdict).toBe('none');
    expect(a.lines.join('\n')).toMatch(/NOT ENOUGH.*legacy.*17 of 18/);
    const b = pair({}, { kinds: ['echo', 'pour1'] });
    expect(b.verdict).toBe('none');
    expect(b.lines.join('\n')).toMatch(/no verdict: .*pour3.*next/);
  });
  it('an error row of a side is no verdict', () => {
    const v = pair({}, { error: 'tabs not on the page: x' });
    expect(v.verdict).toBe('none');
    expect(v.lines.join('\n')).toMatch(/no verdict: .*next.*tabs not on the page/);
  });
  it('the kinds that were not asked of either side are not looked for', () => {
    expect(pair({ kinds: ['echo'] }, { kinds: ['echo'] }).verdict).toBe('within');
  });
  it('summarize prints what it printed before for one file of rows', () => {
    const lines = sum.summarize(rowsOf('legacy'));
    expect(lines[0]).toMatch(
      /^run legacy: Kermach 1\.3\.0, ui legacy, 3 rounds of echo, pour1, pour3, 4 keys, 3 pours of 4 MB, render osr$/,
    );
    expect(lines).toContain('echo: 72 of 72 keys drawn; renderer webgl; focused 72');
    expect(lines.some((l) => l.startsWith('pour3: 54 of 54 pours parsed to the end, whole'))).toBe(true);
  });
});

describe('perf-term-sum.cjs --ab pages --dir: the files of two sittings', () => {
  /** A folder of two sittings with six blocks each: the rows of each block are the three starts of a kind a side. */
  function folder(name: string, legacy: Side, next: Side, drop?: string): string {
    const dir = path.join(tmp, name);
    for (const sitting of [1, 2]) {
      fs.mkdirSync(path.join(dir, `s${sitting}`), { recursive: true });
      ab.order(sitting).forEach((side: string, i: number) => {
        const file = `${ab.blockName(i, side)}.jsonl`;
        if (drop === `s${sitting}/${file}`) return;
        const label = `${side}-s${sitting}-b${i + 1}`;
        const rows = rowsOf(label, { ...(side === 'legacy' ? legacy : next), starts: 3 });
        fs.writeFileSync(path.join(dir, `s${sitting}`, file), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
      });
    }
    return dir;
  }
  const run = (dir: string) =>
    spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'perf-term-sum.cjs'), '--ab', 'pages', '--dir', dir], {
      encoding: 'utf8',
    });
  it('pools the 18 starts of a side and prints the verdict; exit 0 when within', () => {
    const r = run(folder('within', { echoMs: 100 }, { echoMs: 105 }));
    expect(r.stdout).toMatch(/verdict: within \+50 % on every row/);
    expect(r.status).toBe(0);
  });
  it('exit 1 when not within, exit 3 when there is no verdict', () => {
    const slow = run(folder('slow', { echoMs: 100 }, { echoMs: 160 }));
    expect(slow.stdout).toMatch(/NOT WITHIN/);
    expect(slow.status).toBe(1);
    const sizes = run(folder('sizes', { cols: 120 }, { cols: 131 }));
    expect(sizes.stdout).toMatch(/no verdict/);
    expect(sizes.status).toBe(3);
  });
  it('a block that is missing is no verdict: both whole sittings are needed', () => {
    const r = run(folder('missing', {}, {}, 's2/03-next.jsonl'));
    expect(r.stdout + r.stderr).toMatch(/no verdict.*s2.*03-next\.jsonl/s);
    expect(r.status).toBe(3);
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

describe('perf-term.cjs --ab pages', () => {
  const app = path.join(tmp, 'app');
  fs.mkdirSync(path.join(app, 'main'), { recursive: true });
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ channel: 'next', main: 'main/main.js' }));
  fs.writeFileSync(path.join(app, 'main', 'main.js'), '');
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'perf-term.cjs'), ...args], { encoding: 'utf8' });
  it('refuses a call without a sitting before it starts anything', () => {
    const r = run('--ab', 'pages', '--dir', path.join(tmp, 'x1'), '--app', app);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/--sitting/);
    expect(fs.existsSync(path.join(tmp, 'x1'))).toBe(false);
  });
  it('refuses an app that is not there before it makes a folder or waits', () => {
    const dir = path.join(tmp, 'x2');
    const r = run('--ab', 'pages', '--dir', dir, '--sitting', '1', '--app', path.join(tmp, 'no-app'));
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/--app/);
    expect(fs.existsSync(dir)).toBe(false);
  });
  it('--ui takes legacy or next, and nothing else', () => {
    const r = run('--app', app, '--ui', 'other');
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/--ui/);
  });
});

describe('perf-term: the two sides of one build', () => {
  const side = require('../../scripts/perf-term-side.cjs');
  it('the old side is both windows legacy, the new side is the project window new and the projects window as it was', () => {
    expect(side.pagesSwitch('legacy')).toBe('--pages=legacy');
    expect(side.pagesSwitch('next')).toBe('--pages=projects:legacy,project:next');
    expect(() => side.pagesSwitch('other')).toThrow(/--ui/);
  });
  it('the window is found by its page: the legacy project page and the new one, not the projects window', () => {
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
