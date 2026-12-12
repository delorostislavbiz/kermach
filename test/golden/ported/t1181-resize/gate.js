// A wrapper for the gate (orchestrator, 20.10): runs replay.js and writes the result into gate-result.txt as a line starting with the Russian "result:" marker.
const fs = require('fs'); const path = require('path'); const { spawnSync } = require('child_process');
const r = spawnSync(process.execPath, [path.join(__dirname, 'replay.js')], { encoding: 'utf8', windowsHide: true });
const out = (r.stdout || '') + (r.stderr || '');
const ok = r.status === 0 && /^итог: да$/m.test(out);
fs.writeFileSync(path.join(__dirname, 'gate-result.txt'), `${out.trim()}\n${ok ? 'ИТОГ: всё прошло' : `ИТОГ: НЕТ — код ${r.status}`}\n`);
process.exit(ok ? 0 : 1);
