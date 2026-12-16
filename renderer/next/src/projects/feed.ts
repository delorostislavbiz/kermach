// What the list of the projects window shows (docs/renderer-inventory.md W2, W5, W10): the numbers of a project and the
// blocks of the feed, from the answer of `projects:list`. No drawing here.
import { Schema } from 'effect';
import type { AnswerOf } from '../../../../contract/bridge.ts';
import type { LiftedSuccess } from '../adapter/lift.ts';
import { byKind } from '../shared/agents.ts';
import { ORDER, type StateName } from '../shared/states.ts';

/** The answer of `projects:list`. */
export type List = LiftedSuccess<AnswerOf<'projects:list'>>;
export type Project = List['projects'][number];
/** A project of the list, or one main has just added: a value for a Model, never read from a file. */
export const ProjectValue = Schema.declare(
  (u): u is Project => typeof u === 'object' && u !== null && 'id' in u && 'path' in u,
);
/** The key of the block "No group" in `collapsed`; "Pinned" has none: it cannot be collapsed. */
export const NO_GROUP = '_none';

// A main process of another version may leave `states`, `kinds` and `bg` out (t13, t325, t1238): then there are none.
/** How many terminals of a project are in each state (t13). */
export const statesOf = (list: List, id: string): Readonly<Record<string, number>> => list.states?.[id] ?? {};
/** The states a project has, what waits for the person first. A code outside the table is not shown. */
export const shownStates = (list: List, id: string): readonly StateName[] => {
  const of = statesOf(list, id);
  return ORDER.filter((k) => (of[k] ?? 0) > 0);
};
/** How many terminals of a project need an answer. */
export const needOf = (list: List, id: string): number => statesOf(list, id)['waiting'] ?? 0;
/** A project with an error and nothing that waits for an answer. */
export const failedOf = (list: List, id: string): boolean =>
  !needOf(list, id) && (statesOf(list, id)['error'] ?? 0) > 0;
/** The hidden tabs of a project (t1238): they are not in the other numbers. */
export const bgOf = (list: List, id: string): number => list.bg?.[id] ?? 0;
/** Who runs in a project (t325), in the order shown. */
export const inOrder = (
  kinds: Readonly<Record<string, number>>,
): ReadonlyArray<readonly [kind: string, count: number]> =>
  Object.entries(kinds)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => byKind(a, b));
export const kindsOf = (list: List, id: string) => inOrder(list.kinds?.[id] ?? {});

/** The numbers of some projects together: the whole list, a collapsed group (t27, t330). */
export type Totals = {
  readonly projects: number;
  readonly agents: number;
  readonly need: number;
  readonly background: number;
};
export const totalsOf = (list: List, items: readonly Project[]): Totals => {
  const sum = (one: (id: string) => number): number => items.reduce((s, p) => s + one(p.id), 0);
  return {
    projects: items.length,
    agents: sum((id) => list.agents[id] ?? 0),
    need: sum((id) => needOf(list, id)),
    background: sum((id) => bgOf(list, id)),
  };
};

/**
 * When each project was opened last, as seen at one moment (t2168): the order "recent first" follows it, so opening a
 * project moves no row while the person works in the window. order.ts says when it is taken again.
 */
export type Seen = Readonly<Record<string, string>>;
/** The snapshot with the projects it does not have yet, each with the time it has now. The same one if there are none. */
export const seeNew = (seen: Seen, projects: readonly Project[]): Seen => {
  const fresh = projects.filter((p) => !Object.hasOwn(seen, p.id));
  return fresh.length ? { ...seen, ...Object.fromEntries(fresh.map((p) => [p.id, p.openedAt ?? ''])) } : seen;
};

