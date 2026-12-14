// The contract of the main-owned channels against reality (docs/main-design.md §7.6: "a schema that a real answer of
// 1.1.1 does not fit is a defect of the contract"). Every recorded call of a main-owned channel in the committed
// baselines test/transcripts/main/*.jsonl (recorded on v1.1.1 by the runner): its kind, its arguments and its answer
// are decoded with the contract's schemas, unknown keys an error (`onExcessProperty: "error"`).
//
// The placeholders of the normalization (§7.5): two of them replaced a number by a string, and only those are turned
// back before decoding — a number under a time or pid key (`<openedAt>`, `<pid>`: normalize.cjs NUMBER_KEYS) and a
// number of window geometry (`<n>`). They become 0. Every other placeholder (`<p1>`, `<sid1>`, `<time>`, `<project1>`,
// `<secret>`, `<version>`, `<x × 100000>`, …) replaced a string by a string, so a `Schema.String` takes it as it is,
// and a placeholder where the contract wants a number or a literal is a failure, as it should be.
//
// The arguments of the crooked sweep (session crooked-ipc, the steps that send wrong types on purpose) are not
// decoded: they are wrong by design, and the S6 adapter reports them in report mode. Their answers are decoded.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Exit, Schema } from 'effect';
import { channels, operations, payloadOf, type Operation } from '../../contract/index.ts';

const req = createRequire(import.meta.url);
const { NUMBER_KEYS } = req('../transcripts/normalize.cjs') as { NUMBER_KEYS: RegExp };
const BASE = path.join(import.meta.dirname, '..', 'transcripts', 'main');
const CROOKED_STEPS = new Set([
  'bridge-project',
  'bridge-projects',
  'raw-project',
  'raw-projects',
  'refusal-sweep',
  'stop-all',
  'win-close',
]);

/** Undo the two normalizations that turned a number into a string. */
const numbersBack = (v: unknown, key = ''): unknown => {
  if (typeof v === 'string') return v === '<n>' || (v === `<${key}>` && NUMBER_KEYS.test(key)) ? 0 : v;
  if (Array.isArray(v)) return v.map((x) => numbersBack(x, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, numbersBack(x, k)]));
  return v;
};

type Rec = {
  k: string;
  ch: string;
  kind: string;
  args: unknown[];
  answer?: unknown;
  threw?: string;
  session: string;
  step: string;
};
/**
 * The plain renames of S5 in the rename map (test/transcripts/moved.json, docs/main-design.md §7.6): a channel that
 * kept its kind, arguments and answer and only changed its name (browser:edit-dict -> pluginWin:dict). The entries that
 * rewrite the arguments (behind plugin:call) or the payload (plugin:event) are not contract channels of their own.
 */
const RENAMED = new Map<string, string>(
  (JSON.parse(fs.readFileSync(path.join(BASE, '..', 'moved.json'), 'utf8')) as Array<Record<string, unknown>>)
    .filter((m) => m.from && !m.args && !m.payload && !m.toKind)
    .map((m) => [`${String(m.kind)} ${String(m.from)}`, String(m.to)]),
);
const records: Rec[] = [];
for (const f of fs.readdirSync(BASE).filter((n) => n.endsWith('.jsonl'))) {
  let step = '';
  for (const l of fs.readFileSync(path.join(BASE, f), 'utf8').split('\n')) {
    if (!l) continue;
    const r = JSON.parse(l);
    if (r.k === 'step') step = r.name;
    if (r.k === 'ipc')
      records.push({ ...r, ch: RENAMED.get(`${r.kind} ${r.ch}`) ?? r.ch, session: f.replace('.jsonl', ''), step });
  }
}
const byTag = new Map(operations().map((op) => [op.tag, op]));
const decode = (s: Schema.Top, v: unknown) =>
  Schema.decodeUnknownExit(s as Schema.Codec<unknown, unknown>)(v, { onExcessProperty: 'error' });
const issue = (exit: Exit.Exit<unknown, unknown>) => (Exit.isFailure(exit) ? String(exit.cause).slice(0, 400) : '');

describe('contract: the main-owned channels', () => {
  // S5 added four: pluginWin:look, pluginWin:dict (sync, windows), pluginWin:win (send, windows) and browser:picked
  // (send, plugins), docs/main-design.md §8.3.
  it('six groups, 93 channels: 71 invoke, 14 send, 8 sync (§1.1, §8.3)', () => {
    const c = channels();
    expect([c.invoke.length, c.send.length, c.sync.length]).toEqual([71, 14, 8]);
    const counts = Object.fromEntries(
      ['projects', 'terminals', 'settings', 'plugins', 'windows', 'app'].map((g) => [
        g,
        operations().filter((o) => o.group === g).length,
      ]),
    );
    expect(counts).toEqual({ projects: 30, terminals: 22, settings: 14, plugins: 3, windows: 10, app: 14 });
  });

  const mine = records.filter((r) => byTag.has(r.ch));
  const tally = { records: mine.length, payloads: 0, answers: 0, threw: 0, crookedPayloads: 0 };
  const failures: string[] = [];
  for (const r of mine) {
    const op = byTag.get(r.ch) as Operation;
    if (r.kind !== op.kind) failures.push(`${r.session} ${r.step} ${r.ch}: recorded ${r.kind}, contract ${op.kind}`);
    if (r.session === 'crooked-ipc' && CROOKED_STEPS.has(r.step)) tally.crookedPayloads++;
    else {
      tally.payloads++;
      const e = decode(op.payload, payloadOf(op, numbersBack(r.args) as unknown[]));
      if (Exit.isFailure(e))
        failures.push(`${r.session} ${r.step} ${r.ch} payload ${JSON.stringify(r.args).slice(0, 200)}: ${issue(e)}`);
    }
    if (r.threw) {
      tally.threw++;
      continue;
    }
    if (op.kind === 'send') continue;
    tally.answers++;
    const e = decode(op.success, numbersBack(r.answer));
    if (Exit.isFailure(e))
      failures.push(`${r.session} ${r.step} ${r.ch} answer ${JSON.stringify(r.answer).slice(0, 200)}: ${issue(e)}`);
  }

  it('every recorded call of a main-owned channel fits the contract: its kind, its arguments, its answer', () => {
    console.log(`contract-baselines: ${JSON.stringify(tally)}`);
    expect(failures).toEqual([]);
    // The baselines reach every channel of the contract.
    expect([...byTag.keys()].filter((t) => !mine.some((r) => r.ch === t))).toEqual([]);
  });

  it('a wrong answer is still a failure (the decode is not vacuous)', () => {
    const list = byTag.get('projects:list') as Operation;
    expect(Exit.isFailure(decode(list.success, { groups: 'no' }))).toBe(true);
    const create = byTag.get('term:create') as Operation;
    expect(Exit.isFailure(decode(create.payload, payloadOf(create, [{ kind: 'shell', cols: '<n>', rows: 24 }])))).toBe(
      true,
    );
    expect(Exit.isFailure(decode(create.success, { session: { sid: 's' }, extra: 1 }))).toBe(true);
    // A right answer with one key more: unknown keys are an error here, not stripped.
    const sleep = byTag.get('term:sleepState') as Operation;
    expect(Exit.isSuccess(decode(sleep.success, { refused: false }))).toBe(true);
    expect(Exit.isFailure(decode(sleep.success, { refused: false, extra: 1 }))).toBe(true);
  });
});
