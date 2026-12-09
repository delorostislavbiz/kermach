// Daemon on Effect (plan 7, plan 03 S3) — entry point, bundled to dist/daemon-next.cjs.
// What stays here and nowhere else: the log before anything else (the `упал: …` line, t1456), loading the native
// modules after the log, the handler of unhandled errors, the real services (`DaemonLive`) and leaving the process.
// The daemon itself is the program of Daemon.ts.
// The first import, before daemon/protocol.js is loaded: the channel of the command line and «упал» when the channel
// cannot be told (D-012).
import './infra/channel-first.ts';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { Cause, Effect, Exit, Layer, Scheduler } from 'effect';
import protocol from '../protocol.js';
import platform from '../platform.js';
import ownRoot from '../own-root.js';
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
// Обёртки строки состояния Claude и хука Codex — отдельные файлы: их запускают Claude и Codex командой node <файл>.
// Лежат в папке daemon рядом с папкой сборки (dist/daemon-next.cjs → daemon/); у прежнего демона — его же папка.
const SCRIPTS = path.resolve(path.dirname(process.argv[1] || ''), '..', 'daemon');

const log: LogFn = openLog(LOG_FILE);
const tree = liveProcessTree(log);

// Необработанная ошибка (t1456) — в журнал: stderr демона никто не читает. Строку «упал: …» окно показывает человеку.
function startFail(err: unknown): never {
  const e = err as { stack?: string; message?: string } | undefined;
  log(`необработанная ошибка: ${(e && e.stack) || err}`);
  log(`упал: ${String((e && e.message) || err).split('\n')[0]}`);
  process.exit(1);
}
process.on('uncaughtException', startFail);

// Модули с собственным кодом — после журнала (t1456): установщики 1.0.0 и 1.0.1 вышли без node_modules,
// и require('node-pty') ронял демона раньше первой строки журнала. Поэтому не import, а require после openLog.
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
  // Настройки из окружения — infra/Config.ts.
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
      // Авария в одной команде не должна закрыть все терминалы с агентами. Обработчик запуска (startFail) больше не нужен.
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
        // The error itself, as legacy gives it to `startFail`: «упал: <its message>» is what the window shows.
        startFail(Cause.squash(exit.cause));
      }),
    ),
  ),
);
