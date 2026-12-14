// kermach-transcript: the probe of what a plugin's own window reaches (sessions/probe-plugin-window.cjs). Green when the
// "Tasks" window, sending plugin:call raw:
//   - gets the answer of its own command (tasks:list: the list of projects);
//   - is refused by another plugin's own command with that window's answer and line (auto:list: «вызов не из окна
//     автоматизаций», «вызов auto:list отклонён (не окно автоматизаций, …)»);
//   - is refused by a core command of its own plugin that only program pages call (tasks:summary) and by a bridge
//     plugin's command (git status) with sender.allowed's answer and line («вызов не из окна программы», «чужая страница»);
//   - gets an answer of pluginWin:look and pluginWin:dict with no refusal line of its own («не окно «Дела»»), and its
//     pluginWin:win 'close' closes it;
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
