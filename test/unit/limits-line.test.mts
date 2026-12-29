// What the two built-in plugins say in the bottom line of the project window (plan 1.5.0 §4.4): the real code of
// plugins/limits/window.js and plugins/git/window.js, and the order of the keys and of the room (project/bottom-parts.ts).
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { goTo, roomOf } from '../../renderer/next/src/project/bottom-parts.ts';

type Seg = { text: string; tip: string; reset?: boolean; level?: string };
type Part = { key: string; label: string; used: number | null; segs: Seg[]; tail: string[] };
const need = createRequire(import.meta.url);
const L = need('../../plugins/limits/window.js') as {
  limitsParts: (data: unknown, now: number) => Part[];
  limitsShown: (parts: Part[], open: { kind: string; name: string }, all: boolean) => Part[];
  limitsText: (p: Part) => string;
  limitsHint: (p: Part) => string;
  limitsShort: (ms: number) => string;
  limitsLevel: (used: number) => string | undefined;
};
const { gitLine } = need('../../plugins/git/window.js') as {
  gitLine: (last: unknown) => { text: string; tip: string; unread: string };
};

const MIN = 60000;
const NOW = new Date(2026, 11, 29, 12, 40).getTime();
const secs = (ms: number) => Math.round((NOW + ms) / 1000);
const fill = (s: string, vars: Record<string, unknown> = {}) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

beforeAll(() => {
  vi.stubGlobal('I18n', {
    t: (_k: string, en: string, vars?: Record<string, unknown>) => fill(en, vars),
    n: (_k: string, n: number, en: string[]) => fill(en[n === 1 ? 0 : 2] ?? '', { n }),
  });
});
afterAll(() => void vi.unstubAllGlobals());

const wins = (five: number, week: number, left = 100 * MIN) => ({
  five_hour: { used_percentage: five, resets_at: secs(left) },
  seven_day: { used_percentage: week, resets_at: secs(3 * 24 * 60 * MIN) },
});
const ok = (rate_limits: object, ts = NOW - MIN) => ({ status: 'ok', ts, rate_limits });

describe('the limits in the bottom line', () => {
  it('the name, the share of 5 hours, the time to the reset, the share of the week', () => {
    const [claude, codex] = L.limitsParts({ claude: ok(wins(72, 38)), codex: ok(wins(24, 11, 185 * MIN)) }, NOW);
    expect(L.limitsText(claude!)).toBe('Claude 5h 72% · 1h 40m · 7d 38%');
    expect(L.limitsText(codex!)).toBe('Codex 5h 24% · 3h 5m · 7d 11%');
    expect([claude?.used, claude?.segs.map((s) => [s.level, s.reset])]).toEqual([
      72,
      [
        ['warn', undefined],
        [undefined, true],
        [undefined, undefined],
      ],
    ]);
    expect(L.limitsHint(claude!).split('\n').slice(0, 2)).toEqual([
      'Claude has used 72 % of its 5-hour limit',
      'The 5-hour limit of Claude resets in 1 h 40 min, at 14:20',
    ]);
  });

  it('yellow from 60 %, red from 80 %', () => {
    expect([59, 60, 79, 80, 100].map(L.limitsLevel)).toEqual([undefined, 'warn', 'warn', 'bad', 'bad']);
  });

  it('the time to the reset is short in the line', () => {
    expect([20000, 25 * MIN, 60 * MIN, 100 * MIN, 24 * 60 * MIN, 76 * 60 * MIN].map(L.limitsShort)).toEqual([
      '<1m',
      '25m',
      '1h',
      '1h 40m',
      '1d',
      '3d 4h',
    ]);
  });

  it('no number is not a zero: no data, a reset that has passed and old figures are three things', () => {
    const texts = (d: unknown) => L.limitsText(L.limitsParts({ claude: d }, NOW)[0]!);
    const used = (d: unknown) => L.limitsParts({ claude: d }, NOW)[0]!.used;
    expect([texts(undefined), used(undefined)]).toEqual(['Claude no data', null]);
    const none = { status: 'error', reason: 'no_file', message: 'no limits file' };
    expect([texts(none), L.limitsHint(L.limitsParts({ claude: none }, NOW)[0]!)]).toEqual([
      'Claude no data',
      'no limits file',
    ]);
    // The previous share is wrong after the reset, and there is no new one yet.
    const passed = ok(wins(72, 38, 0));
    expect([texts(passed), used(passed)]).toEqual(['Claude was reset at 12:40 · 7d 38%', null]);
    expect(L.limitsHint(L.limitsParts({ claude: passed }, NOW)[0]!)).toContain('New figures come with the next answer');
    expect(texts(ok(wins(72, 38), NOW - 80 * MIN))).toBe('Claude 5h 72% · 1h 40m · 7d 38% · as of 11:20');
    const failed = { ...ok(wins(0, 38)), status: 'error', message: 'it did not answer' };
    expect([texts(failed), used(failed)]).toEqual(['Claude 5h 0% · 1h 40m · 7d 38% · as of 12:39', 0]);
    expect(L.limitsHint(L.limitsParts({ claude: failed }, NOW)[0]!)).toContain(
      'The last reading failed: it did not answer',
    );
  });

  it('an agent with other windows, and the credits', () => {
    const month = { month: { used_percentage: 81, resets_at: null } };
    const parts = L.limitsParts(
      { agents: { grok: { ...ok(month), label: 'Grok' } }, credits: { month: 1.5, turns: 3, from: NOW } },
      NOW,
    );
    expect(parts.map(L.limitsText)).toEqual([
      'Claude no data',
      'Codex no data',
      'Grok 30d 81%',
      'Credits spent $1,50 this month in Kermach tabs',
    ]);
  });

  it('the agent of the open tab, or all of them; nobody has the figures of another', () => {
    const parts = L.limitsParts(
      { claude: ok(wins(72, 38)), agents: { opencode: { ...ok(wins(5, 6)), label: 'OpenCode Go' } } },
      NOW,
    );
    const shown = (kind: string, name = '', all = false) => L.limitsShown(parts, { kind, name }, all).map((p) => p.key);
    expect(shown('codex')).toEqual(['codex']);
    expect(shown('')).toEqual(['claude']);
    expect(shown('agent:opencode2')).toEqual(['opencode']);
    expect(shown('codex', '', true)).toEqual(['claude', 'codex', 'opencode']);
    expect(L.limitsShown(parts, { kind: 'agent:goose', name: 'Goose' }, false).map(L.limitsText)).toEqual([
      'Goose no data',
    ]);
  });
});

