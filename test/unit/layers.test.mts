// The layers of the next daemon (plan 03 S7.8, docs/answers-03-s7.md §1): the file system and the xterm terminal are
// touched in `infra/` only. The rules (`core/`), the tab and the hooks (`domain/`) and the daemon program get them as
// services. `main.ts` is the wiring: it loads the modules and gives them to infra.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NEXT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'daemon', 'next');
const files = (dir: string): string[] =>
  fs
    .readdirSync(path.join(NEXT, dir), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts'))
    .map((e) => path.join(dir, e.name).replace(/\\/g, '/'));
/** The code of a file without its comments. */
const code = (file: string): string =>
  fs
    .readFileSync(path.join(NEXT, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const OUTSIDE = [...files('core'), ...files('domain'), ...files('.').filter((f) => f !== 'main.ts')];
const hits = (re: RegExp): string[] => OUTSIDE.filter((f) => re.test(code(f)));

/**
 * The uses of `gate` and `quiet` (infra/safe.ts) outside `infra/`, each with its reason (docs/answers-03-s6.md §4,
 * line 4). They are not a general way out of "no promise by hand, no empty catch": a new use fails this test until
 * its reason is written here.
 */
const SAFE_USES: Record<string, string> = {
  'domain/TabShell.ts: writeQuiet: (data) => quiet(() => proc().write(data)),':
    'an answer to a terminal request (DA1) for a process that may have exited already',
  "domain/TabShell.ts: if (!taken) quiet(() => peer.fail(reqId, 'снимок не снят'));":
    'the refusal goes to a window that may have closed its connection',
  'domain/TabShell.ts: const text = gate<string>();':
    'the text of the screen comes from a callback of the screen; the command read waits for it',
};

describe('outside infra/', () => {
  it('there are files to look at', () => {
    expect(OUTSIDE.length).toBeGreaterThan(25);
    expect(OUTSIDE).toContain('domain/Tab.ts');
    expect(OUTSIDE).toContain('core/update.ts');
    expect(OUTSIDE).toContain('core/hook-talk.ts');
    expect(OUTSIDE).toContain('domain/TabShell.ts');
  });

  it('nothing imports the file system', () => {
    expect(hits(/from 'node:fs'|from 'fs'|require\('(node:)?fs'\)|from 'node:fs\/promises'/)).toEqual([]);
  });

  // Plan 03 §7, line 1 of the definition of done.
  it('no timer of the platform: time is the clock of the daemon and the timers of a tab', () => {
    expect(hits(/\bsetTimeout\b|\bsetInterval\b|\bsetImmediate\b/)).toEqual([]);
  });

  it('no promise made by hand', () => {
    expect(hits(/new Promise\b|Promise\.withResolvers/)).toEqual([]);
  });

  it('no empty catch (a comment inside does not fill it)', () => {
    expect(hits(/catch\s*(\([^)]*\))?\s*\{\s*\}/)).toEqual([]);
  });

  it('nothing touches an xterm terminal: no module of it, no `term`, no buffer, no internals', () => {
    expect(hits(/@xterm\/|\.term\b|\.buffer\.active|\._core\b|translateToString|getNullCell/)).toEqual([]);
  });
});

describe('core/', () => {
  // docs/answers-03-s6.md §6: the pure core does not depend on the runtime.
  it('takes nothing from Effect but Schema', () => {
    const imports = files('core').flatMap((f) =>
      [...code(f).matchAll(/import\s+(type\s+)?([^;]*?)\s+from\s+'effect(\/[^']*)?'/g)].map((m) => `${f}: ${m[2]}`),
    );
    // Two files: what the daemon sends (protocol.ts) and the hook edge (hook-body.ts, plan 03 S8).
    expect(imports.sort()).toEqual(['core/hook-body.ts: { Schema }', 'core/protocol.ts: { Schema }']);
  });
});

/**
 * The empty catches left in `infra/` (plan 03 S8: "every empty catch becomes a named helper or a typed error"). Each
 * is a place whose failure no test of this repository can cause, so it is left as it came from legacy rather than
 * rewritten blind. A new empty catch fails this test: use `quiet`, `attempt` or `orElse` of infra/safe.ts.
 */
const EMPTY_CATCHES: Record<string, string> = {
  'infra/HookFiles.ts: p.kill();':
    'the app-server of Codex has exited already; this branch runs outside Windows only (on Windows — taskkill)',
  "infra/HookFiles.ts: p.stdin?.write(JSON.stringify(m) + '\\n');":
    'the app-server of Codex closed its input; node reports a closed pipe as an event, a throw here was never seen',
  'infra/TabFiles.ts: fs.closeSync(fd);':
    'closing a file that was just read; inside `finally`, where a failure must not replace the text already read',
};

describe('infra/', () => {
  const INFRA = files('infra').filter((f) => f !== 'infra/safe.ts');
  const EMPTY = /catch\s*(\([^)]*\))?\s*\{\s*\}/g;
  const SIMPLE = /try\s*\{\s*([^{}]*?)\s*\}\s*catch\s*(\([^)]*\))?\s*\{\s*\}/g;

  it('there are files to look at', () => {
    expect(INFRA.length).toBeGreaterThan(10);
    expect(INFRA).toContain('infra/Log.ts');
    expect(INFRA).toContain('infra/HookFiles.ts');
  });

  it('an empty catch only where the list says, each with its reason', () => {
    const named = INFRA.flatMap((f) => [...code(f).matchAll(SIMPLE)].map((m) => `${f}: ${m[1]}`));
    expect(named).toEqual(Object.keys(EMPTY_CATCHES));
    // Every empty catch is one of the named: none hides behind a body the pattern above cannot read.
    const all = INFRA.flatMap((f) => [...code(f).matchAll(EMPTY)].map(() => f));
    expect(all.length).toBe(named.length);
    for (const why of Object.values(EMPTY_CATCHES)) expect(why.length).toBeGreaterThan(20);
  });

  it('the helpers that drop a failure are in infra/safe.ts, and the empty catches there are theirs', () => {
    const safe = code('infra/safe.ts');
    expect([...safe.matchAll(/export const (\w+)/g)].map((m) => m[1])).toEqual(['gate', 'quiet', 'attempt', 'orElse']);
    expect([...safe.matchAll(EMPTY)].length).toBe(2);
  });
});

