// Unit tests of the pure core (plan 7.1): arguments of the terminal process and the merge of tab meta.
// The expected values are the answers of the legacy daemon: its functions passed the same table.
import { describe, expect, it } from 'vite-plus/test';
import { ptyArgs } from '../../../daemon/next/core/pty-args.ts';
import { mergeMeta } from '../../../daemon/next/core/merge-meta.ts';

const B = '\\';
const argCases: Array<[string, string[], string, string[] | string]> = [
  ['no quoted argument with a space: the array as it is', ['/k', 'echo', 'a b'], 'win32', ['/k', 'echo', 'a b']],
  ['empty list', [], 'win32', []],
  ['a quoted argument with a space: one command line', ['-c', '"a b"'], 'win32', `-c "${B}"a b${B}""`],
  ['an empty argument in a command line is quoted', ['', '"a b"'], 'win32', `"" "${B}"a b${B}""`],
  [
    'backslashes before a quote and at the end are doubled',
    [`C:${B}dir with space${B}`, '"x y"', `a${B}"b`],
    'win32',
    `"C:${B}dir with space${B}${B}" "${B}"x y${B}"" "a${B}${B}${B}"b"`,
  ],
  ['a quoted argument without a space is not a reason', ['"ab"', 'c d'], 'win32', ['"ab"', 'c d']],
  ['a lone quote is not a quoted argument', ['"', 'a b'], 'win32', ['"', 'a b']],
  ['outside Windows always the array', ['-c', '"a b"'], 'linux', ['-c', '"a b"']],
  ['a tab counts as a space', ['"a\tb"'], 'win32', `"${B}"a\tb${B}""`],
];

const metaCases: Array<[string, Record<string, any>, Record<string, any>, Record<string, any>]> = [
  ['a field is added, the rest stays', { kind: 'claude', a: 1 }, { b: 2 }, { kind: 'claude', a: 1, b: 2 }],
  ['null removes a field', { kind: 'claude', a: 1 }, { a: null }, { kind: 'claude' }],
  [
    'the window does not change a conversation id the daemon has set',
    { kind: 'claude', claudeSessionId: 'old' },
    { claudeSessionId: 'new', x: 1 },
    { kind: 'claude', claudeSessionId: 'old', x: 1 },
  ],
  [
    'the window cannot remove the id either',
    { kind: 'codex', codexSessionId: 'old' },
    { codexSessionId: null },
    { kind: 'codex', codexSessionId: 'old' },
  ],
  [
    'no id yet: the window sets it',
    { kind: 'claude' },
    { claudeSessionId: 'new' },
    { kind: 'claude', claudeSessionId: 'new' },
  ],
  [
    'the same kind in the patch keeps the ids',
    { kind: 'claude', claudeSessionId: 'old' },
    { kind: 'claude', claudeSessionId: 'new' },
    { kind: 'claude', claudeSessionId: 'old' },
  ],
  [
    'another kind: the ids of the former program are dropped',
    { kind: 'claude', claudeSessionId: 'old', codexSessionId: 'c', a: 1 },
    { kind: 'shell' },
    { kind: 'shell', a: 1 },
  ],
  [
    'another kind with a new id: the new id is taken',
    { kind: 'claude', claudeSessionId: 'old' },
    { kind: 'codex', codexSessionId: 'new' },
    { kind: 'codex', codexSessionId: 'new' },
  ],
  ['an empty patch changes nothing', { kind: 'claude', a: 1 }, {}, { kind: 'claude', a: 1 }],
];

describe('ptyArgs', () => {
  it.each(argCases)('%s', (_title, input, platform, want) => {
    const copy = [...input];
    expect(ptyArgs(input, platform)).toEqual(want);
    expect(input).toEqual(copy);
  });
});
describe('mergeMeta', () => {
  it.each(metaCases)('%s', (_title, had, patch, want) => {
    const before = JSON.stringify(had);
    expect(mergeMeta(had, patch)).toEqual(want);
    // The former meta is not changed in place.
    expect(JSON.stringify(had)).toBe(before);
  });
});
