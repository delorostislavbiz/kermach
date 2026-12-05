// The shell of a tab (domain/TabShell.ts) on its own, with a screen and a process that can be made to fail: the
// paths the tests of a whole tab do not reach — a snapshot that cannot be taken, a client that is gone, a read that
// fails, a write to a process that has exited.
import { describe, expect, it } from 'vite-plus/test';
import { makeTabShell, type Peer } from '../../../daemon/next/domain/TabShell.ts';
import type { PtyHandle, PtySpawn } from '../../../daemon/next/infra/Pty.ts';
import { liveScreens, type ScreenApi } from '../../../daemon/next/infra/Screen.ts';
import type { ProcessTreeApi } from '../../../daemon/next/infra/ProcessTree.ts';

function world() {
  const w = {
    /** The callbacks of the empty writes of the screen, in order: the test runs them. */
    afters: [] as (() => void)[],
    logs: [] as string[],
    /** Set to make the snapshot or the rows of the screen fail. */
    snapshotFails: '',
    linesFail: '',
    /** The process has exited: a write to it throws. */
    dead: false,
    pass: (): void => w.afters.shift()?.(),
  };
  // The real adapter of the screen (infra/Screen.ts) over a terminal that can be made to fail: the snapshot with what
  // follows it and the read are operations of the adapter (plan 03 S6), the shell tells the window what came of them.
  const ROWS = ['first', 'second', '', ''];
  class Terminal {
    rows = 24;
    cols = 80;
    unicode = { activeVersion: '' };
    parser = { registerOscHandler: () => {} };
    _core = {
      _bufferService: { scroll: () => {} },
      buffer: { scrollTop: 0, scrollBottom: 23, savedX: 0, savedY: 0, x: 0, y: 0 },
      coreService: { decPrivateModes: { origin: false } },
    };
    buffer = {
      active: {
        get length() {
          if (w.linesFail) throw new Error(w.linesFail);
          return ROWS.length;
        },
        getLine: (i: number) => ({ translateToString: () => ROWS[i] }),
      },
    };
    loadAddon() {}
    onTitleChange() {}
    write(_d: string, done?: () => void) {
      if (done) w.afters.push(done);
    }
    dispose() {}
  }
  class SerializeAddon {
    serialize() {
      if (w.snapshotFails) throw new Error(w.snapshotFails);
      return 'SNAPSHOT';
    }
  }
  const screen: ScreenApi = liveScreens({ Terminal, Unicode11Addon: class {}, SerializeAddon }).make({
    cols: 80,
    rows: 24,
    scrollback: 100,
    onTitle: () => {},
    onOsc9: () => false,
    onScroll: () => {},
    log: (l) => void w.logs.push(l),
  });
  const handle: PtyHandle = {
    pid: 7,
    exited: false,
    pidReady: Promise.resolve({ pid: 7, at: 1 }),
    write: () => {
      if (w.dead) throw new Error('the process has exited');
    },
    resize: () => {},
    kill: () => {},
    onData: () => {},
    onExit: () => {},
  };
  const shell = makeTabShell({
    sid: 'S',
    pty: { spawn: () => handle },
    screen,
    tree: { kill: () => Promise.resolve() } as unknown as ProcessTreeApi,
    log: (l) => void w.logs.push(l),
    post: () => {},
    onClose: () => {},
    window: () => ({ from: 1, to: 2 }),
    size: () => ({ cols: 80, rows: 24 }),
  });
  shell.start({} as PtySpawn, 1);
  return { ...w, w, shell };
}

const peer = (failThrows = '') => {
  const p = {
    sent: [] as unknown[],
    replies: [] as unknown[],
    fails: [] as unknown[],
    send: (m: unknown) => void p.sent.push(m),
    reply: (id: unknown, extra?: object) => void p.replies.push({ id, ...extra }),
    fail: (id: unknown, error: string) => {
      p.fails.push([id, error]);
      if (failThrows) throw new Error(failThrows);
    },
  };
  return p as Peer & typeof p;
};

