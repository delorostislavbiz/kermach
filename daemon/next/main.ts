// Daemon on Effect (plan 7, plan 03 S3) — entry point, bundled to dist/daemon-next.cjs.
// What stays here and nowhere else: the log before anything else (the journal line that the daemon crashed, t1456), loading the native
// modules after the log, the handler of unhandled errors, the real services (`DaemonLive`) and leaving the process.
// The daemon itself is the program of Daemon.ts.
// The first import, before daemon/protocol.js is loaded: the channel of the command line and the line that the daemon crashed, when the channel
// cannot be told (D-012).
import './infra/channel-first.ts';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { Cause, Effect, Exit, Layer, Scheduler } from 'effect';
import protocol from '../protocol.js';
import * as platform from '../src/platform.ts';
import * as ownRoot from '../src/own-root.ts';
import { daemon } from './Daemon.ts';
import { DaemonConfig, readConfig } from './infra/Config.ts';
import { HookFilesService, makeHookFiles } from './infra/HookFiles.ts';
import { HookServer, liveHookServer } from './infra/HookServer.ts';
import { Host, liveHost } from './infra/Host.ts';
import { Log, openLog, type LogFn } from './infra/Log.ts';
import { PipeServer, livePipeServer } from './infra/PipeServer.ts';
import { ProcessTree, liveProcessTree } from './infra/ProcessTree.ts';
import { daemonScheduler } from './infra/Scheduler.ts';
import { DaemonProbe, inboxPeakProbe, noProbe } from './infra/Probe.ts';
import { Pty, livePty } from './infra/Pty.ts';
import { Screens, liveScreens } from './infra/Screen.ts';
import { TabFiles, liveTabFiles } from './infra/TabFiles.ts';
import { SessionStores, liveSessionStore } from './infra/SessionStore.ts';
import { TabRuntimes, makeTabRuntime } from './domain/TabRuntime.ts';

const { PROTOCOL_VERSION, PIPE, LEGACY_PIPE, DATA_DIR, KEY_FILE, lineReader, frame } = protocol;
const LOG_FILE = path.join(DATA_DIR, 'logs', 'daemon.log');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
// The wrappers of the Claude status line and of the Codex hook are separate files: Claude and Codex start them with the command node <file>.
// They lie in the daemon folder next to the build folder (dist/daemon-next.cjs → daemon/); for the previous daemon it is its own folder.
const SCRIPTS = path.resolve(path.dirname(process.argv[1] || ''), '..', 'daemon');

const log: LogFn = openLog(LOG_FILE);
const tree = liveProcessTree(log);

// An unhandled error (t1456) goes to the journal: nobody reads the stderr of the daemon. The window shows the "crashed" line to the person.
function startFail(err: unknown): never {
  const e = err as { stack?: string; message?: string } | undefined;
  log(`необработанная ошибка: ${(e && e.stack) || err}`);
  log(`упал: ${String((e && e.message) || err).split('\n')[0]}`);
  process.exit(1);
}
process.on('uncaughtException', startFail);

// The modules with native code load after the journal (t1456): the installers 1.0.0 and 1.0.1 shipped without node_modules,
// and require('node-pty') dropped the daemon before the first journal line. So it is a require after openLog, not an import.
const load = createRequire(process.argv[1] || path.join(process.cwd(), 'daemon-next.cjs'));
function need<T>(name: string, get: () => T): T {
  try {
    return get();
  } catch (e) {
    log(`упал: модуль ${name} не загрузился — ${String((e as Error)?.message || e).split('\n')[0]}`);
    process.exit(1);
  }
}
const pty = livePty({ mod: need('node-pty', () => load('node-pty')), log, whenPid: ownRoot.whenPid });
const screens = liveScreens({
  Terminal: need('@xterm/headless', () => load('@xterm/headless')).Terminal,
  Unicode11Addon: need('@xterm/addon-unicode11', () => load('@xterm/addon-unicode11')).Unicode11Addon,
  SerializeAddon: need('@xterm/addon-serialize', () => load('@xterm/addon-serialize')).SerializeAddon,
});

// The real services (plan 03 S3). Building them writes nothing to disk and takes no pipe: the program does both, in
// its own order (Daemon.ts). The two secrets of this run are made here and never logged.
const hookToken = crypto.randomBytes(32).toString('hex');
const DaemonLive = Layer.mergeAll(
  Layer.succeed(Log, { log }),
  // The settings from the environment — infra/Config.ts.
  Layer.succeed(
    DaemonConfig,
    readConfig((k) => platform.envOf(process.env, k)),
  ),
  Layer.succeed(
    Host,
    liveHost({
      protocolVersion: PROTOCOL_VERSION,
      pipeName: PIPE,
      keyFile: KEY_FILE,
      scripts: SCRIPTS,
      key: crypto.randomBytes(32).toString('hex'),
      hookToken,
      // A failure in one command must not close all the terminals with agents. The start handler (startFail) is not needed any more.
      serving: () => {
        process.removeListener('uncaughtException', startFail);
        process.on('uncaughtException', (e) => log(`необработанная ошибка: ${e.stack || e}`));
      },
    }),
  ),
  Layer.succeed(PipeServer, livePipeServer({ pipe: PIPE, legacyPipe: LEGACY_PIPE, log, lineReader, frame })),
  Layer.succeed(HookServer, liveHookServer({ log, token: hookToken })),
  // The golden scenarios read the largest length of the inbox from a file; a daemon of a user has no such variable.
  Layer.succeed(
    DaemonProbe,
    process.env.KERMACH_INBOX_PEAK_FILE ? inboxPeakProbe(process.env.KERMACH_INBOX_PEAK_FILE) : noProbe,
  ),
  Layer.succeed(Pty, pty),
  Layer.succeed(Screens, screens),
  Layer.succeed(TabFiles, liveTabFiles()),
  Layer.succeed(ProcessTree, tree),
  // sessions.json — infra/SessionStore.ts.
  Layer.succeed(SessionStores, { make: (w) => liveSessionStore({ file: SESSIONS_FILE, log, ...w }) }),
  Layer.succeed(TabRuntimes, { make: makeTabRuntime }),
  Layer.succeed(HookFilesService, makeHookFiles({ log, dataDir: DATA_DIR, scripts: SCRIPTS })),
);

// One runtime at the entry point (plan 7.4), and one scheduler for every fiber of it (infra/Scheduler.ts): the
// fibers the program forks take it from the context of the program.
Effect.runFork(
  Effect.exit(daemon.pipe(Effect.provide(DaemonLive))).pipe(
    Effect.provideService(Scheduler.Scheduler, daemonScheduler),
    Effect.flatMap((exit) =>
      Effect.sync(() => {
        // 1 — the key of the channel could not be written (D-013): the line is in the log, the pipe is freed.
        if (Exit.isSuccess(exit)) process.exit(exit.value);
        // The error itself, as legacy gives it to `startFail`: the crashed line with its message is what the window shows.
        startFail(Cause.squash(exit.cause));
      }),
    ),
  ),
);
