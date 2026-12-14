// The first import of the entry (docs/main-design.md §3.5): ES module imports are evaluated in order, so whatever main.ts
// imports or requires later finds fs and child_process already wrapped (t1993), and a module that took an fs or
// child_process function at load time holds the wrapper and not the original.
// The source maps (§3.7): 1.1.1 had none. The production build (`vp pack`, what CI tests and the installer ships) writes
// no maps and does not turn them on: on Node they cost every file of the start a scan of its lines (~5 ms before the
// first window). The development build (`pnpm run build:dev`) writes a map beside each built file of main; then they
// are on, and the stacks main writes to main.log name the lines of main/. The release keeps its maps beside it.
if ((require('fs') as typeof import('fs')).existsSync(`${__filename}.map`)) process.setSourceMapsEnabled(true);
// The wrappers get the journal in hang-watch.start; lines before that wait in a queue.
(require('./hang-watch') as typeof import('./hang-watch.ts')).wrapSync();
