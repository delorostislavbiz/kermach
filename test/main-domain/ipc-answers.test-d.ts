// Type tests of the adapter's handler types (main/ipc/adapter.ts), checked by `pnpm typecheck` (test/main-domain).
// A handler's return value is typed by the contract: AnswerOf<tag> or a promise of it (docs/answers-05-s2.md §2). The
// arguments stay loose, the adapter is lenient on purpose (docs/main-design.md §1.3). Before m05 a handler was
// `(e: any, ...args: any[]) => unknown`, so no answer was checked. Each @ts-expect-error below is a handler whose
// answer leaves the contract, and this type has to refuse it.
import type { Handlers } from '../../main/ipc/adapter.ts';

/** One handler of the group `projects`, as a module gives it. */
type H<K extends keyof Handlers<'projects'>> = NonNullable<Handlers<'projects'>[K]>;

// projects:canCopy answers a boolean (or `{ error }`), not a number.
// @ts-expect-error a wrong answer of an invoke
export const canCopy: H<'projects:canCopy'> = () => 1;
// The same through a promise.
// @ts-expect-error a wrong answer of an async invoke
export const isCopy: H<'projects:isCopy'> = async () => 'yes';
// projects:removeCopy's `dirty` is the list of changed files, not a boolean.
// @ts-expect-error dirty is a string[]
export const removeCopy: H<'projects:removeCopy'> = async () => ({ error: 'x', dirty: true });
// A group's handler table: a wrong answer fails in the table too.
export const table: Handlers<'projects'> = {
  // @ts-expect-error projects:pick answers the folder, a string
  'projects:pick': () => 0,
};

// The right answers pass, with loose arguments.
export const ok: Handlers<'projects'> = {
  'projects:canCopy': (_e, _id) => false,
  'projects:isCopy': async () => ({ error: 'x' }),
  'projects:removeCopy': async (_e, _id, _force) => ({ error: 'x', dirty: ['a.txt'] }),
  'projects:pick': async () => '',
};
