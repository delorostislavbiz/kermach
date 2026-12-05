// Unit tests of one tab of the Effect daemon (plan 7.2, 7.3; domain/Tab.ts) on a fake terminal process: no pty, no
// daemon, fake time. Written for the class Session; the class is gone (plan 03 S7.9), the tests are the same: `old`
// below gives a tab the names its operations had on the class, each one a message for `update`. The screen is the real xterm headless (plain JS). What is pinned here is what the move of pty output and of
// the timers into one inbox must keep: a late event of a replaced pty changes nothing, held input goes to the new
// process, an exit is reported once.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createRequire } from 'node:module';
import { Deferred, Effect } from 'effect';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openTab, type TabDeps, type TabHandle } from '../../../daemon/next/domain/Tab.ts';
import type { Peer } from '../../../daemon/next/domain/TabShell.ts';
import { signalName } from '../../../daemon/next/core/tab-signal.ts';
import type { TabDesc } from '../../../daemon/next/core/tab-info.ts';
import { liveScreens } from '../../../daemon/next/infra/Screen.ts';
import type { TreeTarget } from '../../../daemon/next/infra/ProcessTree.ts';
import { fakePtys } from './fake-pty.ts';
import { fakeTabFiles } from '../../fake-tab-files.ts';
import { flagsOf } from '../core/old-flags.ts';
import { plainTimers } from './plain-timers.ts';

const load = createRequire(import.meta.url);
const screens = liveScreens({
  Terminal: load('@xterm/headless').Terminal,
  Unicode11Addon: load('@xterm/addon-unicode11').Unicode11Addon,
  SerializeAddon: load('@xterm/addon-serialize').SerializeAddon,
});
/** '' — awake, 'going' — the tree is being killed for the sleep, 'asleep' — no process: the stage of the tab in the words of before S7.7. */
const sleepOf = (s: Session): string => flagsOf(s.tab.life).sleep;

/** A tab under the names its operations had on the class Session: the bodies of the tests stay as they were. */
const old = (h: TabHandle) => ({
  sid: h.sid,
  shell: h.shell,
  get tab() {
    return h.tab;
  },
  get desc() {
    return h.tab.desc;
  },
  get ptyExited() {
    return h.shell.exited();
  },
  info: h.info,
  terminate: h.terminate,
  attach: (p: Peer, id: unknown) => h.shell.attach(p, id),
  read: (format?: string) => h.shell.read(format),
  input: (data: string) => h.send({ _tag: 'Input', data }),
  resize: (cols: number, rows: number) => h.send({ _tag: 'Resize', cols, rows }),
  setState: (state: string, by: string) => h.send({ _tag: 'SetState', state, by }),
  setRuns: (kind: unknown): string => {
    h.send({ _tag: 'SetRuns', kind });
    return h.tab.runs;
  },
  setDesc: (fields: TabDesc) => h.send({ _tag: 'Desc', fields }),
  maySleep: (_now: number) => h.send({ _tag: 'MaySleep' }),
  onHook: (source: string, e: unknown, reply?: string) => h.send({ _tag: 'Hook', source, e, reply }),
  pidKnown: () => h.send({ _tag: 'PidKnown' }),
  finish: (code = 0, state: 'exited' | 'error' = 'exited') => h.send({ _tag: 'End', code, state }),
});
type Session = ReturnType<typeof old>;
const CONVERSATION = '66666666-7777-4888-8999-aaaaaaaaaaaa';

/** The map of the last world: a world whose tab did not open returns nothing else. */
let lastTabs: TabDeps['tabs'] = new Map();

function world(o: Record<string, unknown> = {}, sleepMin = 0, failSpawn = '') {
  const ptys = fakePtys();
  if (failSpawn) ptys.failNext(failSpawn);
  const w = {
    ptys,
    files: fakeTabFiles(),
    logs: [] as string[],
    /** The journal the tab gave to the copy of its screen. */
    screenLog: (_line: string): void => {},
    /** How many rows from the bottom each look at the rows of the screen asked for; undefined — every row. */
    looked: [] as (number | undefined)[],
    events: [] as any[],
    exits: [] as number[],
    /** How many of the exits were told without the exit event of the process (D-004). */
    lost: 0,
    kills: [] as TreeTarget[],
    /** Not empty — the kill of the tree fails with this. */
    killError: '',
    /** The tab is in the list of the daemon. */
    listed: true,
    /** The records of the tabs, as the daemon owns them (plan 03 S6b). */
    tabs: (lastTabs = new Map<string, unknown>() as TabDeps['tabs']),
    /** The other tabs of the daemon. */
    others: [] as TabHandle[],
    saves: 0,
    /** The daemon is stopping: a tab does not ask to save any more. */
    stopping: false,
    /** What the tab asked to end with it; in the daemon the Scope of the tab runs these when it is closed. */
    releases: new Map<string, () => void | Promise<void>>(),
    /** The named timers of the tab; in the daemon they belong to the Scope of the tab (domain/TabRuntime.ts). */
    timers: plainTimers((name, token) => deps.post(w.h, { _tag: 'TimerFired', name, token })),
    s: null as unknown as Session,
    /** The tab itself, as the daemon holds it. */
    h: null as unknown as TabHandle,
    /** The inbox of the daemon: signals wait here until the test applies them, as the fiber of the daemon would. */
    inbox: [] as { what: string; run: () => void }[],
    applied: [] as string[],
    /** true — a signal is applied on the next turn of the timers; false — the test applies them with drain(). */
    auto: true,
    draining: false,
    drain: (): void => {
      if (w.draining) return;
      w.draining = true;
      try {
        for (let sig = w.inbox.shift(); sig; sig = w.inbox.shift()) {
          w.applied.push(sig.what);
          sig.run();
        }
      } finally {
        w.draining = false;
      }
    },
  };
  const deps: TabDeps = {
    pty: ptys.api,
    screens: {
      make: (so) => {
        w.screenLog = so.log;
        const made = screens.make(so);
        return { ...made, lines: (last) => (w.looked.push(last), made.lines(last)) };
      },
    },
    files: w.files,
    log: (m) => {
      w.logs.push(m);
      // A transition of the life of the tab that is not in the table (core/life.ts) is a defect: the test fails.
      if (m.includes('ДЕФЕКТ')) throw new Error(m);
    },
    tree: {
      kill: (t) => {
        w.kills.push(t);
        return w.killError ? Promise.reject(new Error(w.killError)) : Promise.resolve();
      },
    } as TabDeps['tree'],
    hookToken: 'token-of-the-daemon',
    hookPort: () => '4321',
    now: () => Date.now(),
    onExit: (_s, code, lost) => {
      w.exits.push(code);
      if (lost) w.lost++;
    },
    timers: w.timers,
    onClose: (name, release) => void w.releases.set(name, release),
    post: (s, sig) => {
      w.inbox.push({ what: signalName(sig), run: () => s.apply(sig) });
      // Never inside post: the daemon applies a signal later, from the fiber of its inbox.
      if (w.auto) setTimeout(() => w.auto && w.drain(), 0);
    },
    broadcast: (m) => void w.events.push(m),
    saveSessions: () => void w.saves++,
    shuttingDown: () => w.stopping,
    alive: () => w.listed,
    tabs: w.tabs,
    wrote: () => {},
    whenPid: (known, then) =>
      void Effect.runFork(Deferred.await(known).pipe(Effect.andThen(Effect.sync(then)), Effect.ignore)),
    sleepMin: () => sleepMin,
    warmMs: 50 * 60000,
    warmMaxMs: 5 * 3600000,
    all: () => [w.h, ...w.others],
    spawnError: (m) => `не запустился: ${m}`,
  };
  w.h = openTab({ file: 'shell.exe', args: ['-x'], cwd: os.tmpdir(), cols: 80, rows: 24, title: 't', ...o }, deps);
  w.s = old(w.h);
  w.s.pidKnown();
  return w;
}
const peer = (): Peer & { sent: any[]; replies: any[] } => {
  const p = {
    sent: [] as any[],
    replies: [] as any[],
    send: (m: unknown) => void p.sent.push(m),
    reply: (id: unknown, extra?: object) => void p.replies.push({ id, ...extra }),
    fail: (id: unknown, error: string) => void p.replies.push({ id, error }),
  };
  return p;
};
/** Let xterm parse what was written and let promise callbacks run. */
const settle = (ms = 20): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
/** Screen text: `read` answers when xterm has parsed everything written before it. */
const text = async (s: Session): Promise<string> => {
  const p = s.read();
  await settle();
  return p;
};
/** Let the inbox apply what was posted. */
const tick = (): Promise<unknown> => settle(1);
const argsOf = (a: string | string[]): string => (Array.isArray(a) ? a.join(' ') : a);

