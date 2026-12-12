// Probe t88: how much time passes between a process exiting in the pty (the exit code is already there) and the node-pty exit event with conpty.dll.
// Run: ELECTRON_RUN_AS_NODE=1 node_modules\electron\dist\electron.exe spikes\t85-daemon\probe-window.js
const pty = require('../../../../node_modules/node-pty');
const t0 = Date.now();
const p = pty.spawn('cmd.exe', ['/c', 'exit 3'], { cols: 80, rows: 24, useConptyDll: true });
let codeAt = 0;
const out = [];
const iv = setInterval(() => {
  if (!codeAt && p._agent && p._agent.exitCode !== undefined) {
    codeAt = Date.now() - t0;
    try { p.resize(100, 30); out.push('resize после кода: без ошибки'); } catch (e) { out.push('resize после кода: ' + e.message); }
    try { p.write('x'); out.push('write после кода: без ошибки'); } catch (e) { out.push('write после кода: ' + e.message); }
  }
}, 2);
p.onData(() => {});
p.onExit(({ exitCode }) => {
  clearInterval(iv);
  const at = Date.now() - t0;
  try { p.resize(90, 30); out.push('resize после exit: без ошибки'); } catch (e) { out.push('resize после exit: ' + e.message); }
  try { p.kill(); out.push('kill после exit: без ошибки'); } catch (e) { out.push('kill после exit: ' + e.message); }
  console.log(JSON.stringify({ exitCode, codeAt, exitAt: at, gap: at - codeAt, out }, null, 1));
  setTimeout(() => process.exit(0), 300);
});
