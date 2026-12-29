// The domain test harness (plan 03 S3, §4 "Domain"): the daemon program of daemon/next/Daemon.ts on test services —
// an in-memory pipe, a fake terminal process, the real headless screen, an in-memory session store, fake hook files
// and process tree, and the TestClock of Effect. No pipe, no process, no file is touched.
//
// What the TestClock moves in S3: only what already sleeps on the Effect clock (the idle exit, the 0.5 s before the
// daemon ends). The timers of a tab, the save window, the sleep and warm looks and `Date.now()` are still real until
// S4–S5, so a test here either waits for nothing or moves the Effect clock; it never uses the fake timers of vitest.
//
// The first import: infra/HookFiles.ts loads daemon/protocol.js, which refuses in a working tree that names neither
// its channel nor a pipe and a data folder (D-012). A test file that imports a module of daemon/next before this
// harness imports test-names.ts itself, first.
import '../unit/test-names.ts';
import { createRequire } from 'node:module';
import os from 'node:os';
import { Effect, Exit, Layer, ManagedRuntime, Scheduler } from 'effect';
import { daemonScheduler } from '../../daemon/next/infra/Scheduler.ts';
import { TestClock } from 'effect/testing';
import { daemon } from '../../daemon/next/Daemon.ts';
import { DaemonConfig, type DaemonConfigData } from '../../daemon/next/infra/Config.ts';
import { HookFilesService } from '../../daemon/next/infra/HookFiles.ts';
import { HookServer } from '../../daemon/next/infra/HookServer.ts';
import { Host } from '../../daemon/next/infra/Host.ts';
import { Log } from '../../daemon/next/infra/Log.ts';
import { PipeServer, type ClientHandlers, type ClientPort } from '../../daemon/next/infra/PipeServer.ts';
import { ProcessTree, type TreeTarget } from '../../daemon/next/infra/ProcessTree.ts';
import { DaemonProbe, type DaemonProbeApi } from '../../daemon/next/infra/Probe.ts';
import { Pty } from '../../daemon/next/infra/Pty.ts';
import { Screens, liveScreens } from '../../daemon/next/infra/Screen.ts';
import { SessionStores, makeSessionStore } from '../../daemon/next/infra/SessionStore.ts';
import { TabFiles } from '../../daemon/next/infra/TabFiles.ts';
import { fakeTabFiles, type FakeTabFiles } from '../fake-tab-files.ts';
import { TabRuntimes, makeTabRuntime } from '../../daemon/next/domain/TabRuntime.ts';
import { fakePtys, type FakePty } from '../unit/domain/fake-pty.ts';

const load = createRequire(import.meta.url);
const screens = liveScreens({
  Terminal: load('@xterm/headless').Terminal,
  Unicode11Addon: load('@xterm/addon-unicode11').Unicode11Addon,
  SerializeAddon: load('@xterm/addon-serialize').SerializeAddon,
});

export const KEY = 'k'.repeat(64);
export const HOOK_TOKEN = 't'.repeat(64);
export const PROTOCOL = 1;
export const SESSIONS_FILE = 'mem:/sessions.json';

/** One client of the in-memory pipe. */
export interface TestClient {
  /** Every frame the daemon sent to this client, in order. */
  readonly frames: any[];
  /** The daemon closed the connection. */
  ended: boolean;
  /** A line from the client, as the pipe would deliver it. */
  readonly send: (msg: unknown) => void;
  /** A request: the answer is the frame with the same id. */
  readonly ask: (msg: Record<string, unknown>) => Promise<any>;
  /** `hello` with the right version and key. */
  readonly hello: (role?: string) => Promise<any>;
  /** The client goes away. */
  readonly close: () => void;
  /** From now on a write of the daemon to this client throws this message; null — writes work again. */
  readonly breakWrites: (message: string | null) => void;
}

