// The protocol schemas against what the legacy daemon really sent (plan 7.1): every frame daemon → client of the
// recorded conversation (test/golden/transcripts/session.jsonl) and every recorded answer to a wrong command
// (crooked.json) must fit the description. The records hold placeholders for values that differ between runs; they are
// put back as values of the right type.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Schema } from 'effect';
import { DaemonEvent, Reply, SessionInfo } from '../../../daemon/next/core/protocol.ts';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'golden', 'transcripts');
const NUMBERS = new Set(['pid']);
/** Placeholders of a record back into values: '<pid>' is a number in a real frame, the rest are texts. */
const real = (v: unknown, key = ''): unknown => {
  if (typeof v === 'string' && /^<[a-z0-9]+>$/i.test(v) && NUMBERS.has(key)) return 4242;
  if (Array.isArray(v)) return v.map((x) => real(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, real(x, k)]));
  return v;
};
const fits = (schema: Schema.Schema<any>, v: unknown): string => {
  try {
    Schema.decodeUnknownSync(schema as any)(v);
    return '';
  } catch (e) {
    return String(e).slice(0, 400);
  }
};

describe('protocol schemas against recorded frames', () => {
  const frames = fs
    .readFileSync(path.join(DIR, 'session.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
    .filter((f) => f.dir === 'd2c')
    .map((f) => real(f.msg) as Record<string, unknown>);

  it('the record has both events and answers', () => {
    expect(frames.filter((m) => m.ev).length).toBeGreaterThan(5);
    expect(frames.filter((m) => !m.ev).length).toBeGreaterThan(5);
  });

  it('every event of the recorded conversation fits DaemonEvent', () => {
    for (const m of frames.filter((x) => x.ev)) expect(fits(DaemonEvent, m), JSON.stringify(m).slice(0, 200)).toBe('');
  });

  it('every answer of the recorded conversation fits Reply', () => {
    for (const m of frames.filter((x) => !x.ev)) expect(fits(Reply, m), JSON.stringify(m).slice(0, 200)).toBe('');
  });

  it('every recorded answer to a wrong command fits Reply', () => {
    const crooked = JSON.parse(fs.readFileSync(path.join(DIR, 'crooked.json'), 'utf8')) as Record<string, unknown>;
    // The record masks these fields with a placeholder of their name; a session inside an answer has its sid masked too.
    const unmask = (v: unknown): unknown => real(JSON.parse(JSON.stringify(v).split('"<pid>"').join('4242')));
    let n = 0;
    for (const [name, answers] of Object.entries(crooked)) {
      if (answers === 'no answer') continue;
      for (const a of answers as unknown[]) {
        n++;
        expect(fits(Reply, unmask(a)), name).toBe('');
      }
    }
    expect(n).toBeGreaterThan(30);
  });

  it('the description refuses what is not the protocol', () => {
    expect(fits(DaemonEvent, { ev: 'state', sid: 's', state: 'thinking', by: 'hook', at: 't' })).not.toBe('');
    expect(fits(DaemonEvent, { ev: 'exit', sid: 's', code: '1', state: 'exited' })).not.toBe('');
    expect(fits(DaemonEvent, { ev: 'nonsense' })).not.toBe('');
    expect(fits(Reply, { ok: false })).not.toBe('');
    expect(fits(Reply, { ok: 'yes' })).not.toBe('');
    expect(fits(SessionInfo, { sid: 's' })).not.toBe('');
  });
});
