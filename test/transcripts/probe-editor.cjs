// kermach-transcript: the probe of the snapshot editor window (sessions/probe-editor.cjs). Green when the editor, through its
// own preload behind plugin:call and pluginWin:dict, gets the dictionary and the screenshot, cancels (the shot answers
// «отменено»), and hands back a PNG (edit-done { ok: true }, the shot answers { path }); its records carry the new names.
//   node test/transcripts/probe-editor.cjs
'use strict';
const path = require('path');
const { runSession } = require('./session.cjs');

(async () => {
  const run = await runSession('probe-editor', {
    appRoot: path.join(__dirname, '..', '..'),
    log: (s) => process.stdout.write(`  ${s}\n`),
  });
  const recs = run.launches.flatMap((l) => l.records);
  const errors = recs.filter((r) => r.k === 'error');
  // The results are the main process's: the session ran in the app, so they come back in its records.
  const calls = recs.filter(
    (r) =>
      r.k === 'ipc' &&
      (r.ch === 'pluginWin:dict' ||
        (r.ch === 'plugin:call' && Array.isArray(r.args) && String(r.args[1]).startsWith('browser:edit-')) ||
        (r.ch === 'plugin:call' && Array.isArray(r.args) && r.args[1] === 'browser:shot')),
  );
  for (const c of calls)
    process.stdout.write(
      `  ${c.win} ${c.ch} ${c.kind} ${Array.isArray(c.args) && c.ch === 'plugin:call' ? c.args[1] : ''} -> ${JSON.stringify(c.answer === undefined ? '(no answer)' : c.answer).slice(0, 160)}\n`,
    );
  const of = (cmd) => calls.filter((c) => c.ch === 'plugin:call' && c.args[1] === cmd);
  const bad = [];
  // The dictionary is null in the default language, Russian (main/i18n.js dict), as settings:dict answers; a refusal would be a journal line (below).
  const dict = calls.find((c) => c.ch === 'pluginWin:dict');
  if (!dict || dict.kind !== 'sync' || !('answer' in dict)) bad.push('pluginWin:dict was not answered');
  const opens = of('browser:edit-open');
  if (opens.length < 2 || !opens.every((o) => o.answer && o.answer.width > 0 && o.answer.image))
    bad.push('edit-open gave no screenshot');
  const cancel = of('browser:edit-cancel');
  if (cancel.length !== 1 || cancel[0].kind !== 'invoke') bad.push('edit-cancel was not one invoke');
  const done = of('browser:edit-done');
  if (done.length !== 1 || !done[0].answer || done[0].answer.ok !== true)
    bad.push(`edit-done: ${JSON.stringify(done.map((d) => d.answer))}`);
  const shots = of('browser:shot').map((s) => s.answer);
  if (shots.length !== 2 || !shots[0] || shots[0].error !== 'отменено' || !shots[1] || !shots[1].path)
    bad.push(`the shots answered ${JSON.stringify(shots)}`);
  const old = recs.filter((r) => r.k === 'ipc' && String(r.ch).startsWith('browser:edit-'));
  if (old.length) bad.push(`old channels still used: ${old.map((r) => r.ch).join(', ')}`);
  const refused = recs.filter((r) => r.k === 'log' && /отклонён/.test(JSON.stringify(r.lines || r)));
  if (refused.length) bad.push(`refusal lines: ${JSON.stringify(refused).slice(0, 300)}`);
  if (errors.length) bad.push(`errors: ${JSON.stringify(errors).slice(0, 400)}`);
  if (run.leftovers.length) bad.push(`left alive: ${run.leftovers.join(', ')}`);
  if (run.launches.some((l) => l.code !== 0)) bad.push(`exit codes ${run.launches.map((l) => l.code).join(', ')}`);
  process.stdout.write(bad.length ? `PROBE-EDITOR: RED — ${bad.join('; ')}\n` : 'PROBE-EDITOR: green\n');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => {
  process.stdout.write(`PROBE-EDITOR: RED — ${(e && e.stack) || e}\n`);
  process.exit(1);
});
