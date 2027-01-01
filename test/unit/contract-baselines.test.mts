// The contract of the main-owned channels against reality (docs/main-design.md §7.6: "a schema that a real answer of
// 1.1.1 does not fit is a defect of the contract"). Every recorded call of a main-owned channel in the committed
// baselines test/transcripts/main/*.jsonl (recorded on v1.1.1 by the runner): its kind, its arguments and its answer
// are decoded with the contract's schemas, unknown keys an error (`onExcessProperty: "error"`). The check itself, with
// the placeholders it turns back and the steps of the crooked sweep whose arguments it skips, is
// test/transcripts/schemas.mts: the replay runner runs the same check on the records of each run (S6).
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { Exit } from 'effect';
import { channels, operations, payloadOf, type Operation } from '../../contract/index.ts';
import { byTag, callsOf, checkCalls, decode } from '../transcripts/schemas.mts';
import { ADDED_IN_05 } from './new-in-05.ts';

const BASE = path.join(import.meta.dirname, '..', 'transcripts', 'main');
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
const lines = (f: string) =>
  fs
    .readFileSync(path.join(BASE, f), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const records = fs
  .readdirSync(BASE)
  .filter((n) => n.endsWith('.jsonl'))
  .flatMap((f) => callsOf(f.replace('.jsonl', ''), lines(f), (kind, ch) => RENAMED.get(`${kind} ${ch}`) ?? ch));

describe('contract: the main-owned channels', () => {
  // S5 added four: pluginWin:look, pluginWin:dict (sync, windows), pluginWin:win (send, windows) and browser:picked
  // (send, plugins), docs/main-design.md §8.3.
  // Migration 05 added four invokes to settings: the first read and the preferences (test/unit/new-in-05.ts).
  // Its S10 took five sync reads out of settings (D-070).
  // The question about a folder added two to projects (D-106).
  it('six groups, 94 channels: 77 invoke, 14 send, 3 sync (§1.1, §8.3, four of 05 and two of D-106 added, five gone)', () => {
    const c = channels();
    expect([c.invoke.length, c.send.length, c.sync.length]).toEqual([77, 14, 3]);
    const counts = Object.fromEntries(
      ['projects', 'terminals', 'settings', 'plugins', 'windows', 'app'].map((g) => [
        g,
        operations().filter((o) => o.group === g).length,
      ]),
    );
    expect(counts).toEqual({ projects: 32, terminals: 22, settings: 13, plugins: 3, windows: 10, app: 14 });
  });

  const mine = records.filter((r) => byTag.has(r.ch));
  const { tally, failures } = checkCalls(records);

  it('every recorded call of a main-owned channel fits the contract: its kind, its arguments, its answer', () => {
    console.log(`contract-baselines: ${JSON.stringify(tally)}`);
    expect(failures).toEqual([]);
    // The baselines reach every channel of the contract, but those of 05, which 1.1.1 does not have.
    expect([...byTag.keys()].filter((t) => !ADDED_IN_05.includes(t) && !mine.some((r) => r.ch === t))).toEqual([]);
    // The list only shrinks: a channel of 05 the baselines record now leaves new-in-05.ts, and one that is not a
    // channel of the contract is not kept there.
    expect(ADDED_IN_05.filter((t) => mine.some((r) => r.ch === t) || !byTag.has(t))).toEqual([]);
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

  it('the shared check counts a wrong recorded answer as a failure, and skips a crooked argument only', () => {
    const call = { kind: 'invoke', args: [], session: 's', step: 'a' };
    expect(checkCalls([{ ...call, ch: 'term:sleepState', answer: { refused: false } }]).failures).toEqual([]);
    expect(checkCalls([{ ...call, ch: 'term:sleepState', answer: { refused: 'no' } }]).failures).toHaveLength(1);
    // A placeholder of a time key is a number again: `<at>` fits Num.
    const check = { args: [], state: 'off', version: '', why: 'у демона нет хука Codex', at: '<at>' };
    expect(checkCalls([{ ...call, ch: 'codexHook:status', answer: check }]).failures).toEqual([]);
    const crooked = { ...call, ch: 'term:close', args: [7], session: 'crooked-ipc', step: 'refusal-sweep' };
    expect(checkCalls([{ ...crooked, answer: { error: 'x' } }]).tally.crookedPayloads).toBe(1);
    expect(checkCalls([{ ...crooked, answer: { error: 7 } }]).failures).toHaveLength(1);
  });

  // The daemon's check of the Codex hook (contract/ipc/terminals.ts CodexHookCheck): the shapes both daemons make.
  it('codexHook:status and :recheck answer the daemon check, null or { error }, and nothing else', () => {
    const fits = (tag: string, v: unknown) => Exit.isSuccess(decode((byTag.get(tag) as Operation).success, v));
    const off = { args: [], state: 'off', version: '', why: 'у демона нет хука Codex', at: 1765000000000 };
    const ok = { args: ['-c', 'hooks.SessionStart=[]'], state: 'ok', version: '0.98.0', why: '', at: 1765000000000 };
    for (const tag of ['codexHook:status', 'codexHook:recheck']) {
      expect(
        [off, ok, { ...ok, state: 'fixed', why: 'было хуков 0 из 4' }, null, { error: 'нет связи с демоном' }].map(
          (v) => fits(tag, v),
        ),
      ).toEqual([true, true, true, true, true]);
      expect([{ ...ok, state: 'maybe' }, { ...ok, extra: 1 }, { state: 'ok' }, 'ok'].map((v) => fits(tag, v))).toEqual([
        false,
        false,
        false,
        false,
      ]);
    }
  });
});
