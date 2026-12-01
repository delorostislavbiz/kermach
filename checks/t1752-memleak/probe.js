// Проба t1752: растёт ли память демона от открытых и закрытых терминалов.
// Свой демон (src\daemon\daemon.js под Electron как node, свой канал и папка данных) через обёртку heap-daemon.js.
// 20 циклов: create терминала с выводом 6000 строк (gen.js) → attach, как окно → весь вывод дошёл → kill → exit.
// С --self-exit программа выходит сама после вывода (kill не посылается).
// Замеры после сборки мусора: частная память процесса демона (PrivateMemorySize64), куча V8 и внешняя память.
// Точки: «начало» — свежий демон, терминалов не было; «прогрев» — после 1-го цикла и 2,5 с; после циклов; после паузы 10 с.
// ИТОГ (да/НЕТ) считают: все терминалы вышли и сняты; после паузы частная память не больше +30 МБ к прогреву;
// с --snap — в снимке кучи после паузы нет Session, WindowsPtyAgent и ConoutConnection закрытых терминалов.
// Строка «карта: … к холодному началу» — число по букве карты t1752 (+30 МБ к свежему демону); в ИТОГ не входит: первый терминал
// разово поднимает частную память процесса на 35–70 МБ, дальше плато; из них 32 МБ — стеки 4 потоков пула libuv по 8 МБ (--vmdump, vmdiff.js) — см. result-vm6k.txt.
// Запуск: node probe.js [--daemon <файл>] [--cycles N] [--lines N] [--self-exit] [--exit-now] [--snap] [--warm-worker] [--host node] [--tag имя]. Итог — result-<tag>.txt.
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const ROOT = path.join(__dirname, '..', '..');
const DAEMON = path.resolve(arg('--daemon', path.join(ROOT, 'src', 'daemon', 'daemon.js')));
const CYCLES = Number(arg('--cycles', 20));
const LINES = Number(arg('--lines', 6000));
const SNAP = process.argv.includes('--snap');
const EXIT_NOW = process.argv.includes('--exit-now');
const SELF_EXIT = EXIT_NOW || process.argv.includes('--self-exit');
const WARM_WORKER = process.argv.includes('--warm-worker');
const VMDUMP = process.argv.includes('--vmdump'); // карта частной памяти демона в каждой точке (vmdump.ps1)
let vmN = 0;
const TAG = arg('--tag', 'after');
const LIMIT_MB = 30;
const RESULT = path.join(__dirname, `result-${TAG}.txt`);
try { fs.unlinkSync(path.join(__dirname, `mem-${TAG}.jsonl`)); } catch {}
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const GEN = path.join(__dirname, 'gen.js');

