// The rows of docs/renderer-inventory.md of the project window as `Case`s, one per row, named by its id
// (docs/answers-05-spikes.md §3, plan §5 S7). A case is the state the row starts from, over the fake bridge; its Play, the
// test of the same id, does what the row says (test/unit/renderer-project-rows.test.mts). The workbench lists them too.
import { Layer } from 'effect';
import { Case } from 'effect/ui/testing';
import { pageLayer } from '../mount.ts';
import { startShell } from '../shared/shell.ts';
import { LOOK } from '../workbench-theme.ts';
import { measured, projectPage, session } from './frame.cases.ts';
import { ProjectFrame } from './frame.ts';

/** P18: a tab of each kind a close can meet. The close of `slow` waits until the Play answers it (`held`). */
export const P18_TABS = [
  session('shell', 'Shell'),
  session('claude', 'Fix', { kind: 'claude' }),
  session('codex', 'Review', { kind: 'codex' }),
  session('credits', 'On credits', { kind: 'credits' }),
  session('agent', 'Tester', { kind: 'agent:tester' }),
  session('dead', 'Ended', { kind: 'claude', alive: false }),
  session('last', 'Last'),
  session('slow', 'Slow'),
];
/** What the Play of P18 holds of main: the answer of the close of `slow`, and the list main gives now. */
export const P18Main = {
  held: (_answer: unknown) => {},
  sessions: P18_TABS as readonly unknown[],
};

export const P6 = projectPage([]);
export const P9 = projectPage([session('shell', 'Shell')]);
export const P18 = projectPage(P18_TABS, {
  'term:list': () => ({ sessions: P18Main.sessions }),
  'term:close': (sid: unknown) => (sid === 'slow' ? new Promise((answer) => (P18Main.held = answer)) : { ok: true }),
  // A new tab that main refuses gets the "Error" tab of the page.
  'term:create': () => ({ error: 'no program' }),
});

/** P12: a Claude tab whose turn ended at `at`, a Codex tab that waits, a shell that ended. */
export const P12_AT = '2026-12-18T10:00:00.000Z';
export const P12 = projectPage([
  session('claude', 'Fix', { kind: 'claude', state: 'done', stateAt: P12_AT }),
  session('codex', 'Review', { kind: 'codex', state: 'waiting' }),
  session('ended', 'Ended', { alive: false }),
]);
export const P10 = projectPage([session('shell', 'Shell')]);
export const N7 = projectPage([session('shell', 'Shell')]);
/** L7: the preferences main keeps have a width of the panel (the `kermach.rightWidth` of the legacy page, D-036). */
export const L7 = projectPage([session('shell', 'Shell')], {
  'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {}, rightWidth: 500 }),
});
/** P39: what main gives of the look, the words and the own icons; the Play changes it and says so. */
export const P39Main = {
  first: { look: LOOK, dict: null, tabIcons: [], prefs: { imported: true } } as Record<string, unknown>,
};
const p39 = projectPage(
  [session('claude', 'Fix', { kind: 'claude', state: 'waiting', icon: 'my-0bac85e62bad', ownLook: true })],
  {
    'settings:first': () => P39Main.first,
  },
);
/**
 * With the start of the page (mount.ts), which is what hears `settings:changed` and `tabIcons:changed`. It reads the look
 * itself, so its registry has none before.
 */
export const P39 = {
  fake: p39.fake,
  layer: Layer.effectDiscard(startShell('Project')).pipe(Layer.provideMerge(pageLayer(p39.fake.layer))),
};

export const ProjectRowCases = Case.make(ProjectFrame, {
  L7: { props: {}, layer: L7.layer, messages: measured },
  N7: { props: {}, layer: N7.layer, messages: measured },
  P6: { props: {}, layer: P6.layer, messages: measured },
  P9: { props: {}, layer: P9.layer, messages: measured },
  P10: { props: {}, layer: P10.layer, messages: measured },
  P12: { props: {}, layer: P12.layer, messages: measured },
  P18: { props: {}, layer: P18.layer, messages: measured },
  P39: { props: {}, layer: P39.layer, messages: measured },
});
