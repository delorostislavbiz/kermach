// The protocol schemas against what the legacy daemon really sent (plan 7.1): every frame daemon → client of the
// recorded conversation (test/golden/transcripts/session.jsonl) and every recorded answer to a wrong command
// (crooked.json, crooked-create.json) must fit the description exactly — a field that is not described fails. An answer
// of the conversation is checked against the description of ITS command, found by the id of the request.
// The records hold placeholders for values that differ between runs; '<pid>' is put back as a number.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Schema } from 'effect';
import { DaemonEvent, Reply, ReplyFail, ReplyOk, SessionInfo } from '../../../daemon/next/core/protocol.ts';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'golden', 'transcripts');
const real = (v: unknown): any => JSON.parse(JSON.stringify(v).split('"<pid>"').join('4242'));
/** '' when the value fits the schema exactly, else the reason. */
const fits = (schema: unknown, v: unknown): string => {
  try {
    Schema.decodeUnknownSync(schema as any, { onExcessProperty: 'error' })(v);
    return '';
  } catch (e) {
    return String(e).slice(0, 400);
  }
};
const noId = (m: Record<string, unknown>): Record<string, unknown> => {
  const { id: _id, ...rest } = m;
  return rest;
};

describe('protocol schemas against recorded frames', () => {
  const lines = fs
    .readFileSync(path.join(DIR, 'session.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  const sent = lines.filter((f) => f.dir === 'd2c').map((f) => real(f.msg) as Record<string, unknown>);
  const asked = new Map<unknown, string>(lines.filter((f) => f.dir === 'c2d').map((f) => [f.msg.id, f.msg.cmd]));

  it('every event of the recorded conversation fits DaemonEvent', () => {
    const events = sent.filter((x) => x.ev);
    expect(new Set(events.map((m) => m.ev))).toEqual(new Set(['created', 'updated', 'hook', 'state', 'seen', 'exit']));
    for (const m of events) expect(fits(DaemonEvent, m), JSON.stringify(m).slice(0, 200)).toBe('');
  });

  it('every answer of the recorded conversation fits the description of its command', () => {
    const answers = sent.filter((x) => !x.ev);
    const seen = new Set<string>();
    for (const m of answers) {
      const cmd = asked.get(m.id) as keyof typeof ReplyOk;
      expect(cmd, `no request with id ${m.id}`).toBeTruthy();
      const schema = m.ok === true ? ReplyOk[cmd] : ReplyFail;
      expect(schema, `no description for ${cmd}`).toBeTruthy();
      expect(fits(schema, noId(m)), `${cmd}: ${JSON.stringify(m).slice(0, 200)}`).toBe('');
      if (m.ok === true) seen.add(cmd);
    }
    // The commands whose good answer the record holds.
    expect([...seen].sort()).toEqual([
      'create',
      'hello',
      'kill',
      'list',
      'read',
      'resize',
      'seen',
      'shutdown',
      'update',
      'write',
    ]);
  });

  it('every recorded answer to a wrong command fits Reply', () => {
    const crooked = JSON.parse(fs.readFileSync(path.join(DIR, 'crooked.json'), 'utf8')) as Record<string, unknown>;
    const shapes = new Set<string>();
    for (const [name, answers] of Object.entries(crooked)) {
      if (answers === 'no answer') continue;
      for (const a of real(answers) as Record<string, unknown>[]) {
        shapes.add(Object.keys(noId(a)).sort().join(','));
        expect(fits(Reply, noId(a)), `${name}: ${JSON.stringify(a).slice(0, 200)}`).toBe('');
      }
    }
    // The record holds answers of attach, runs and sleep too — the ones the conversation does not have.
    for (const s of ['cols,ok,rows,sid,snapshot', 'ok,runs', 'env,min,ok', 'error,ok']) expect(shapes).toContain(s);
  });

  it('a session made with wrong fields, as answered and as kept, fits SessionInfo', () => {
    const made = real(JSON.parse(fs.readFileSync(path.join(DIR, 'crooked-create.json'), 'utf8')));
    expect(fits(SessionInfo, made.answer)).toBe('');
  });

  it('the description refuses what is not the protocol', () => {
    const good = real(lines.find((f) => f.dir === 'd2c' && f.msg.session).msg.session);
    expect(fits(SessionInfo, good)).toBe('');
    expect(fits(SessionInfo, { ...good, extra: 1 })).not.toBe('');
    expect(fits(SessionInfo, { ...good, pid: '7' })).not.toBe('');
    expect(fits(SessionInfo, { ...good, state: 'thinking' })).not.toBe('');
    const { runs: _runs, ...noRuns } = good;
    expect(fits(SessionInfo, noRuns)).not.toBe('');
    expect(fits(DaemonEvent, { ev: 'state', sid: 's', state: 'thinking', by: 'hook', at: 't' })).not.toBe('');
    expect(fits(DaemonEvent, { ev: 'exit', sid: 's', code: '1', state: 'exited' })).not.toBe('');
    expect(fits(DaemonEvent, { ev: 'data', sid: 's', data: 'x' })).toBe('');
    expect(fits(DaemonEvent, { ev: 'nonsense' })).not.toBe('');
    expect(fits(Reply, { ok: false })).not.toBe('');
    expect(fits(Reply, { ok: true, text: 5 })).not.toBe('');
    expect(fits(Reply, { ok: true, session: { sid: 's' } })).not.toBe('');
    expect(fits(Reply, { ok: true, unknown: 1 })).not.toBe('');
    expect(fits(ReplyOk.read, { ok: true })).not.toBe('');
  });

  // docs/answers-03-r27.md §4: JSON carries no NaN and no Infinity, so a number of the protocol is a finite one. No
  // recorded document has `null` in a number field (a NaN that went through JSON.stringify): the conversations and
  // `crooked-create.json` above fit the same descriptions.
  it('a number of the protocol is finite', () => {
    const good = real(lines.find((f) => f.dir === 'd2c' && f.msg.session).msg.session);
    for (const key of ['pid', 'cols', 'rows', 'attached'])
      for (const bad of [NaN, Infinity, -Infinity])
        expect(fits(SessionInfo, { ...good, [key]: bad }), key).not.toBe('');
    expect(fits(DaemonEvent, { ev: 'exit', sid: 's', code: NaN, state: 'exited' })).not.toBe('');
    expect(fits(DaemonEvent, { ev: 'exit', sid: 's', code: 1, state: 'exited' })).toBe('');
    expect(fits(ReplyOk.sleep, { ok: true, min: Infinity, env: false })).not.toBe('');
    expect(fits(ReplyOk.sleep, { ok: true, min: 15, env: false })).toBe('');
    expect(fits(ReplyOk.attach, { ok: true, sid: 's', snapshot: '', cols: NaN, rows: 30 })).not.toBe('');
    expect(fits(ReplyOk.hello, { ok: true, v: 1, pid: Infinity, hooksSettings: '', codexHookArgs: [] })).not.toBe('');
  });
});
