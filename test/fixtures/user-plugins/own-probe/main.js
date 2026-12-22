// The main part of own-probe: answers `ping` and sends an event after the answer.
'use strict';
module.exports = (ctx) => {
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  return {
    handle(cmd, n) {
      if (cmd !== 'ping') throw new Error(`no command ${cmd}`);
      timer = setTimeout(() => ctx.send('pong', { n: n + 2 }), 100);
      return { n: n + 1 };
    },
    stop() {
      if (timer) clearTimeout(timer);
    },
  };
};
