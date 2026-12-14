// The main part of the pre-04 user plugin: the v1 interface (ctx) => ({ handle, stop }) as Kermach 1.1.1 loads it.
// handle('ping', n) answers { n: n + 1 } and, a moment later, sends the event 'pong' { n: n + 2 } to the project
// window: the event goes after the answer, not in the same tick. Frozen by sha256.
'use strict';
module.exports = (ctx) => {
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  return {
    handle(cmd, n) {
      if (cmd !== 'ping') throw new Error(`no command ${cmd}`);
      ctx.log(`pre04 main: ping ${n}`);
      timer = setTimeout(() => ctx.send('pong', { n: n + 2 }), 200);
      return { n: n + 1 };
    },
    stop() {
      if (timer) clearTimeout(timer);
    },
  };
};
