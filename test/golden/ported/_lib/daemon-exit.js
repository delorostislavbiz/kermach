// t312: stop the check's daemon and wait until it has exited.
// The daemon answers shutdown before it taskkills its terminals; a check that exits earlier leaves processes behind for the gate (t309, t175).
// stop(d, say, opts): under Electron close the windows first (t319), then shutdown, wait for the daemon to exit by PID for up to 11 s,
//   if it did not exit - taskkill /PID … /T /F; a line goes into the result.
//   d is the daemon client (client.connect), say is a lines array or a function that records a line.
//   opts.keepWindows - do not close the windows (if they are needed after stop). No check uses it as of 07.10.
//   Why the windows are closed: the app window, seeing the channel drop, starts a new daemon after 0.5 s - and it stays behind for the gate.
// Returns true if the daemon exited by itself.
// guard(resultFile, lines) - protection from exit code 0 without a result (t187, t193): the event loop emptied and there is no result -
//   write the Russian "result: NO" line with the step the check stopped at, and exit with code 1.
// In a check:
//   const daemonExit = require(path.join(__dirname, '..', '_lib', 'daemon-exit.js'));
//   await daemonExit.stop(d, lines);
//   daemonExit.guard(RESULT, lines);   // at the end of the file
// T312_WAIT_MS - the wait limit in ms (the red way: the spikes\t312-checks\ probe with a daemon that does not exit).
const { execFileSync } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Close the Electron windows before shutdown. Without Electron, nothing. */
function destroyWindows() {
  if (!process.versions.electron) return 0;
  let n = 0;
  // Without its own handler Electron exits with code 0 when the last window closes, and the check cannot write its result.
  try { require('electron').app.on('window-all-closed', () => {}); } catch {}
  try { for (const w of require('electron').BrowserWindow.getAllWindows()) { try { w.destroy(); n++; } catch {} } } catch {}
  return n;
}

/** @param {{ daemonPid?: number, request: (m: string) => Promise<any> }} d @param {string[] | ((s: string) => void)} say @param {{ keepWindows?: boolean }} [opts] */
async function stop(d, say, opts) {
  const push = typeof say === 'function' ? say : (s) => say.push('', s);
  const pid = d.daemonPid;
  const limit = Number(process.env.T312_WAIT_MS) || 11000;
  if (!(opts && opts.keepWindows)) destroyWindows();
  await d.request('shutdown');
  const t0 = Date.now();
  while (pid && alive(pid) && Date.now() - t0 < limit) await sleep(100);
  if (!pid) { push('демон проверки остановлен (PID неизвестен, выход не проверен)'); return false; }
  if (!alive(pid)) { push('демон проверки остановлен'); return true; }
  try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  push(`демон проверки не вышел за ${+(limit / 1000).toFixed(1)} с (PID ${pid}), дерево погашено через taskkill`);
  return false;
}

function guard(resultFile, lines) {
  const fs = require('fs');
  const started = Date.now();
  process.on('beforeExit', () => {
    try { const s = fs.statSync(resultFile); if (s.mtimeMs >= started - 2000 && /ИТОГ/.test(fs.readFileSync(resultFile, 'utf8'))) return; } catch {}
    const stage = [...lines].reverse().find((l) => typeof l === 'string' && l.startsWith('—')) || 'до первого шага';
    const out = [...lines, '', `НЕТ  проверка оборвалась без итога: цикл событий опустел, ответа демона не будет (шаг «${stage}»)`, '', 'ИТОГ: НЕТ — проверка оборвалась'];
    try { fs.writeFileSync(resultFile, out.join('\n') + '\n'); } catch {}
    console.log(out.join('\n'));
    process.exit(1);
  });
}

module.exports = { stop, guard };
