// Для гейта: запускает probe.js, пишет его вывод в probe-result.txt (строка ИТОГ — от самой пробы).
const { spawnSync } = require('child_process'); const fs = require('fs'); const path = require('path');
const r = spawnSync(process.execPath, [path.join(__dirname, 'probe.js')], { encoding: 'utf8', timeout: 60000 });
fs.writeFileSync(path.join(__dirname, 'probe-result.txt'), (r.stdout || '') + (r.stderr || ''), 'utf8');
process.exit(r.status === 0 ? 0 : 1);
