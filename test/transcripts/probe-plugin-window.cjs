// kermach-transcript: the probe of what a plugin's own window reaches (sessions/probe-plugin-window.cjs). Green when the
// "Tasks" window, sending plugin:call raw:
//   - gets the answer of its own command (tasks:list: the list of projects);
//   - is refused by another plugin's own command with that window's answer and line (auto:list: «вызов не из окна
//     автоматизаций», «вызов auto:list отклонён (не окно автоматизаций, …)»);
//   - is refused by a core command of its own plugin that only program pages call (tasks:summary) and by a bridge
//     plugin's command (git status) with sender.allowed's answer and line («вызов не из окна программы», «чужая страница»);
//   - gets an answer of pluginWin:look and pluginWin:dict with no refusal line of its own («не окно «Дела»»), and its
//     pluginWin:win 'close' closes it;
//   - opened again, it gets its pick event as plugin:event { id: 'tasks', event: 'pick', payload: [3] } (no tasks:pick,
//     no tasks:changed), and its page answers it with plugin:call tasks:list through its own preload;
//   - the run exited 0 and left nothing alive.
//   node test/transcripts/probe-plugin-window.cjs
'use strict';
const path = require('path');
const { runSession } = require('./session.cjs');

(async () => {
  const run = await runSession('probe-plugin-window', {
    appRoot: path.join(__dirname, '..', '..'),
    log: (s) => process.stdout.write(`  ${s}\n`),
  });
  const recs = run.launches.flatMap((l) => l.records);
  const mine = recs.filter((r) => r.k === 'ipc' && r.win === 'plugin:tasks');
  const lines = recs.filter((r) => r.k === 'log').flatMap((r) => r.lines || []);
  for (const c of mine.filter((r) => r.ch === 'plugin:call' || String(r.ch).startsWith('pluginWin:')))
    process.stdout.write(
      `  ${c.ch} ${c.kind} ${c.ch === 'plugin:call' ? `${c.args[0]} ${c.args[1]}` : ''} -> ${JSON.stringify(c.answer === undefined ? '(no answer)' : c.answer).slice(0, 160)}\n`,
    );
  const of = (id, cmd) => mine.filter((r) => r.ch === 'plugin:call' && r.args[0] === id && r.args[1] === cmd);
  const bad = [];
  const own = of('tasks', 'tasks:list');
  if (!own.some((r) => r.answer && Array.isArray(r.answer.projects)))
    bad.push(`tasks:list: ${JSON.stringify(own.map((r) => r.answer)).slice(0, 200)}`);
  const other = of('automations', 'auto:list');
  if (other.length !== 1 || !other[0].answer || other[0].answer.error !== 'вызов не из окна автоматизаций')
    bad.push(`auto:list: ${JSON.stringify(other.map((r) => r.answer))}`);
  for (const [id, cmd] of [
    ['tasks', 'tasks:summary'],
    ['git', 'status'],
  ]) {
    const x = of(id, cmd);
    if (x.length !== 1 || !x[0].answer || x[0].answer.error !== 'вызов не из окна программы')
      bad.push(`${id} ${cmd}: ${JSON.stringify(x.map((r) => r.answer))}`);
  }
  const has = (re) => lines.some((l) => re.test(String(l)));
  if (!has(/вызов auto:list отклонён \(не окно автоматизаций, /)) bad.push('no refusal line of auto:list');
  if (!has(/вызов tasks:summary отклонён \(чужая страница, /)) bad.push('no refusal line of tasks:summary');
  if (!has(/вызов plugin:call отклонён \(чужая страница, /)) bad.push('no refusal line of plugin:call (git)');
  for (const ch of ['pluginWin:look', 'pluginWin:dict'])
    if (!mine.some((r) => r.ch === ch && r.kind === 'sync' && 'answer' in r)) bad.push(`${ch} was not answered`);
  if (has(/отклонён \(не окно «Дела»/)) bad.push('the window refused itself');
  if (!mine.some((r) => r.ch === 'pluginWin:win')) bad.push('no pluginWin:win');
  // Opened again (step pick): the window gets plugin:event { id: 'tasks', event: 'pick' }, no tasks:pick and no
  // tasks:changed under the old names, and its page answers through its own preload with plugin:call tasks:list.
  const at = recs.findIndex((r) => r.k === 'step' && r.name === 'pick');
  const end = recs.findIndex((r, i) => i > at && r.k === 'step');
  const pick = at < 0 ? [] : recs.slice(at, end < 0 ? recs.length : end);
  const events = recs.filter((r) => r.k === 'event' && r.win === 'plugin:tasks');
  const ev = pick.findIndex(
    (r) =>
      r.k === 'event' &&
      r.win === 'plugin:tasks' &&
      r.ch === 'plugin:event' &&
      r.payload &&
      r.payload.id === 'tasks' &&
      r.payload.event === 'pick',
  );
  if (ev < 0)
    bad.push(
      `no plugin:event tasks.pick in step pick: ${JSON.stringify(pick.filter((r) => r.k === 'event')).slice(0, 300)}`,
    );
  else if (!Array.isArray(pick[ev].payload.payload) || pick[ev].payload.payload.length !== 3)
    bad.push(`plugin:event tasks.pick payload: ${JSON.stringify(pick[ev].payload)}`);
  else if (
    !pick
      .slice(ev)
      .some((r) => r.k === 'ipc' && r.win === 'plugin:tasks' && r.ch === 'plugin:call' && r.args[1] === 'tasks:list')
  )
    bad.push('the page did not answer the pick event with tasks:list');
  const old = events.filter((r) => r.ch === 'tasks:pick' || r.ch === 'tasks:changed');
  if (old.length) bad.push(`old event channels: ${old.map((r) => r.ch).join(', ')}`);
  const errors = recs.filter((r) => r.k === 'error');
  if (errors.length) bad.push(`errors: ${JSON.stringify(errors).slice(0, 400)}`);
  if (run.leftovers.length) bad.push(`left alive: ${run.leftovers.join(', ')}`);
  if (run.launches.some((l) => l.code !== 0)) bad.push(`exit codes ${run.launches.map((l) => l.code).join(', ')}`);
  process.stdout.write(bad.length ? `PROBE-PLUGIN-WINDOW: RED — ${bad.join('; ')}\n` : 'PROBE-PLUGIN-WINDOW: green\n');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => {
  process.stdout.write(`PROBE-PLUGIN-WINDOW: RED — ${(e && e.stack) || e}\n`);
  process.exit(1);
});
