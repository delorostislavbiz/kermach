// The app smoke of CI in parallel legs (the matrix of the job `smoke` in .github/workflows/ci.yml).
//
//   node test/smoke/legs.cjs <leg>
//       checks that the legs together are exactly the scripts of `test:smoke` in package.json, the run in channel "next" and
//       `test:updater`, each once, and the same for the phases of run-pages.cjs; exit 1 otherwise, in every leg: a script or a
//       phase that no leg runs is never skipped silently. Then runs the commands of the leg one after another; a failed one
//       does not stop the next. What each wrote goes to the log of the job and to test-results/smoke/.
// By hand the whole smoke is `pnpm run test:smoke`, as before.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { PHASES, pick } = require('./pages-phases.cjs');

const ROOT = path.join(__dirname, '..', '..');
const PAGES = 'node test/smoke/run-pages.cjs';
// The same app in channel "next": its own data dir and pipe names, the updater and the Task Scheduler off.
const CHANNEL_NEXT = 'node test/smoke/run.cjs --channel=next';

// Balanced by the times of main's CI run 50153364799 (17.12.2026), in seconds: each of the three run.cjs 150; updater 29; update,
// theme and plugins-pre04 4 together; of the pages settings 74, side 118, list 65, menu 49, term 27, the other phases 18. The
// setup and the build of a leg take 45 to 90 s more. Not every leg is under 6 min now: by main's runs 51178272856 and
// 51186468046, smoke (3) takes 437 and 454 s and smoke (4) 279 and 281 s; with the phases `marks` (request 5 of S8)
// smoke (4) is about 420 s.
/** @type {string[][]} */
const LEGS = [
  // 367 s in CI run 51260287381 (23.12.2026), with the two starts `order` of parts-next.cjs
  [
    'node test/smoke/run.cjs --pages=legacy',
    'node test/smoke/run-update.cjs',
    'node test/smoke/run-theme.cjs',
    'node test/smoke/run-first-picture.cjs',
    'node test/smoke/run-fallback-font.cjs',
    'node test/smoke/run-plugins-pre04.cjs --pages=legacy',
    `SMOKE_ONLY=next,mixed,after,look,dialogs,step,empty,rename,error,order,seed,upgrade ${PAGES}`,
    'node test/smoke/run-updater.mts',
  ],
  // 199 s, and the frame of the project page (S7, a start of the app with no tab: not timed yet) and the two starts of
  // plugin-parts.cjs (not timed in CI yet)
  ['node test/smoke/run.cjs --pages=projects:next,project:legacy', `SMOKE_ONLY=menu,project,browser,parts ${PAGES}`],
  // 215 s, and eight starts of parts-next.cjs (not timed in CI yet)
  [CHANNEL_NEXT, `SMOKE_ONLY=list,restart,hide,ends,more ${PAGES}`],
  // 176 s in CI run 51138504614 (22.12.2026), and the two starts of browser-agent.cjs (about 100 s on a laptop: not timed in
  // CI yet)
  [`SMOKE_ONLY=settings,side,term,agent ${PAGES}`],
  // Both new pages (run.cjs without the switch: the default, then the way back by settings.json): 182 s in CI run 51123934926 (22.12.2026): run.cjs 148, the two starts of live-next.cjs 20 and the two of
  // user-plugin.cjs 14. The run of plugins-pre04 came after it: not timed yet.
  [
    'node test/smoke/run.cjs',
    'node test/smoke/run-plugins-pre04.cjs --pages=projects:next,project:next',
    `SMOKE_ONLY=live,own,views,marks ${PAGES}`,
  ],
];

/** A command without its variables, and the variables. @param {string} command */
function parse(command) {
  const words = command.split(' ');
  const env = /** @type {Record<string, string>} */ ({});
  while (/^[A-Z_]+=/.test(words[0] || '')) {
    const [name, ...value] = String(words.shift()).split('=');
    env[String(name)] = value.join('=');
  }
  return { env, words, plain: words.join(' ') };
}

/**
 * What is wrong with the legs; nothing: each thing runs once.
 * @param {string[][]} legs @param {Record<string, string>} scripts of package.json
 * @param {{ name: string, after?: string }[]} phases
 * @returns {string[]}
 */
