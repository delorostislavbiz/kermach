// MainRuntime (main/runtime.ts, Migration 04 S7, docs/main-design.md §4.1, decisions 11 and 12 of
// docs/answers-04-s2.md): made before `ready` with layers that call no Electron API, Electron services after `ready`,
// and the close in two phases.
import fs from 'node:fs';
import path from 'node:path';
import { Context, Effect, Layer } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import { AppScope, MainLog, makeMainRuntime } from '../../main/runtime.ts';

const MAIN = path.join(import.meta.dirname, '..', '..', 'main');
const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

class Probe extends Context.Service<Probe, { readonly n: number }>()('test/Probe') {}

describe('MainRuntime', () => {
  it('builds nothing until it is used', async () => {
    let built = 0;
    const extra = Layer.effect(
      Probe,
      Effect.sync(() => ({ n: ++built })),
    );
    const mr = makeMainRuntime({ log: () => {}, dataDir: 'x', extra });
    expect(built).toBe(0);
    expect(mr.runtime.runSync(Effect.map(Probe, (p) => p.n))).toBe(1);
    expect(mr.runtime.runSync(Effect.map(Probe, (p) => p.n))).toBe(1);
    mr.dispose();
  });

  it('acquires an Electron service only after ready, on the same services', async () => {
    const lines: string[] = [];
    const mr = makeMainRuntime({ log: (m) => lines.push(m), dataDir: 'x' });
    let built = 0;
    const electron = Layer.effect(
      Probe,
      Effect.map(MainLog, (l) => {
        l.log('electron service built');
        return { n: ++built };
      }),
    );
    expect(() => mr.afterReady(electron)).toThrow(/after ready/);
    expect(built).toBe(0);
    mr.markReady();
    const rt = mr.afterReady(electron);
    await rt.runPromise(Effect.map(Probe, (p) => p.n));
    // The base service is the runtime's own: the log it was made with.
    const log = await rt.runPromise(MainLog);
    expect(log).toBe(mr.runtime.runSync(MainLog));
    expect(lines).toEqual(['electron service built']);
    mr.dispose();
  });

  it('phase 1 closes the pollers and nothing else; with no poller it gives no wait', async () => {
    const quiet = makeMainRuntime({ log: () => {}, dataDir: 'x' });
    expect(quiet.closePollers()).toBeNull();
    quiet.dispose();

    const mr = makeMainRuntime({ log: () => {}, dataDir: 'x' });
    const ended: string[] = [];
    mr.forkPoller(Effect.onInterrupt(Effect.never, () => Effect.sync(() => ended.push('poller'))));
    mr.runtime.runSync(
      Effect.flatMap(AppScope, ({ scope }) =>
        Effect.forkIn(
          Effect.onInterrupt(Effect.never, () => Effect.sync(() => ended.push('app'))),
          scope,
        ),
      ),
    );
    await turn();
    const wait = mr.closePollers();
    expect(wait).not.toBeNull();
    await wait;
    expect(ended).toEqual(['poller']);
    // Once only.
    expect(mr.closePollers()).toBeNull();
    // Phase 2: the rest, not awaited by its caller.
    mr.dispose();
    mr.dispose();
    for (let i = 0; i < 5 && ended.length < 2; i++) await turn();
    expect(ended).toEqual(['poller', 'app']);
  });

  it('imports no Electron: the runtime is made before ready (decision 11)', () => {
    // The runtime and every module it imports, directly or through another (the layers made before ready). A service
    // that needs Electron is acquired by afterReady(), and is not imported by these. Which modules of main may import
    // Electron at all is test/unit/main-layers.test.mts (Migration 04 S8: the rest of main becomes TypeScript).
    const code = (f: string): string => fs.readFileSync(path.join(MAIN, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const files: string[] = [];
    for (const todo = ['runtime.ts']; todo.length;) {
      const f = todo.pop() as string;
      if (files.includes(f)) continue;
      files.push(f);
      for (const m of code(f).matchAll(/^\s*import\s+(?!type\s)[^'";]*?from\s+'\.\/([\w-]+\.ts)'/gm))
        todo.push(m[1] as string);
    }
    expect(files).toContain('main-clock.ts');
    expect(files).toContain('processes.ts');
    for (const f of files) expect(code(f), f).not.toMatch(/['"]electron['"]/);
    // What they load outside main/ (daemon/protocol.js, platform.js, client.js) does not require Electron either.
    for (const f of ['protocol.js', 'platform.js', 'client.js']) {
      const text = fs.readFileSync(path.join(MAIN, '..', 'daemon', f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
      expect(text, f).not.toMatch(/require\(['"]electron['"]\)/);
    }
  });
});
