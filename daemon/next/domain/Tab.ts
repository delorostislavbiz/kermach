// Domain (plan 03 S7.9): one tab at work. The tab itself is data (core/tab.ts) and its rules are one pure function
// (core/update.ts); here they meet what is not data — the shell of the tab (domain/TabShell.ts), its timers, the
// daemon around it. `openTab` holds the current record, gives every message to `update` and runs the commands it
// returns: the one interpreter of the commands of a tab. Nothing is decided here.
import crypto from 'node:crypto';
import type { Deferred } from 'effect';
import os from 'node:os';
import path from 'node:path';
import * as platform from '../../src/platform.ts';
import { CreateRefused } from '../core/create-refusal.ts';
import { tabEnv } from '../core/tab-env.ts';
import { ptyArgs } from '../core/pty-args.ts';
import type { PtyApi } from '../infra/Pty.ts';
import type { ScreensApi } from '../infra/Screen.ts';
import type { TabFilesApi } from '../infra/TabFiles.ts';
import type { LogFn } from '../infra/Log.ts';
import type { ProcessTreeApi } from '../infra/ProcessTree.ts';
import type { Command } from '../core/commands.ts';
import { ownsOsc9 } from '../core/codex-rollout.ts';
import { newTab, wakeRecipe, type Tab } from '../core/tab.ts';
import type { TabSignal } from '../core/tab-signal.ts';
import { agentOf, infoOf, update, type TabEnv, type TabLook, type TabMsg } from '../core/update.ts';
import type { TabTimers } from './TabRuntime.ts';
import { makeTabShell, type TabShell } from './TabShell.ts';

// How many rows of scrollback the screen copy keeps — as in daemon.js.
const SCROLLBACK = 5000;

/** A tab at work, as the daemon holds it. */
export interface TabHandle {
  readonly sid: string;
  /** The tab as it is now (core/tab.ts). A record that was read earlier does not change. */
  readonly tab: Tab;
  /** What of the tab is not data: the process, the copy of the screen, the subscribers. */
  readonly shell: TabShell;
  /** Something happened to the tab or the daemon asks it something: one step of `update`, then its commands. */
  readonly send: (msg: TabMsg) => void;
  /**
   * Apply a signal of this tab: called by the dispatcher of the daemon, in the order the signals came. Whether the
   * start of a due timer still counts is asked here, when the signal is applied: the timer may have been cancelled
   * or started again while the signal waited. A one-shot timer leaves the list before its step, so the step can
   * start it again.
   */
  readonly apply: (sig: TabSignal) => void;
  /** What `list` and the events say about the tab. */
  readonly info: () => Record<string, any>;
  /** Close the tab: it goes to `closing`, the tree of its process is killed. */
  readonly terminate: () => Promise<void>;
  /** The first half of `terminate` alone: the tab goes to `closing`. The one who calls kills the tree (`shell.kill`). */
  readonly close: () => void;
  /**
   * The tab is over: its record leaves the map of the daemon. What still reads it after that (a journal line about a
   * tab that ended early, a signal that was already on its way) reads the record as it was left.
   */
  readonly over: () => void;
}

