// t2059 (d969): настоящий src/plugins/roadmap/board.js под node. Первый rename счётчика «занят» (EBUSY, как антивирус),
// и в эту паузу «другой процесс» продвигает counter.json дальше — выдаёт t11 и t12, свою карту t12 потом удаляет.
// Ждём: nextId не возвращает счётчик назад и не выдаёт номер, который уже выдал другой процесс.
// Вторая часть — create: две карты подряд с той же гонкой получают разные номера, файлов с одним номером нет.
// Переменные: T2059_SRC — папка src, T2059_OUT — файл итога (по умолчанию counter-result.txt рядом).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const src = path.resolve(process.cwd(), process.env.T2059_SRC || path.join(__dirname, '../../../..'));
const outFile = path.resolve(__dirname, process.env.T2059_OUT || 'counter-result.txt');
const proj = fs.mkdtempSync(path.join(os.tmpdir(), 't2059-cnt-'));
const lines = [];
const say = (s) => { lines.push(s); console.log(s); };
let bad = 0;
const ok = (cond, what) => { if (!cond) bad++; say(`${cond ? 'да ' : 'НЕТ'}  ${what}`); };
const finish = () => {
  say(`ИТОГ: ${bad ? 'НЕТ' : 'да'}`);
  fs.writeFileSync(outFile, lines.join('\n') + '\n');
  try { fs.rmSync(proj, { recursive: true, force: true }); } catch { /* папка временная */ }
  process.exit(bad ? 1 : 0);
};
process.on('uncaughtException', (e) => { say(`сбой пробы: ${e && e.stack || e}`); bad++; finish(); });

const board = require(path.join(src, 'plugins', 'roadmap', 'board.js'));
say(`код: ${path.join(src, 'plugins', 'roadmap', 'board.js')}`);
const dir = path.join(proj, '.kermach', 'roadmap');
fs.mkdirSync(dir, { recursive: true });
const cnt = path.join(dir, 'counter.json');
fs.writeFileSync(cnt, '{ "t": 10, "d": 5 }\n');
const readCnt = () => JSON.parse(fs.readFileSync(cnt, 'utf8'));

// Подмена: первый rename во временный → counter.json бросает EBUSY, а «другой процесс» в это время пишет счётчик дальше.
const realRename = fs.renameSync;
let race = 0;
/** @type {(() => void) | null} */
let other = null;
fs.renameSync = function (from, to, ...r) {
  if (other && path.basename(String(to)) === 'counter.json') {
    const f = other; other = null; race++;
    f();
    throw Object.assign(new Error('EBUSY: resource busy or locked (проба)'), { code: 'EBUSY' });
  }
  return realRename.call(fs, from, to, ...r);
};

// 1. nextId: другой процесс выдал t11 и t12 (t12 потом удалил) — счётчик 12.
other = () => fs.writeFileSync(cnt, '{ "t": 12, "d": 5 }\n');
let id = '';
let err = '';
try { id = board.nextId(proj, 't'); } catch (e) { err = String(e && e.message || e); }
const after1 = readCnt();
ok(race === 1, `гонка случилась: rename счётчика один раз «занят», в паузе другой процесс записал t=12`);
ok(!err, `nextId не бросил ошибку: «${err}»`);
ok(id !== 't11' && id !== 't12' && Number(id.slice(1)) > 12, `выдан номер, которого другой процесс не выдавал: ${id || '—'}`);
ok(after1.t >= 12, `счётчик не откатился назад: t=${after1.t} (другой процесс оставил 12)`);
ok(after1.d === 5, `второе поле счётчика не тронуто: d=${after1.d}`);

// 2. create: две карты, у первой та же гонка (другой процесс в паузе завёл карту своим номером).
let otherId = '';
other = () => {
  const c = readCnt();
  otherId = `t${c.t + 1}`;
  fs.writeFileSync(path.join(dir, `${otherId}.md`), `---\nid: ${otherId}\nphase:\nstatus: в очереди\nagent:\ndepends: []\nhuman:\ncreated: 2026-11-18 18:00\n---\n# Карта другого процесса\n`);
  fs.writeFileSync(cnt, `{ "t": ${c.t + 1}, "d": ${c.d} }\n`);
};
const a = board.create(proj, 'card', { title: 'Карта пробы один' });
const b = board.create(proj, 'card', { title: 'Карта пробы два' });
const files = fs.readdirSync(dir).filter((f) => /^t\d+\.md$/.test(f));
const nums = files.map((f) => f.slice(0, -3));
ok(race === 2, `вторая гонка случилась: другой процесс завёл ${otherId}`);
ok(new Set([a, b, otherId]).size === 3, `три карты — три разных номера: ${a}, ${b}, ${otherId}`);
ok(nums.length === 3 && new Set(nums).size === 3, `файлов карт ${nums.length}: ${nums.join(', ')}`);
const after2 = readCnt();
ok(after2.t === Math.max(...nums.map((x) => Number(x.slice(1)))), `счётчик равен самому большому номеру: t=${after2.t}`);
fs.renameSync = realRename;
finish();
