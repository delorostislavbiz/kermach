// The rows of docs/renderer-inventory.md of the project window as `Case`s, one per row, named by its id
// (docs/answers-05-spikes.md §3, plan §5 S7). A case is the state the row starts from, over the fake bridge; its Play, the
// test of the same id, does what the row says (test/unit/renderer-project-rows.test.mts). The workbench lists them too.
import { Case } from 'effect/ui/testing';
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

export const ProjectRowCases = Case.make(ProjectFrame, {
  P6: { props: {}, layer: P6.layer, messages: measured },
  P9: { props: {}, layer: P9.layer, messages: measured },
  P18: { props: {}, layer: P18.layer, messages: measured },
});
