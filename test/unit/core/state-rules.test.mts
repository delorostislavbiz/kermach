// daemon/next/core/state-rules.ts holds the constants the legacy daemon had (test/fixtures/legacy-daemon-answers/state-rules.json).
// The patterns have braille and symbol characters that look alike: a character changed by mistake is red here. A rule that is
// changed on purpose is registered in docs/divergence-register.md, and its line of the record is changed in the same commit.
import { describe, expect, it } from 'vite-plus/test';
import * as rules from '../../../daemon/next/core/state-rules.ts';
import { recorded } from '../legacy-record.mts';

/** A value as text: a RegExp by its source and flags, the rest by JSON. */
const show = (v: unknown): unknown => {
  if (v instanceof RegExp) return `/${v.source}/${v.flags}`;
  if (Array.isArray(v)) return v.map(show);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, show(x)]));
  return v;
};

describe('state-rules.ts has the constants of the legacy daemon', () => {
  const held = recorded('state-rules', 'legacy-daemon-answers');
  const now = Object.fromEntries(Object.entries(rules).map(([name, v]) => [name, show(v)]));

  it('the same names', () => {
    expect(Object.keys(now)).toEqual(held.keys());
    expect(Object.keys(now).length).toBeGreaterThan(30);
  });
  it.each(Object.entries(now))('%s', (name, value) => {
    expect(value).toBeDefined();
    held.same(name, value);
  });
});
