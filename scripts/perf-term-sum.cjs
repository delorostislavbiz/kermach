// The summary of scripts/perf-term.cjs: medians, ranges and counts from its rows. The driver prints it at the end of a
// run; given several row files it pools them (blocks of one sitting, or the legacy and the new page side by side).
//
//   node scripts/perf-term-sum.cjs <rows.jsonl> [more.jsonl ...]
//
// A start is one app start (its tag); the echo is given pooled over all keys and as the median of the medians of the
// starts, as S10 gave its echo (docs/migration-04-measure.md). A pour counts only when every tab parsed its end mark
// and got at least the bytes poured.
'use strict';
const fs = require('node:fs');

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const r2 = (x) => Math.round(x * 100) / 100;
const stat = (v) =>
  v.length ? `${r2(median(v))} [${r2(Math.min(...v))}..${r2(Math.max(...v))}] n=${v.length}` : 'none';
const read = (file) =>
  fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));

/** @param {any[]} rows @returns {string[]} */
function summarize(rows) {
  const out = [];
  const say = (s) => out.push(s);
  const runs = rows.filter((x) => x.kind === 'run');
  for (const r of runs)
    say(
      `run ${r.label}: ${r.app_version}, ui ${r.ui || 'legacy'}, ${r.rounds} rounds of ${r.kinds.join(', ')}, ${r.keys} keys, ${r.pours} pours of ${r.mb} MB, render ${r.render}`,
    );
  const bytes = Math.min(...runs.map((r) => r.mb * 1048576));
  for (const e of rows.filter((x) => x.kind === 'error')) say(`error ${e.tag}: ${e.error}`);
  const pages = rows.filter((x) => x.kind === 'page');
  if (pages.length) {
    say(
      `page: ${[...new Set(pages.map((x) => `${x.visibility}, ${x.render}, dpr ${x.dpr}, ${x.inner.join('x')}`))].join('; ')}`,
    );
    say(`  requestAnimationFrame, Hz: ${stat(pages.map((x) => x.raf_hz))}`);
  }
  const echo = rows.filter((x) => x.kind === 'echo');
  if (echo.length) {
    const ok = echo.filter((x) => x.r > 0 && x.k > 0 && x.w > 0);
    say(
      `echo: ${ok.length} of ${echo.length} keys drawn; renderer ${[...new Set(ok.map((x) => String(x.renderer)))].join(', ')}; focused ${ok.filter((x) => x.focused).length}`,
    );
    const starts = [...new Set(ok.map((x) => x.tag))];
    /** @type {[string, (x: any) => number][]} */
    const hops = [
      ['key → drawn (t0 → r)', (x) => x.r - x.t0],
      ['key → next frame (t0 → f)', (x) => x.f - x.t0],
      ['send → keydown (t0 → k)', (x) => x.k - x.t0],
      ['keydown → onData (k → d)', (x) => x.d - x.k],
      ['onData → write (d → w)', (x) => x.w - x.d],
      ['write → parsed (w → p)', (x) => x.p - x.w],
      ['parsed → drawn (p → r)', (x) => x.r - x.p],
    ];
    for (const [name, pick] of hops) {
      const meds = starts.map((tag) => median(ok.filter((x) => x.tag === tag).map(pick)));
      say(`  ${name}: medians of ${starts.length} starts ${stat(meds)}; all keys ${stat(ok.map(pick))}`);
    }
  }
  for (const kind of ['pour1', 'pour3']) {
    const pr = rows.filter((x) => x.kind === 'pour' && x.scenario === kind);
    if (!pr.length) continue;
    const t = pr.flatMap((x) => x.tabs);
    const done = pr.filter((x) => x.tabs.every((y) => y.end_p > 0 && y.chars >= bytes));
    say(`${kind}: ${done.length} of ${pr.length} pours parsed to the end, whole`);
    const parse = done.map((x) => Math.max(...x.tabs.map((y) => y.end_p)) - Math.min(...x.tabs.map((y) => y.start)));
    const total = done.map((x) => Math.max(...x.tabs.map((y) => y.end_p)) - x.trig);
    const chars = done.map((x) => x.tabs.reduce((a, y) => a + y.chars, 0));
    const mbs = done.map((_, i) => chars[i] / 1048576 / (parse[i] / 1000));
    say(`  start mark → all parsed, ms: ${stat(parse)}`);
    say(`  trigger → all parsed, ms: ${stat(total)}`);
    say(`  MB/s, all tabs together: ${stat(mbs)}`);
    for (const i of [1, 2, 3]) {
      const ix = done.map((x, j) => (x.i === i ? j : -1)).filter((j) => j >= 0);
      if (ix.length) say(`    pour ${i} of a start, MB/s: ${stat(ix.map((j) => mbs[j]))}`);
    }
    say(`  characters a pour, all tabs: ${stat(chars)}`);
    say(`  CPU ms a pour: renderer ${stat(done.map((x) => x.cpu_renderer_ms))}`);
    say(`                 main ${stat(done.map((x) => x.cpu_main_ms))}`);
    say(`                 gpu ${stat(done.map((x) => x.cpu_gpu_ms))}`);
    say(`  renderer CPU ms per MB: ${stat(done.map((x, i) => x.cpu_renderer_ms / (chars[i] / 1048576)))}`);
    const vis = t.filter((y) => y.visible && y.end_r > 0);
    if (vis.length) say(`  visible tab, parsed → drawn, ms: ${stat(vis.map((y) => y.end_r - y.end_p))}`);
    say(
      `  tabs: ${[...new Set(t.map((y) => `${y.visible ? 'visible' : 'hidden'} ${y.renderer} ${y.cols}x${y.rows}`))].join('; ')}`,
    );
  }
  const src = rows.filter((x) => x.kind === 'source');
  for (const f of new Set(src.map((x) => x.file))) {
    const s = src.filter((x) => x.file === f);
    say(`source ${f}: handed to stdout in ms ${stat(s.map((x) => x.handed_ms - x.first_ms))}; bytes ${s[0].bytes}`);
  }
  return out;
}