describe('attach', () => {
  it('output that comes between the two passes of the screen is held and sent right after the snapshot', () => {
    const { shell, w } = world();
    const p = peer();
    shell.attach(p, 5);
    shell.output('before the first pass');
    w.pass();
    shell.output('held');
    expect(p.sent).toEqual([]);
    w.pass();
    expect(p.replies).toEqual([{ id: 5, sid: 'S', snapshot: 'SNAPSHOT', cols: 80, rows: 24 }]);
    expect(p.sent).toEqual([{ ev: 'data', sid: 'S', data: 'held' }]);
    shell.output('after');
    expect(p.sent).toEqual([
      { ev: 'data', sid: 'S', data: 'held' },
      { ev: 'data', sid: 'S', data: 'after' },
    ]);
  });

  it('the snapshot cannot be taken: a line in the journal, the client is refused and is not a subscriber', () => {
    const { shell, w } = world();
    const p = peer();
    w.snapshotFails = 'the screen is broken';
    shell.attach(p, 5);
    w.pass();
    w.pass();
    expect(p.replies).toEqual([]);
    expect(p.fails).toEqual([[5, 'снимок не снят']]);
    expect(w.logs).toEqual([
      expect.stringMatching(/^терминал S: снимок для подписки не отправлен: Error: the screen is broken/),
    ]);
    expect(shell.attached()).toBe(0);
    shell.output('later');
    expect(p.sent).toEqual([]);
  });

  it('the client is gone too: the refusal that cannot be sent does not stop the screen', () => {
    const { shell, w } = world();
    const p = peer('the connection is closed');
    w.snapshotFails = 'the screen is broken';
    shell.attach(p, 5);
    w.pass();
    expect(() => w.pass()).not.toThrow();
    expect(p.fails).toEqual([[5, 'снимок не снят']]);
    expect(shell.attached()).toBe(0);
  });

  it('detached before the snapshot is taken: the request is refused, no snapshot, the screen goes on', () => {
    const { shell, w } = world();
    const p = peer();
    shell.attach(p, 5);
    w.pass();
    shell.detach(p);
    expect(() => w.pass()).not.toThrow();
    expect(p.replies).toEqual([]);
    expect(p.fails).toEqual([[5, 'подписка отменена']]);
    expect(w.logs).toEqual([]);
    shell.output('later');
    expect(p.sent).toEqual([]);
  });

  it('the held output cannot be sent after the snapshot: a line in the journal, no refusal, the client stays', () => {
    const { shell, w } = world();
    const p = peer();
    let broken = true;
    const sent: unknown[] = [];
    p.send = (m: unknown) => {
      if (broken) throw new Error('the socket is full');
      sent.push(m);
    };
    shell.attach(p, 5);
    w.pass();
    shell.output('held');
    w.pass();
    expect(p.replies).toEqual([{ id: 5, sid: 'S', snapshot: 'SNAPSHOT', cols: 80, rows: 24 }]);
    expect(p.fails).toEqual([]);
    expect(w.logs).toEqual([
      expect.stringMatching(/^терминал S: снимок для подписки не отправлен: Error: the socket is full/),
    ]);
    expect(shell.attached()).toBe(1);
    broken = false;
    shell.output('after');
    expect(sent).toEqual([{ ev: 'data', sid: 'S', data: 'after' }]);
  });
});

describe('read', () => {
  it('gives the rows without the empty ones at the end', async () => {
    const { shell, w } = world();
    const text = shell.read();
    w.pass();
    expect(await text).toBe('first\nsecond');
  });

  it('the screen cannot be read: a line in the journal and the read fails', async () => {
    const { shell, w } = world();
    w.linesFail = 'the buffer is gone';
    const text = shell.read();
    w.pass();
    await expect(text).rejects.toThrow('the buffer is gone');
    expect(w.logs).toEqual([expect.stringMatching(/^терминал S: вывод не прочитан: Error: the buffer is gone/)]);
  });
});

describe('a write to a process that has exited', () => {
  it('throws for an ordinary write and is dropped for the quiet one', () => {
    const { shell, w } = world();
    w.dead = true;
    expect(() => shell.write('x')).toThrow('the process has exited');
    expect(() => shell.writeQuiet('x')).not.toThrow();
  });
});
