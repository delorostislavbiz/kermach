// The rules of the wake-up of an asleep Claude tab as pure functions (plan 03 S7, step 5.6): held input, the start of
// claude with --resume and its two outcomes, the looks at the claude that is waking up, the held input given piece by
// piece.
import { describe, expect, it } from 'vite-plus/test';
import { Schema } from 'effect';
import { SessionInfo } from '../../../daemon/next/core/protocol.ts';
import * as rules from '../../../daemon/next/core/wake.ts';
import { wakeSpawned, woke, type WakeTab } from '../../../daemon/next/core/wake.ts';
import { old, withLife, type Old } from './old-flags.ts';

// The cases below are written with the flags of before S7.7 (ready, sleep, wakeQ, killed): see old-flags.ts.
const hold = old(rules.hold);
const wakeStart = old(rules.wakeStart);
const wakeFailed = old(rules.wakeFailed);
const wakeLook = old(rules.wakeLook);
const wakeStep = old(rules.wakeStep);

const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const NOW = 500_000;
const CR = String.fromCharCode(13);
const ESC = String.fromCharCode(27);
const tabOf = (o: Old<WakeTab> = {}, meta: Record<string, unknown> = {}): WakeTab => withLife(flagsTab(o, meta));
const flagsTab = (o: Old<WakeTab> = {}, meta: Record<string, unknown> = {}) => ({
  desc: {
    sid: 'sid-1',
    project: '',
    title: 't',
    color: '',
    icon: '',
    cwd: 'C:/work',
    file: 'claude.exe',
    args: [],
    meta: { kind: 'claude', claudeSessionId: A, ...meta },
    createdAt: '2026-12-04T10:00:00.000Z',
    autoTitle: '',
    titleManual: false,
  },
  sleep: 'asleep',
  pid: 4001,
  cols: 80,
  rows: 3,
  attached: 0,
  hook: null,
  state: 'done',
  stateAt: '2026-12-04T10:00:00.000Z',
  prompt: null,
  reply: null,
  unseen: false,
  runs: '',
  runsKind: '',
  warmLast: null,
  sid: 'sid-1',
  wakeArgs: ['--resume', 'old-id', '--flag'],
  wakeQ: null,
  gen: 2,
  wakeGen: 2,
  wakeInputGen: 2,
  wakeT0: NOW - 1000,
  statusAt: 0,
  outAt: 0,
  ptyExited: false,
  ...o,
});
const tags = (s: { actions: readonly { _tag: string }[] }): string[] => s.actions.map((a) => a._tag);
const logs = (s: { actions: readonly any[] }): string[] => s.actions.filter((a) => a._tag === 'Log').map((a) => a.line);
const NONE = { patch: {}, actions: [] };

describe('hold: input for a tab that sleeps or wakes', () => {
  it('is kept, counts as input of the human, and wakes an asleep tab', () => {
    const step = hold(tabOf(), 'hi', NOW);
    expect(step).toEqual({ patch: { wakeQ: ['hi'], inputAt: NOW }, actions: [{ _tag: 'WakeUp' }] });
  });

  it('is added after what is held already; a tab that is waking or falling asleep is not woken again', () => {
    const q = ['a'];
    const step = hold(tabOf({ sleep: '', wakeQ: q }), 'b', NOW);
    expect(step).toEqual({ patch: { wakeQ: ['a', 'b'], inputAt: NOW }, actions: [] });
    expect(q).toEqual(['a']);
    expect(hold(tabOf({ sleep: 'going' }), 'x', NOW).actions).toEqual([]);
  });

  it('focus, mouse and answers of the terminal are not input: nothing is held, nobody is woken', () => {
    expect(hold(tabOf(), `${ESC}[I`, NOW)).toEqual(NONE);
    expect(hold(tabOf(), `${ESC}[O${ESC}[<0;10;5M`, NOW)).toEqual(NONE);
    // Real input between them is kept without them.
    expect(hold(tabOf(), `${ESC}[Ia${ESC}[O`, NOW).patch.wakeQ).toEqual(['a']);
  });
});

