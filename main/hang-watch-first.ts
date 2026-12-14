// The first import of the entry (docs/main-design.md §3.5): ES module imports are evaluated in order, so whatever main.ts
// imports or requires later finds fs and child_process already wrapped (t1993), and a module that took an fs or
// child_process function at load time holds the wrapper and not the original. The source maps come first, as in 1.1.1:
// the stacks main writes to main.log name the lines of main/ through the maps beside the built files (§3.7).
process.setSourceMapsEnabled(true);
// The wrappers get the journal in hang-watch.start; lines before that wait in a queue.
(require('./hang-watch') as typeof import('./hang-watch.ts')).wrapSync();
