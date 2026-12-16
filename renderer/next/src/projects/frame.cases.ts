// The states of the projects window as `Case`s (docs/renderer-design.md §8.3), over the fake bridge with made-up projects.
// The looks Kermach and Termius Dark have the table and the tiles with a path; `old…` is the list of the other themes.
import { Effect, Layer } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Case } from 'effect/ui/testing';
import { makeFake, type FakeHandler } from '../adapter/fake.ts';
import { pageLayer } from '../mount.ts';
import { lookAtom, type LookValue } from '../shared/look.ts';
import type { List, Project } from './feed.ts';
import { ProjectsFrame, ProjectsMessage } from './frame.ts';

const project = (id: string, name: string, more: Partial<Project> = {}): Project => ({
  id,
  name,
  path: `D:/work/${name.toLowerCase().replaceAll(' ', '-')}`,
  color: '#3366cc',
  icon: 'folder',
  group: null,
  ...more,
});
export const EMPTY: List = {
  groups: [],
  projects: [],
  counts: {},
  agents: {},
  kinds: {},
  states: {},
  bg: {},
  collapsed: [],
  mode: 'list',
  section: 'all',
};
/** Every kind of block and every state of a row. */
export const FULL: List = {
  ...EMPTY,
  groups: [
    { id: 'g1', name: 'Clients' },
    { id: 'g2', name: 'Archive' },
    { id: 'g3', name: 'Ideas' },
  ],
  projects: [
    project('p1', 'Shop', { pinned: true, icon: 'cart', color: '#e0883a', openedAt: '2026-12-10T10:00:00.000Z' }),
    project('p2', 'Bakery site', { group: 'g1', openedAt: '2026-12-09T10:00:00.000Z' }),
    project('p3', 'Clinic', { group: 'g1', color: 'red', openedAt: '2026-12-11T10:00:00.000Z' }),
    project('p4', 'Old blog', { group: 'g2' }),
    project('p5', 'Notes'),
    project('p6', 'Parser', { openedAt: '2026-12-01T10:00:00.000Z' }),
  ],
  counts: { p1: 4, p2: 1, p3: 1, p4: 1, p6: 2 },
  agents: { p1: 3, p3: 1, p4: 1 },
  kinds: { p1: { term: 1, codex: 1, claude: 2 }, p2: { term: 1 }, p3: { 'agent:unknown': 1 }, p4: { claude: 1 } },
  states: { p1: { waiting: 1, error: 1, working: 1, done: 1 }, p3: { error: 1 }, p4: { waiting: 2 } },
  bg: { p1: 2, p5: 1 },
  collapsed: ['g2'],
};
/** A theme of the older list: only the name of the look matters to the page. */
export const OLD: LookValue = { id: 'glass', kind: 'light', ui: 'glass', window: {}, terminal: {}, vars: {} };

/** The projects page over the fake bridge, as main answers it. */
export const pageOf = (list: List, look: LookValue = null, handlers: Record<string, FakeHandler> = {}) => {
  const fake = makeFake({ 'projects:list': () => list, 'projects:orcaHas': () => false, ...handlers });
  return Layer.effectDiscard(Effect.map(AtomRegistry.AtomRegistry, (registry) => registry.set(lookAtom, look))).pipe(
    Layer.provideMerge(pageLayer(fake.layer)),
  );
};
const tiles: List = { ...FULL, mode: 'tiles' };

const messages = [ProjectsMessage.Failed({ text: 'The folder does not exist.' })];

/** What main answers in each of the states below. */
export const STATES = {
  table: [FULL],
  tiles: [tiles],
  oldRows: [FULL, OLD],
  oldTiles: [tiles, OLD],
  first: [EMPTY],
  firstWithOrca: [EMPTY, null, { 'projects:orcaHas': () => true }],
} satisfies Record<string, Parameters<typeof pageOf>>;

export const ProjectsFrameCases = Case.make(ProjectsFrame, {
  table: { props: {}, layer: pageOf(...STATES.table) },
  tiles: { props: {}, layer: pageOf(...STATES.tiles) },
  oldRows: { props: {}, layer: pageOf(...STATES.oldRows) },
  oldTiles: { props: {}, layer: pageOf(...STATES.oldTiles) },
  first: { props: {}, layer: pageOf(...STATES.first) },
  firstWithOrca: { props: {}, layer: pageOf(...STATES.firstWithOrca) },
  notice: { props: {}, layer: pageOf(FULL), messages },
  oldNotice: { props: {}, layer: pageOf(FULL, OLD), messages },
});
