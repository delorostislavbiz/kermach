// A fake terminal process for unit tests of the domain (plan 7.2): what was spawned and written is recorded, output and
// exit are sent by the test.
import type { PtyApi, PtyHandle, PtySpawn } from '../../../daemon/next/infra/Pty.ts';

export interface FakePty extends PtyHandle {
  readonly opts: PtySpawn;
  readonly writes: string[];
  readonly resizes: [number, number][];
  killed: boolean;
  /** Output of the process. */
  emit: (d: string) => void;
  /** The process ends: `exited` first (as node-pty knows the code early), then the exit event. */
  exit: (code: number) => void;
  /** The process is gone and its exit event does not come. */
  vanish: () => void;
}

export function fakePtys(): {
  api: PtyApi;
  made: FakePty[];
  failNext: (message: string) => void;
  /** The number of the next process becomes known only when the returned function is called. */
  holdNextPid: () => () => void;
  /** The wait for the number of the next process fails when the returned function is called. */
  breakNextPid: () => (message: string) => void;
} {
  const made: FakePty[] = [];
  let fail = '';
  let held: Promise<void> | null = null;
  let nextPid = 4000;
  const api: PtyApi = {
    spawn: (opts) => {
      if (fail) {
        const message = fail;
        fail = '';
        throw new Error(message);
      }
      // As the real node-pty on Windows (recorded from legacy: test/golden/transcripts/crooked.json, «create: file is
      // a number», «create: an argument is a number»): a program or an argument that is not a text is refused.
      if (typeof opts.file !== 'string') throw new TypeError('arg.indexOf is not a function');
      const args: readonly unknown[] = Array.isArray(opts.args) ? opts.args : [];
      const bad = args.findIndex((a) => typeof a !== 'string');
      if (bad >= 0) throw new Error(`args[${bad}] must be a string (not a undefined)`);
      const onData: ((d: string) => void)[] = [];
      const onExit: ((code: number) => void)[] = [];
      const pid = ++nextPid;
      let exited = false;
      const p: FakePty = {
        opts,
        pid,
        get exited() {
          return exited;
        },
        pidReady: (held ?? Promise.resolve()).then(() => ({ pid, at: Date.now() })),
        writes: [],
        resizes: [],
        killed: false,
        write: (d) => void p.writes.push(d),
        resize: (cols, rows) => void p.resizes.push([cols, rows]),
        kill: () => {
          p.killed = true;
        },
        onData: (cb) => void onData.push(cb),
        onExit: (cb) => void onExit.push(cb),
        emit: (d) => {
          for (const cb of onData) cb(d);
        },
        vanish: () => {
          exited = true;
        },
        exit: (code) => {
          exited = true;
          for (const cb of onExit) cb(code);
        },
      };
      held = null;
      made.push(p);
      return p;
    },
  };
  return {
    api,
    made,
    failNext: (message) => (fail = message),
    holdNextPid: () => {
      let release = (): void => {};
      held = new Promise<void>((r) => (release = r));
      return release;
    },
    breakNextPid: () => {
      let fail = (_message: string): void => {};
      held = new Promise<void>((_r, reject) => (fail = (message) => reject(new Error(message))));
      return fail;
    },
  };
}