function problemsOf(legs, scripts, phases) {
  const listed = [...String(scripts['test:smoke']).split(' && '), CHANNEL_NEXT, String(scripts['test:updater'])];
  const wanted = [...listed.filter((c) => c !== PAGES), ...phases.map((p) => `the phase ${p.name}`)];
  const problems = [];
  if (!listed.includes(PAGES)) problems.push(`test:smoke has no ${PAGES}`);
  /** @type {string[]} */
  const runs = [];
  legs.forEach((leg, i) => {
    if (!leg.length) problems.push(`the leg ${i} is empty`);
    for (const command of leg) {
      const { env, plain } = parse(command);
      if (plain !== PAGES) {
        runs.push(command);
        continue;
      }
      const { names, unknown } = pick(env.SMOKE_ONLY || '', phases);
      for (const u of unknown) problems.push(`no phase begins with ${u}`);
      for (const name of names) {
        runs.push(`the phase ${name}`);
        const first = phases.find((p) => p.name === name)?.after;
        if (first && !names.slice(0, names.indexOf(name)).includes(first))
          problems.push(`the phase ${name} is not after ${first} in one start`);
      }
    }
  });
  for (const w of wanted) if (!runs.includes(w)) problems.push(`in no leg: ${w}`);
  for (const r of new Set(runs.filter((c, i) => runs.indexOf(c) !== i))) problems.push(`twice: ${r}`);
  for (const r of new Set(runs)) if (!wanted.includes(r)) problems.push(`not of test:smoke: ${r}`);
  return problems;
}

/**
 * Runs the commands one after another, all of them.
 * @param {string[]} commands @param {string} logs the folder for what each wrote
 * @returns {Promise<{ failed: string[], rows: { command: string, seconds: number, how: string }[] }>}
 */
async function runLeg(commands, logs) {
  fs.mkdirSync(logs, { recursive: true });
  const rows = [];
  for (const [i, command] of commands.entries()) {
    const { env, words } = parse(command);
    console.log(`\n=== ${command}`);
    const from = Date.now();
    const file = path.join(logs, `${i}-${path.basename(String(words[1])).replace(/\.\w+$/, '')}.log`);
    fs.writeFileSync(file, `${command}\n`);
    const how = await new Promise((resolve) => {
      const child = spawn(process.execPath, words.slice(1), {
        cwd: ROOT,
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      for (const from of [child.stdout, child.stderr])
        from.on('data', (d) => {
          process.stdout.write(d);
          fs.appendFileSync(file, d);
        });
      child.on('error', (e) => resolve(String(e)));
      // `exit`, not `close`: a process of the test that outlives it holds the pipe, and the leftover guard is who names it.
      child.on('exit', (code, signal) => setTimeout(() => resolve(code === 0 ? 'ok' : `exit ${code ?? signal}`), 200));
    });
    rows.push({ command, seconds: Math.round((Date.now() - from) / 1000), how });
  }
  return { failed: rows.filter((r) => r.how !== 'ok').map((r) => r.command), rows };
}

module.exports = { LEGS, problemsOf, runLeg };

if (require.main === module) {
  const index = Number(process.argv[2]);
  const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const problems = problemsOf(LEGS, scripts, PHASES);
  const leg = LEGS[index];
  if (!process.argv[2] || !leg) problems.push(`no leg ${process.argv[2]}`);
  if (!leg || problems.length) {
    console.log(`the legs do not match: ${problems.join('; ')}`);
    process.exit(1);
  }
  void runLeg(leg, path.join(ROOT, 'test-results', 'smoke')).then(({ failed, rows }) => {
    const table = rows
      .map((r) => `${r.how === 'ok' ? 'ok  ' : 'FAIL'} ${r.seconds} s  ${r.command}  ${r.how}`)
      .join('\n');
    const total = `LEG ${index}: ${failed.length ? 'FAILED' : 'ok'}, ${rows.reduce((s, r) => s + r.seconds, 0)} s`;
    console.log(`\n${table}\n${total}`);
    if (process.env.GITHUB_STEP_SUMMARY)
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${table}\n${total}\n\`\`\`\n`);
    process.exit(failed.length ? 1 : 0);
  });
}
