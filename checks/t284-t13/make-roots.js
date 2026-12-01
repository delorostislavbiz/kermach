// t284: корни для прогона правленой проверки t13-state в четырёх местах. Проверка находит src и app как __dirname\..\..\, поэтому у каждого места свой корень:
//   r-src          — src: сегодняшний <repo> (ссылкой), клиент app — копия нынешнего app\resources\app\daemon;
//   r-stack-oldapp — src: стек after-stack (t276 → t279 → t281 → t275), клиент — нынешний app;
//   r-stack-newapp — src: стек, клиент — daemon стека (как после доставки t260);
//   r-nocheck      — красный способ: демон стека с выключенной сверкой ключа (keyOk всегда да), клиент нынешнего app — правка обязана покраснеть.
// В каждом корне: spikes\t13-state — копия настоящей папки без data, check.js — правленый (spikes\t284-t13\check.js); остальные папки spikes — ссылками.
// app\ только читается. Запуск: node spikes\t284-t13\make-roots.js → roots-checks.json для node spikes\gate\run.js --config.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const HERE = __dirname;
const STACK = path.join(ROOT, 'spikes', 'after-stack', 'src');
const APP_DAEMON = path.join(ROOT, 'app', 'resources', 'app', 'daemon');
const junction = (link, target) => execFileSync('cmd', ['/c', 'mklink', '/J', link, target], { stdio: 'pipe' });
function removeTree(p) {
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink()) return fs.rmdirSync(p);
  if (st.isDirectory()) { for (const it of fs.readdirSync(p)) removeTree(path.join(p, it)); return fs.rmdirSync(p); }
  fs.unlinkSync(p);
}
function copyTree(from, to) {
  const st = fs.lstatSync(from);
  if (st.isSymbolicLink()) return junction(to, fs.readlinkSync(from));
  if (st.isDirectory()) { fs.mkdirSync(to, { recursive: true }); for (const it of fs.readdirSync(from)) copyTree(path.join(from, it), path.join(to, it)); return; }
  fs.copyFileSync(from, to);
}

// Демон без сверки ключа: копия стека, в keyOk первой строкой «return true». Пишет daemon.key, но пускает всех.
const NOCHECK = path.join(HERE, 'src-nocheck');
if (fs.existsSync(NOCHECK)) removeTree(NOCHECK);
fs.cpSync(STACK, NOCHECK, { recursive: true, filter: (f) => path.basename(f) !== 'node_modules' });
junction(path.join(NOCHECK, 'node_modules'), path.join(ROOT, 'src', 'node_modules'));
const dj = path.join(NOCHECK, 'daemon', 'daemon.js');
const was = 'function keyOk(key) {\n';
const ds = fs.readFileSync(dj, 'utf8');
if (ds.split(was).length !== 2) throw new Error('daemon.js стека: keyOk не найдена ровно один раз');
fs.writeFileSync(dj, ds.replace(was, () => `${was}  return true; // t284: красный способ — сверка ключа выключена\n`));

const ROOTS = [
  { name: 'r-src', src: path.join(ROOT, 'src'), client: APP_DAEMON },
  { name: 'r-stack-oldapp', src: STACK, client: APP_DAEMON },
  { name: 'r-stack-newapp', src: STACK, client: path.join(STACK, 'daemon') },
  { name: 'r-nocheck', src: NOCHECK, client: APP_DAEMON },
];
const T13 = path.join(ROOT, 'spikes', 't13-state');
const checks = [];
for (const r of ROOTS) {
  const dir = path.join(HERE, r.name);
  if (fs.existsSync(dir)) removeTree(dir);
  fs.mkdirSync(path.join(dir, 'spikes'), { recursive: true });
  junction(path.join(dir, 'src'), r.src);
  junction(path.join(dir, 'node_modules'), path.join(ROOT, 'node_modules'));
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(dir, 'package.json'));
  fs.mkdirSync(path.join(dir, 'app', 'resources', 'app'), { recursive: true });
  fs.cpSync(r.client, path.join(dir, 'app', 'resources', 'app', 'daemon'), { recursive: true });
  for (const it of fs.readdirSync(T13)) if (!/^data/.test(it)) copyTree(path.join(T13, it), path.join(dir, 'spikes', 't13-state', it));
  fs.copyFileSync(path.join(HERE, 'check.js'), path.join(dir, 'spikes', 't13-state', 'check.js'));
  for (const d of fs.readdirSync(path.join(ROOT, 'spikes'))) {
    if (d === 't13-state' || d === 't284-t13' || d === 'after-stack' || !fs.statSync(path.join(ROOT, 'spikes', d)).isDirectory()) continue;
    junction(path.join(dir, 'spikes', d), path.join(ROOT, 'spikes', d));
  }
  const rel = path.relative(ROOT, dir).replace(/\\/g, '/');
  const red = r.name === 'r-nocheck';
  checks.push({
    name: `t284-${r.name}`, cmd: ['ELECTRON', 'spikes/t13-state/check.js'], cwd: rel, timeoutSec: 180, env: { ELECTRON_RUN_AS_NODE: null },
    result: `${rel}/spikes/t13-state/result.txt`,
    pass: red ? 'НЕТ  старый клиент без ключа канала: отказ «key» \\(подключился' : 'ИТОГ: всё прошло\\s*$',
    note: red ? 'красный способ: демон без сверки ключа, клиент без ключа подключился — раздел 6 обязан покраснеть' : `t13-state с правкой t284, ${r.name}`,
  });
}
fs.writeFileSync(path.join(HERE, 'roots-checks.json'), JSON.stringify({ checks }, null, 1) + '\n');
console.log(`корни: ${ROOTS.map((r) => r.name).join(', ')}; проверок в roots-checks.json: ${checks.length}`);
