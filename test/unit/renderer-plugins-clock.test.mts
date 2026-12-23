// When the 500 ms of the first terminal request begin on the new project page (#339, docs/answers-05-s8-close.md §3):
// once `plugins:list` is asked, the settings are read and the browser's tag has run or failed. The real area of
// the terminals runs here (terminal/area.ts, P37): the page asks for its first list when the area has told its size. Only
// the measuring is made up. The test plays the places over a fake bridge: they start the loader only when `project:info`
// has answered (plugins/places.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Raw } from '../../renderer/next/src/adapter/raw.ts';
import type { HostPage } from '../../renderer/next/src/plugins/host.ts';

vi.mock('../../renderer/next/src/terminal/fit.ts', () => ({ measureTerminal: () => null }));

type Script = { src: string; dataset: Record<string, string>; onload?: () => void; onerror?: () => void };
type Settings = { plugins: Record<string, unknown> } | null;

const PROJECT = { id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' };
const PLUGIN = { id: 'roadmap', url: 'kermach-app://app/plugins/roadmap/window.js' };

/** The loader fresh for each test, the page it writes in and what happened, in order. */
const world = async (
  more: { infoAfter?: number | null; browser?: boolean; settings?: Settings; list?: () => Promise<unknown> } = {},
) => {
  vi.resetModules();
  const { startPlugins } = await import('../../renderer/next/src/plugins/loader.ts');
  const { TermArea } = await import('../../renderer/next/src/terminal/area.ts');
  const { Effect, Stream } = await import('effect');
  const { Mount } = await import('effect/ui');
  const seen: string[] = [];
  const tags: Script[] = [];
  const doc = {
    currentScript: null,
    createElement: () => ({ src: '', dataset: {} }) as Script,
    getElementById: () => null,
    body: { appendChild: (s: Script) => void tags.push(s) },
  };
  const win = { addEventListener: () => undefined, removeEventListener: () => undefined };
  const raw = {
    log: () => undefined,
    plugins: { list: () => (seen.push('plugins:list'), (more.list ?? (() => Promise.resolve([PLUGIN])))()) },
    project: {
      info: () => new Promise((r) => void (more.infoAfter !== null && setTimeout(r, more.infoAfter ?? 0, PROJECT))),
    },
  } as unknown as Raw;
  let now: Settings = more.settings === undefined ? { plugins: {} } : more.settings;
  const subs = new Set<(s: Settings) => void>();
  const refusals = new Set<(why: string) => void>();
  // The area: the first `term:list` of the page goes when it has told its size.
  vi.stubGlobal('document', { fonts: { load: () => Promise.resolve([]), check: () => true } });
  Effect.runFork(
    Effect.scoped(
      Mount.run(TermArea, {
        node: {} as never,
        args: { ready: true, font: 14, theme: {} },
        changes: Stream.never,
        send: () => Effect.sync(() => void seen.push('term:list')),
      }),
    ),
  );
  // The places: the loader starts with the project.
  void raw.project.info().then(() => {
    startPlugins(
      raw,
      { project: PROJECT } as unknown as HostPage,
      { document: doc as never, window: win as never },
      {
        now: () => now,
        subscribe: (cb) => (subs.add(cb), () => void subs.delete(cb)),
        failure: (cb) => (refusals.add(cb), () => void refusals.delete(cb)),
      },
      more.browser ? ({} as never) : undefined,
    );
  });
  const tag = (part: string) => {
    const s = tags.find((t) => t.src.includes(part));
    if (!s) throw new Error(`no tag ${part}`);
    return s;
  };
  return {
    seen,
    /** The clock goes on; then the area, whose steps go by `setImmediate`, does what it can without the clock. */
    wait: async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    },
    loads: (part: string) => (seen.push(`${part} ran`), tag(part).onload?.()),
    fails: (part: string) => tag(part).onerror?.(),
    read: (s: Settings) => {
      now = s;
      for (const cb of subs) cb(s);
    },
    /** `settings:get` is refused: no settings come. */
    refused: () => {
      for (const cb of refusals) cb('refused');
    },
  };
};

describe('renderer/next: when the 500 ms of the first terminal request begin (#339)', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('project:info answers after 600 ms: the first term:list comes after the tags of the plugins', async () => {
    const w = await world({ infoAfter: 600 });
    await w.wait(700);
    w.loads('roadmap');
    await w.wait(0);
    expect(w.seen).toEqual(['plugins:list', 'roadmap ran', 'term:list']);
  });

  it('a window whose project never comes asks for no terminals', async () => {
    const w = await world({ infoAfter: null });
    await w.wait(60_000);
    expect(w.seen).toEqual([]);
  });

  it('a plugin that hangs holds the terminals 500 ms from the start of the clock', async () => {
    const w = await world({ infoAfter: 600 });
    await w.wait(600 + 499);
    expect(w.seen).toEqual(['plugins:list']);
    await w.wait(1);
    expect(w.seen).toEqual(['plugins:list', 'term:list']);
  });

  it('the clock does not begin before the settings are read', async () => {
    const w = await world({ settings: null });
    await w.wait(5000);
    expect(w.seen).toEqual(['plugins:list']);
    w.read({ plugins: {} });
    await w.wait(499);
    expect(w.seen).toEqual(['plugins:list']);
    await w.wait(1);
    expect(w.seen).toEqual(['plugins:list', 'term:list']);
  });

  // divergence: D-061
  it('a refused settings:get: the window still asks for its terminals, 500 ms after the refusal', async () => {
    const w = await world({ settings: null });
    await w.wait(100);
    w.refused();
    await w.wait(499);
    expect(w.seen).toEqual(['plugins:list']);
    await w.wait(1);
    expect(w.seen).toEqual(['plugins:list', 'term:list']);
  });

  it("the clock begins when the browser's tag has run", async () => {
    const w = await world({ browser: true });
    await w.wait(400);
    w.loads('browser');
    await w.wait(499);
    expect(w.seen).toEqual(['plugins:list', 'browser ran']);
    await w.wait(1);
    expect(w.seen).toEqual(['plugins:list', 'browser ran', 'term:list']);
  });

  it("the browser's tag fails: the clock begins at once", async () => {
    const w = await world({ browser: true });
    await w.wait(100);
    w.fails('browser');
    await w.wait(500);
    expect(w.seen).toEqual(['plugins:list', 'term:list']);
  });

  // divergence: D-062
  it("the browser's tag never answers: the window still asks for its terminals, 1 s after the list", async () => {
    const w = await world({ browser: true });
    await w.wait(999);
    expect(w.seen).toEqual(['plugins:list']);
    await w.wait(1);
    expect(w.seen).toEqual(['plugins:list', 'term:list']);
  });
});