// The A/B of the pages (docs/migration-05-measure-desktop.md §10): the pooled median of the new side is not more than 50 % worse than
// the old side, on the echo «key → drawn» (longer is worse) and on MB/s of one tab and of three tabs (lower is worse). A row more
// than 10 % and up to 50 % worse is named with both numbers and stops nothing (docs/answers-05-s9.md §3). The CPU of the
// page is printed beside it and has no verdict. A side that cannot be compared is no verdict, and the answer says why: 18 starts
// a side and a kind are needed, every key drawn, every pour parsed whole, the same size of the terminal, the same way of drawing
// (the renderer of the terminal and the render mode of the run).
const MIN_STARTS = 18;
const STOP = 50;
const NAMED = 10;
const SIDES = ['legacy', 'next'];
const ROWS = [
  ['echo', 'echo, key → drawn, ms', true],
  ['pour1', 'pour1, MB/s', false],
  ['pour3', 'pour3, MB/s', false],
];
const set = (a) => [...new Set(a)].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
const sizesOf = (rows) =>
  set([
    ...rows.filter((x) => x.kind === 'echo' && x.r > 0).map((x) => `${x.cols}x${x.rows}`),
    ...rows.filter((x) => x.kind === 'pour').flatMap((x) => x.tabs.map((y) => `${y.cols}x${y.rows}`)),
  ]);
const renderersOf = (rows) =>
  set([
    ...rows.filter((x) => x.kind === 'echo' && x.r > 0).map((x) => String(x.renderer)),
    ...rows.filter((x) => x.kind === 'pour').flatMap((x) => x.tabs.map((y) => String(y.renderer))),
  ]);
