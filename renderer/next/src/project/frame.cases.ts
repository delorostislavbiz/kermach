// The states of the project window as `Case`s (docs/renderer-design.md §8.3): the workbench shows them at
// /__workbench/<Component>/<key>, and a test can mount the same ones. `threeTabs` is over the fake bridge with made-up
// tabs: its area of the terminals is told as measured, so the first list comes as on the page.
import { Case } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type FakeHandler } from '../adapter/fake.ts';
import { pageLayer } from '../mount.ts';
import { ProjectFrame, ProjectMessage } from './frame.ts';

/** A tab as main lists it. */
const session = (sid: string, title: string, more: Record<string, unknown> = {}) => ({
  sid,
  kind: 'shell',
  title,
  ownTitle: '',
  color: '#8D91A5',
  icon: '',
  state: '',
  alive: true,
  pics: false,
  ...more,
});
/** Claude at work, Codex waiting for a reply, a shell. */
export const THREE = [
  session('s1', 'Claude', { kind: 'claude', color: '#2091F6', state: 'working' }),
  session('s2', 'Codex', { kind: 'codex', color: '#ECA855', state: 'waiting' }),
  session('s3', 'Shell'),
];

/** The page over the fake bridge with these tabs; `handlers` take the place of the made-up answers. */
export const projectPage = (sessions: readonly unknown[], handlers: Record<string, FakeHandler> = {}) => {
  const fake = makeFake({
    ...PROJECT_WINDOW_ANSWERS,
    'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
    'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {} }),
    'term:list': () => ({ sessions }),
    'term:attach': () => ({ ok: true }),
    ...handlers,
  });
  return { fake, layer: pageLayer(fake.layer) };
};

const measured = [ProjectMessage.Measured({ measured: { font: true, cols: 120, rows: 40 } })];

export const ProjectFrameCases = Case.make(ProjectFrame, {
  empty: { props: {}, layer: projectPage([]).layer },
  threeTabs: { props: {}, layer: projectPage(THREE).layer, messages: measured },
});
