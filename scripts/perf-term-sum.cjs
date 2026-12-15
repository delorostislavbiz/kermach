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

module.exports = { summarize, read };

if (require.main === module) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('usage: node scripts/perf-term-sum.cjs <rows.jsonl> [more.jsonl ...]');
    process.exit(2);
  }
  console.log(summarize(files.flatMap(read)).join('\n'));
}
