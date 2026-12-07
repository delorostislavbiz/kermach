// D-012, the working-tree rule (docs/answers-03-r30-2.md §2): daemon/protocol.js refuses in a process of a working
// tree that names neither its channel nor both a pipe and a data folder. A unit file that loads protocol.js through
// a static import — imports run before the body of the file — imports this module first. The file connects to
// nothing and writes nothing there: the names only keep protocol.js from working out the stable ones.
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const guard = createRequire(import.meta.url)('../guard.cjs');
process.env.KERMACH_PIPE ||= guard.mintPipe('test');
process.env.KERMACH_DATA ||= path.join(os.tmpdir(), `kermach-test-unit-${process.pid}`);
