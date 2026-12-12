// t909: only in the daemon process - delay the readiness of the node-pty 1.2 output stream by T909_DELAY_MS.
// In the beta, connect (the birth of the root) runs from onReady, so the root is born that much later than pty.spawn - as under heavy load.
// How to attach: NODE_OPTIONS=--require <this file>. The terminal's children (node tree.js) get it too - their argv has no daemon.js.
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
