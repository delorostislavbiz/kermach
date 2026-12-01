// t1013 + t1027 + t1028 для гейта: race.js в семи режимах на src\daemon. Итог — result.txt рядом.
//   sd     — shutdown за ~0,03 с до рождения корня (задержка 2000, сдвиг 1970 и 2035): created не уходит, дерево не переживает демон;
//   nofail — node-pty без onExit при отказе: запись снята из sessions.json;
//   late   — create через 3 мс после shutdown: отказ, дерево не рождается;
//   update — update через 3 мс после shutdown: отказ, sessions.json после flush не переписан (t1027);
//   reject — whenPid отказывает: create получает отказ, записи нет, демон выходит по shutdown (t1027);
//   exit   — терминал выходит сразу: ответ create раньше exit;
//   slow   — медленная машина (t1028): номер через 4 с, PowerShell стартует на 2,5 с позже, taskkill — на 3,5 с — демон не выходит раньше taskkill.
// Красный способ — T1013_DAEMON=<копия демона до правки> node spikes\t1013-race\run.js
// (src-old\ — до t1013, src-1013\ — до t1027, src-1027a\ — до отказа всем командам при остановке и catch у pidReady,
// src-1028a\ — до потолка остановки с ожиданием номера).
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
];
// [kermach-next] --daemon <file>: the same check on another daemon file (plan 6.2).
if (process.argv.includes('--daemon')) process.env.T1013_DAEMON = path.resolve(process.argv[process.argv.indexOf('--daemon') + 1]);
const lines = [`Проба t1013 + t1027, ${new Date().toISOString()}, демон ${process.env.T1013_DAEMON || 'src\\daemon\\daemon.js'}`];
let bad = 0;
for (const r of RUNS) {
  const env = { ...process.env, T1013_TAG: r.tag, ...r.env };
  for (const k of ['T909_DELAY_MS', 'T1013_NOFAIL', 'T1013_GAP_MS', 'T1013_REJECT', 'T1028_PS_MS', 'T1028_KILL_MS', 'T1028_TRACE']) if (!(k in r.env)) delete env[k];
  const t0 = Date.now();
  spawnSync(process.execPath, [path.join(__dirname, 'race.js')], { env, stdio: 'ignore', windowsHide: true, timeout: 60000 });
  const f = path.join(__dirname, `race-${r.tag}.txt`);
  const text = (() => { try { return fs.readFileSync(f, 'utf8'); } catch { return 'итога нет'; } })();
  const pass = /ИТОГ: всё прошло/.test(text);
  if (!pass) bad++;
  lines.push(`${pass ? 'да ' : 'НЕТ'}  ${r.tag} (${((Date.now() - t0) / 1000).toFixed(1)} с)`);
  for (const l of text.split('\n').filter((x) => /^НЕТ/.test(x))) lines.push(`     ${l}`);
}
lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
fs.writeFileSync(path.join(__dirname, process.env.T1013_DAEMON ? 'result-red.txt' : 'result.txt'), lines.join('\n') + '\n');
