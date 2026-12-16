// Type tests of the bridge's type (contract/bridge.ts), checked by `pnpm typecheck` (the contract project). A member
// declared in BRIDGE without `fields` takes the channel's payload as its arguments, and a subscription without `fields`
// gives its callback nothing. Before m05 they were `(...a: never[])`: under the table's `satisfies Entry` the helpers
// inferred `fields` as `readonly string[]` from the expected type, so `satisfies KermachBridge` (main/preload.ts) let
// any argument list through. Each @ts-expect-error below is a wrong member that this type has to refuse.
import type { AnswerOf, KermachBridge, PayloadOf } from './bridge.ts';

type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false;
const equal = <A, B>(ok: Equal<A, B>) => ok;
/** A positional payload as a parameter list: `Parameters` gives the tuple without `readonly`. */
type Args<T> = { -readonly [K in keyof T]: T[K] };

// An invoke member: an implementation with a wrong argument list fails, as in the preload's `satisfies`.
// @ts-expect-error projects:list takes no arguments
export const list: KermachBridge['projects']['list'] = null as unknown as (n: number) => never;
// @ts-expect-error projects:add takes the folder, a string
export const add: KermachBridge['projects']['add'] = null as unknown as (n: number) => never;
// @ts-expect-error layout:set takes the layout, an object
export const set: KermachBridge['layout']['set'] = null as unknown as (n: number) => never;
// @ts-expect-error term:list takes its options, an object
export const termList: KermachBridge['term']['list'] = null as unknown as (n: number) => never;
// A send member, the same.
// @ts-expect-error win:min takes no arguments
export const minimize: KermachBridge['win']['minimize'] = null as unknown as (n: number) => void;

// A subscription without `fields`: the page's callback gets nothing, so one that waits for an argument fails.
declare const bridge: KermachBridge;
// @ts-expect-error win:blur is a void signal
bridge.win.onBlur((n: number) => n);

// The parameters are the payload's, exactly.
export const exact = [
  equal<Parameters<KermachBridge['projects']['list']>, []>(true),
  equal<Parameters<KermachBridge['projects']['add']>, Args<PayloadOf<'projects:add'>>>(true),
  equal<Parameters<KermachBridge['layout']['set']>, Args<PayloadOf<'layout:set'>>>(true),
  equal<Parameters<KermachBridge['term']['list']>, [PayloadOf<'term:list'>]>(true),
  equal<Parameters<Parameters<KermachBridge['term']['onChanged']>[0]>, []>(true),
];

// The answer of projects:list (m05 S5): the three fields main keeps in projects.json next to the rest, and the five
// maps of counts() (main/projects-window.ts), which were open maps of unknown.
type List = Exclude<AnswerOf<'projects:list'>, { readonly error: string }>;
type Row = List['projects'][number];
type PerProject = { readonly [id: string]: number };
type PerProjectAndName = { readonly [id: string]: { readonly [name: string]: number } };
type Extra = { readonly image?: string; readonly pinned?: boolean; readonly bypass?: boolean };
export const projectsList = [
  equal<Pick<Row, 'image' | 'pinned' | 'bypass'>, Extra>(true),
  equal<List['counts'], PerProject>(true),
  equal<List['agents'], PerProject>(true),
  equal<List['bg'], PerProject>(true),
  equal<List['kinds'], PerProjectAndName>(true),
  equal<List['states'], PerProjectAndName>(true),
];