export interface World {
  readonly connect: () => TestClient;
  readonly ptys: FakePty[];
  /** The next spawn throws this message. */
  readonly failNextSpawn: (message: string) => void;
  /** The number of the next process becomes known only when the returned function is called. */
  readonly holdNextPid: () => () => void;
  /** The wait for the number of the next process fails when the returned function is called. */
  readonly breakNextPid: () => (message: string) => void;
  /** The next write of the record of this tab throws this message, once: an injected bug in the step of a tab. */
  readonly breakTabRecord: (sid: string, message: string) => void;
  readonly logs: string[];
  /** What the daemon did to the "disk". */
  readonly disk: {
    /** Channel keys written. */
    readonly keys: string[];
    /** Files of the session store: name → text. */
    readonly files: Map<string, string>;
    /** Ports the hook settings were written for. */
    readonly hookSettings: number[];
  };
  /** Process trees the daemon asked to kill. */
  readonly kills: TreeTarget[];
  /** The files of the tabs: what a tab finds (transcripts, Codex journals) and what it wrote (the log of a tab). */
  readonly tabFiles: FakeTabFiles;
  /** Lifetimes of tabs (TabRuntime) the daemon opened and closed. */
  readonly lifetimes: { open: number; closed: number };
  /** The sizes of the collections the daemon told its probe about (infra/Probe.ts), by name. */
  readonly sizes: () => Record<string, number>;
  /** The largest number of signals that waited in the inbox when the dispatcher took one. */
  readonly inboxPeak: () => number;
  /** Everything the daemon did that the outside can see, in order (frames, pty, kills, log, disk), with run-specific values named. */
  readonly trace: () => string[];
  /**
   * The trace, and after it the text on the screen of every tab (the copy of the screen the daemon keeps): what a tab
   * writes into its own screen — the line of an asleep tab, the message of a failed wake-up — reaches a window only
   * through a subscription, and most tests have none.
   */
  readonly traced: () => Promise<string[]>;
  /** How many times the daemon took the role of the serving one (Host.serving). */
  serving: number;
  /** A hook event, as the receiver would hand it over. */
  readonly hook: (source: string, e: unknown, tabKey: string) => void;
  /** Move the Effect clock, sleeper by sleeper: whatever woke runs before the clock moves on. */
  readonly tick: (ms: number) => Promise<void>;
  /** Let the dispatcher and promises run on the real event loop. */
  readonly settle: (turns?: number) => Promise<void>;
  /**
   * Design note [E]: xterm parses what was written on its own scheduling, which the TestClock does not move. Resolves
   * when every screen has parsed everything written so far; call it after feeding output.
   */
  readonly screensSettled: () => Promise<void>;
  /** The next log line that starts with this text throws instead of being written: an injected bug. */
  readonly throwOnLog: (start: string) => void;
  /** The screens of the tabs opened so far cannot be read any more: reading their buffer throws this. */
  readonly breakScreens: (message: string) => void;
  /** Wait until `ok()` is true; fails with `what` after 400 turns and two seconds. */
  readonly until: (what: string, ok: () => boolean) => Promise<void>;
  /** The daemon program has ended: its exit. `null` while it runs. */
  readonly ended: () => Exit.Exit<number, unknown> | null;
  /** Stop the world (ends the fibers of the daemon). */
  readonly dispose: () => Promise<void>;
}

export interface WorldOptions {
  /** What the pipe answers when the daemon tries to take it. */
  readonly pipe?: 'listening' | 'busy';
  /** A daemon from before t1307 answers on the legacy pipe. */
  readonly legacyAlive?: boolean;
  /** 0 — the hook receiver got no port. */
  readonly hookPort?: number;
  readonly config?: Partial<DaemonConfigData>;
  /** Wrapper scripts that are "not on disk". */
  readonly missingScripts?: readonly string[];
  /** The kill of a process tree never returns and the process does not exit (a hung taskkill). */
  readonly treeHangs?: boolean;
  /** The kill of a process tree fails with this. */
  readonly treeFails?: string;
  /** The check of the Codex hook fails with this. */
  readonly codexHookFails?: string;
  /** The key file cannot be written, with this code, after the retries of Host.writeKey (D-013). */
  readonly keyFails?: string;
  /** The key file is written at this try, the tries before it refused with EPERM (D-013). */
  readonly keyTries?: number;
  /**
   * How many signals the dispatcher may apply in one drain — with no turn of the event loop between them — before it
   * is a defect line (docs/answers-03-r27.md §1.3). 10 000 unless a test says otherwise: a signal whose handling
   * posts another one into the same drain would hang the daemon, here it fails the test.
   */
  readonly drainLimit?: number;
  /** Session files present before the daemon starts. */
  readonly files?: Record<string, string>;
}

const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

