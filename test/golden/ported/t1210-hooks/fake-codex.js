// A fake Codex for probe t1210: it lives in a tab of the codex kind and waits for commands as go-<n>.json files in the folder argv[2].
// { event, session } is a hook event sent through the real wrapper daemon\codex-hook.js (the tab environment comes from the daemon);
// { print } is text for the screen. After every command it writes done-<n>.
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