export interface TabDeps {
  /**
   * Run `then` when the wait for the number of a process is over (TabShell.pidKnown). The tab is plain code: the
   * daemon waits for it as an Effect. A wait that failed is a line in the journal.
   */
  readonly whenPid: (known: Deferred.Deferred<void, unknown>, then: () => void) => void;
  /**
   * The records of the tabs, owned by the daemon (plan 03 S6b): a tab reads its record here and puts the next one
   * back, on the turn of the dispatcher. The record is there from the start of `openTab` until `over`.
   */
  readonly tabs: Map<string, Tab>;
  /**
   * The record of a tab that is over is about to be written: it is not in the map any more, so the one who watches
   * the map (infra/Probe.ts) is told here.
   */
  readonly wrote: (what: string) => void;
  /** The terminal process (infra/Pty.ts) and the screen copy (infra/Screen.ts). */
  readonly pty: PtyApi;
  readonly screens: ScreensApi;
  /** The files of a tab (infra/TabFiles.ts): the transcript of Claude, the journals of Codex, the log of the tab. */
  readonly files: TabFilesApi;
  readonly log: LogFn;
  /** Killing the tree of processes of the terminal (infra/ProcessTree.ts). */
  readonly tree: ProcessTreeApi;
  readonly hookToken: string;
  readonly hookPort: () => string;
  /**
   * The process of the tab exited and the tab does not stay asleep. `lost` — D-004: the exit event did not come, the
   * tab is ended without it.
   */
  readonly onExit: (s: TabHandle, code: number, lost: boolean) => void;
  /**
   * The time of the daemon (plan 03 S5): every rule of the tab reads it. Two things stay on the system clock,
   * because they are compared with times the system gives: the window of the process start and the dates of files.
   */
  readonly now: () => number;
  /**
   * The signal queue of the daemon (plan 7.3, one inbox): everything that changes a tab not from a client command — the output and exit
   * of the process, the title, OSC 9, scrolling, a timer deadline, a ready process number — comes here and is applied by the same
   * fiber as the commands, in the order of arrival.
   */
  readonly post: (s: TabHandle, sig: TabSignal) => void;
  /**
   * The named timers of this tab (plan 03 S4): they belong to the lifetime of the tab (domain/TabRuntime.ts) and end
   * with it. A due timer is applied by the dispatcher, like every other signal of the tab.
   */
  readonly timers: TabTimers;
  /**
   * What must end with the tab (plan 03 S4): the release runs when the lifetime of the tab is closed. The shell
   * registers its terminal process under `pty`; a new process replaces the old registration.
   */
  readonly onClose: (name: string, release: () => void | Promise<void>) => void;
  /** An event to all ready clients. */
  readonly broadcast: (msg: unknown) => void;
  readonly saveSessions: () => void;
  readonly shuttingDown: () => boolean;
  /** The terminal is still in the list of the daemon. */
  readonly alive: (s: TabHandle) => boolean;
  /** The sleep threshold of Claude tabs in minutes (t1751): 0 — do not put to sleep. Changed by the sleep command. */
  readonly sleepMin: () => number;
  /** Cache warm-up (t1826): the pause between warm-ups and the limit counted from the last real turn, ms. */
  readonly warmMs: number;
  readonly warmMaxMs: number;
  /** All terminals of the daemon — so that a conversation number held by another live tab is not taken. */
  readonly all: () => Iterable<TabHandle>;
  /** The terminal start error in words for a person. */
  readonly spawnError: (msg: string) => string;
}

/**
 * Open a tab: its record, its screen, its first process. `o` — the command `create` as it came. Throws what the
 * spawn throws: then there is no tab.
 */
