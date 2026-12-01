// Обёртка демона для t1752: тот же src\daemon\daemon.js (или T1752_DAEMON), плюс управление через файлы в T1752_CTL:
// req-<n>.json { op: 'mem' | 'snap' } → сборка мусора (3 раза) и res-<n>.json { mem, snap? }. Только для пробы.
const fs = require('fs');
const path = require('path');
const v8 = require('v8');
const vm = require('vm');
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const CTL = process.env.T1752_CTL;
const busy = new Set();
setInterval(() => {
  let names = [];
  try { names = fs.readdirSync(CTL).filter((n) => /^req-\d+\.json$/.test(n)); } catch { return; }
  for (const n of names) {
    if (busy.has(n)) continue;
    busy.add(n);
    let req = {};
    try { req = JSON.parse(fs.readFileSync(path.join(CTL, n), 'utf8')); } catch {}
    const id = n.match(/\d+/)[0];
    const done = () => {
      for (let i = 0; i < 3; i++) gc();
      // hs и spaces — для разбора, из чего частная память (t1752, круг 2): сколько V8 держит за кучей и сколько malloc внутри V8.
      const res = { mem: process.memoryUsage(), hs: v8.getHeapStatistics(), spaces: v8.getHeapSpaceStatistics().map((s) => [s.space_name, s.space_size, s.space_used_size, s.physical_space_size]), at: Date.now() };
      if (req.op === 'snap') res.snap = v8.writeHeapSnapshot(path.join(CTL, `heap-${req.tag || id}.heapsnapshot`));
      fs.writeFileSync(path.join(CTL, `res-${id}.json`), JSON.stringify(res));
      try { fs.unlinkSync(path.join(CTL, n)); } catch {}
      busy.delete(n);
    };
    // Пауза, чтобы отложенные обратные вызовы (запись экрана, dispose) успели пройти.
    setTimeout(done, 300);
  }
}, 100);
// T1752_WARM_WORKER=1: до демона запустить и погасить пустой поток (worker_threads) — сколько частной памяти стоит первый поток сам по себе.
if (process.env.T1752_WARM_WORKER === '1') {
  const { Worker } = require('worker_threads');
  const w = new Worker('setTimeout(() => {}, 200)', { eval: true });
  w.on('exit', () => {});
}
require(process.env.T1752_DAEMON || path.join(__dirname, '..', '..', 'src', 'daemon', 'daemon.js'));