describe('a tab on a fake terminal process', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 2, 12, 0, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts the process with the size, the folder and the variables of the tab', () => {
    const w = world({ env: { EXTRA: '1' } });
    expect(w.ptys.made.length).toBe(1);
    const o = w.ptys.made[0]!.opts;
    expect(o.file).toBe('shell.exe');
    expect([o.cols, o.rows, o.cwd, o.sid]).toEqual([80, 24, os.tmpdir(), w.s.sid]);
    expect(argsOf(o.args)).toContain('-x');
    expect(o.env.EXTRA).toBe('1');
    expect(o.env.KERMACH_TAB_KEY).toBe(w.s.sid);
    expect(o.env.KERMACH_HOOK_TOKEN).toBe('token-of-the-daemon');
    expect(o.env.KERMACH_HOOK_PORT).toBe('4321');
    expect(w.s.info()).toMatchObject({ sid: w.s.sid, pid: w.ptys.made[0]!.pid, cols: 80, rows: 24, attached: 0 });
  });

  // divergence: D-005 (2)
  it('a step of the life of the tab that is not in the table (core/life.ts): the stage is kept and the defect is written into the journal', () => {
    const w = world();
    // The number of the process is known already: it cannot become known again. The journal of this world throws on
    // a defect line, so that no test passes over one.
    expect(() => w.s.pidKnown()).toThrow('ДЕФЕКТ — перехода жизни вкладки нет в таблице: running + PidKnown');
    expect(w.logs.at(-1)).toBe(
      `терминал ${w.s.sid}: ДЕФЕКТ — перехода жизни вкладки нет в таблице: running + PidKnown`,
    );
    expect(w.s.tab.life).toEqual({ _tag: 'running' });
  });

  it('the copy of the screen writes into the journal of the daemon', () => {
    const w = world();
    w.screenLog('копия экрана: проба');
    expect(w.logs).toEqual(['копия экрана: проба']);
  });

  it('a spawn error leaves no session', () => {
    expect(() => world({ file: 'nope.exe' }, 0, 'File not found')).toThrow('File not found');
  });

  // The step of `update` is taken before its commands are run: a command that throws leaves the record of the
  // step in place, the rest of the list is not run, and the caller sees the failure (the daemon logs it).
  it('a write to the process that throws: the caller sees it, what the rule noted stays, nothing else is done', async () => {
    const w = world();
    const p = w.ptys.made[0]! as unknown as { write: (d: string) => void };
    const before = w.s.tab.inputAt;
    await settle(5);
    p.write = () => {
      throw new Error('the pipe is closed');
    };
    const timers = w.timers.names();
    expect(() => w.s.input('ls\r')).toThrow('the pipe is closed');
    expect(w.s.tab.inputAt).toBeGreaterThan(before);
    expect(w.timers.names()).toEqual(timers);
    expect(w.events).toEqual([]);
    // The tab goes on: the next input reaches the process again.
    const got: string[] = [];
    p.write = (d) => void got.push(d);
    w.s.input('x');
    expect(got).toEqual(['x']);
  });

  it('output goes to the screen; input goes to the process', async () => {
    const w = world();
    const p = w.ptys.made[0]!;
    p.emit('hello from the process\r\n');
    await tick();
    expect(await text(w.s)).toContain('hello from the process');
    w.s.input('ls\r');
    expect(p.writes).toEqual(['ls\r']);
  });

  it('a subscriber gets the snapshot first, then only the output that came after it, in order', async () => {
    const w = world();
    const p = w.ptys.made[0]!;
    const c = peer();
    p.emit('before\r\n');
    await tick();
    w.s.attach(c, 7);
    p.emit('during\r\n');
    await settle();
    p.emit('after\r\n');
    await tick();
    expect(c.replies.length).toBe(1);
    expect(c.replies[0].id).toBe(7);
    const snapshot = String(c.replies[0].snapshot);
    const data = c.sent
      .filter((m) => m.ev === 'data')
      .map((m) => m.data)
      .join('');
    // What came before the snapshot was taken is in it; what came after goes as data: nothing lost, nothing twice.
    expect(snapshot).toContain('before');
    expect(snapshot).not.toContain('after');
    expect(data).toContain('after');
    for (const word of ['before', 'during', 'after']) expect((snapshot + data).split(word).length - 1, word).toBe(1);
    expect(w.s.info().attached).toBe(1);
  });

  it('resize reaches the process and the screen', async () => {
    const w = world();
    w.s.resize(120, 40);
    await settle(1000);
    expect(w.ptys.made[0]!.resizes.at(-1)).toEqual([120, 40]);
    expect([w.s.shell.screen.visible().cols, w.s.shell.screen.visible().rows]).toEqual([120, 40]);
    expect(w.s.info()).toMatchObject({ cols: 120, rows: 40 });
  });

  it('the exit of the process is reported once, with its code; the tree kill names this process', async () => {
    const w = world();
    const p = w.ptys.made[0]!;
    await w.s.terminate();
    expect(w.kills.length).toBe(1);
    expect(w.kills[0]).toMatchObject({ sid: w.s.sid, pid: p.pid });
    w.kills[0]!.close();
    expect(p.killed).toBe(true);
    expect(w.kills[0]!.exited()).toBe(false);
    p.exit(3);
    expect(w.kills[0]!.exited()).toBe(true);
    expect(w.s.ptyExited).toBe(true);
    expect(w.exits).toEqual([]);
    await tick();
    expect(w.exits).toEqual([3]);
  });

  it('a claude started by hand: the state follows the title, each change is one event', async () => {
    const w = world();
    const p = w.ptys.made[0]!;
    expect(w.s.setRuns('claude')).toBe('claude');
    p.emit('\x1b]0;◐ Claude Code\x07');
    await settle();
    p.emit('\x1b]0;✳ Claude Code\x07');
    await settle();
    const states = w.events.filter((m) => m.ev === 'state').map((m) => [m.state, m.by]);
    expect(states).toEqual([
      ['working', 'title'],
      ['done', 'title'],
    ]);
    expect(w.s.info().state).toBe('done');
  });

  describe('the tab is an immutable record (plan 03 S7.6)', () => {
    it('a record that was read earlier does not change: a rule and a description make a new one', () => {
      const w = world({ file: 'claude.exe', args: [], meta: { kind: 'claude', claudeSessionId: CONVERSATION } }, 1);
      const before = w.s.tab;
      const desc = before.desc;
      w.s.setState('working', 'hook');
      expect(before.state).toBe('');
      expect(w.s.tab.state).toBe('working');
      expect(w.s.tab).not.toBe(before);
      // The description too, and its keys keep their order: a changed key stays in its place, a new one goes last.
      const keys = Object.keys(desc);
      w.s.setDesc({ title: 'another' });
      w.s.setDesc({ extra: 1 });
      expect(desc.title).not.toBe('another');
      expect(desc).not.toHaveProperty('extra');
      expect(w.s.desc.title).toBe('another');
      expect(Object.keys(w.s.desc)).toEqual([...keys, 'extra']);
      expect(w.s.info().title).toBe('another');
    });
  });

  describe('the window of the start of the process (t141)', () => {
    it('goes to the kill of the tree: from the spawn to the moment the number of the process came', async () => {
      const w = world({}, 1);
      await tick();
      void w.s.terminate();
      const k = w.kills[0]!;
      expect(k.sid).toBe(w.s.sid);
      expect(k.from).toBeGreaterThan(0);
      expect(k.to).toBeGreaterThanOrEqual(k.from);
      expect([k.from, k.to]).toEqual([w.s.tab.spawnFrom, w.s.tab.spawnTo]);
    });
  });

  describe('sleep and wake of a Claude tab', () => {
    const claude = {
      file: 'claude.exe',
      args: [],
      meta: { kind: 'claude', claudeSessionId: CONVERSATION },
      wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
    };
    /** A tab that is "done" for longer than the threshold falls asleep. */
    const asleep = async () => {
      const w = world(claude, 1);
      w.s.setState('done', 'hook');
      await settle(61000);
      w.s.maySleep(Date.now());
      return w;
    };

    it('the look before the sleep asks the screen for its 40 bottom rows, not for the whole buffer', async () => {
      const w = world(claude, 1);
      w.s.setState('done', 'hook');
      await settle(61000);
      w.looked.length = 0;
      w.s.maySleep(Date.now());
      expect(w.looked).toEqual([40]);
      expect(sleepOf(w.s)).toBe('going');
    });

    it('"done" longer than the threshold: the tree is killed, the exit makes the tab asleep, not exited', async () => {
      const w = await asleep();
      const first = w.ptys.made[0]!;
      expect(sleepOf(w.s)).toBe('going');
      expect(w.kills.map((k) => k.pid)).toEqual([first.pid]);
      first.exit(0);
      await tick();
      expect(sleepOf(w.s)).toBe('asleep');
      expect(w.exits).toEqual([]);
      expect(w.s.info()).toMatchObject({ asleep: true, pid: 0 });
      expect(w.events.at(-1)).toMatchObject({ ev: 'updated', session: { asleep: true } });
      expect(await text(w.s)).toContain('[спит]');
    });

    // divergence: D-004
    it('closed while falling asleep, the process is gone and its exit event does not come: 15 s later the tab ends, it is not counted asleep', async () => {
      const w = await asleep();
      const first = w.ptys.made[0]!;
      void w.s.terminate();
      first.vanish();
      await settle(14000);
      expect(w.exits).toEqual([]);
      await settle(2000);
      expect(w.exits).toEqual([0]);
      expect(w.lost).toBe(1);
      expect(w.logs.filter((l) => l.includes('закрыта при усыплении'))).toEqual([
        `терминал ${w.s.sid}: закрыта при усыплении, claude вышел, а события выхода нет 15000 мс — вкладка закрыта`,
      ]);
      expect(w.logs.some((l) => l.includes('считаю уснувшим') || l.includes('claude уснул'))).toBe(false);
      expect(sleepOf(w.s)).not.toBe('asleep');
      expect(w.s.tab.life._tag).toBe('closing');
    });

    it('not closed: the same 15 s make the tab asleep, as before', async () => {
      const w = await asleep();
      w.ptys.made[0]!.vanish();
      await settle(16000);
      expect(w.logs.some((l) => l.includes('считаю уснувшим'))).toBe(true);
      expect(sleepOf(w.s)).toBe('asleep');
      expect(w.exits).toEqual([]);
    });

    // The daemon closes the lifetime of a tab inside its dispatcher, so the release must not wait for a kill there:
    // an asleep tab has no process, and a tab that woke up owns the new one.
    it('the lifetime of an asleep tab is closed: nothing more is killed; after a wake the tab owns the new process', async () => {
      const w = await asleep();
      const first = w.ptys.made[0]!;
      first.exit(0);
      await tick();
      expect(w.kills.length).toBe(1);
      await w.releases.get('pty')!();
      expect(w.kills.length).toBe(1);
      w.s.input('hi\r');
      const second = w.ptys.made[1]!;
      await w.releases.get('pty')!();
      expect(w.kills.length).toBe(2);
      expect(w.kills[1]!.pid).toBe(second.pid);
    });

    it('input wakes it: a new process with --resume of the conversation; held input goes to the new process', async () => {
      const w = await asleep();
      const first = w.ptys.made[0]!;
      first.exit(0);
      await tick();
      w.s.input('hi\r');
      expect(w.ptys.made.length).toBe(2);
      const second = w.ptys.made[1]!;
      expect(argsOf(second.opts.args)).toContain(`--resume ${CONVERSATION}`);
      expect(sleepOf(w.s)).toBe('');
      expect(first.writes).toEqual([]);
      expect(second.writes).toEqual([]);
      // The new claude draws and goes quiet: the held text goes in, Enter apart from it.
      await settle(10);
      second.emit('claude is back\r\n');
      // Typed while claude is still coming up: held too, not written into a process that is not ready.
      w.s.input('more');
      expect(second.writes).toEqual([]);
      await settle(8000);
      expect(second.writes).toEqual(['hi', '\r', 'more']);
      expect(first.writes).toEqual([]);
      expect(w.s.info()).toMatchObject({ pid: second.pid });
      expect(w.s.info().asleep).toBe(undefined);
    });

    it('late output and a late exit of the replaced process change nothing', async () => {
      const w = await asleep();
      const first = w.ptys.made[0]!;
      first.exit(0);
      await tick();
      w.s.input('x');
      const second = w.ptys.made[1]!;
      second.emit('new screen\r\n');
      first.emit('OUTPUT OF THE DEAD PROCESS\r\n');
      first.exit(9);
      await settle(5000);
      const shown = await text(w.s);
      expect(shown).toContain('new screen');
      expect(shown).not.toContain('OUTPUT OF THE DEAD PROCESS');
      expect(w.exits).toEqual([]);
      expect(sleepOf(w.s)).toBe('');
      second.exit(1);
      await tick();
      expect(w.exits).toEqual([1]);
    });

    describe('what on the screen stops the sleep is looked for in the 40 bottom rows', () => {
      const PLATE = '2 background tasks running\r\nesc to cancel';
      const done = async (screen: string) => {
        const w = world(claude, 1);
        w.ptys.made[0]!.emit(screen);
        await settle();
        w.s.setState('done', 'hook');
        await settle(61000);
        w.s.maySleep(Date.now());
        return w;
      };

      it('the plate of background tasks ten rows above the bottom: the tab is not put to sleep', async () => {
        const w = await done(PLATE + '\r\n'.repeat(10));
        expect(w.kills).toEqual([]);
        expect(sleepOf(w.s)).toBe('');
      });

      it('the same plate 45 rows above the bottom is old output: the tab is put to sleep', async () => {
        const w = await done(PLATE + '\r\n'.repeat(45));
        expect(w.kills.length).toBe(1);
        expect(sleepOf(w.s)).toBe('going');
      });
    });

    it('the tree does not exit in time: the sleep is cancelled and held input goes to the same process', async () => {
      const w = await asleep();
      const first = w.ptys.made[0]!;
      w.s.input('typed while going to sleep\r');
      expect(first.writes).toEqual([]);
      await settle(60000);
      expect(sleepOf(w.s)).toBe('');
      expect(w.ptys.made.length).toBe(1);
      expect(first.writes).toEqual(['typed while going to sleep\r']);
      expect(w.logs.some((l) => l.includes('сон отменён'))).toBe(true);
    });
  });

  describe('signals wait in the inbox (plan 7.3): what is checked when a signal is applied', () => {
    const claude = {
      file: 'claude.exe',
      args: [],
      meta: { kind: 'claude', claudeSessionId: CONVERSATION },
      wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
    };
    const asleep = async () => {
      const w = world(claude, 1);
      w.s.setState('done', 'hook');
      await settle(61000);
      w.s.maySleep(Date.now());
      w.ptys.made[0]!.exit(0);
      await tick();
      expect(sleepOf(w.s)).toBe('asleep');
      return w;
    };

    it('pty output, the exit, the title and timers change nothing until they are applied', async () => {
      const w = world();
      const p = w.ptys.made[0]!;
      w.s.setRuns('claude');
      w.auto = false;
      p.emit('\x1b]0;◐ Claude Code\x07queued text\r\n');
      p.exit(5);
      expect(w.inbox.map((x) => x.what)).toEqual(['output', 'exit']);
      expect(w.exits).toEqual([]);
      w.drain();
      // The exit is applied after the output that came before it.
      expect(w.applied.slice(-2)).toEqual(['output', 'exit']);
      expect(w.exits).toEqual([5]);
      // The title is a callback of the screen parser: it becomes a signal too.
      await settle();
      // 'pid' — the number of the process became known while the test held the inbox: a signal as well.
      expect(w.inbox.map((x) => x.what)).toEqual(['pid', 'title']);
      expect(w.s.info().state).toBe('');
      w.drain();
      expect(w.s.info().state).toBe('working');
    });

    it('output of a process that was replaced while the signal waited is dropped', async () => {
      const w = await asleep();
      const first = w.ptys.made[0]!;
      w.auto = false;
      first.emit('LATE OUTPUT OF THE OLD PROCESS\r\n');
      first.exit(7);
      w.s.input('x');
      expect(w.ptys.made.length).toBe(2);
      w.drain();
      w.auto = true;
      expect(await text(w.s)).not.toContain('LATE OUTPUT OF THE OLD PROCESS');
      expect(w.exits).toEqual([]);
    });

    it('the number of a process that was replaced meanwhile: its wait ends, and nothing of the tab changes', async () => {
      const w = await asleep();
      // The second process: its number is not known yet when the tab falls asleep again and is woken again.
      const release = w.ptys.holdNextPid();
      w.s.input('\r');
      expect(w.ptys.made.length).toBe(2);
      const waitOfSecond = Effect.runPromise(Deferred.await(w.s.shell.pidKnown()));
      let ended = false;
      void waitOfSecond.then(() => (ended = true));
      await settle(30000);
      w.s.setState('done', 'hook');
      await settle(61000);
      w.s.maySleep(Date.now());
      w.ptys.made[1]!.exit(0);
      await tick();
      expect(sleepOf(w.s)).toBe('asleep');
      w.s.input('\r');
      expect(w.ptys.made.length).toBe(3);
      await settle(1000);
      const window = w.s.tab.spawnTo;
      const risen = w.logs.filter((l) => l.includes('claude поднялся')).length;
      expect(ended).toBe(false);
      // Now the number of the second process comes: a signal of a process that is not the tab's any more.
      await settle(5000);
      release();
      await settle(100);
      expect(ended).toBe(true);
      expect(w.s.tab.spawnTo).toBe(window);
      expect(w.logs.filter((l) => l.includes('claude поднялся')).length).toBe(risen);
      expect(w.s.info().pid).toBe(w.ptys.made[2]!.pid);
    });

    it('a timer dropped after its signal was queued does not fire: held input goes in once', async () => {
      const w = await asleep();
      w.s.input('hi\r');
      const second = w.ptys.made[1]!;
      await settle(10);
      second.emit('claude is back\r\n');
      await tick();
      // The look runs every 250 ms. Several of its signals wait in the inbox; the first one finds claude ready and drops
      // the timer, the rest must do nothing.
      w.auto = false;
      await settle(5000);
      expect(w.inbox.filter((x) => x.what === 'wake-look').length).toBeGreaterThan(3);
      w.drain();
      w.auto = true;
      await settle(2000);
      expect(w.logs.filter((l) => l.includes('claude готов к вводу')).length).toBe(1);
      expect(second.writes).toEqual(['hi', '\r']);
    });
  });

  describe('a Codex tab: the state follows the turn line on the screen', () => {
    const TURN = 'Working \x1b[2m(3s • \x1b[0m\x1b[1mesc\x1b[0m\x1b[2m to interrupt)\x1b[0m';
    const states = (w: ReturnType<typeof world>) =>
      w.events.filter((m) => m.ev === 'state').map((m) => [m.state, m.by]);

    it('the line stays for a second: working; the "interrupted" note in its place: done', async () => {
      const w = world({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });
      const p = w.ptys.made[0]!;
      p.emit(`\x1b[5;1H${TURN}`);
      await settle(600);
      // Seen for less than a second: no state yet.
      expect(states(w)).toEqual([]);
      await settle(1500);
      expect(states(w)).toEqual([['working', 'screen']]);
      p.emit('\x1b[5;1H\x1b[2K■ Conversation interrupted - tell the model what to do differently');
      await settle(1000);
      expect(states(w)).toEqual([
        ['working', 'screen'],
        ['done', 'screen'],
      ]);
    });

    it('the same words as plain text are not a turn', async () => {
      const w = world({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });
      w.ptys.made[0]!.emit('\x1b[5;1HWorking (3s • esc to interrupt)');
      await settle(5000);
      expect(states(w)).toEqual([]);
      // Half of the look is not enough: a dim bracket with a plain "esc", a bold "esc" with a plain bracket.
      const onlyDim = world({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });
      onlyDim.ptys.made[0]!.emit('\x1b[5;1HWorking \x1b[2m(3s • esc to interrupt)\x1b[0m');
      const onlyBold = world({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });
      onlyBold.ptys.made[0]!.emit('\x1b[5;1HWorking (3s • \x1b[1mesc\x1b[0m to interrupt)');
      await settle(5000);
      expect(states(onlyDim)).toEqual([]);
      expect(states(onlyBold)).toEqual([]);
    });

    it('the line goes away with no note: done after the output is quiet', async () => {
      const w = world({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });
      const p = w.ptys.made[0]!;
      p.emit(`\x1b[5;1H${TURN}`);
      await settle(2000);
      p.emit('\x1b[5;1H\x1b[2Kanswer text');
      await settle(4000);
      expect(states(w)).toEqual([['working', 'screen']]);
      await settle(3000);
      expect(states(w)).toEqual([
        ['working', 'screen'],
        ['done', 'screen'],
      ]);
    });

    it('OSC 9 of Codex: a question makes it waiting, the end of a turn done; a progress report is not ours', async () => {
      const w = world({ file: 'codex.exe', args: [], meta: { kind: 'codex', codexSessionId: CONVERSATION } });
      const p = w.ptys.made[0]!;
      p.emit('\x1b]9;4;1;50\x07');
      await settle(100);
      expect(states(w)).toEqual([]);
      p.emit('\x1b]9;Approval requested: run a command\x07');
      await settle(100);
      expect(states(w)).toEqual([['waiting', 'osc9']]);
      p.emit('\x1b]9;Agent turn complete\x07');
      await settle(100);
      expect(states(w)).toEqual([
        ['waiting', 'osc9'],
        ['done', 'osc9'],
      ]);
      expect(w.applied.filter((x) => x === 'osc9').length).toBe(2);
    });

    it('OSC 9 in a tab that is not Codex changes nothing', async () => {
      const w = world();
      w.ptys.made[0]!.emit('\x1b]9;Approval requested: run a command\x07');
      await settle(100);
      expect(states(w)).toEqual([]);
      expect(w.applied).not.toContain('osc9');
    });
  });

  it('the terminal question "who are you" (DA1) is answered once, and is not shown', async () => {
    const w = world();
    const p = w.ptys.made[0]!;
    const c = peer();
    w.s.attach(c, 1);
    await settle();
    // The question cut between two pieces of output.
    p.emit('before\x1b[');
    await tick();
    expect(p.writes).toEqual([]);
    p.emit('cafter');
    await tick();
    expect(p.writes).toEqual(['\x1b[?1;2c']);
    p.emit('\x1b[c');
    await tick();
    expect(p.writes).toEqual(['\x1b[?1;2c']);
    expect(await text(w.s)).toContain('beforeafter');
    // The window does not get the question the daemon answered: it would answer it a second time. A later question
    // is not the daemon's any more: it goes to the window as it is.
    const data = c.sent.filter((m) => m.ev === 'data').map((m) => m.data);
    expect(data.join('')).toBe('beforeafter\x1b[c');
  });

  describe('the alternate screen of an agent was scrolled not by the program', () => {
    const scrolled = async (o: Record<string, unknown>) => {
      const w = world(o);
      const p = w.ptys.made[0]!;
      p.emit('\x1b[?1049h\x1b[24;1Hlast row\n');
      await settle(100);
      return { w, p };
    };

    it('an agent tab: the pty is made one column narrower and back, the program draws the frame again', async () => {
      const { w, p } = await scrolled({ file: 'claude.exe', args: [], meta: { kind: 'claude' } });
      expect(p.resizes).toEqual([]);
      await settle(100);
      expect(p.resizes).toEqual([[79, 24]]);
      await settle(300);
      expect(p.resizes).toEqual([
        [79, 24],
        [80, 24],
      ]);
      expect(w.logs.filter((l) => l.includes('перерисовка')).length).toBe(1);
      expect(w.applied).toContain('scroll');
      // The size of the tab itself did not change.
      expect(w.s.info()).toMatchObject({ cols: 80, rows: 24 });
    });

    it('the normal screen of an agent scrolls as usual: nothing is resized', async () => {
      const w = world({ file: 'claude.exe', args: [], meta: { kind: 'claude' } });
      const p = w.ptys.made[0]!;
      p.emit('\x1b[24;1Hlast row\n\n\n');
      await settle(2000);
      expect(p.resizes).toEqual([]);
      expect(w.applied).not.toContain('scroll');
    });

    it('a plain terminal is left alone', async () => {
      const { p } = await scrolled({});
      await settle(2000);
      expect(p.resizes).toEqual([]);
    });

    it('the process has exited before the quiet time passed: nothing is resized', async () => {
      const { p } = await scrolled({ file: 'claude.exe', args: [], meta: { kind: 'claude' } });
      p.exit(0);
      await settle(2000);
      expect(p.resizes).toEqual([]);
    });
  });

  describe('the redraw jolt: the calm after it, and a process that refuses the size', () => {
    const CLAUDE = { file: 'claude.exe', args: [], meta: { kind: 'claude' } };

    it('a scroll between the two halves of a jolt, and soon after it, starts no second jolt; a later one does', async () => {
      const w = world(CLAUDE);
      const p = w.ptys.made[0]!;
      p.emit('\x1b[?1049h\x1b[24;1Hlast row\n');
      await settle(200);
      expect(p.resizes).toEqual([[79, 24]]);
      // The program draws its frame again, and that scrolls the screen: it is not a reason for one more jolt.
      p.emit('\n');
      await settle(400);
      p.emit('\n');
      await settle(600);
      expect(p.resizes).toEqual([
        [79, 24],
        [80, 24],
      ]);
      // Once the calm has passed, a scroll is a reason again.
      await settle(1000);
      p.emit('\n');
      await settle(700);
      expect(p.resizes).toEqual([
        [79, 24],
        [80, 24],
        [79, 24],
        [80, 24],
      ]);
    });

    it('the process refuses the narrower width: there is no way back to go', async () => {
      const w = world(CLAUDE);
      const p = w.ptys.made[0]!;
      let asked = 0;
      p.resize = () => {
        asked++;
        throw new Error('the process is gone');
      };
      p.emit('\x1b[?1049h\x1b[24;1Hlast row\n');
      await settle(2000);
      expect(asked).toBe(1);
      expect(w.logs.some((l) => l.includes('resize не прошёл'))).toBe(false);
    });

    it('the process refuses the size of a window: the log says so, the tab and its screen take the size', async () => {
      const w = world(CLAUDE);
      const p = w.ptys.made[0]!;
      p.resize = () => {
        throw new Error('the process is gone');
      };
      w.s.resize(100, 30);
      await settle(50);
      expect(w.logs.filter((l) => l.includes('resize не прошёл: the process is gone')).length).toBe(1);
      expect(w.s.info()).toMatchObject({ cols: 100, rows: 30 });
    });
  });

  describe('subscribers, reading the screen, the end of a tab', () => {
    const dataOf = (c: { sent: any[] }): string =>
      c.sent
        .filter((m) => m.ev === 'data')
        .map((m) => m.data)
        .join('');

    it('the same client subscribes again before its snapshot is ready: the first request is refused, the second answered', async () => {
      const w = world();
      const c = peer();
      w.ptys.made[0]!.emit('text\r\n');
      await tick();
      w.s.attach(c, 1);
      w.s.attach(c, 2);
      await settle();
      expect(c.replies.map((r) => [r.id, r.error ?? 'ok'])).toEqual([
        [1, 'подписка отменена'],
        [2, 'ok'],
      ]);
      expect(String(c.replies[1].snapshot)).toContain('text');
      expect(w.s.info().attached).toBe(1);
    });

    it('two subscribers get each piece once; one that left gets nothing more', async () => {
      const w = world();
      const p = w.ptys.made[0]!;
      const a = peer();
      const b = peer();
      w.s.attach(a, 1);
      w.s.attach(b, 2);
      await settle();
      p.emit('one');
      await tick();
      w.s.shell.detach(a);
      p.emit('two');
      await tick();
      expect(dataOf(a)).toBe('one');
      expect(dataOf(b)).toBe('onetwo');
      expect(w.s.info().attached).toBe(1);
    });

    it('output that comes while the snapshot is being made is held and sent after it, not lost and not twice', async () => {
      const w = world();
      const p = w.ptys.made[0]!;
      const c = peer();
      w.s.attach(c, 1);
      // Applied before xterm has finished the two passes of the snapshot.
      w.auto = false;
      p.emit('HELD');
      w.drain();
      w.auto = true;
      expect(c.sent).toEqual([]);
      await settle();
      const all = String(c.replies[0].snapshot) + dataOf(c);
      expect(all.split('HELD').length - 1).toBe(1);
      // The answer with the snapshot goes before any data.
      expect(c.replies.length).toBe(1);
    });

    it('the snapshot carries what the serializer leaves out: the scroll region and the cursor', async () => {
      const w = world();
      const c = peer();
      w.ptys.made[0]!.emit('\x1b[5;10r\x1b[7;3H');
      await tick();
      w.s.attach(c, 1);
      await settle();
      const snapshot = String(c.replies[0].snapshot);
      expect(snapshot.endsWith('\x1b[5;10r\x1b[7;3H')).toBe(true);
      expect(c.replies[0]).toMatchObject({ sid: w.s.sid, cols: 80, rows: 24 });
    });

    it('read: plain text by default, with colours when asked for ansi', async () => {
      const w = world();
      w.ptys.made[0]!.emit('\x1b[31mred\x1b[0m plain\r\n');
      await tick();
      const plain = w.s.read();
      const ansi = w.s.read('ansi');
      await settle();
      expect(await plain).toBe('red plain');
      expect(await ansi).toContain('\x1b[31mred');
    });

    it('finish writes the screen into the log file of the tab, when the tab has one', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-unit-'));
      try {
        const logPath = path.join(dir, 'deep', 'tab.log');
        const w = world({ meta: { logPath } });
        w.ptys.made[0]!.emit('first line\r\nsecond line\r\n');
        await tick();
        w.s.finish();
        await settle();
        expect(w.files.written.get(logPath)).toEqual(['first line', 'second line']);
        expect(w.logs.some((l) => l.includes('экран записан'))).toBe(true);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it('finish with a log path that is not absolute writes nothing', async () => {
      const w = world({ meta: { logPath: 'relative.log' } });
      w.s.finish();
      await settle();
      expect(w.logs.some((l) => l.includes('экран'))).toBe(false);
      expect(w.files.written.size).toBe(0);
    });

    it('the log file cannot be written: one line in the journal says why, the tab ends as usual', async () => {
      const logPath = path.join(os.tmpdir(), 'session-unit-log', 'tab.log');
      const w = world({ meta: { logPath } });
      w.files.failWrite = 'the disk is full';
      w.s.finish();
      await settle();
      expect(w.logs.filter((l) => l.includes('экран'))).toEqual([
        `терминал ${w.s.sid}: экран не записан в ${logPath}: the disk is full`,
      ]);
    });
  });

  describe('the number of a Codex conversation from its journals (t777)', () => {
    const OTHER = '11111111-2222-4333-8444-555555555555';
    const codex = () => world({ file: 'codex.exe', args: [], cwd: os.tmpdir(), meta: { kind: 'codex' } });
    const journal = (id: string, changed: number, cwd = os.tmpdir()) => ({
      meta: { id, timestamp: new Date(Date.now()).toISOString(), cwd },
      changed,
    });

    it('the first turn ended and SessionStart did not come: the journals are looked through once, from the start of the turn', async () => {
      const w = codex();
      const made = Date.parse(w.s.tab.desc.createdAt);
      w.files.journals.push(journal(CONVERSATION, Date.now()), journal(OTHER, made - 60000));
      w.ptys.made[0]!.emit('\x1b]9;Agent turn complete\x07');
      await settle(100);
      expect(w.files.looks).toEqual([made - 2000]);
      expect(w.s.tab.desc.meta.codexSessionId).toBe(CONVERSATION);
      expect(w.saves).toBeGreaterThan(0);
      w.ptys.made[0]!.emit('\x1b]9;Agent turn complete\x07');
      await settle(100);
      expect(w.files.looks.length).toBe(1);
    });

    it('a journal of another folder is not ours: no number', async () => {
      const w = codex();
      w.files.journals.push(journal(CONVERSATION, Date.now(), path.join(os.tmpdir(), 'another')));
      w.ptys.made[0]!.emit('\x1b]9;Agent turn complete\x07');
      await settle(100);
      expect(w.files.looks.length).toBe(1);
      expect(w.s.tab.desc.meta.codexSessionId).toBeUndefined();
    });

    it('the tab has its number: the journals are not looked at', async () => {
      const w = world({ file: 'codex.exe', args: [], meta: { kind: 'codex', codexSessionId: CONVERSATION } });
      w.ptys.made[0]!.emit('\x1b]9;Agent turn complete\x07');
      await settle(100);
      expect(w.files.looks).toEqual([]);
    });
  });

  // What the mutations of S7.9 left green: the interpreter of the commands and the facts it reads for a step.
  describe('the interpreter of the commands: what it reads and what it passes on', () => {
    const agent = {
      file: 'claude.exe',
      args: [],
      meta: { kind: 'claude', claudeSessionId: CONVERSATION },
      wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
    };
    const TURN = 'Working \x1b[2m(3s • \x1b[0m\x1b[1mesc\x1b[0m\x1b[2m to interrupt)\x1b[0m';
    const states = (w: ReturnType<typeof world>) =>
      w.events.filter((m) => m.ev === 'state').map((m) => [m.state, m.by]);
    /** A Claude tab that is "done" for longer than the threshold is being put to sleep. */
    const falling = async () => {
      const w = world(agent, 1);
      w.s.setState('done', 'hook');
      await settle(61000);
      return w;
    };

    it('a new tab: the time of its last input is the time it was opened; the start window is closed at once', () => {
      const w = world();
      expect(w.s.tab.inputAt).toBe(Date.now());
      expect(w.s.tab.spawnFrom).toBe(Date.now());
      expect(w.s.tab.spawnTo).toBe(Date.now());
    });

    it('a kill of the tree that fails is written into the journal, with what it was for', async () => {
      const w = await falling();
      w.killError = 'access denied';
      w.s.maySleep(Date.now());
      await tick();
      expect(w.kills.length).toBe(1);
      expect(w.logs.filter((l) => l.includes('taskkill упал')).length).toBe(1);
      expect(w.logs.find((l) => l.includes('taskkill упал'))).toContain('access denied');
    });

    it('held input reaches the new process through the rules of input: the time of the input is the time it went in', async () => {
      const w = await falling();
      w.s.maySleep(Date.now());
      w.ptys.made[0]!.exit(0);
      await tick();
      w.s.input('hi\r');
      const held = w.s.tab.inputAt;
      await settle(10);
      w.ptys.made[1]!.emit('claude is back\r\n');
      await settle(8000);
      expect(w.ptys.made[1]!.writes).toEqual(['hi', '\r']);
      expect(w.s.tab.inputAt).toBeGreaterThan(held);
    });

    it('claude that does not start at the wake-up: the journal has the reason in the words for a human', async () => {
      const w = await falling();
      w.s.maySleep(Date.now());
      w.ptys.made[0]!.exit(0);
      await tick();
      w.ptys.failNext('no such program');
      w.s.input('x');
      expect(w.logs.filter((l) => l.includes('claude не поднялся'))).toEqual([
        `терминал ${w.s.sid}: claude не поднялся: не запустился: no such program`,
      ]);
    });

    it('the look at the turn line is asked after the screen has taken what was written, not at once', async () => {
      const w = world({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });
      await tick();
      w.auto = false;
      w.ptys.made[0]!.emit(`\x1b[5;1H${TURN}`);
      w.drain();
      // The timer of the look comes due: its signal waits in the inbox.
      for (let i = 0; i < 100 && !w.inbox.length; i++) await settle(50);
      expect(w.inbox.map((x) => x.what)).toEqual(['busy-timer']);
      w.drain();
      // Applied: the screen is asked; the look itself is not in the inbox yet.
      expect(w.inbox).toEqual([]);
      await settle(5);
      expect(w.inbox.map((x) => x.what)).toEqual(['busy-look']);
    });

    it('a tab that is not in the list of the daemon any more: the look at the turn line changes nothing', async () => {
      const w = world({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });
      w.listed = false;
      w.ptys.made[0]!.emit(`\x1b[5;1H${TURN}`);
      await settle(2100);
      expect(states(w)).toEqual([]);
      const listed = world({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });
      listed.ptys.made[0]!.emit(`\x1b[5;1H${TURN}`);
      await settle(2100);
      expect(states(listed)).toEqual([['working', 'screen']]);
    });

    it('the number of a Codex conversation that another tab holds is not taken', async () => {
      const OTHER = '11111111-2222-4333-8444-555555555555';
      const w = world({ file: 'codex.exe', args: [], cwd: os.tmpdir(), meta: { kind: 'codex' } });
      w.others.push({ tab: { desc: { meta: { codexSessionId: CONVERSATION } } } } as unknown as TabHandle);
      const journal = (id: string) => ({
        meta: { id, timestamp: new Date(Date.now()).toISOString(), cwd: os.tmpdir() },
        changed: Date.now(),
      });
      w.files.journals.push(journal(CONVERSATION), journal(OTHER));
      w.ptys.made[0]!.emit('\x1b]9;Agent turn complete\x07');
      await settle(100);
      expect(w.s.tab.desc.meta.codexSessionId).toBe(OTHER);
    });

    it('the answer to DA1 for a process that takes no input any more is dropped, the tab goes on', async () => {
      const w = world();
      const p = w.ptys.made[0]!;
      await tick();
      w.auto = false;
      (p as unknown as { write: (d: string) => void }).write = () => {
        throw new Error('the pipe is closed');
      };
      p.emit('before\x1b[cafter');
      expect(() => w.drain()).not.toThrow();
      w.auto = true;
      expect(await text(w.s)).toContain('beforeafter');
    });
  });

  it('finish stops the timers: nothing fires after it', async () => {
    const w = world();
    w.ptys.made[0]!.emit('text\r\n');
    await settle();
    w.s.finish();
    const events = w.events.length;
    const logs = w.logs.length;
    await settle(120000);
    expect(w.events.length).toBe(events);
    expect(w.logs.length).toBe(logs);
  });

  it('the tab is over and its lifetime is closed: a timer that was still running never comes', async () => {
    const w = world(
      {
        file: 'claude.exe',
        args: [],
        meta: { kind: 'claude', claudeSessionId: CONVERSATION },
        wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
      },
      1,
    );
    w.s.setState('done', 'hook');
    await settle(61000);
    // The tree is being killed, the exit has not come: the timer of a stuck sleep is running.
    w.s.maySleep(Date.now());
    expect(sleepOf(w.s)).toBe('going');
    expect(w.timers.names()).toEqual(['sleep-stuck']);
    // What the daemon does when a tab is over: finish, then the Scope of the tab is closed (test/domain/tab-runtime).
    w.s.finish();
    w.timers.stopAll();
    const applied = w.applied.length;
    const logs = w.logs.length;
    await settle(120000);
    expect(w.applied.slice(applied)).toEqual([]);
    expect(w.logs.length).toBe(logs);
  });

  it('the lifetime of the tab is closed while the process runs: the tree of the process is killed', async () => {
    const w = world();
    expect([...w.releases.keys()]).toEqual(['pty']);
    await w.releases.get('pty')!();
    expect(w.kills.map((k) => k.sid)).toEqual([w.s.sid]);
    expect(w.kills[0]!.pid).toBe(w.ptys.made[0]!.pid);
  });

  it('the lifetime of the tab is closed after the process has exited: nothing is killed', async () => {
    const w = world();
    w.ptys.made[0]!.exit(0);
    await tick();
    await w.releases.get('pty')!();
    expect(w.kills).toEqual([]);
  });

  it('a new number of the conversation is saved; while the daemon is stopping it is told but not saved', () => {
    const w = world({ file: 'claude.exe', meta: { kind: 'claude' } });
    w.s.onHook('claude', { hook_event_name: 'Stop', session_id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' });
    expect(w.saves).toBe(1);
    w.stopping = true;
    w.s.onHook('claude', { hook_event_name: 'Stop', session_id: 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb' });
    expect(w.saves).toBe(1);
    expect(w.s.desc.meta.claudeSessionId).toBe('bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb');
    expect(w.events.filter((e) => e.ev === 'updated')).toHaveLength(2);
  });
});

describe('the record of a tab lives in the map of the daemon (plan 03 S6b)', () => {
  it('is there from the start, and every step puts the next record back', () => {
    const w = world();
    expect([...w.tabs.keys()]).toEqual([w.h.sid]);
    expect(w.tabs.get(w.h.sid)).toBe(w.h.tab);
    const before = w.h.tab;
    w.h.send({ _tag: 'Resize', cols: 100, rows: 40 });
    expect(w.tabs.get(w.h.sid)).not.toBe(before);
    expect(w.tabs.get(w.h.sid)).toBe(w.h.tab);
    expect(w.tabs.get(w.h.sid)!.cols).toBe(100);
    // The record that was there is not changed: a step makes a new one.
    expect(before.cols).toBe(80);
  });

  it('a tab that did not start leaves no record', () => {
    expect(() => world({}, 0, 'no such program')).toThrow('no such program');
    expect(lastTabs.size).toBe(0);
  });

  it('a tab that is over leaves the map; what still reads it sees the record as it was left, and a late step goes there', () => {
    const w = world();
    const last = w.h.tab;
    w.h.over();
    expect(w.tabs.size).toBe(0);
    expect(w.h.tab).toBe(last);
    expect(w.h.info().sid).toBe(w.h.sid);
    w.h.send({ _tag: 'Resize', cols: 100, rows: 40 });
    expect(w.tabs.size).toBe(0);
    expect(w.h.tab.cols).toBe(100);
  });
});
