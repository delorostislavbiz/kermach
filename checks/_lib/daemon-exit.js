// t312: остановить демон проверки и дождаться его выхода.
// Демон отвечает на shutdown до taskkill своих терминалов; проверка, вышедшая раньше него, оставляет гейту процессы (t309, t175).
// stop(d, say, opts): под Electron сначала закрыть окна (t319), потом shutdown, ждать выхода демона по PID до 11 с,
//   не вышел — taskkill /PID … /T /F; строка в итог.
//   d — клиент демона (client.connect), say — массив lines или функция записи строки.
//   opts.keepWindows — не закрывать окна (если они нужны после stop). Таких проверок на 07.10 нет.
//   Причина закрытия окон: окно программы, увидев обрыв канала, через 0,5 с запускает нового демона — он остаётся гейту.
// Возвращает true, если демон вышел сам.
// guard(resultFile, lines) — защита от кода 0 без итога (t187, t193): цикл событий опустел, а итога нет —
//   записать «ИТОГ: НЕТ» с шагом, на котором встала проверка, и выйти с кодом 1.
// В проверке:
//   const daemonExit = require(path.join(__dirname, '..', '_lib', 'daemon-exit.js'));
//   await daemonExit.stop(d, lines);
//   daemonExit.guard(RESULT, lines);   // в конце файла
// T312_WAIT_MS — срок ожидания в мс (красный способ: проба spikes\t312-checks\ с демоном, который не выходит).
const { execFileSync } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Окна Electron закрыть до shutdown. Без Electron — ничего. */
function destroyWindows() {
  if (!process.versions.electron) return 0;
  let n = 0;
  // Без своего обработчика Electron выходит с кодом 0, когда закрылось последнее окно, — проверка не успеет записать итог.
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
