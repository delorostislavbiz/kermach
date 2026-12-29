// The ratchet of the life edges (docs/answers-03-s6.md §3), the count; the check is test/life-edges.global.ts. Loaded
// as a setup file into every worker, before its test file. Without `KERMACH_LIFE_EDGES` it does nothing. With it
// (the global setup names a folder there) the worker writes into a file of its own in that folder: the test file it
// runs, and every legal edge of `core/life.ts` a rule takes — `next` and `move` are wrapped for that. Nothing of the
// result of a rule changes. Three test files walk every edge without a rule and are not wrapped (see below).
import fs from 'node:fs';
import path from 'node:path';
import { expect, vi } from 'vite-plus/test';
import { edgeName } from './life-edges.ts';

const dir = process.env.KERMACH_LIFE_EDGES;
const testPath = expect.getState().testPath || '';
if (dir && testPath) {
  const file = path.join(dir, `edges-${process.pid}-${Math.random().toString(36).slice(2)}.txt`);
  fs.appendFileSync(file, `file ${testPath}\n`);
  // Not counted: the test of the table, the test of the list and the test of the parts of CI, which compares with the
  // table — they walk every edge by `next`, without a rule.
  if (!/unit\/(core\/life(-edges)?|test-parts)\.test\.mts$/.test(testPath.replace(/\\/g, '/'))) {
    const seen = new Set<string>();
    const note = (life: unknown, ev: unknown): void => {
      const name = edgeName(life as never, ev as never);
      if (seen.has(name)) return;
      seen.add(name);
      fs.appendFileSync(file, `edge ${name}\n`);
    };
    vi.doMock('../daemon/next/core/life.ts', async (original) => {
      const real = await original<typeof import('../daemon/next/core/life.ts')>();
      return {
        ...real,
        next: ((life, ev) => {
          const m = real.next(life, ev);
          if (!m.illegal) note(life, ev);
          return m;
        }) as typeof real.next,
        move: ((t, ev) => {
          if (!real.next(t.life, ev).illegal) note(t.life, ev);
          return real.move(t, ev);
        }) as typeof real.move,
      };
    });
  }
}
