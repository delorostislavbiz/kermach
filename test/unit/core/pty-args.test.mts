// Unit tests of the pure core (plan 7.1): arguments of the terminal process and the merge of tab meta.
// Two providers: legacy — `ptyArgs` (with `quotedSpace`, `winArg`) and `mergeMeta` cut out of daemon/daemon.js as text
// (the reference), next — daemon/next/core/pty-args.ts and merge-meta.ts.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ptyArgs } from '../../../daemon/next/core/pty-args.ts';
import { mergeMeta } from '../../../daemon/next/core/merge-meta.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'), 'utf8');
const lineOf = (rx: RegExp): string => {
  const m = rx.exec(SRC);
  if (!m) throw new Error(`not found in daemon/daemon.js: ${rx}`);
  return m[0];
};
const fnOf = (head: string): string => {
  const a = SRC.indexOf(head);
  if (a < 0) throw new Error(`not found in daemon/daemon.js: ${head}`);
  return SRC.slice(a, SRC.indexOf('\n}\n', a) + 2);
};

type Args = (args: string[], platform: string) => string[] | string;
const legacyArgs: Args = (args, platform) =>
  new Function(
    'process',
    `${lineOf(/^const quotedSpace = .*$/m)}\n${lineOf(/^const winArg = .*$/m)}\n${fnOf('function ptyArgs(')}\nreturn ptyArgs;`,
  )({ platform })(args);
type Merge = (had: Record<string, any>, patch: Record<string, any>) => Record<string, any>;
const legacyMerge: Merge = (had, patch) =>
  new Function(`${fnOf('function mergeMeta(')}\nreturn mergeMeta;`)()(had, patch);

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

for (const [name, args, merge] of [
  ['legacy', legacyArgs, legacyMerge],
  ['next', ptyArgs, mergeMeta],
] as Array<[string, Args, Merge]>) {
  describe(`ptyArgs (${name})`, () => {
    for (const [title, input, platform, want] of argCases)
      it(title, () => {
        const copy = [...input];
        expect(args(input, platform)).toEqual(want);
        expect(input).toEqual(copy);
      });
  });
  describe(`mergeMeta (${name})`, () => {
    for (const [title, had, patch, want] of metaCases)
      it(title, () => {
        const before = JSON.stringify(had);
        expect(merge(had, patch)).toEqual(want);
        // The former meta is not changed in place.
        expect(JSON.stringify(had)).toBe(before);
      });
  });
}
