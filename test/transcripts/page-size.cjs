// kermach-transcript: the size of a terminal is the layout's. Both sides of a session, for now with their sizes.
'use strict';

/** @param {string} _session @param {any[]} base @param {any[]} now @param {any[]} _all */
const withoutSizes = (_session, base, now, _all) => ({ base, now });

module.exports = { withoutSizes };
