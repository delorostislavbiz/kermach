// Обёртка для гейта (оркестратор, 20.10): запускает replay.js и пишет итог в gate-result.txt строкой «ИТОГ: …».
const fs = require('fs'); const path = require('path'); const { spawnSync } = require('child_process');
const r = spawnSync(process.execPath, [path.join(__dirname, 'replay.js')], { encoding: 'utf8', windowsHide: true });
const out = (r.stdout || '') + (r.stderr || '');
const ok = r.status === 0 && /^итог: да$/m.test(out);
fs.writeFileSync(path.join(__dirname, 'gate-result.txt'), `${out.trim()}\n${ok ? 'ИТОГ: всё прошло' : `ИТОГ: НЕТ — код ${r.status}`}\n`);
process.exit(ok ? 0 : 1);
