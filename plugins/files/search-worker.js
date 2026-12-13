// @ts-check
// The "Files" plugin (t327, t341): the work runs in a separate thread (worker_threads) so the main process does not freeze.
// list is the file list (tree.entriesOf): launching git ls-files is a synchronous CreateProcess, which on this machine holds the thread for 0.4-1.5 s
// (measured in spikes\t341-freeze\spawn-electron-runs.txt); in the main process all windows froze for that time.
// text is the text search: reading thousands of files creates hundreds of megabytes of temporary strings, and garbage collection in the main process
// stopped it for 0.2-0.6 s (spikes\t327-files\result-passlag*.txt). The thread has its own heap and its own garbage collection.
// A search is canceled by worker.terminate() from main.js. A plugin stop is the stop message: the thread kills the running git as a tree (killKids)
// and answers stopped, then main.js finishes it; terminate alone would leave a hung git alive (Codex review, t449).
const { parentPort, workerData } = require('worker_threads');
const tree = require('./tree');
const { killKids } = require('../../dist/main/exec-worker');

// The folder walk (tree.walk) also reads the stop flag: before t454 it was not canceled, because cancelled in the thread was always false.
let stop = false;
if (parentPort) parentPort.on('message', (m) => { if (m && m.stop) { stop = true; killKids(); if (parentPort) parentPort.postMessage({ stopped: true }); } });

// Text search progress is reported at most once per PROGRESS_MS: main.js counts its own deadline from the last one (review 1011d: a deadline for no progress).
// The clock is performance.now (t492): with Date.now, setting the clock back would stay silent until it returned, and the search would answer with a false "no progress" error.
const PROGRESS_MS = 500;
let told = -Infinity;
const progress = () => { const t = performance.now(); if (t - told < PROGRESS_MS || !parentPort) return; told = t; parentPort.postMessage({ progress: true }); };
const job = workerData.mode === 'list' ? tree.entriesOf(workerData.root, () => stop)
  : tree.search(workerData.root, workerData.entries, workerData.query, { text: true, progress });
job.then((r) => { if (parentPort) parentPort.postMessage(r); });
