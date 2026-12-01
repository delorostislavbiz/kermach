// Дерево процессов для проверки t127 — как у вкладки Codex (cmd → node → codex.exe → codex.exe без консоли).
// Запуск во вкладке: node tree.js <папка для номеров>.
//   корень (этот файл) — привязан к консоли вкладки;
//   ребёнок «attached» — обычный, тоже в консоли: гибнет, когда консоль закрыли;
//   ребёнок «detached» — без консоли (detached = DETACHED_PROCESS): закрытие консоли его не трогает, как дочерние codex.exe.
// Каждый пишет свой номер в <папка>\<роль>.pid и живёт, пока его не убьют.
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