const pourOf = (rows, kind, bytes) => {
  const pr = rows.filter((x) => x.kind === 'pour' && x.scenario === kind);
  const done = pr.filter((x) => x.tabs.every((y) => y.end_p > 0 && y.chars >= bytes));
  const mbs = done.map(
    (x) =>
      x.tabs.reduce((a, y) => a + y.chars, 0) /
      1048576 /
      ((Math.max(...x.tabs.map((y) => y.end_p)) - Math.min(...x.tabs.map((y) => y.start))) / 1000),
  );
  return { all: pr, done, mbs };
};
/** The numbers of one side that the verdict takes: the echo median over every key drawn, MB/s of each pour kind. */
function metrics(rows) {
  const runs = rows.filter((x) => x.kind === 'run');
  const bytes = Math.min(...runs.map((r) => r.mb * 1048576));
  const echo = rows.filter((x) => x.kind === 'echo');
  const ok = echo.filter((x) => x.r > 0 && x.k > 0 && x.w > 0);
  const out = {
    echo: {
      n: echo.length,
      ok: ok.length,
      value: ok.length ? median(ok.map((x) => x.r - x.t0)) : NaN,
      starts: new Set(echo.map((x) => x.tag)).size,
    },
  };
  for (const kind of ['pour1', 'pour3']) {
    const p = pourOf(rows, kind, bytes);
    out[kind] = {
      n: p.all.length,
      ok: p.done.length,
      value: p.mbs.length ? median(p.mbs) : NaN,
      starts: new Set(p.all.map((x) => x.tag)).size,
    };
  }
  const cpu = (kind) => {
    const p = pourOf(rows, kind, bytes).done;
    return p.length
      ? median(p.map((x) => x.cpu_renderer_ms / (x.tabs.reduce((a, y) => a + y.chars, 0) / 1048576)))
      : NaN;
  };
  out.cpu = { pour1: cpu('pour1'), pour3: cpu('pour3') };
  return out;
}

/**
 * @param {any[]} legacy the rows of the old side @param {any[]} next the rows of the new side
 * @returns {{verdict: 'within' | 'not-within' | 'none', failed: string[], lines: string[]}}
 */
function verdict(legacy, next) {
  const by = { legacy, next };
  const lines = [];
  const problems = [];
  const no = (m) => problems.push(`no verdict: ${m}`);
  const asked = set(Object.values(by).flatMap((rows) => rows.filter((x) => x.kind === 'run').flatMap((x) => x.kinds)));
  const kinds = ROWS.map((r) => r[0]).filter((k) => asked.includes(k));
  for (const side of SIDES) {
    for (const e of by[side].filter((x) => x.kind === 'error')) no(`${side}: error ${e.tag}: ${e.error}`);
    if (!by[side].some((x) => x.kind === 'run')) no(`${side}: no rows of a run`);
  }
  const m = {};
  for (const side of SIDES) m[side] = metrics(by[side]);
  for (const kind of kinds)
    for (const side of SIDES) {
      const x = m[side][kind];
      if (!x.n) no(`${kind} is missing on ${side}`);
      else if (x.starts < MIN_STARTS) no(`NOT ENOUGH ${side} ${kind}: ${x.starts} of ${MIN_STARTS} starts`);
      else if (kind === 'echo' && x.ok < x.n) no(`${side}: ${x.n - x.ok} of ${x.n} keys not drawn`);
      else if (kind !== 'echo' && x.ok < x.n)
        no(`${side}: ${kind}: ${x.n - x.ok} of ${x.n} pours not parsed to the end, whole`);
    }
  for (const side of SIDES) {
    const z = sizesOf(by[side]);
    if (z.length > 1) no(`terminal size of ${side} varies: ${z.join(' and ')}`);
  }
  const [zl, zn] = [sizesOf(legacy), sizesOf(next)];
  if (zl.length === 1 && zn.length === 1 && zl[0] !== zn[0])
    no(`terminal size differs: legacy ${zl[0]}, next ${zn[0]}`);
  const [rl, rn] = [renderersOf(legacy), renderersOf(next)];
  if (rl.join() !== rn.join()) no(`drawing differs: legacy ${rl.join('+') || 'none'}, next ${rn.join('+') || 'none'}`);
  const [dl, dn] = SIDES.map((s) => set(by[s].filter((x) => x.kind === 'run').map((x) => String(x.render))));
  if (dl.join() !== dn.join())
    no(`render mode differs: legacy ${dl.join('+') || 'none'}, next ${dn.join('+') || 'none'}`);
  if (problems.length) return { verdict: 'none', failed: [], lines: problems };

  const failed = [];
  const named = [];
  for (const [kind, name, longerIsWorse] of ROWS) {
    if (!kinds.includes(kind)) continue;
    const [l, n] = [m.legacy[kind].value, m.next[kind].value];
    // How much worse in percent of the old side. The margin is for the MB/s, which are computed: exactly 10 % and 50 % are within.
    const worse = ((longerIsWorse ? n - l : l - n) / l) * 100;
    const bad = !(worse <= STOP + 1e-9);
    if (bad) failed.push(kind);
    else if (worse > NAMED + 1e-9) named.push(`${name} (legacy ${r2(l)}, next ${r2(n)})`);
    const shown = Math.round(((n - l) / l) * 100);
    const word = bad ? 'NOT WITHIN' : 'within';
    lines.push(
      `${name}: legacy ${r2(l)}, next ${r2(n)}, ${shown > 0 ? '+' : ''}${shown} %, limit ${longerIsWorse ? '+' : '-'}${STOP} %: ${word}`,
    );
  }
  for (const kind of ['pour1', 'pour3'])
    if (kinds.includes(kind))
      lines.push(
        `${kind}, renderer CPU ms per MB (no verdict): legacy ${r2(m.legacy.cpu[kind])}, next ${r2(m.next.cpu[kind])}`,
      );
  if (named.length)
    lines.push(
      `over ${NAMED} % and up to ${STOP} % worse, written down and not a stop (answers-05-s9 §3.3): ${named.join('; ')}`,
    );
  lines.push(
    failed.length
      ? `verdict: NOT within +${STOP} % on ${failed.join(', ')}`
      : `verdict: within +${STOP} % on every row`,
  );
  return { verdict: failed.length ? 'not-within' : 'within', failed, lines };
}

