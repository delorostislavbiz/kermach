// t1013: только в процессе демона. Задержка корня — spikes\t909-daemon\delay-hook.js (T909_DELAY_MS).
// T1013_NOFAIL=1 — таймаут подключения node-pty ничего не делает (_failPtyConnection пустой): терминал без номера не выходит,
// onExit не приходит. Так ведёт себя node-pty, который «не дал onExit» при отказе (пункт 3 Codex). В бете 1.2.0-beta.15 его даёт onError.
require('../t909-daemon/delay-hook.js');
if (process.env.T1013_NOFAIL && process.argv.some((a) => /daemon(-next)?\.c?js$/.test(a))) {
  const Module = require('module');
  const load = Module._load;
  Module._load = function (req) {
    const m = load.apply(this, arguments);
    if (/windowsPtyAgent$/.test(req) && m && m.WindowsPtyAgent && !m.WindowsPtyAgent.t1013) {
      m.WindowsPtyAgent.t1013 = true;
      m.WindowsPtyAgent.prototype._failPtyConnection = function () {};
    }
    return m;
  };
}
// T1013_REJECT=1 — whenPid отказывает сразу (t1027): так проверяется catch у pidReady в create и в shutdown.
if (process.env.T1013_REJECT && process.argv.some((a) => /daemon(-next)?\.c?js$/.test(a))) {
  const Module = require('module');
  const load = Module._load;
  Module._load = function (req) {
    const m = load.apply(this, arguments);
    if (/own-root$/.test(req) && m && m.whenPid && !m.t1013) {
      m.t1013 = true;
      m.whenPid = () => Promise.reject(new Error('t1013: отказ whenPid по пробе'));
    }
    // Сборка daemon-next.cjs держит own-root внутри файла — модуль не подменить. Тот же отказ даёт терминал node-pty:
    // whenPid первым делом подписывается на выход (p.onExit) внутри своего Promise; первое обращение к onExit бросает —
    // whenPid отказывает. Следующие обращения (подписка самого демона) работают как обычно.
    if (/node-pty$/.test(req) && m && typeof m.spawn === 'function' && !m.t1013 && process.argv.some((a) => /daemon-next\.cjs$/.test(a))) {
      m.t1013 = true;
      const spawn = m.spawn;
      m.spawn = function () {
        const p = spawn.apply(this, arguments);
        Object.defineProperty(p, 'onExit', {
          configurable: true,
          get() {
            delete p.onExit;
            throw new Error('t1013: отказ whenPid по пробе');
          },
        });
        return p;
      };
    }
    return m;
  };
}
// t1028: медленная машина. T1028_PS_MS — PowerShell (сверка номера own-root.js) стартует на столько позже,
// T1028_KILL_MS — taskkill дерева стартует на столько позже. T1028_TRACE — файл, куда пишется начало и конец каждого вызова.
if ((process.env.T1028_PS_MS || process.env.T1028_KILL_MS) && process.argv.some((a) => /daemon(-next)?\.c?js$/.test(a))) {
  const cp = require('child_process');
  const fs = require('fs');
  const real = cp.execFile;
  const t0 = Date.now();
  const trace = (m) => { if (process.env.T1028_TRACE) try { fs.appendFileSync(process.env.T1028_TRACE, `${Date.now() - t0} ${m}\n`); } catch {} };
  cp.execFile = function (file, args, opts, cb) {
    const name = /taskkill/i.test(file) ? 'taskkill' : /powershell/i.test(file) ? 'powershell' : '';
    const wait = name === 'taskkill' ? Number(process.env.T1028_KILL_MS || 0) : name === 'powershell' ? Number(process.env.T1028_PS_MS || 0) : 0;
    if (!name || !wait) return real.apply(this, arguments);
    const done = typeof cb === 'function' ? cb : typeof opts === 'function' ? opts : null;
    const o = typeof opts === 'object' && opts ? opts : {};
    trace(`${name} позван ${Array.isArray(args) && name === 'taskkill' ? args.join(' ') : ''}`);
    setTimeout(() => {
      trace(`${name} старт`);
      real.call(cp, file, args, o, (...r) => { trace(`${name} конец`); if (done) done(...r); });
    }, wait);
    return { on() {}, kill() {}, pid: 0 };
  };
}
