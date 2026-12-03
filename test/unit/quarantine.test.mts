// The quarantine list (plan 03 §4): every entry must say why it is there, and nothing unlisted gets a retry.
import { describe, expect, it } from 'vite-plus/test';
import { quarantine, quarantineProblems, readQuarantine } from '../quarantine.ts';

describe('test/quarantine.json', () => {
  it('every entry has an id, a reason, a note and a date; no entry twice', () => {
    expect(quarantineProblems(readQuarantine())).toEqual([]);
  });

  it('a scenario that is not listed gets no retry', () => {
    expect(quarantine('no-such.test.mts > no such test')).toEqual({});
  });

  it('the check of the list finds what is wrong with an entry', () => {
    const e = { id: 'a/b.js', reason: 'r', note: 'n', since: '03.12.2026' };
    expect(quarantineProblems({ ported: [e], scenarios: [] })).toEqual([]);
    expect(quarantineProblems({ ported: [{ ...e, reason: ' ' }], scenarios: [] })).toEqual(['a/b.js: no reason']);
    expect(quarantineProblems({ ported: [{ ...e, note: '' }], scenarios: [{ ...e, since: '' }] })).toEqual([
      'a/b.js: no note',
      'a/b.js: no since',
      'a/b.js: listed twice',
    ]);
    expect(quarantineProblems({ ported: [{ ...e, id: '' }], scenarios: [] })).toEqual(['an entry without id']);
  });
});
