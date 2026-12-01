// Поддельный Codex для пробы t1210: живёт во вкладке вида codex и ждёт команды файлами go-<n>.json в папке argv[2].
// { event, session } — событие хука через настоящую обёртку src\daemon\codex-hook.js (окружение вкладки — от демона);
// { print } — текст на экран. После каждой команды пишет done-<n>.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const dir = process.argv[2];
const HOOK = path.join(__dirname, '..', '..', '..', '..', 'daemon', 'codex-hook.js');
let n = 1;
function tick() {
  const f = path.join(dir, `go-${n}.json`);
  let cmd;
  try { cmd = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return setTimeout(tick, 50); }
  const done = () => { fs.writeFileSync(path.join(dir, `done-${n}`), ''); n++; setTimeout(tick, 50); };
  if (cmd.print !== undefined) { process.stdout.write(cmd.print); return done(); }
  const p = spawn(process.execPath, [HOOK], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  p.on('exit', done);
  p.stdin.end(JSON.stringify({ hook_event_name: cmd.event, session_id: cmd.session, cwd: dir, ...(cmd.extra || {}) }));
}
tick();
