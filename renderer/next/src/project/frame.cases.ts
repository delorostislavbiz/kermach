// The states of the project window as `Case`s (docs/renderer-design.md §8.3): the workbench shows them at
// /__workbench/<Component>/<key>, and a test can mount the same ones. `threeTabs` is over the fake bridge with made-up
// tabs: its area of the terminals is told as measured, so the first list comes as on the page. `everyState` has a tab in
// each state and with each sign of the list and the strip (P14). `rail` has five projects in the section "Projects" (P7).
import { Case } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type FakeHandler } from '../adapter/fake.ts';
import { casePage, LOOK } from '../workbench-theme.ts';
import { ProjectFrame, ProjectMessage } from './frame.ts';

/** A tab as main lists it. */
export const session = (sid: string, title: string, more: Record<string, unknown> = {}) => ({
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

const SENT = new Date(2026, 11, 18, 9, 5).getTime();
/** A tab in each state and with each sign of a row and a strip tab (docs/renderer-inventory.md P14). */
export const EVERY_STATE = [
  session('w', 'Claude <a & "b">', { kind: 'claude', color: '#2091F6', icon: 'sparkle', state: 'working' }),
  session('q', 'Codex', { kind: 'codex', color: '#ECA855', icon: 'code', state: 'waiting' }),
  session('d', 'Claude, no questions', { kind: 'claude', color: '#2091F6', state: 'done', bypass: true }),
  session('e', 'An error', { alive: false, state: 'error' }),
  session('x', 'Exited', { alive: false }),
  session('f', 'Did not start', { kind: 'claude', alive: false, failed: true, notice: 'claude.exe is not found' }),
  session('g', 'Did not start, said why', {
    alive: false,
    failed: true,
    notice: 'Failed to start: the folder is gone',
  }),
  session('c', 'Connecting', { connecting: true, state: 'working' }),
  session('o', 'Own colour', { color: '#123456', icon: 'rocket', runs: 'codex' }),
  session('h', 'Warmed up', { kind: 'claude', warm: true, warmLast: { how: 'sent', why: '', at: SENT } }),
  session('s', 'Warm-up skipped', { kind: 'claude', warm: true, warmLast: { how: 'skip', why: 'draft', at: SENT } }),
  session('u', 'Skipped, new reason', {
    kind: 'claude',
    warm: true,
    warmLast: { how: 'skip', why: 'some new reason', at: SENT },
  }),
  session('b', 'Bad values', { color: 'red', icon: 'no such icon', state: 'something else' }),
];

/** A project of the section "Projects" as main lists it (main/app.ts `projects:rail`). */
export const railProject = (id: string, name: string, place: number, more: Record<string, unknown> = {}) => ({
  id,
  name,
  color: '#3366cc',
  icon: 'folder',
  image: undefined,
  open: false,
  openedAt: '',
  pinned: false,
  place,
  tabs: 0,
  waiting: 0,
  working: 0,
  ...more,
});
/**
 * Five projects of the section (P7): this window's at work, one that waits for a reply (pinned, no window), one quiet with
 * a window and no tabs, one never opened with a colour and an icon that are not good, and a pinned one at work.
 */
export const FIVE = [
  railProject('p1', 'Shop', 0, { open: true, openedAt: '2026-12-12T10:00:00.000Z', tabs: 2, working: 1 }),
  railProject('p2', 'Blog', 1, {
    color: '#ECA855',
    icon: 'code',
    openedAt: '2026-12-10T10:00:00.000Z',
    pinned: true,
    tabs: 1,
    waiting: 1,
  }),
  railProject('p3', 'Docs <a & "b">', 2, { open: true, openedAt: '2026-12-17T10:00:00.000Z' }),
  railProject('p4', 'Old', 3, { color: 'red', icon: 'no such icon', openedAt: '2026-11-01T10:00:00.000Z' }),
  railProject('p5', 'Site', 4, {
    color: '#2091F6',
    icon: 'rocket',
    open: true,
    openedAt: '2026-12-18T10:00:00.000Z',
    pinned: true,
    tabs: 3,
    working: 2,
  }),
];

/** The page over the fake bridge with these tabs; `handlers` take the place of the made-up answers. */
export const projectPage = (sessions: readonly unknown[], handlers: Record<string, FakeHandler> = {}) => {
  const fake = makeFake({
    ...PROJECT_WINDOW_ANSWERS,
    'settings:first': () => ({ look: LOOK, dict: null, tabIcons: [], prefs: { imported: true } }),
    'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {} }),
    'term:list': () => ({ sessions }),
    'term:attach': () => ({ ok: true }),
    ...handlers,
  });
  return { fake, layer: casePage(fake.layer) };
};

export const measured = [ProjectMessage.Measured({ measured: { font: true, cols: 120, rows: 40 } })];

export const ProjectFrameCases = Case.make(ProjectFrame, {
  empty: { props: {}, layer: projectPage([]).layer },
  threeTabs: { props: {}, layer: projectPage(THREE).layer, messages: measured },
  everyState: { props: {}, layer: projectPage(EVERY_STATE).layer, messages: measured },
  rail: {
    props: {},
    layer: projectPage(THREE, { 'projects:rail': () => ({ current: 'p1', projects: FIVE }) }).layer,
    messages: measured,
  },
});
