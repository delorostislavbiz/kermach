// t909: только в процессе демона — отложить готовность потока вывода node-pty 1.2 на T909_DELAY_MS.
// В бете connect (рождение корня) идёт из onReady, поэтому корень родится на столько позже pty.spawn — как под тяжёлой нагрузкой.
// Подключение: NODE_OPTIONS=--require <этот файл>. Дети терминала (node tree.js) тоже его получают — у них argv без daemon.js.
if (process.env.T909_DELAY_MS && process.argv.some((a) => /daemon(-next)?\.c?js$/.test(a))) {
  const Module = require('module');
  const load = Module._load;
  Module._load = function (req) {
    const m = load.apply(this, arguments);
    if (/windowsConoutConnection$/.test(req) && m && m.ConoutConnection && !m.ConoutConnection.t909) {
      const C = m.ConoutConnection;
      C.t909 = true;
      const d = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(C.prototype, 'onReady'));
      const ms = Number(process.env.T909_DELAY_MS);
      Object.defineProperty(C.prototype, 'onReady', {
        get() { const ev = d.get.call(this); return (/** @type {Function} */ l) => ev(() => setTimeout(l, ms)); },
      });
    }
    return m;
  };
}
