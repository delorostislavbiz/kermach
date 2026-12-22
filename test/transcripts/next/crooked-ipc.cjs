// The twin of sessions/crooked-ipc.cjs on both new pages (docs/renderer-design.md §7.3): the same crooked calls through
// the bridge and as raw IPC, so that main's answers and refusals are compared for the pages of 05. The session calls the
// bridge itself and clicks nothing on the two pages: it waits for `#close`, which both new pages keep. So no step has a
// `run` of its own.
'use strict';
const session = require('../sessions/crooked-ipc.cjs');

module.exports = {
  ...session,
  pages: 'projects:next,project:next',
};
