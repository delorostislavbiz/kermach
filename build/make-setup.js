// t1268: сборка Kermach-Setup.exe — node build\make-setup.js [--name Kermach] [--out <файл.exe>] [--src <папка кода>]
// Берёт файлы Electron из app\ (Kermach.exe уже с иконкой и описанием, make-exe.js t396/t432) и код программы из src\,
// версию — из src\package.json. app\ только читается.
// Инструмент — NSIS 3.04 из кэша electron-builder (%LOCALAPPDATA%\electron-builder\Cache\nsis-3.0.4.1, плагин WinShell —
// nsis-resources-3.4.1): им же собрана Орка (electron-builder, цель nsis). Кэша нет — NSIS_DIR=<папка NSIS> (winget install NSIS.NSIS),
// тогда WinShell.dll положить в <NSIS>\Plugins\x86-unicode.
// --src — код программы не из src\: проба t1269 собирает 0.2.0 и 0.2.1 из своих копий, src\package.json не трогая.
// --name — имя папки установки, ярлыков и ключа «Приложений»: проба t1268 собирает Kermach-t1268, чтобы не задеть Kermach.lnk Ростислава.
// --human-only (t1644) — только напечатать, что не проверил человек, и выйти: сборку не запускает.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const NAME = arg('--name', 'Kermach');
const OUT = path.resolve(arg('--out', path.join(__dirname, 'out', 'Kermach-Setup.exe')));
// [kermach-next] Inputs come from the staging folder (build/stage.mts), not from the developer's app\ and src\.
const APPDIR = path.resolve(arg('--app', path.join(ROOT, 'out', 'stage', 'electron')));
const SRCDIR = path.resolve(arg('--src', path.join(ROOT, 'out', 'stage', 'app')));
// [kermach-next] Channel identity (plan 5.3): shortcut AUMID, data dir name, name of shortcuts and of the "Apps" entry.
const AUMID = arg('--aumid', 'electron.app.Kermach');
const DATANAME = arg('--dataname', 'Kermach');
const DISPLAY = arg('--display', NAME);
const STOPJS = path.join(__dirname, 'update-stop.js');
const ICON = path.join(__dirname, 'icon', 'kermach.ico'); // [kermach-next] icon lives in build/icon
const VERSION = require(path.join(SRCDIR, 'package.json')).version;

// t1644: перед сборкой — что не проверил человек, по всем фазам. Сборку не останавливает: решает человек.
// Доска — только рядом с этим скриптом, не из текущей папки: чужая доска здесь ни при чём. Доски нет или она не читается — молчит.
function humanOpen() {
  try {
    if (!fs.existsSync(path.join(ROOT, '.kermach', 'roadmap'))) return;
    const b = require(path.join(ROOT, 'plugins', 'roadmap', 'board.js')).read(ROOT); // [kermach-next] no src\ folder
    const open = b.phases.flatMap((f) => f.human || []).filter((h) => h.state === 'open');
    if (!open.length) return;
    console.log(`Не проверено человеком: ${open.length}. Сборка идёт дальше, решает человек. Список и отметки: kermach roadmap human`);
    for (const h of open) console.log(`  ${h.id}  ${h.text}`);
  } catch { /* сбой списка сборку не трогает */ }
}
humanOpen();
if (process.argv.includes('--human-only')) process.exit(0);

const cache = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache');
/** Первая распакованная подпапка кэша electron-builder (имя с хвостом-случайностью). @param {string} dir */
const unpacked = (dir) => {
  if (!fs.existsSync(dir)) return '';
  const d = fs.readdirSync(dir, { withFileTypes: true }).find((e) => e.isDirectory());
  return d ? path.join(dir, d.name) : '';
};
const NSIS = process.env.NSIS_DIR || unpacked(path.join(cache, 'nsis-3.0.4.1'));
const RES = unpacked(path.join(cache, 'nsis-resources-3.4.1'));
// [kermach-next] NSIS_PLUGINDIR: folder with WinShell.dll when it is not inside the NSIS folder (CI downloads a pinned copy).
const PLUGINDIR = process.env.NSIS_PLUGINDIR || (RES ? path.join(RES, 'plugins', 'x86-unicode') : path.join(NSIS, 'Plugins', 'x86-unicode'));
const makensis = path.join(NSIS, 'Bin', 'makensis.exe');
// Модули демона: node_modules нет в git, чистая копия из git archive без них — 1.0.0 и 1.0.1 вышли без node-pty, терминалы не запускались.
for (const [what, p] of [['makensis', makensis], ['WinShell', path.join(PLUGINDIR, 'WinShell.dll')], ['Kermach.exe', path.join(APPDIR, 'Kermach.exe')], ['иконка', ICON],
  ['node-pty (скопируйте src/node_modules в --src)', path.join(SRCDIR, 'node_modules', 'node-pty', 'prebuilds', 'win32-x64', 'conpty.node')],
  ['@xterm/headless', path.join(SRCDIR, 'node_modules', '@xterm', 'headless', 'package.json')]]) {
  if (!fs.existsSync(p)) { console.error(`нет ${what}: ${p}`); process.exit(2); }
}

// Список удаления: верхний уровень того, что кладёт установка (app без resources и *.lnk, плюс resources).
const top = fs.readdirSync(APPDIR, { withFileTypes: true }).filter((e) => e.name !== 'resources' && !e.name.endsWith('.lnk'));
const lines = top.map((e) => (e.isDirectory() ? `  RMDir /r "$INSTDIR\\${e.name}"` : `  Delete "$INSTDIR\\${e.name}"`));
lines.push('  RMDir /r "$INSTDIR\\resources"');
// [kermach-next] Files of earlier published builds that this one no longer ships. The update puts the new files in by their
// names and never sees the old ones, so they would stay for ever and keep the folder after an uninstall.
// dxil.dll: Electron 44 (Kermach up to 1.0.9) has it, Electron 45 does not.
const GONE = ['dxil.dll'].filter((f) => !top.some((e) => e.name.toLowerCase() === f));
const goneLines = GONE.map((f) => `  Delete "$INSTDIR\\${f}"`);
lines.push(...goneLines);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const FILELIST = path.join(path.dirname(OUT), `uninstall-list-${NAME}.nsh`);
fs.writeFileSync(FILELIST, '﻿' + lines.join('\r\n') + '\r\n');

const GONELIST = path.join(path.dirname(OUT), `gone-list-${NAME}.nsh`);
fs.writeFileSync(GONELIST, '\ufeff' + ['; files of earlier builds', ...goneLines].join('\r\n') + '\r\n');

const defs = { GONELIST, NAME, VERSION, APPDIR, SRCDIR, ICON, OUTFILE: OUT, FILELIST, PLUGINDIR, STOPJS, AUMID, DATANAME, DISPLAY };
const args = ['-V2', '-INPUTCHARSET', 'UTF8', ...Object.entries(defs).map(([k, v]) => `-D${k}=${v}`), path.join(__dirname, 'kermach-setup.nsi')];
const t0 = Date.now();
console.log(`сборка ${NAME} ${VERSION} → ${OUT}`);
execFileSync(makensis, args, { stdio: 'inherit', env: { ...process.env, NSISDIR: NSIS } });
const mb = (fs.statSync(OUT).size / 1048576).toFixed(1);
console.log(`готово: ${OUT}, ${mb} МБ, ${Math.round((Date.now() - t0) / 1000)} с`);
