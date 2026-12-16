// Runs the t1315 window check (ui.js): one Electron launch, its own data folder and channel. The result is result-ui.txt. Run: node spikes\t427-prompts\run-ui.js
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const RESULT = path.join(__dirname, 'result-ui.txt');
const DATA = path.join(__dirname, 'data', Date.now().toString(36));

(async () => {
  try { for (const d of fs.readdirSync(path.join(__dirname, 'data'))) fs.rmSync(path.join(__dirname, 'data', d), { recursive: true, force: true }); } catch {}
  fs.rmSync(RESULT, { force: true });
  fs.mkdirSync(DATA, { recursive: true });
  const env = { ...process.env, T1315_DATA: DATA, T1315_PIPE: `\\\\.\\pipe\\kermach-t1315-${path.basename(DATA)}`, KERMACH_CODEX_LIMITS: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.KERMACH_SOUND;
  const code = await new Promise((resolve) => {
    const p = spawn(ELECTRON, ['--lang=ru', path.join(__dirname, 'ui.js'), ...process.argv.filter((a) => a.startsWith('--pages='))], { cwd: ROOT, env, stdio: 'ignore' });
    const timer = setTimeout(() => { try { p.kill(); } catch {} }, 170000);
    p.on('exit', (c) => { clearTimeout(timer); resolve(c); });
  });
  const text = fs.existsSync(RESULT) ? fs.readFileSync(RESULT, 'utf8') : `итога нет (код ${code})\nИТОГ: НЕТ — итога нет\n`;
  const pass = code === 0 && /ИТОГ: всё прошло\s*$/.test(text);
  if (!fs.existsSync(RESULT)) fs.writeFileSync(RESULT, text);
  console.log(text);
  process.exit(pass ? 0 : 1);
})();