// The sections of the column (W6, t2155): 'wait', 'run', 'all', 'pin', 'g:<group>' and 'g:_none'. The same words are in the
// view that main keeps (projects-view.json).
/** The section of a group, or of NO_GROUP. */
export const ofGroup = (key: string): string => `g:${key}`;
/** The group of a section, NO_GROUP for "No group"; '' when the section is no group. */
export const groupOf = (section: string): string => (section.startsWith('g:') ? section.slice(2) : '');
/** An agent of the project works; an agent that has no state yet counts as working too. */
export const worksOf = (list: List, id: string): boolean => {
  const of = statesOf(list, id);
  return (of['working'] ?? 0) > 0 || (!Object.keys(of).length && (list.agents[id] ?? 0) > 0);
};
/** The projects of a section. A pinned one is only in "Pinned", not in its group, as in the feed. */
export const inSection = (list: List, section: string): readonly Project[] => {
  const known = new Set(list.groups.map((g) => g.id));
  const group = groupOf(section);
  const has = (p: Project): boolean =>
    section === 'wait'
      ? needOf(list, p.id) > 0
      : section === 'run'
        ? worksOf(list, p.id)
        : section === 'pin'
          ? !!p.pinned
          : group === NO_GROUP
            ? !p.pinned && !(p.group && known.has(p.group))
            : group
              ? !p.pinned && p.group === group
              : true;
  return list.projects.filter(has);
};
/** The section that is shown for the saved one: "All projects" for a group that is gone and for a word nobody knows. */
export const sectionNow = (list: List, saved: string): string => {
  const group = groupOf(saved);
  return ['wait', 'run', 'pin', ofGroup(NO_GROUP)].includes(saved) || list.groups.some((g) => g.id === group)
    ? saved
    : 'all';
};

/** One block of the feed. */
export type Block = {
  /** The group's id or NO_GROUP; '' for "Pinned" and for a section. */
  readonly key: string;
  /** `section`: the projects of one section, the only block then, without a heading. */
  readonly kind: 'pinned' | 'group' | 'none' | 'section';
  /** The name of a group; the other blocks are named by the view. */
  readonly name: string;
  readonly items: readonly Project[];
  readonly shut: boolean;
};
/**
 * "Pinned" first, a pinned project is only there (t164); then the groups in the order of the file, an empty one too, so
 * a project can be dragged into it; then "No group". Inside a block the recently opened come first, the never opened
 * after them in the order of the file.
 * A section other than "All projects" is one block of its projects, none when it is empty; a search is over all the projects.
 */
export const blocksOf = (list: List, seen: Seen, query = '', section = 'all'): readonly Block[] => {
  const all = seeNew(seen, list.projects);
  const at = (p: Project): string => all[p.id] ?? '';
  const recent = (items: readonly Project[]) => items.toSorted((a, b) => at(b).localeCompare(at(a)));
  const groups = new Set(list.groups.map((g) => g.id));
  const shut = new Set(list.collapsed);
  const shown = found(list, query);
  const rest = shown.filter((p) => !p.pinned);
  const block = (key: string, kind: Block['kind'], name: string, items: readonly Project[]): Block => ({
    key,
    kind,
    name,
    items: recent(items),
    // A search shows what it found in a collapsed group too (the collapsed state is remembered as it was).
    shut: !query && !!key && shut.has(key),
  });
  if (!query && section !== 'all') {
    const items = inSection(list, section);
    return items.length ? [block('', 'section', '', items)] : [];
  }
  return [
    block(
      '',
      'pinned',
      '',
      shown.filter((p) => p.pinned),
    ),
    ...list.groups.map((g) =>
      block(
        g.id,
        'group',
        g.name,
        rest.filter((p) => p.group === g.id),
      ),
    ),
    block(
      NO_GROUP,
      'none',
      '',
      rest.filter((p) => !p.group || !groups.has(p.group)),
    ),
    // An empty group is visible, so a project can be dragged into it; while searching there are no empty blocks.
  ].filter((b) => b.items.length > 0 || (!query && b.kind === 'group'));
};

/** What a search looks for, as the page compares it: trimmed, in lower case. */
export const queryOf = (text: string): string => text.trim().toLowerCase();
/** The projects whose name or path has the query in them (W4); all of them without a query. `query` is already `queryOf`. */
export const found = (list: List, query: string): readonly Project[] =>
  query
    ? list.projects.filter((p) => p.name.toLowerCase().includes(query) || p.path.toLowerCase().includes(query))
    : list.projects;
/** The ids of the projects in the order of the page: the blocks one after another, each in its own order. */
export const idsOf = (blocks: readonly Block[]): readonly string[] =>
  blocks.flatMap((b) => (b.shut ? [] : b.items.map((p) => p.id)));