export async function startDaemon(o: WorldOptions = {}): Promise<World> {
  const p = fakePtys();
  const logs: string[] = [];
  const keys: string[] = [];
  const files = new Map<string, string>(Object.entries(o.files ?? {}));
  const hookSettings: number[] = [];
  const kills: TreeTarget[] = [];
  const tabFiles = fakeTabFiles();
  const lifetimes = { open: 0, closed: 0 };
  /** The kills of a tree that hang (`treeHangs`). */
  const hung: (() => void)[] = [];
  // The trace (plan 03 S7): everything the daemon did that the outside can see, in order. A step of S7 that only
  // moves decisions must leave the trace of every domain test as it was. What differs from run to run is named:
  // the ids of tabs, the pids, the times of the system clock, the temporary folder.
  const trace: string[] = [];
  const names = new Map<string, string>();
  const named = (kind: string, key: string): string => {
    const k = `${kind}:${key}`;
    if (!names.has(k))
      names.set(k, `<${kind} ${[...names.keys()].filter((x) => x.startsWith(`${kind}:`)).length + 1}>`);
    return names.get(k)!;
  };
  const tmp = os.tmpdir();
  const norm = (text: string): string =>
    text
      .split(JSON.stringify(tmp).slice(1, -1))
      .join('<tmp>')
      .split(tmp)
      .join('<tmp>')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, (m) => named('tab', m))
      .replace(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, '<date>')
      .replace(/\b1[6-9]\d{11}\b/g, '<now>')
      .replace(/("pid":|pid |номер )(\d+)/g, (_m, a: string, n: string) =>
        n === '0' ? `${a}0` : `${a}${named('pid', n)}`,
      )
      .replace(/\n +at [^\n]+/g, '');
  const note = (what: string, data?: unknown): void =>
    void trace.push(
      norm(
        // The stack of an error names the folder of the checkout: only its first line is kept.
        data === undefined
          ? what
          : `${what} ${JSON.stringify(typeof data === 'string' ? data.replace(/\n +at [^\n]+/g, '') : data)}`,
      ),
    );
  let onConnect: ((port: ClientPort) => ClientHandlers) | null = null;
  let onHook: ((source: string, e: any, tabKey: string) => void) | null = null;
  let nextId = 0;
  let clientSeq = 0;
  let exit: Exit.Exit<number, unknown> | null = null;
  let bomb = '';
  const terms: any[] = [];
  let parsing = 0;
  const gone = new Set<unknown>();
  const log = (m: string): void => {
    if (bomb && m.startsWith(bomb)) {
      bomb = '';
      throw new Error(`injected bug at the log line: ${m}`);
    }
    logs.push(m);
    note('log', m);
  };

  const settle = async (turns = 5): Promise<void> => {
    for (let i = 0; i < turns; i++) await turn();
  };
  const until = async (what: string, ok: () => boolean): Promise<void> => {
    // At least 400 turns and at least two seconds of real time: the screen (xterm) answers from its own timers, and
    // on a slow machine 400 turns pass sooner than one of them (ci 47423016836).
    const from = performance.now();
    for (let i = 0; !ok() && (i < 400 || performance.now() - from < 2000); i++) await turn();
    if (!ok()) throw new Error(`did not happen: ${what}`);
  };

  const w: World = {
    connect: () => {
      if (!onConnect) throw new Error('the daemon does not listen');
      let handlers: ClientHandlers | null = null;
      let closed = false;
      let broken: string | null = null;
      const who = `client ${++clientSeq}`;
      const c: TestClient = {
        frames: [],
        ended: false,
        // Through JSON, as on the pipe: what is not JSON does not travel.
        send: (msg) => handlers?.line(JSON.parse(JSON.stringify(msg))),
        ask: async (msg) => {
          const id = ++nextId;
          c.send({ id, ...msg });
          await until(`an answer to ${String(msg.cmd)}`, () => c.frames.some((f) => f.id === id));
          return c.frames.find((f) => f.id === id);
        },
        hello: (role = 'window') => c.ask({ cmd: 'hello', v: PROTOCOL, key: KEY, role, name: 'test' }),
        close: () => {
          if (closed) return;
          closed = true;
          handlers?.close();
        },
        breakWrites: (message) => {
          broken = message;
        },
      };
      handlers = onConnect({
        send: (msg) => {
          // A socket the daemon has ended takes no more frames (a write after `end` is an error the daemon drops).
          if (closed || c.ended) return;
          if (broken !== null) throw new Error(broken);
          c.frames.push(JSON.parse(JSON.stringify(msg)));
          note(`${who} <-`, msg);
        },
        // A socket ended by the daemon reports `close` a moment later.
        end: () => {
          c.ended = true;
          note(`${who} ended`);
          setImmediate(() => c.close());
        },
      });
      return c;
    },
    ptys: p.made,
    failNextSpawn: p.failNext,
    breakScreens: (message) => {
      for (const term of terms)
        Object.defineProperty(term, 'buffer', {
          get: () => {
            throw new Error(message);
          },
        });
    },
    holdNextPid: p.holdNextPid,
    breakNextPid: p.breakNextPid,
    breakTabRecord: (sid, message) => {
      brokenRecord = { sid, message };
    },
    logs,
    disk: { keys, files, hookSettings },
    kills,
    tabFiles,
    lifetimes,
    sizes: () => Object.fromEntries([...sizes].map(([name, read]) => [name, read()])),
    inboxPeak: () => inboxPeak,
    trace: () => [...trace],
    traced: async () => {
      // What the daemon did up to this moment — then the screens, after everything already emitted has reached them.
      const done = [...trace];
      for (let i = 0; i < 2; i++) {
        await settle();
        await Promise.all(
          terms.filter((t) => !gone.has(t)).map((term) => new Promise<void>((r) => term.write('', () => r()))),
        );
      }
      terms.forEach((term, i) => {
        let text: string;
        try {
          if (gone.has(term)) throw new Error('gone');
          const b = term.buffer.active;
          const rows: string[] = [];
          for (let y = 0; y < b.length; y++) rows.push(b.getLine(y)?.translateToString(true) ?? '');
          while (rows.length && !rows.at(-1)) rows.pop();
          text = `${b.type} ${JSON.stringify(rows.join('\n'))}`;
        } catch {
          text = 'gone';
        }
        done.push(norm(`screen ${i + 1}: ${text}`));
      });
      return done;
    },
    serving: 0,
    hook: (source, e, tabKey) => {
      if (!onHook) throw new Error('the hook receiver does not listen');
      onHook(source, e, tabKey);
    },
    // In steps, from one pending sleep to the next, and the forked fibers run before each step
    // (answers-03-s7.md §4). One large adjust wakes every sleeper on the way, but a woken fiber reads the clock when
    // it runs — on a busy machine that was after the whole adjust, and a save said 10.3 s instead of 1.0 s.
    tick: async (ms) => {
      const clock = await rt.runPromise(TestClock.testClockWith((c) => Effect.succeed(c)));
      const target = clock.stateUnsafe().timestamp + ms;
      for (;;) {
        await settle();
        const { timestamp, sleeps } = clock.stateUnsafe();
        const due = sleeps.map(([at]) => at).find((at) => at > timestamp && at <= target);
        const next = due === undefined ? target : due;
        await rt.runPromise(TestClock.setTime(next));
        if (next >= target) break;
        // A sleeper woke before the end of the tick. If it asked a screen (xterm answers on its own scheduling),
        // the answer belongs to this moment of the clock, not to the next one.
        await turn();
        if (parsing > 0) await w.screensSettled();
      }
    },
    settle,
    screensSettled: async () => {
      await Promise.all(terms.map((term) => new Promise<void>((r) => term.write('', () => r()))));
      await settle();
    },
    throwOnLog: (start) => {
      bomb = start;
    },
    until,
    ended: () => exit,
    // A transition of the life of a tab that is not in the table (core/life.ts) is a defect: the test fails.
    dispose: async () => {
      for (const r of hung.splice(0)) r();
      await rt.dispose();
      const defects = logs.filter((l) => l.includes('ДЕФЕКТ'));
      if (defects.length) throw new Error(`a defect in the journal of the daemon:\n${defects.join('\n')}`);
    },
  };

  const config: DaemonConfigData = {
    idleMs: 10000,
    sleepEnv: 0,
    warmMs: 50 * 60000,
    warmMaxMs: 4 * 3600000,
    warmLookMs: 30000,
    ...o.config,
  };
  // The probe of the tests (infra/Probe.ts): a write into a collection or a cell of the daemon outside a turn of the
  // dispatcher is a defect line in the journal, and `dispose` fails the test on it.
  let turns = 0;
  let drained = 0;
  const drainLimit = o.drainLimit ?? 10000;
  let inboxPeak = 0;
  let brokenRecord: { sid: string; message: string } | null = null;
  const sizes = new Map<string, () => number>();
  const rules = new Map<string, () => readonly string[]>();
  const outside = (what: string): void => {
    if (turns === 0) log(`ДЕФЕКТ — запись вне хода диспетчера: ${what}`);
  };
  const probe: DaemonProbeApi = {
    map: <K, V>(name: string, m: Map<K, V>): Map<K, V> => {
      class Watched extends Map<K, V> {
        override set(k: K, v: V): this {
          outside(name);
          if (name === 'tabs' && brokenRecord && brokenRecord.sid === k) {
            const { message } = brokenRecord;
            brokenRecord = null;
            throw new Error(message);
          }
          return super.set(k, v);
        }
        override delete(k: K): boolean {
          outside(name);
          return super.delete(k);
        }
        override clear(): void {
          outside(name);
          super.clear();
        }
      }
      const watched = new Watched();
      for (const [k, v] of m) Map.prototype.set.call(watched, k, v);
      sizes.set(name, () => watched.size);
      return watched;
    },
    set: <T>(name: string, s: Set<T>): Set<T> => {
      class Watched extends Set<T> {
        override add(v: T): this {
          outside(name);
          return super.add(v);
        }
        override delete(v: T): boolean {
          outside(name);
          return super.delete(v);
        }
        override clear(): void {
          outside(name);
          super.clear();
        }
      }
      const watched = new Watched();
      for (const v of s) Set.prototype.add.call(watched, v);
      sizes.set(name, () => watched.size);
      return watched;
    },
    size: (name, read) => void sizes.set(name, read),
    rule: (name, broken) => void rules.set(name, broken),
    inbox: (waiting) => {
      if (waiting > inboxPeak) inboxPeak = waiting;
    },
    enter: () => {
      turns++;
      // One drain (design note §7a): the signals applied with no turn of the event loop between them. The count is
      // set back by a `setImmediate`, which cannot run while the dispatcher goes on in microtasks.
      if (++drained === 1) setImmediate(() => void (drained = 0));
      if (drained === drainLimit + 1)
        log(`ДЕФЕКТ — диспетчер разобрал больше ${drainLimit} сигналов, не отдав цикл событий`);
    },
    // A rule of the daemon that does not hold after a turn is a defect line too.
    leave: () => {
      if (--turns > 0) return;
      for (const [name, broken] of rules) for (const what of broken()) log(`ДЕФЕКТ — ${name}: ${what}`);
    },
    write: outside,
  };
  const layer = Layer.mergeAll(
    TestClock.layer().pipe(Layer.provide(Layer.succeed(Scheduler.Scheduler, daemonScheduler))),
    Layer.succeed(DaemonProbe, probe),
    Layer.succeed(Log, { log }),
    Layer.succeed(DaemonConfig, config),
    Layer.succeed(Host, {
      protocolVersion: PROTOCOL,
      pipeName: 'mem:/pipe',
      pid: 7777,
      about: 'режим test, папка mem:/, родитель 1',
      key: KEY,
      hookToken: HOOK_TOKEN,
      writeKey: (key) => {
        if (o.keyFails) {
          note('disk key fails', o.keyFails);
          return { fail: `mem:/daemon.key: ${o.keyFails}`, tries: 1, code: o.keyFails };
        }
        keys.push(key);
        note('disk key');
        const tries = o.keyTries ?? 1;
        return { fail: null, tries, code: tries > 1 ? 'EPERM' : '' };
      },
      // A folder that is not a text is not there, as for the real `fs.promises.stat` (legacy: the "no such folder" refusal for the folder 5).
      // `slow:` — a network folder that does not answer in time; `broken:` — the check itself fails.
      dirState: (dir) =>
        typeof dir === 'string' && dir.startsWith('broken:')
          ? Promise.reject(new TypeError(`the check of ${dir} broke`))
          : Promise.resolve(
              typeof dir !== 'string' || dir.startsWith('missing:') ? 'none' : dir.startsWith('slow:') ? 'slow' : 'ok',
            ),
      defaultCwd: () => os.tmpdir(),
      home: os.tmpdir(),
      missingScripts: () => o.missingScripts ?? [],
      serving: () => void w.serving++,
    }),
    Layer.succeed(PipeServer, {
      legacyAlive: Effect.succeed(o.legacyAlive ?? false),
      listen: (f) =>
        Effect.sync(() => {
          if ((o.pipe ?? 'listening') === 'busy') return 'busy' as const;
          onConnect = f;
          return 'listening' as const;
        }),
      close: () => {
        onConnect = null;
      },
    }),
    Layer.succeed(HookServer, {
      listen: (f) =>
        Effect.sync(() => {
          onHook = f;
          return o.hookPort ?? 4321;
        }),
      close: () => {
        onHook = null;
      },
    }),
    Layer.succeed(Pty, {
      ...p.api,
      spawn: (so) => {
        const made = p.api.spawn(so) as { -readonly [K in keyof FakePty]: FakePty[K] };
        const who = `pty ${p.made.length}`;
        note(`${who} spawn`, { file: so.file, args: so.args, cols: so.cols, rows: so.rows });
        const { write, resize, kill } = made;
        made.write = (d: string) => {
          note(`${who} write`, d);
          write(d);
        };
        made.resize = (cols: number, rows: number) => {
          note(`${who} resize`, [cols, rows]);
          resize(cols, rows);
        };
        made.kill = () => {
          note(`${who} kill`);
          kill();
        };
        return made;
      },
    }),
    Layer.succeed(Screens, {
      make: (so) => {
        const sc = screens.make(so);
        terms.push(sc.term);
        // How many writes of the screens are not parsed yet: `tick` waits for them between its steps.
        const write = sc.term.write.bind(sc.term);
        sc.term.write = (data: unknown, done?: () => void) => {
          parsing++;
          write(data, () => {
            parsing--;
            done?.();
          });
        };
        // The screen of a tab that is over is given up while its last write may still wait: what it shows is not a fact.
        const dispose = sc.term.dispose.bind(sc.term);
        sc.term.dispose = () => {
          gone.add(sc.term);
          dispose();
        };
        return sc;
      },
    }),
    Layer.succeed(TabFiles, tabFiles),
    Layer.succeed(ProcessTree, {
      // The real one kills the tree and closes the console; the process then reports its exit.
      kill: (t) => {
        kills.push(t);
        note('kill tree', { sid: t.sid, pid: t.pid });
        // A taskkill that hangs: the tree stays, nothing exits, the promise never settles.
        // It is let go when the world is disposed, so that what waits for it can end.
        if (o.treeHangs) return new Promise<void>((r) => void hung.push(r));
        if (o.treeFails) return Promise.reject(new Error(o.treeFails));
        t.close();
        const pty = p.made.find((x) => x.opts.sid === t.sid && !x.exited);
        if (pty) setImmediate(() => pty.exit(0));
        return Promise.resolve();
      },
    }),
    Layer.succeed(SessionStores, {
      make: (wiring) => {
        const move = (a: string, b: string): void => {
          files.set(b, files.get(a) ?? '');
          files.delete(a);
        };
        return makeSessionStore({
          file: SESSIONS_FILE,
          log,
          exists: (f) => files.has(f),
          writeFile: (f, text) => {
            files.set(f, text);
            note(`disk ${f}`, JSON.parse(text));
          },
          rename: move,
          renameWaiting: move,
          ...wiring,
        });
      },
    }),
    Layer.succeed(TabRuntimes, {
      make: (post, log2) =>
        makeTabRuntime(post, log2).pipe(
          Effect.map((t) => {
            lifetimes.open++;
            let closed = false;
            return {
              ...t,
              close: Effect.suspend(() => {
                if (!closed) lifetimes.closed++;
                closed = true;
                return t.close;
              }),
            };
          }),
        ),
    }),
    Layer.succeed(HookFilesService, {
      writeHooksSettings: (port) => {
        hookSettings.push(port);
        return 'mem:/hooks-settings.json';
      },
      makeCodexHookArgs: () => ['-c', 'hooks.test=1'],
      codexHookCheck: (args) =>
        o.codexHookFails
          ? Promise.reject(new Error(o.codexHookFails))
          : Promise.resolve({ args, state: 'ok', version: 'test', why: '', at: 0 } as any),
    }),
  );
  const rt = ManagedRuntime.make(layer);
  const fiber = rt.runFork(Effect.exit(daemon));
  fiber.addObserver((done) => {
    exit = Exit.isSuccess(done) ? done.value : (done as unknown as Exit.Exit<number, unknown>);
  });
  await settle();
  return w;
}

/** The message of a `create` that the daemon accepts. */
export const tab = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  cmd: 'create',
  file: 'shell.exe',
  args: ['-x'],
  cwd: os.tmpdir(),
  cols: 80,
  rows: 24,
  title: 't',
  ...o,
});
