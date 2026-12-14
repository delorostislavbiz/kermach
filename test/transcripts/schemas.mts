// kermach-transcript: the recorded calls of the main-owned channels against the contract's schemas (docs/main-design.md
// §7.6: "a schema that a real answer does not fit is a defect of the contract, not of main"). Each call's kind, its
// arguments and its answer are decoded with the contract's schemas, unknown keys an error (`onExcessProperty: "error"`).
// Used by test/unit/contract-baselines.test.mts on the committed baselines, and by the replay runner on the records of
// each run (test/transcripts/replay.cjs spawns this file: the contract is TypeScript, and Node strips the types).
//
// The placeholders of the normalization (§7.5): two of them replaced a number by a string, and only those are turned
// back before decoding — a number under a time or pid key (`<openedAt>`, `<pid>`, `<at>`: normalize.cjs NUMBER_KEYS)
// and a number of window geometry (`<n>`). They become 0. Every other placeholder (`<p1>`, `<sid1>`, `<time>`,
// `<project1>`, `<secret>`, `<version>`, `<x × 100000>`, …) replaced a string by a string, so a `Schema.String` takes it
// as it is, and a placeholder where the contract wants a number or a literal is a failure, as it should be.
//
// The arguments of the crooked sweep (session crooked-ipc, the steps that send wrong types on purpose) are not
// decoded: they are wrong by design, and the adapter reports them in report mode. Their answers are decoded.
//
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON test/transcripts/schemas.mts <session>   (records on stdin)
//       prints one line of JSON: { tally, failures }.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { Exit, Schema } from 'effect';
import { operations, payloadOf, type Operation } from '../../contract/index.ts';

const req = createRequire(import.meta.url);
const { NUMBER_KEYS } = req('./normalize.cjs') as { NUMBER_KEYS: RegExp };

/** The steps of crooked-ipc whose arguments are wrong on purpose. */
export const CROOKED_STEPS: ReadonlySet<string> = new Set([
  'bridge-project',
  'bridge-projects',
  'raw-project',
  'raw-projects',
  'refusal-sweep',
  'stop-all',
  'win-close',
]);

/** Undo the two normalizations that turned a number into a string. */
export const numbersBack = (v: unknown, key = ''): unknown => {
  if (typeof v === 'string') return v === '<n>' || (v === `<${key}>` && NUMBER_KEYS.test(key)) ? 0 : v;
  if (Array.isArray(v)) return v.map((x) => numbersBack(x, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, numbersBack(x, k)]));
  return v;
};

/** One recorded call (a record `{ k: 'ipc' }` of a transcript), with the session and step it is in. */
export interface CallRecord {
  readonly ch: string;
  readonly kind: string;
  readonly args: ReadonlyArray<unknown>;
  readonly answer?: unknown;
  readonly threw?: string;
  readonly session: string;
  readonly step: string;
}

/** The calls of a transcript's records, each with its step; `rename` gives a call's channel its new name. */
export const callsOf = (
  session: string,
  records: ReadonlyArray<Record<string, any>>,
  rename: (kind: string, ch: string) => string = (_k, ch) => ch,
): CallRecord[] => {
  let step = '';
  const out: CallRecord[] = [];
  for (const r of records) {
    if (r.k === 'step') step = String(r.name);
    else if (r.k === 'ipc') out.push({ ...(r as CallRecord), ch: rename(String(r.kind), String(r.ch)), session, step });
  }
  return out;
};

export const byTag: ReadonlyMap<string, Operation> = new Map(operations().map((op) => [op.tag, op]));
export const decode = (s: Schema.Top, v: unknown) =>
  Schema.decodeUnknownExit(s as Schema.Codec<unknown, unknown>)(v, { onExcessProperty: 'error' });
const issue = (exit: Exit.Exit<unknown, unknown>) => (Exit.isFailure(exit) ? String(exit.cause).slice(0, 400) : '');

export interface Tally {
  records: number;
  payloads: number;
  answers: number;
  threw: number;
  crookedPayloads: number;
}

/** Every call of a main-owned channel against the contract: its kind, its arguments, its answer. */
export function checkCalls(calls: ReadonlyArray<CallRecord>): { tally: Tally; failures: string[] } {
  const mine = calls.filter((r) => byTag.has(r.ch));
  const tally: Tally = { records: mine.length, payloads: 0, answers: 0, threw: 0, crookedPayloads: 0 };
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
  return { tally, failures };
}

if (import.meta.main) {
  const session = process.argv[2] || '';
  const records = JSON.parse(fs.readFileSync(0, 'utf8')) as Array<Record<string, any>>;
  process.stdout.write(`${JSON.stringify(checkCalls(callsOf(session, records)))}\n`);
}
