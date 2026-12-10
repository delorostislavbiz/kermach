// Подмена имени пользователя для демона пробы t1316: каналы kermach-<имя> и terminalus-<имя> — свои, не Ростислава.
// Грузится через -r до daemon.js; имя — из argv после «--t1316-user», в программу переменная не добавляется.
const os = require('os');
const i = process.argv.indexOf('--t1316-user');
const name = i > 0 ? process.argv[i + 1] : '';
if (!name) { console.error('preload: нет --t1316-user'); process.exit(3); }
const real = os.userInfo;
os.userInfo = (o) => ({ ...real.call(os, o), username: name });
// Запуск «до правки»: файл с другим текстом, но с путём src/daemon/daemon.js — чтобы нашлись ./protocol и node_modules.
const j = process.argv.indexOf('--t1316-old');
if (j > 0) {
  const Module = require('module');
  const fs = require('fs');
  const path = require('path');
  const target = path.resolve(__dirname, '..', '..', '..', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js');
  const m = new Module(target, null);
  m.filename = target;
  m.paths = Module._nodeModulePaths(path.dirname(target));
  m._compile(fs.readFileSync(process.argv[j + 1], 'utf8'), target);
  // Дальше node запустил бы настоящий daemon.js — не даём: старый уже работает.
  require.cache[target] = m;
}