describe('wakeStart: claude is started again', () => {
  it('with --resume and the number of the conversation the tab has now; the old screen goes into the scrollback', () => {
    const step = wakeStart(tabOf(), NOW);
    expect(step.patch).toEqual({ sleep: '', wokeAt: NOW });
    expect(step.actions).toEqual([
      { _tag: 'Log', line: `терминал sid-1: ввод — бужу claude --resume ${A}` },
      { _tag: 'Output', data: `${CR}\n${CR}\n${CR}\n${ESC}[H` },
      { _tag: 'SpawnWake', args: ['--resume', A, '--flag'] },
    ]);
  });

  it('a number that is not a UUID is not put into the arguments; a recipe without --resume is run as it is', () => {
    const bad = wakeStart(tabOf({}, { claudeSessionId: 'not-a-number' }), NOW);
    expect(bad.actions.at(-1)).toEqual({ _tag: 'SpawnWake', args: ['--resume', 'old-id', '--flag'] });
    expect(logs(bad)).toEqual(['терминал sid-1: ввод — бужу claude --resume old-id']);
    const plain = wakeStart(tabOf({ wakeArgs: ['--continue'] }), NOW);
    expect(plain.actions.at(-1)).toEqual({ _tag: 'SpawnWake', args: ['--continue'] });
    expect(logs(plain)).toEqual(['терминал sid-1: ввод — бужу claude --resume ?']);
  });

  it('the recipe of the tab is not changed', () => {
    const args = ['--resume', 'old-id'];
    wakeStart(tabOf({ wakeArgs: args }), NOW);
    expect(args).toEqual(['--resume', 'old-id']);
  });

  it('only an asleep tab with a recipe is woken', () => {
    expect(wakeStart(tabOf({ sleep: '' }), NOW)).toEqual(NONE);
    expect(wakeStart(tabOf({ sleep: 'going' }), NOW)).toEqual(NONE);
    expect(wakeStart(tabOf({ wakeArgs: null }), NOW)).toEqual(NONE);
  });
});

describe('the two outcomes of the start', () => {
  it('claude did not start: the tab sleeps again, the held input is dropped, the reason is on the screen in red', () => {
    const step = wakeFailed(tabOf({ sleep: '', wakeQ: ['hi'] }), 'не запустился: нет файла');
    expect(step.patch).toEqual({ sleep: 'asleep', wakeQ: null });
    expect(step.actions).toEqual([
      { _tag: 'Log', line: 'терминал sid-1: claude не поднялся: не запустился: нет файла' },
      { _tag: 'Output', data: `${CR}\n${ESC}[31m[не запустился: нет файла]${ESC}[0m` },
    ]);
  });

  it('claude started: the generation and the time of the wake-up are kept, a look every 250 ms', () => {
    expect(wakeSpawned(7, NOW)).toEqual({
      patch: { wakeGen: 7, wakeT0: NOW },
      actions: [{ _tag: 'StartTimer', name: 'wake-look', ms: 250, every: true }],
    });
  });

  it('the number of the process came: the windows are told the tab as it is now', () => {
    const step = woke(tabOf({ sleep: '', pid: 5002 }));
    expect(logs(step)).toEqual(['терминал sid-1: claude поднялся, pid 5002']);
    const updated = (step.actions[1] as { msg: any }).msg;
    Schema.decodeUnknownSync(SessionInfo, { onExcessProperty: 'error' })(updated.session);
    expect(updated).toMatchObject({ ev: 'updated', session: { pid: 5002 } });
    expect('asleep' in updated.session).toBe(false);
    expect(logs(woke(tabOf({ sleep: '', pid: 0 })))).toEqual(['терминал sid-1: claude поднялся, pid не появился']);
  });
});