describe('the helpers of infra/safe.ts', () => {
  it('are used outside infra/ only where the list says, each use with its reason', () => {
    const uses = OUTSIDE.flatMap((f) =>
      code(f)
        .split('\n')
        .filter((l) => /(?<![.\w])(gate|quiet|attempt|orElse)\s*(<[^>]*>)?\(/.test(l))
        .map((l) => `${f}: ${l.trim()}`),
    );
    expect(uses).toEqual(Object.keys(SAFE_USES));
    for (const why of Object.values(SAFE_USES)) expect(why.length).toBeGreaterThan(20);
  });

  it('nothing outside infra/ takes them but the files of the list', () => {
    const takers = OUTSIDE.filter((f) => /infra\/safe\.ts'/.test(code(f)));
    expect(takers).toEqual([...new Set(Object.keys(SAFE_USES).map((k) => k.split(': ')[0]))]);
  });
});

/**
 * Every loop of Effect in daemon/next, with what it waits on (docs/answers-03-r27.md §1.3, design note §7a). The
 * fibers of the daemon are woken by microtasks (infra/Scheduler.ts), and the budget of operations of Effect is a
 * microtask too: a loop that does not wait for something from outside — a sleep, a signal in the inbox — never
 * gives the event loop back, and the daemon hangs. A new loop fails this test until its wait is written here.
 */
const LOOPS: Record<string, string> = {
  'Daemon.ts: Effect.forever( Effect.sleep(Math.min(30000, Math.max(5000, (sleepMin * 60000) / 4))).pipe(':
    'the look for tabs to put to sleep: a sleep on the clock of 5–30 s before each signal',
  "Daemon.ts: Effect.forever( Effect.sleep(WARM_LOOK_MS).pipe(Effect.andThen(Effect.sync(() => emit({ _tag: 'Look', what: 'warm' })))),":
    'the look for warm tabs: a sleep on the clock before each signal',
  'Daemon.ts: yield* Effect.forkChild(Effect.forever(Queue.take(inbox).pipe(Effect.flatMap(guarded)), { disableYield: true }));':
    'the dispatcher: `Queue.take` suspends the fiber when the inbox is empty',
  'domain/TabRuntime.ts: fork(name, every ? Effect.forever(wait) : wait);':
    'a repeating timer of a tab: `wait` is a sleep on the clock, then the signal',
};

describe('the loops of Effect in daemon/next', () => {
  const LOOP = /\bEffect\.(forever|repeat|whileLoop|loop|iterate|schedule)\b|\bSchedule\.\w/;
  const all = [...files('core'), ...files('domain'), ...files('infra'), ...files('.')];
  const found: string[] = [];
  for (const f of all) {
    const lines = code(f)
      .split('\n')
      .map((l) => l.trim());
    lines.forEach((l, i) => {
      if (!LOOP.test(l)) return;
      // A call broken after its bracket is told apart by the line that follows.
      found.push(`${f}: ${l.endsWith('(') ? `${l} ${lines[i + 1]}` : l}`);
    });
  }

  it('there are loops to look at', () => {
    expect(found.length).toBeGreaterThan(0);
  });

  it('each is in the list, with what it waits on', () => {
    expect(found.toSorted()).toEqual(Object.keys(LOOPS).toSorted());
    for (const [where, waitsOn] of Object.entries(LOOPS)) expect(waitsOn.length, where).toBeGreaterThan(20);
  });
});