const DATAS = path.join(__dirname, 'data');
try { for (const d of fs.readdirSync(DATAS)) { if (!d.startsWith(TAG + '-')) continue; try { fs.rmSync(path.join(DATAS, d), { recursive: true, force: true }); } catch {} } } catch {}
const DATA = path.join(DATAS, TAG + '-' + Date.now().toString(36));
const CTL = path.join(DATA, 'ctl');
fs.mkdirSync(CTL, { recursive: true });
process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t1752-${TAG}`;
process.env.KERMACH_DATA = DATA;
const { connect } = require(path.join(ROOT, 'src', 'daemon', 'client.js'));

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const note = (msg) => { lines.push(`     ${msg}`); console.log(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MB = (b) => (b / 1048576).toFixed(1);

let reqN = 0;
async function ctl(op, tag) {
  const n = ++reqN;
  fs.writeFileSync(path.join(CTL, `req-${n}.json`), JSON.stringify({ op, tag }));
  const res = path.join(CTL, `res-${n}.json`);
  for (let t = 0; t < 600; t++) {
    if (fs.existsSync(res)) { await sleep(50); return JSON.parse(fs.readFileSync(res, 'utf8')); }
    await sleep(100);
  }
  throw new Error(`демон не ответил на ${op}`);
}
const procStat = (pid) => {
  const s = execFileSync('powershell.exe', ['-NoProfile', '-Command', `$p = Get-Process -Id ${pid}; "$($p.PrivateMemorySize64) $($p.Threads.Count) $($p.HandleCount) $($p.WorkingSet64)"`], { encoding: 'utf8', windowsHide: true }).trim().split(' ').map(Number);
  return { priv: s[0], threads: s[1], handles: s[2], ws: s[3] };
};
const priv = (pid) => procStat(pid).priv;

// Частная память — сразу после сборки мусора, до снимка кучи: снимок сам занимает память процесса.
async function measure(pid, label, snap) {
  const r = await ctl('mem');
  const ps = procStat(pid);
  const p = ps.priv;
  if (VMDUMP) execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'vmdump.ps1'), '-ProcId', String(pid), '-Out', path.join(__dirname, `vm-${TAG}-${++vmN}.json`)], { windowsHide: true });
  // Подробно — в mem-<tag>.jsonl: из чего частная память в этой точке (куча V8 целиком, потоки, дескрипторы).
  fs.appendFileSync(path.join(__dirname, `mem-${TAG}.jsonl`), JSON.stringify({ label, ...ps, mem: r.mem, hs: r.hs, spaces: r.spaces }) + '\n');
  const m = { label, priv: p, heap: r.mem.heapUsed, ext: r.mem.external, rss: r.mem.rss, snap: '' };
  if (snap && SNAP) m.snap = (await ctl('snap', label.replace(/[^\wа-яё]+/gi, '-'))).snap;
  note(`${label}: частная ${MB(p)} МБ; куча ${MB(m.heap)} МБ; внешняя ${MB(m.ext)} МБ; rss ${MB(m.rss)} МБ${m.snap ? `; снимок ${path.basename(m.snap)}` : ''}`);
  return m;
}

async function main() {
  const d = spawn(arg('--host', '') === 'node' ? NODE : ELECTRON, [path.join(__dirname, 'heap-daemon.js')], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', KERMACH_IDLE_MS: '600000', T1752_CTL: CTL, T1752_DAEMON: DAEMON, T1752_WARM_WORKER: WARM_WORKER ? '1' : '', NODE_PATH: path.join(ROOT, 'src', 'node_modules') },
    stdio: 'ignore', windowsHide: true,
  });
  let c = null;
  for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'check', name: 't1752' }).catch(() => null); if (!c) await sleep(100); }
  if (!c) throw new Error('демон не отвечает');
  note(`демон ${DAEMON}, pid ${d.pid}, циклов ${CYCLES}, строк ${LINES}, ${SELF_EXIT ? 'программа выходит сама' : 'закрытие командой kill'}${WARM_WORKER ? ', до демона — пустой поток worker_threads' : ''}`);
  const exits = new Set();
  c.on('exit', (m) => exits.add(m.sid));
  await sleep(1000);
  const m0 = await measure(d.pid, 'начало', true);
  let m1 = null;
  let tailOk = 0;
  const t0 = Date.now();
  for (let i = 1; i <= CYCLES; i++) {
    const { session } = await c.request('create', { file: NODE, args: [GEN, String(LINES), ...(EXIT_NOW ? ['--exit-now'] : SELF_EXIT ? ['--exit'] : [])], cwd: __dirname, project: 't1752', cols: 120, rows: 30, meta: { kind: 'claude' } });
    let out = '';
    const att = await c.attach(session.sid, { cols: 120, rows: 30 }, (x) => { out += x; });
    for (let t = 0; t < 300 && !out.includes('ГЕН-ГОТОВО'); t++) await sleep(50);
    if (!out.includes('ГЕН-ГОТОВО')) note(`цикл ${i}: метка конца вывода не дошла за 15 с`);
    // Весь вывод уже в копии экрана демона: read ждёт её записи.
    const txt = SELF_EXIT ? out : (await c.request('read', { sid: session.sid })).text || '';
    if (i === 1) note(`цикл 1: read отдал ${txt.length} знаков, в нём «строка ${LINES}» ${txt.includes(`строка ${LINES}`) ? 'есть' : 'нет'}`);
    if (!SELF_EXIT) await c.request('kill', { sid: session.sid });
    for (let t = 0; t < 200 && !exits.has(session.sid); t++) await sleep(50);
    if (!exits.has(session.sid)) note(`цикл ${i}: exit не пришёл за 10 с`);
    // Хвост вывода: к exit окно получило всё, вместе с последней строкой и меткой (releasePty в onExit не должен его обрезать).
    if (SELF_EXIT) { await sleep(200); if (out.includes(`строка ${LINES}`) && out.includes('ГЕН-ГОТОВО')) tailOk++; else note(`цикл ${i}: хвост вывода не дошёл (${out.length} знаков)`); }
    // Слушатель вывода у клиента пробы — снять, как окно при закрытии вкладки (иначе MaxListenersExceededWarning в самой пробе).
    att.detach();
    // Прогрев: первый терминал грузит conpty.dll и код потока вывода, кучи процесса вырастают до рабочего размера. Замер — когда его поток уже погашен (dispose ждёт 1 с).
    if (i === 1) { await sleep(2500); m1 = await measure(d.pid, 'прогрев (после 1-го цикла и 2,5 с)'); }
  }
  note(`циклы: ${((Date.now() - t0) / 1000).toFixed(0)} с`);
  await sleep(2000);
  const mN = await measure(d.pid, `после ${CYCLES} циклов`);
  await sleep(10000);
  const mP = await measure(d.pid, 'после паузы 10 с', true);
  const list = (await c.request('list')).sessions.length;
  ok(list === 0, `терминалов в list после циклов: ${list}`);
  ok(exits.size === CYCLES, `событий exit: ${exits.size} из ${CYCLES}`);
  if (SELF_EXIT) ok(tailOk === CYCLES, `весь вывод до «строка ${LINES}» и метки дошёл до окна: ${tailOk} из ${CYCLES} циклов`);
  const warm = (mP.priv - m1.priv) / 1048576;
  const per = warm / Math.max(1, CYCLES - 1);
  const cold = (mP.priv - m0.priv) / 1048576;
  const sign = (x) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}`;
  note(`сразу после циклов: ${sign((mN.priv - m0.priv) / 1048576)} МБ к началу, ${sign((mN.priv - m1.priv) / 1048576)} МБ к прогреву; куча ${sign((mN.heap - m0.heap) / 1048576)} МБ, внешняя ${sign((mN.ext - m0.ext) / 1048576)} МБ`);
  note(`первый терминал (прогрев − начало): ${sign((m1.priv - m0.priv) / 1048576)} МБ`);
  ok(warm <= LIMIT_MB, `после ${CYCLES} циклов, сборки мусора и паузы частная память не больше +${LIMIT_MB} МБ к прогреву (${sign(warm)} МБ)`);
  // Справочно, не в ИТОГ: частная память между прогонами плавает на ±20 МБ (распределитель отдаёт страницы не сразу), на 10 циклах это ±2 МБ «на цикл».
  // Утечку ловят порог +30 МБ к прогреву (до правки было +26 МБ на цикл) и счёт объектов в снимке кучи.
  note(`рост на цикл (к прогреву, после паузы): ${per.toFixed(2)} МБ; до правки было около 26 МБ`);
  lines.push(`карта: после паузы ${sign(cold)} МБ к холодному началу (порог карты +${LIMIT_MB} МБ) — ${cold <= LIMIT_MB ? 'выполнено' : 'не выполнено'}`);
  if (mP.snap) {
    const st = execFileSync(process.execPath, ['--max-old-space-size=2048', path.join(__dirname, 'heap-stat.js'), mP.snap, 'Session'], { encoding: 'utf8' });
    fs.writeFileSync(path.join(__dirname, `heap-${TAG}.txt`), st);
    const n = (k) => Number((st.match(new RegExp(`^  ${k}: (\\d+)`, 'm')) || [])[1]);
    note(`снимок после паузы: Session ${n('Session')}, WindowsPtyAgent ${n('WindowsPtyAgent')}, ConoutConnection ${n('ConoutConnection')}, Worker ${n('Worker')} (разбор heap-${TAG}.txt)`);
    ok(n('Session') === 0 && n('WindowsPtyAgent') === 0 && n('ConoutConnection') === 0, 'в куче после паузы нет Session, WindowsPtyAgent и ConoutConnection закрытых терминалов');
  }
  await c.request('shutdown').catch(() => {});
  for (let t = 0; t < 100 && d.exitCode === null; t++) await sleep(100);
  if (d.exitCode === null) { try { execFileSync('taskkill', ['/T', '/F', '/PID', String(d.pid)]); } catch {} note('демон не вышел сам — погашен деревом'); }
  const log = (() => { try { return fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8'); } catch { return ''; } })();
  const errs = log.split(/\r?\n/).filter((l) => /ошибка|Error|упал|не записан/i.test(l));
  ok(errs.length === 0, `ошибок в daemon.log нет${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
}

main().catch((e) => { bad++; lines.push(`НЕТ  проба упала: ${e && e.stack || e}`); }).finally(() => {
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `Проба t1752 (${TAG}), ${new Date().toISOString()}\n${lines.join('\n')}\n`);
  console.log(lines.slice(-1)[0]);
  process.exit(0);
});
