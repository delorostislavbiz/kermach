// t1013 + t1027 + t1028 for the gate: race.js in eight modes on the legacy daemon (test/fixtures/legacy-daemon). The result is result.txt nearby.
//   sd     - shutdown ~0.03 s before the root is born (delay 2000, offsets 1970 and 2035): created does not go out, the tree does not outlive the daemon;
//   nofail - node-pty without onExit on failure: the record is removed from sessions.json;
//   late   - create 3 ms after shutdown: rejected, the tree is not born;
//   update - update 3 ms after shutdown: rejected, sessions.json is not rewritten after flush (t1027);
//   reject - whenPid rejects: create gets a rejection, there is no record, the daemon exits on shutdown (t1027);
//   exit   - the terminal exits at once: the create reply comes before exit;
//   slow   - a slow machine (t1028): the pid after 4 s, PowerShell starts 2.5 s later, taskkill 3.5 s later - the daemon does not exit before taskkill.
//   planted - the daemon leaves a real child of its own alive (planted.js): race.js must fail, and only on that child (issue #157).
// The red way: T1013_DAEMON=<a copy of the daemon from before the fix> node spikes\t1013-race\run.js
// (src-old\ is before t1013, src-1013\ before t1027, src-1027a\ before refusing all commands on stop and the catch on pidReady,
// src-1028a\ before the stop ceiling that waits for the pid).
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const RUNS = [
  { tag: 'gate-sd-1970', env: { T1013_MODE: 'sd', T909_DELAY_MS: '2000', T1013_GAP_MS: '1970' } },
  { tag: 'gate-sd-2035', env: { T1013_MODE: 'sd', T909_DELAY_MS: '2000', T1013_GAP_MS: '2035' } },
  { tag: 'gate-nofail', env: { T1013_MODE: 'nofail', T1013_NOFAIL: '1', T909_DELAY_MS: '7000' } },
  { tag: 'gate-late', env: { T1013_MODE: 'late', T909_DELAY_MS: '300', T1013_GAP_MS: '3' } },
  { tag: 'gate-update', env: { T1013_MODE: 'update', T1013_GAP_MS: '3' } },
  { tag: 'gate-reject', env: { T1013_MODE: 'reject', T1013_REJECT: '1' } },
  { tag: 'gate-exit', env: { T1013_MODE: 'exit' } },
  { tag: 'gate-slow', env: { T1013_MODE: 'sd', T909_DELAY_MS: '4000', T1013_GAP_MS: '50', T1028_PS_MS: '2500', T1028_KILL_MS: '3500' } },
  { tag: 'gate-planted', planted: true, env: { T1013_MODE: 'sd', T909_DELAY_MS: '500', T1013_GAP_MS: '470', T1013_PLANT: '1' } },
];
// [kermach-next] --daemon <file>: the same check on another daemon file (plan 6.2).
if (process.argv.includes('--daemon')) process.env.T1013_DAEMON = path.resolve(process.argv[process.argv.indexOf('--daemon') + 1]);
const lines = [`Проба t1013 + t1027, ${new Date().toISOString()}, демон ${process.env.T1013_DAEMON || path.join('test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js')}`];
let bad = 0;
for (const r of RUNS) {
  const env = { ...process.env, T1013_TAG: r.tag, ...r.env };
  for (const k of ['T909_DELAY_MS', 'T1013_NOFAIL', 'T1013_GAP_MS', 'T1013_REJECT', 'T1028_PS_MS', 'T1028_KILL_MS', 'T1028_TRACE', 'T1013_PLANT']) if (!(k in r.env)) delete env[k];
  const t0 = Date.now();
  spawnSync(process.execPath, [path.join(__dirname, 'race.js')], { env, stdio: 'ignore', windowsHide: true, timeout: 60000 });
  const f = path.join(__dirname, `race-${r.tag}.txt`);
  const text = (() => { try { return fs.readFileSync(f, 'utf8'); } catch { return 'итога нет'; } })();
  const no = text.split('\n').filter((x) => /^НЕТ/.test(x));
  const pass = r.planted
    ? /ИТОГ: НЕТ — не прошло 1$/m.test(text) && no.length === 2 && /его детей нет; живы: \d+$/.test(no[0]) && /planted\.js/.test(no[1])
    : /ИТОГ: всё прошло/.test(text);
  if (!pass) bad++;
  lines.push(`${pass ? 'да ' : 'НЕТ'}  ${r.tag} (${((Date.now() - t0) / 1000).toFixed(1)} с)`);
  // Each line starts with НЕТ: test/golden/ported.cjs puts such lines of a failed check into the job log.
  if (!pass) for (const l of no) lines.push(`НЕТ  ${r.tag}: ${l.slice(3).trim()}`);
  if (!pass && r.planted) lines.push(`НЕТ  ${r.tag}: ждали один отказ — про подложенного ребёнка (planted.js)`);
}
lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
fs.writeFileSync(path.join(__dirname, process.env.T1013_DAEMON ? 'result-red.txt' : 'result.txt'), lines.join('\n') + '\n');
