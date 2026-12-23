// The verdict of scripts/perf-memory.cjs on its samples: the three conditions, apart from the run, so that they are
// tested on made rows (test/unit/perf-memory-verdict.test.mts).
'use strict';

/** Equal lines once, with how many. */
const count = (lines) => [...new Set(lines)].map((x) => `${lines.filter((y) => y === x).length} × ${x}`);

/** The three conditions; `why` of a run that did not get to its end. */
function verdict(rows) {
  const at = (phase) => rows.find((r) => r.kind === 'sample' && r.phase === phase);
  const [start, base, end] = [at('start'), at('base'), at('end')];
  const error = rows.find((r) => r.kind === 'error');
  if (error || !start || !base || !end) return { passed: false, why: error ? error.error : 'a sample is missing' };
  // The counts of the start and of the end say something only in the same state: as many tabs, and as little a tab on the
  // screen.
  if (start.tabs !== end.tabs || !!start.active !== !!end.active)
    return { passed: false, why: `the start and the end differ: tabs ${start.tabs} and ${end.tabs}` };
  const timers = (r) => r.timeouts + r.intervals;
  // Line by line too (the delay, with --who the line that set it): a one-shot timer that happens to be pending at the
  // start would otherwise raise the start by one and hide a timer left behind.
  const times = (list, x) => list.filter((y) => y === x).length;
  const more = end.pending.filter((x) => times(end.pending, x) > times(start.pending, x));
  const lines = [
    {
      ok: end.working_set_mb <= base.working_set_mb * 1.1,
      text: `working set at the end ${end.working_set_mb} MB, at minute ${base.minute} ${base.working_set_mb} MB, limit ${Math.round(base.working_set_mb * 11) / 10} MB`,
    },
    {
      ok: end.listeners <= start.listeners,
      text: `listeners at the end ${end.listeners}, at the start ${start.listeners}`,
    },
    {
      ok: timers(end) <= timers(start) && !more.length,
      text: `timers at the end ${timers(end)} (${end.timeouts} timeouts, ${end.intervals} intervals), at the start ${timers(start)} (${start.timeouts}, ${start.intervals})${more.length ? `; more at the end than at the start: ${count(more).join('; ')}` : ''}`,
    },
  ];
  return { passed: lines.every((l) => l.ok), lines };
}

module.exports = { count, verdict };