/** The two sittings of `--ab pages --dir`: every block of both must be there; returns the rows by side and sitting, or the missing files. */
function readSittings(dir) {
  const ab = require('./perf-term-ab.cjs');
  const path = require('node:path');
  const rows = { legacy: [], next: [] };
  const bySitting = {};
  const missing = [];
  for (const sitting of [1, 2])
    ab.order(sitting).forEach((side, i) => {
      const f = `s${sitting}/${ab.blockName(i, side)}.jsonl`;
      if (!fs.existsSync(path.join(dir, f))) return missing.push(f);
      const r = read(path.join(dir, f));
      rows[side].push(...r);
      (bySitting[sitting] ||= { legacy: [], next: [] })[side].push(...r);
    });
  return { rows, bySitting, missing };
}

module.exports = { summarize, read, verdict, metrics, MIN_STARTS };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes('--ab')) {
    const i = args.indexOf('--dir');
    if (args[args.indexOf('--ab') + 1] !== 'pages' || i < 0 || !args[i + 1]) {
      console.error('usage: node scripts/perf-term-sum.cjs --ab pages --dir <folder>');
      process.exit(2);
    }
    const { rows, bySitting, missing } = readSittings(args[i + 1]);
    if (missing.length) {
      console.log(`no verdict: blocks missing, both whole sittings are needed: ${missing.join(', ')}`);
      process.exit(3);
    }
    for (const sitting of [1, 2]) {
      const [a, b] = [metrics(bySitting[sitting].legacy), metrics(bySitting[sitting].next)];
      const parts = ['echo', 'pour1', 'pour3'].map((k) => `${k} legacy ${r2(a[k].value)}, next ${r2(b[k].value)}`);
      console.log(`sitting ${sitting}: ${parts.join('; ')}`);
    }
    const v = verdict(rows.legacy, rows.next);
    console.log(v.lines.join('\n'));
    process.exit({ within: 0, 'not-within': 1, none: 3 }[v.verdict]);
  }
  const files = args;
  if (!files.length) {
    console.error('usage: node scripts/perf-term-sum.cjs <rows.jsonl> [more.jsonl ...]');
    process.exit(2);
  }
  console.log(summarize(files.flatMap(read)).join('\n'));
}
