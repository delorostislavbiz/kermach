// What plain code threw, as the failure of an `Effect.try` (docs/answers-03-r27.md §4): the thrown value is kept as
// it is, under a name, so the failure of the effect has a type and is not a bare `unknown`.
export interface Thrown {
  readonly _tag: 'Thrown';
  readonly cause: unknown;
}

export const thrown = (cause: unknown): Thrown => ({ _tag: 'Thrown', cause });
