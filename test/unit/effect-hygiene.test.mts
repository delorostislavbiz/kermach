// The hygiene of main's Effect modules (scripts/check-effect-hygiene.cjs; docs/answers-04-s10.md §3, part B, item 5):
// no timer of the platform, no promise made by hand and no empty catch, except at the places of its list, each with its
// reason. The rule is checked on main/ here, and the counter itself on a fixture of each kind.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

type Hit = { kind: 'timer' | 'promise' | 'catch' | 'catchfn' | 'onerror'; line: number; at: string };
const hygiene = createRequire(import.meta.url)('../../scripts/check-effect-hygiene.cjs') as {
  ALLOW: [string, string][];
  check: (found: { file: string; hits: Hit[] }[], allow?: [string, string][]) => { extra: string[]; stale: string[] };
  hitsOf: (src: string) => Hit[];
  scan: (dir?: string) => { file: string; hits: Hit[] }[];
  stripComments: (src: string) => string;
  usesEffect: (code: string) => boolean;
};

describe("main's Effect modules", () => {
  const found = hygiene.scan();

  it('there are modules to look at', () => {
    const files = found.map((m) => m.file);
    expect(files.length).toBeGreaterThan(10);
    for (const f of ['main-clock.ts', 'daemon-wire.ts', 'processes.ts', 'exec-worker-life.ts', 'runtime.ts'])
      expect(files).toContain(f);
  });

  it('a timer, a promise made by hand or an empty catch only where the list says, each with its reason', () => {
    const { extra, stale } = hygiene.check(found);
    expect(extra).toEqual([]);
    expect(stale).toEqual([]);
    for (const [where, why] of hygiene.ALLOW) expect(why.length, where).toBeGreaterThan(40);
  });
});

describe('the counter (a fixture of each kind)', () => {
  const FIXTURE = [
    "import { Effect } from 'effect';", // 1
    'const a = setTimeout(() => {}, 10);', // 2: timer
    'const b = setInterval(tick, 1000); clearTimeout(a);', // 3: timer (clearTimeout is not one)
    'const c = new Promise<void>((r) => r());', // 4: promise
    'const { promise } = Promise.withResolvers();', // 5: promise
    'try {', // 6
    '  risky();', // 7
    '} catch {', // 8: an empty catch, a comment inside does not fill it
    '  // nothing to do', // 9
    '}', // 10
    'try { other(); } catch (e) {}', // 11: an empty catch with its binding
    'try { kept(); } catch (e) { log(e); }', // 12: not empty
    "const url = 'https://example.org'; // setTimeout in a comment is not a timer", // 13
    '/* new Promise in a block comment */ const re = /\\/\\/ new Promise/;', // 14: inside a regexp, counted as code
    "const s = 'setTimeout in a string';", // 15: a string is code
    'p.catch(() => {});', // 16: an empty handler of a promise
    'p.catch( (e) => { } ); q.catch(e=>{}); r.catch(function () {}); s.catch(() => { log(); });', // 17: three empty (one line, three hits? see below), one not
    "sock.on('error', () => {});", // 18: an empty error listener
    'sock.on("error", function (e) {});', // 19: either quote, function form
    "sock.on('error', () => { log(); }); sock.on('close', () => {});", // 20: not empty; not an error event
  ].join('\n');

  it('counts each kind on its line, and names the statement before an empty catch', () => {
    const hits = hygiene.hitsOf(FIXTURE).map((h) => `${h.line} ${h.kind} ${h.at}`);
    expect(hits).toEqual([
      '2 timer const a = setTimeout(() => {}, 10);',
      '3 timer const b = setInterval(tick, 1000); clearTimeout(a);',
      '4 promise const c = new Promise<void>((r) => r());',
      '5 promise const { promise } = Promise.withResolvers();',
      '8 catch risky(); } catch {}',
      '11 catch other(); } catch {}',
      '14 promise const re = /\\/\\/ new Promise/;',
      "15 timer const s = 'setTimeout in a string';",
      '16 catchfn p.catch(() => {});',
      '17 catchfn p.catch( (e) => { } ); q.catch(e=>{}); r.catch(function () {}); s.catch(() => { log(); });',
      '17 catchfn p.catch( (e) => { } ); q.catch(e=>{}); r.catch(function () {}); s.catch(() => { log(); });',
      '17 catchfn p.catch( (e) => { } ); q.catch(e=>{}); r.catch(function () {}); s.catch(() => { log(); });',
      "18 onerror sock.on('error', () => {});",
      '19 onerror sock.on("error", function (e) {});',
    ]);
  });

  it('removes comments only: a `//` inside a string or a regexp stays, the lines keep their numbers', () => {
    const code = hygiene.stripComments(FIXTURE);
    expect(code.split('\n').length).toBe(FIXTURE.split('\n').length);
    expect(code).toContain("'https://example.org'");
    expect(code).not.toContain('in a comment');
    expect(code).not.toContain('in a block comment');
    expect(code).toContain('/\\/\\/ new Promise/');
  });

  it('looks only at modules that import Effect', () => {
    expect(hygiene.usesEffect("import { Effect } from 'effect';")).toBe(true);
    expect(hygiene.usesEffect("import * as Fiber from 'effect/Fiber';")).toBe(true);
    expect(hygiene.usesEffect("import fs from 'node:fs';")).toBe(false);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-hygiene-'));
    try {
      fs.mkdirSync(path.join(dir, 'sub'));
      fs.writeFileSync(path.join(dir, 'sub', 'fx.ts'), FIXTURE);
      fs.writeFileSync(path.join(dir, 'plain.ts'), 'setTimeout(() => {}, 1);');
      fs.writeFileSync(
        path.join(dir, 'types.d.ts'),
        "import { Effect } from 'effect'; declare const t: typeof setTimeout;",
      );
      const found = hygiene.scan(dir);
      expect(found.map((m) => [m.file, m.hits.length])).toEqual([['sub/fx.ts', 14]]);
      // A hit not in the list fails the check; an entry of the list that finds nothing fails it too.
      const allow: [string, string][] = [
        ['sub/fx.ts | timer | const a = setTimeout(() => {}, 10);', 'the reason'],
        ['sub/fx.ts | timer | gone();', 'the reason'],
      ];
      const r = hygiene.check(found, allow);
      expect(r.extra.length).toBe(13);
      expect(r.stale).toEqual(['sub/fx.ts | timer | gone();']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
