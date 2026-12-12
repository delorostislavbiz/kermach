// t1268: builds Kermach-Setup.exe — node build\make-setup.js [--name Kermach] [--out <file.exe>] [--src <code folder>]
// Takes the Electron files from app\ (Kermach.exe already has its icon and description, make-exe.js t396/t432) and the
// program code from src\, the version from src\package.json. app\ is only read.
// The tool is NSIS 3.04 from the electron-builder cache (%LOCALAPPDATA%\electron-builder\Cache\nsis-3.0.4.1, the WinShell
// plugin in nsis-resources-3.4.1): Orca was built with the same one (electron-builder, nsis target). No cache: set
// NSIS_DIR=<NSIS folder> (winget install NSIS.NSIS) and put WinShell.dll in <NSIS>\Plugins\x86-unicode.
// --src — program code from somewhere other than src\: probe t1269 builds 0.2.0 and 0.2.1 from its own copies and leaves
// src\package.json alone.
// --name — name of the install folder, the shortcuts and the "Apps" key: probe t1268 builds Kermach-t1268 so as not to
// touch the owner's Kermach.lnk.
// --human-only (t1644) — only print what a human has not checked, then exit: it does not start the build.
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

// t1644: before the build, list what a human has not checked, across all phases. It does not stop the build: the human decides.
// The board is read only next to this script, not from the current folder: a foreign board is none of its business. No
// board, or an unreadable one: it prints nothing.
function humanOpen() {
  try {
    if (!fs.existsSync(path.join(ROOT, '.kermach', 'roadmap'))) return;
    const b = require(path.join(ROOT, 'plugins', 'roadmap', 'board.js')).read(ROOT); // [kermach-next] no src\ folder
    const open = b.phases.flatMap((f) => f.human || []).filter((h) => h.state === 'open');
    if (!open.length) return;
    console.log(`Не проверено человеком: ${open.length}. Сборка идёт дальше, решает человек. Список и отметки: kermach roadmap human`);
    for (const h of open) console.log(`  ${h.id}  ${h.text}`);
  } catch { /* a failure of the list does not touch the build */ }
}
humanOpen();
if (process.argv.includes('--human-only')) process.exit(0);

const cache = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache');
/** The first unpacked subfolder of the electron-builder cache (its name ends in a random tail). @param {string} dir */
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
// The daemon modules: node_modules is not in git, so a clean copy from git archive has none. Builds 1.0.0 and 1.0.1
// shipped without node-pty and the terminals did not start; hence these checks.
for (const [what, p] of [['makensis', makensis], ['WinShell', path.join(PLUGINDIR, 'WinShell.dll')], ['Kermach.exe', path.join(APPDIR, 'Kermach.exe')], ['иконка', ICON],
  ['node-pty (скопируйте src/node_modules в --src)', path.join(SRCDIR, 'node_modules', 'node-pty', 'prebuilds', 'win32-x64', 'conpty.node')],
  ['@xterm/headless', path.join(SRCDIR, 'node_modules', '@xterm', 'headless', 'package.json')]]) {
  if (!fs.existsSync(p)) { console.error(`нет ${what}: ${p}`); process.exit(2); }
}

// The uninstall list: the top level of what the installer puts in (app without resources and *.lnk, plus resources).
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
