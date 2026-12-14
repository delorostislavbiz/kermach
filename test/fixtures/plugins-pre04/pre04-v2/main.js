// The main part of the apiVersion 2 plugin: it must never be loaded.
'use strict';
module.exports = (ctx) => {
  ctx.log('pre04-v2 main: made');
  return { handle: () => ({ ran: true }) };
};
