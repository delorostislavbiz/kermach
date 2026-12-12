// A process tree for check t127 - like a Codex tab (cmd → node → codex.exe → codex.exe without a console).
// Run in a tab: node tree.js <folder for the pids>.
//   the root (this file) is attached to the tab's console;
//   the "attached" child is an ordinary one, also in the console: it dies when the console is closed;
//   the "detached" child has no console (detached = DETACHED_PROCESS): closing the console does not touch it, like the child codex.exe processes.
// Each writes its pid into <folder>\<role>.pid and lives until it is killed.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const [dir, role] = process.argv.slice(2);
const me = role || 'root';
fs.writeFileSync(path.join(dir, `${me}.pid`), String(process.pid));
if (me === 'root') {
  spawn(process.execPath, [__filename, dir, 'attached'], { stdio: 'ignore', windowsHide: true });
  spawn(process.execPath, [__filename, dir, 'detached'], { stdio: 'ignore', windowsHide: true, detached: true }).unref();
  process.stdout.write('tree ready\r\n');
}
setInterval(() => {}, 1000);
