// The fake adapter of the workbench (docs/answers-05-outline.md §3.13, §4.2): the same client service as
// terminals.ts, answered from fixtures. It never reads window.kermach, so the screen runs in a plain browser.
import { Effect, Layer } from 'effect';
import { TerminalsClient } from './terminals.ts';

const tab = (sid: string, kind: string, title: string) => ({
  sid,
  kind,
  title,
  ownTitle: '',
  color: '',
  icon: '',
  state: 'idle',
  alive: true,
  pics: false,
  pid: 1000,
  createdAt: '2026-12-15T12:00:00.000Z',
});

/** Fixture tabs: no user data. */
export const fixtureSessions = [tab('fixture-1', 'shell', 'shell'), tab('fixture-2', 'claude', 'agent')];

export const FakeTerminalsClient = Layer.succeed(TerminalsClient, (_tag, _payload) =>
  Effect.succeed({ sessions: fixtureSessions }),
);
