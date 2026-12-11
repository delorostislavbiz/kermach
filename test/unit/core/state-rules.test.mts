// Guard of a duplication (plan 7.1): daemon/next/core/state-rules.ts is a copy of constants of daemon/daemon.js (the
// patterns hold braille and symbol characters that must not be retyped). daemon.js is the frozen copy now
// (test/fixtures/legacy-daemon, ADR 0005): a red here means that a rule of the daemon was changed on purpose — then
// the change is registered in docs/divergence-register.md and the name is taken out of this comparison. Every
// exported name is evaluated from the text of daemon.js and compared with the copy.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rules from '../../../daemon/next/core/state-rules.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const LINES = fs
  .readFileSync(path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'), 'utf8')
  .split(/\r?\n/);

/** The statement `const NAME = …;` of daemon.js: lines are added until the text parses. */
const statementOf = (name: string): string => {
  const from = LINES.findIndex((l) => l.startsWith(`const ${name} =`));
  if (from < 0) throw new Error(`daemon/daemon.js has no top-level "const ${name} ="`);
  for (let to = from; to < Math.min(from + 60, LINES.length); to++) {
    const text = LINES.slice(from, to + 1).join('\n');
    try {
      new Function(text);
      // Lines right after it that add to the same object (TITLE_RULES.omp = …) belong to the definition.
      let more = to + 1;
      while (LINES[more]?.startsWith(`${name}.`) || LINES[more]?.startsWith(`${name}[`)) more++;
      return LINES.slice(from, more).join('\n');
    } catch {
      // not a whole statement yet
    }
  }
  throw new Error(`the statement of ${name} does not end within 60 lines`);
};
/** A value as text: a RegExp by its source and flags, the rest by JSON. */
const show = (v: unknown): unknown => {
  if (v instanceof RegExp) return `/${v.source}/${v.flags}`;
  if (Array.isArray(v)) return v.map(show);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, show(x)]));
  return v;
};

// These two are not constants in daemon.js: the pattern is written in place inside onTitle. The copy must be found there as text.
const INLINE = ['TITLE_FRAME', 'TITLE_ICON'];

describe('state-rules.ts is the same as the constants of daemon/daemon.js', () => {
  const names = Object.keys(rules).filter((n) => !INLINE.includes(n));
  // Names in the order of daemon.js: a constant may use the ones above it.
  const ordered = [...names].sort(
    (a, b) =>
      LINES.findIndex((l) => l.startsWith(`const ${a} =`)) - LINES.findIndex((l) => l.startsWith(`const ${b} =`)),
  );
  const legacy = new Function(`${ordered.map(statementOf).join('\n')}\nreturn { ${ordered.join(', ')} };`)() as Record<
    string,
    unknown
  >;

  it('the copy holds something to compare', () => {
    expect(names.length).toBeGreaterThan(30);
  });
  for (const name of INLINE)
    it(`${name} (a pattern written in place)`, () => {
      const text = String((rules as Record<string, unknown>)[name]);
      expect(
        LINES.some((l) => l.includes(text)),
        text,
      ).toBe(true);
    });
  for (const name of names)
    it(name, () => {
      expect(show((rules as Record<string, unknown>)[name])).toEqual(show(legacy[name]));
    });
});
