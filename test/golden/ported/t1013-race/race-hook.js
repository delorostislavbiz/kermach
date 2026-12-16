// t1013: only in the daemon process. The root delay is spikes\t909-daemon\delay-hook.js (T909_DELAY_MS).
// T1013_NOFAIL=1 - the node-pty connection timeout does nothing (_failPtyConnection is empty): a terminal without a pid does not exit,
// onExit never comes. This is how node-pty behaves when it "did not give onExit" on failure (point 3 from Codex). In beta 1.2.0-beta.15 onError gives it.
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
// T1013_REJECT=1 - whenPid rejects at once (t1027): this tests the catch on pidReady in create and in shutdown.
if (process.env.T1013_REJECT && process.argv.some((a) => /daemon(-next)?\.c?js$/.test(a))) {
  const Module = require('module');
  const load = Module._load;
  Module._load = function (req) {
    const m = load.apply(this, arguments);
    if (/own-root$/.test(req) && m && m.whenPid && !m.t1013) {
      m.t1013 = true;
      m.whenPid = () => Promise.reject(new Error('t1013: отказ whenPid по пробе'));
    }
    // The daemon-next.cjs bundle keeps own-root inside the file, so the module cannot be replaced. The node-pty terminal gives the same rejection:
    // whenPid first subscribes to exit (p.onExit) inside its own Promise; the first call to onExit throws,
    // so whenPid rejects. Later calls (the daemon's own subscription) work as usual.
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
// t1028: a slow machine. T1028_PS_MS - PowerShell (the pid check of own-root.js) starts that much later,
// T1028_KILL_MS - the tree taskkill starts that much later. T1028_TRACE - the file where the start and end of every call are written.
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
// T1013_PLANT=1 - the daemon starts a child of its own that outlives it (planted.js): the final sweep of race.js must find it (issue #157).
if (process.env.T1013_PLANT && process.argv.some((a) => /daemon(-next)?\.c?js$/.test(a))) {
  require('child_process').spawn(process.execPath, [require('path').join(__dirname, 'planted.js')], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