describe('wakeLook: is the claude that is waking up ready for the held input', () => {
  const waking = (o: Old<WakeTab> = {}): WakeTab => tabOf({ sleep: '', wakeQ: [`hi${CR}`], ...o });

  it('not yet: nothing printed, no status line, the ceiling is far', () => {
    expect(wakeLook(waking(), NOW)).toEqual(NONE);
    // A status line or output from BEFORE this wake-up does not count.
    expect(wakeLook(waking({ statusAt: NOW - 5000, outAt: NOW - 5000 }), NOW)).toEqual(NONE);
    // The status line came, but less than 500 ms ago; the output is not quiet for 3 s yet.
    expect(wakeLook(waking({ statusAt: NOW - 499, outAt: NOW - 2999, wakeT0: NOW - 4000 }), NOW)).toEqual(NONE);
  });

  it.each([
    ['the status line stood for 500 ms', { statusAt: NOW - 500 }, 'строка состояния'],
    ['the output is quiet for 3 s', { outAt: NOW - 3000, wakeT0: NOW - 4000 }, 'вывод затих'],
    ['30 s have passed', { wakeT0: NOW - 30000 }, 'потолок ожидания'],
    ['the process is gone', { ptyExited: true }, 'потолок ожидания'],
    ['another process runs already', { gen: 3 }, 'потолок ожидания'],
  ] as [string, Old<WakeTab>, string][])('ready when %s: the looks stop', (_name, o, why) => {
    const t = waking(o);
    const step = wakeLook(t, NOW);
    expect(step.actions[0]).toEqual({ _tag: 'DropTimer', name: 'wake-look' });
    expect(logs(step)).toEqual([`терминал sid-1: claude готов к вводу через ${NOW - t.wakeT0} мс (${why})`]);
  });

  it('the status line wins over the quiet output in the log', () => {
    const step = wakeLook(waking({ statusAt: NOW - 500, outAt: NOW - 3000, wakeT0: NOW - 4000 }), NOW);
    expect(logs(step)[0]).toContain('(строка состояния)');
  });

  it('ready: the first piece of the held input goes to the process, Enter apart, the next piece 150 ms later', () => {
    const step = wakeLook(waking({ statusAt: NOW - 500 }), NOW);
    expect(step.patch).toEqual({ wakeInputGen: 2, wakeQ: [CR] });
    expect(step.actions.slice(2)).toEqual([
      { _tag: 'Feed', data: 'hi' },
      { _tag: 'StartTimer', name: 'wake-input', ms: 150 },
    ]);
  });

  it('input that only woke the tab — Enter, Esc, Ctrl+C, Ctrl+D — is not given to claude', () => {
    for (const q of [[CR], [ESC], [String.fromCharCode(3), String.fromCharCode(4)], []]) {
      const step = wakeLook(waking({ statusAt: NOW - 500, wakeQ: q }), NOW);
      expect(step.patch).toEqual({ wakeQ: null });
      expect(tags(step)).toEqual(['DropTimer', 'Log']);
    }
    // Nothing was held and nothing is: the stage does not change (before S7.7 the patch said `wakeQ: null` again).
    expect(wakeLook(waking({ statusAt: NOW - 500, wakeQ: null }), NOW).patch).toEqual({});
  });

  it('the pieces belong to the process the wake-up was for: started for another one, nothing is given', () => {
    const step = wakeLook(waking({ gen: 3, wakeGen: 2 }), NOW);
    expect(step.patch).toEqual({ wakeInputGen: 2, wakeQ: null });
    expect(tags(step)).toEqual(['DropTimer', 'Log']);
  });
});

describe('wakeStep: one piece of the held input', () => {
  it('text up to Enter, then Enter itself, then the rest; the last piece leaves an empty hold', () => {
    const one = wakeStep(tabOf({ sleep: '', wakeQ: ['ab', `c${CR}d`] }));
    expect(one.patch).toEqual({ wakeQ: [`${CR}d`] });
    expect(one.actions[0]).toEqual({ _tag: 'Feed', data: 'abc' });
    const two = wakeStep(tabOf({ sleep: '', wakeQ: [`${CR}d`] }));
    expect(two.patch).toEqual({ wakeQ: ['d'] });
    expect(two.actions[0]).toEqual({ _tag: 'Feed', data: CR });
    const three = wakeStep(tabOf({ sleep: '', wakeQ: ['d'] }));
    expect(three.patch).toEqual({ wakeQ: [''] });
    expect(three.actions).toEqual([
      { _tag: 'Feed', data: 'd' },
      { _tag: 'StartTimer', name: 'wake-input', ms: 150 },
    ]);
  });

  it('nothing left: the hold ends, the tab takes input directly again', () => {
    expect(wakeStep(tabOf({ sleep: '', wakeQ: [''] }))).toEqual({ patch: { wakeQ: null }, actions: [] });
  });

  it.each([
    ['another process runs', { gen: 3 }],
    ['the process is gone', { ptyExited: true }],
  ] as [string, Old<WakeTab>][])('the rest is dropped when %s', (_name, o) => {
    expect(wakeStep(tabOf({ sleep: '', wakeQ: ['rest'], ...o }))).toEqual({ patch: { wakeQ: null }, actions: [] });
  });

  // A late piece timer of an earlier wake-up: what is held is dropped whatever the tab does now.
  it.each([
    ['the tab falls asleep again', { sleep: 'going' }],
    ['the tab is asleep again', { sleep: 'asleep' }],
  ] as [string, Old<WakeTab>][])('the rest is dropped when the process is gone and %s', (_name, o) => {
    expect(wakeStep(tabOf({ wakeQ: ['rest'], ptyExited: true, ...o }))).toEqual({
      patch: { wakeQ: null },
      actions: [],
    });
  });

  it('nothing is held: nothing is given and the stage does not change', () => {
    expect(wakeStep(tabOf({ sleep: '', wakeQ: null }))).toEqual({ patch: {}, actions: [] });
  });
});
