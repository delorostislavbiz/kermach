// divergence: D-020 (docs/main-design.md §6.8): the `codexHook` request of a new Codex tab has a 15 s limit. A daemon that never
// answers it kept the tab from opening forever; now the tab opens at 15 s without the hook flags.
// The real wire clients (daemon/client.js and main/daemon-wire.ts) on a socket that records what they write.
import './test-names.ts';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { askCodexHook, CODEX_HOOK_MS } from '../../main/codex-hook.ts';
import { DaemonClient } from '../../main/daemon-wire.ts';

const load = createRequire(import.meta.url);
const legacy = load('../../daemon/client.js');

/** A socket that records what the client writes; the daemon behind it never answers unless the test feeds it. */
class FakeSocket extends EventEmitter {
  destroyed = false;
  readonly written: string[] = [];
  setEncoding(): this {
    return this;
  }
  write(data: string): boolean {
    this.written.push(data);
    return true;
  }
  end(): this {
    return this;
  }
  destroy(): this {
    this.destroyed = true;
    return this;
  }
}

const CLIENTS = {
  'daemon/client.js': (s: FakeSocket) => new legacy.DaemonClient(s as any),
  'main/daemon-wire.ts': (s: FakeSocket) => new DaemonClient(s as any),
};
const ASK = { file: 'C:\\codex\\codex.exe', pre: ['--x'], cwd: 'C:\\p', again: false };

/** The state of a promise without awaiting it. */
function track<T>(p: Promise<T>) {
  const t: { done: boolean; value?: T } = { done: false };
  void p.then((v) => {
    t.done = true;
    t.value = v;
  });
  return t;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the limit', () => {
  it('is ANSWER_MS of daemon/client.js', () => {
    expect(CODEX_HOOK_MS).toBe(legacy.ANSWER_MS);
    expect(CODEX_HOOK_MS).toBe(15000);
  });
});

describe.each(Object.entries(CLIENTS))('codexHook over %s', (_name, make) => {
  it('a daemon that never answers: the tab gets no hook flags at 15 s, not before', async () => {
    const s = new FakeSocket();
    const c = make(s);
    c.codexHookArgs = ['-c', 'hooks=1'];
    const r = track(askCodexHook(c, ASK));
    expect(s.written).toEqual([
      '{"id":1,"cmd":"codexHook","file":"C:\\\\codex\\\\codex.exe","pre":["--x"],"cwd":"C:\\\\p","again":false}\n',
    ]);
    await vi.advanceTimersByTimeAsync(14999);
    expect(r.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.done).toBe(true);
    // A timeout is a failure like any other: no flags, and the last known check stays (no `check`).
    expect(r.value).toEqual({ args: [] });
  });

  it('an answer: its flags and its check', async () => {
    const s = new FakeSocket();
    const c = make(s);
    c.codexHookArgs = ['-c', 'hooks=1'];
    const r = track(askCodexHook(c, ASK));
    s.emit('data', '{"id":1,"ok":true,"args":["-c","a"],"check":{"state":"ok"}}\n');
    await vi.advanceTimersByTimeAsync(0);
    expect(r.value).toEqual({ args: ['-c', 'a'], check: { state: 'ok' } });
  });

  it('an old daemon that does not know the command: the flags from hello', async () => {
    const s = new FakeSocket();
    const c = make(s);
    c.codexHookArgs = ['-c', 'hooks=1'];
    const r = track(askCodexHook(c, ASK));
    s.emit('data', '{"id":1,"ok":false,"error":"неизвестная команда: codexHook"}\n');
    await vi.advanceTimersByTimeAsync(0);
    expect(r.value).toEqual({ args: ['-c', 'hooks=1'] });
  });
});
