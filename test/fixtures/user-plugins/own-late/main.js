// The main part of own-late: the second checkbox of the settings is not set for it, so it must never run.
'use strict';
module.exports = (ctx) => {
  ctx.log('own-late: main part ran');
  return { handle: () => 'reached', stop() {} };
};
