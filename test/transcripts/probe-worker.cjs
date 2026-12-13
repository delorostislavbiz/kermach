// kermach-transcript: the probe of the worker-thread doubles (sessions/probe-worker.cjs). Green when the schtasks
// that main/exec-worker.js starts in its thread is recorded from the thread with double: true and did not run, and
// a cmd started the same way is recorded with double: false and ran.
//   node test/transcripts/probe-worker.cjs
'use strict';
const path = require('path');
const { runSession } = require('./session.cjs');

(async () => {
  const run = await runSession('probe-worker', {
    appRoot: path.join(__dirname, '..', '..'),
    log: (s) => process.stdout.write(`  ${s}\n`),
  });
  const recs = run.launches.flatMap((l) => l.records);
  const edges = recs.filter((r) => r.k === 'edge' && r.thread);
  for (const e of edges) process.stdout.write(`  thread edge: ${JSON.stringify(e)}\n`);
  const errors = recs.filter((r) => r.k === 'error');
  const task = edges.find((e) => /schtasks/i.test(e.file) && e.double === true);
  const cmd = edges.find((e) => /cmd(\.exe)?$/i.test(e.file) && e.double === false);
  const bad = [];
  if (errors.length) bad.push(`errors: ${JSON.stringify(errors)}`);
  if (!task) bad.push('no doubled schtasks recorded from the thread');
  if (!cmd) bad.push('no cmd recorded from the thread');
  if (run.leftovers.length) bad.push(`left alive: ${run.leftovers.join(', ')}`);
  if (run.launches.some((l) => l.code !== 0)) bad.push(`exit codes ${run.launches.map((l) => l.code).join(', ')}`);
  process.stdout.write(bad.length ? `PROBE-WORKER: RED — ${bad.join('; ')}\n` : 'PROBE-WORKER: green\n');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => {
  process.stdout.write(`PROBE-WORKER: RED — ${(e && e.stack) || e}\n`);
  process.exit(1);
});