export function openTab(o: any, deps: TabDeps): TabHandle {
  const cols = Number(o.cols) || 120;
  const rows = Number(o.rows) || 30;
  const cwd = o.cwd || platform.defaultCwd({ platform: process.platform, env: process.env, home: os.homedir() });
  if (!o.file) throw new CreateRefused({ _tag: 'NoFile' });
  const sid = crypto.randomUUID();
  const first = newTab({
    sid,
    // The description of the tab: it outlives a restart of the window and is written to sessions.json.
    desc: {
      sid,
      project: o.project || '',
      title: o.title || '',
      color: o.color || '',
      icon: o.icon || '',
      cwd,
      file: o.file,
      args: Array.isArray(o.args) ? o.args : [],
      meta: o.meta || {},
      createdAt: new Date().toISOString(),
      autoTitle: String(o.autoTitle || ''),
      titleManual: !!o.titleManual,
    },
    cols,
    rows,
    wake: wakeRecipe(o.wake),
    inputAt: deps.now(),
  });
  deps.tabs.set(sid, first);
  /** The record of a tab that is over: nobody else holds it any more. */
  let left: Tab | null = null;
  const cur = (): Tab => left ?? deps.tabs.get(sid)!;
  const { log } = deps;
  const post = (sig: TabSignal): void => deps.post(self, sig);

  // The screen copy: infra/Screen.ts.
  const screen = deps.screens.make({
    cols,
    rows,
    scrollback: SCROLLBACK,
    // The xterm callbacks run from the parsing of output: they do not change the state of the tab, they post a signal.
    onTitle: (title) => post({ _tag: 'TitleChanged', title }),
    onOsc9: (d) => {
      // xterm needs the answer at once: whether the sequence is ours is decided by the kind of the tab at the moment of parsing.
      if (!ownsOsc9(agentOf(cur()), d)) return false;
      post({ _tag: 'Osc9', data: d });
      return true;
    },
    onScroll: () => {
      // The buffer is read now: by the time the signal is applied the screen will be different. If the whole alternate screen scrolled in an agent tab,
      // redraw (t1464). A scroll region (DECSTBM) means the program scrolls by itself.
      if (!!agentOf(cur()) && screen.altFull()) post({ _tag: 'AltScrolled' });
    },
    log,
  });
  const shell = makeTabShell({
    sid,
    pty: deps.pty,
    screen,
    tree: deps.tree,
    log,
    post,
    onClose: deps.onClose,
    window: () => ({ from: cur().spawnFrom, to: cur().spawnTo }),
    size: () => ({ cols: cur().cols, rows: cur().rows }),
  });

  const look: TabLook = {
    lines: (last) => screen.lines(last),
    visible: () => screen.visible(),
    transcriptVersion: (file) => deps.files.transcriptVersion(file),
    rollouts: (from) => deps.files.rollouts(from),
    taken: () => new Set([...deps.all()].map((x) => x.tab.desc.meta && x.tab.desc.meta.codexSessionId).filter(Boolean)),
    same: (a, b) =>
      process.platform === 'win32'
        ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
        : path.resolve(a) === path.resolve(b),
  };
  /** The facts of this turn, read anew for every message. */
  const env = (): TabEnv => ({
    now: deps.now(),
    wall: Date.now(),
    pid: shell.pid(),
    ptyExited: shell.exited(),
    attached: shell.attached(),
    alive: deps.alive(self),
    sleepMin: deps.sleepMin(),
    warmMs: deps.warmMs,
    warmMaxMs: deps.warmMaxMs,
    look,
  });

  const send = (msg: TabMsg): void => {
    const step = update(cur(), msg, env());
    if (left) {
      deps.wrote('the record of a tab that is over');
      left = step.tab;
    } else deps.tabs.set(sid, step.tab);
    run(step.commands);
  };

  /** Start a terminal process of the tab: the first one, or the one of a tab that wakes up. Throws what the spawn throws. */
  const spawn = (file: string, args: string | string[], extra: Record<string, string> | undefined): void => {
    send({ _tag: 'Spawning' });
    shell.start(
      {
        file,
        args,
        cols: cur().cols,
        rows: cur().rows,
        cwd: cur().desc.cwd,
        env: tabEnv({
          env: process.env,
          extra,
          platform: process.platform,
          hookToken: deps.hookToken,
          tabKey: sid,
          hookPort: deps.hookPort(),
        }),
        sid,
      },
      cur().gen,
    );
    send({ _tag: 'Spawned' });
  };

  /**
   * Start claude of the asleep tab again (the command `SpawnWake`). Whether it started decides what comes next, so
   * the outcome goes back to the rules in this same turn: `WakeFailed` or `WakeSpawned`.
   */
  const spawnWake = (args: readonly string[]): void => {
    const { wake } = cur();
    if (!wake) return;
    try {
      spawn(wake.file, ptyArgs([...args], process.platform), wake.env);
    } catch (e) {
      return send({ _tag: 'WakeFailed', error: deps.spawnError(String((e as Error)?.message || e)) });
    }
    const gen = cur().gen;
    deps.whenPid(shell.pidKnown(), () => post({ _tag: 'Woke', gen }));
    send({ _tag: 'WakeSpawned' });
  };

  /**
   * The tab is over: give up the copy of the screen. The log of the tab (t1059): meta.logPath from a plugin — the screen buffer as
   * plain text into a file; the output up to the exit is read to the end by an empty write.
   */
  const closeScreen = (logPath: unknown): void => {
    if (typeof logPath !== 'string' || !path.isAbsolute(logPath)) return screen.dispose();
    screen.after(() => {
      try {
        const lines = shell.lines();
        deps.files.writeScreen(logPath, lines);
        log(`терминал ${sid}: экран записан в ${logPath} (${lines.length} строк)`);
      } catch (e) {
        log(`терминал ${sid}: экран не записан в ${logPath}: ${(e as Error)?.message || e}`);
      }
      screen.dispose();
    });
  };

  /** Do what a step asked, in the order it asked: the one interpreter of the commands of a tab. */
  const run = (commands: readonly Command[]): void => {
    for (const c of commands) {
      switch (c._tag) {
        case 'Log':
          deps.log(c.line);
          break;
        case 'Broadcast':
          deps.broadcast(c.msg);
          break;
        case 'Persist':
          if (!deps.shuttingDown()) deps.saveSessions();
          break;
        case 'StartTimer':
          deps.timers.start(c.name, c.ms, !!c.every);
          break;
        case 'DropTimer':
          deps.timers.cancel(c.name);
          break;
        case 'KillTree': {
          const { what } = c;
          shell.kill().catch((e) => deps.log(`терминал ${sid}: ${what} — taskkill упал: ${(e && e.stack) || e}`));
          break;
        }
        case 'Output':
          shell.output(c.data);
          break;
        case 'WritePty':
          shell.write(c.data);
          break;
        case 'WriteQuiet':
          shell.writeQuiet(c.data);
          break;
        case 'ResizePty':
          try {
            shell.resize(c.cols, c.rows);
          } catch (e) {
            if (c.onFail === 'stop') return;
            if (c.onFail === 'log') deps.log(`терминал ${sid}: resize не прошёл: ${(e as Error)?.message || e}`);
          }
          break;
        case 'ResizeScreen':
          screen.resize(c.cols, c.rows);
          break;
        case 'PidApplied':
          shell.pidApplied(c.gen);
          break;
        case 'AfterScreen': {
          // The callback only posts a signal.
          const { sig } = c;
          screen.after(() => post(sig));
          break;
        }
        case 'CloseScreen':
          closeScreen(c.logPath);
          break;
        case 'Exit':
          deps.onExit(self, c.code, c.lost === true);
          break;
        case 'SpawnWake':
          spawnWake(c.args);
          break;
        // The continuations: back to `update` at once, before the next command of the list.
        case 'Feed':
          send({ _tag: 'Feed', data: c.data });
          break;
        case 'WakeUp':
          send({ _tag: 'WakeUp' });
          break;
        case 'LookBusy':
          send({ _tag: 'LookBusy', ms: c.ms });
          break;
      }
    }
  };

  const self: TabHandle = {
    sid,
    get tab() {
      return cur();
    },
    shell,
    send,
    apply: (sig) => {
      if (sig._tag !== 'TimerFired') return send(sig);
      if (deps.timers.take(sig.name, sig.token)) send({ _tag: 'TimerDue', name: sig.name });
    },
    info: () => infoOf(cur(), { pid: shell.pid(), attached: shell.attached() }),
    terminate: () => {
      send({ _tag: 'Kill' });
      return shell.kill();
    },
    close: () => send({ _tag: 'Kill' }),
    over: () => {
      left = cur();
      deps.tabs.delete(sid);
    },
  };

  try {
    spawn(o.file, ptyArgs(cur().desc.args, process.platform), o.env);
  } catch (e) {
    // No process — no tab.
    deps.tabs.delete(sid);
    throw e;
  }
  return self;
}