describe('git in the bottom line', () => {
  const at = (more: object) => ({ branch: 'invoice-csv', ahead: 0, behind: 0, total: 0, files: [], ...more });

  it('the branch, the commits ahead and behind, the changed files', () => {
    expect(gitLine(at({ ahead: 2, behind: 1, total: 3, upstream: 'origin/invoice-csv' }))).toEqual({
      text: 'invoice-csv ↑2 ↓1, 3 changed files',
      tip: [
        'The branch invoice-csv tracks origin/invoice-csv',
        '2 commits are not pushed yet',
        '1 commit is not pulled yet',
        '3 changed files',
        'A press shows or hides the changes',
      ].join('\n'),
      unread: '',
    });
    expect(gitLine(at({ branch: 'main' })).text).toBe('main, no changes');
  });

  it('not read is not "no changes", and a folder shown as one line is "at least"', () => {
    expect(gitLine(at({ unread: 'git', why: 'timeout' })).text).toBe('invoice-csv, Git did not answer: timeout');
    expect(gitLine(at({ branch: '', unread: 'many' })).text).toBe('Git state not read: too many changes');
    expect(gitLine(at({ total: 4, folded: true })).text).toBe('invoice-csv, at least 4 changed files');
    expect(gitLine(at({ outer: 'notes' })).text).toBe('invoice-csv, no changes, folder inside repository notes');
  });
});

describe('the parts of the bottom line', () => {
  it('← → go around, Home and End to the edges, another key is not of the line', () => {
    expect([goTo('ArrowRight', 2, 3), goTo('ArrowLeft', 0, 3), goTo('ArrowRight', 0, 3)]).toEqual([0, 2, 1]);
    expect([goTo('Home', 2, 3), goTo('End', 0, 3), goTo('a', 1, 3), goTo('Home', 0, 0)]).toEqual([0, 2, -1, -1]);
  });

  it('the first step at which the line fits; the last one is put on even when nothing fits', () => {
    const tried: number[] = [];
    const at = (fit: number) => roomOf((n) => (tried.push(n), n >= fit));
    expect([at(0), at(2), at(9)]).toEqual([0, 2, 4]);
    expect(tried).toEqual([0, 0, 1, 2, 0, 1, 2, 3, 4]);
  });
});
