// The workbench entry (docs/answers-05-outline.md §3.13): served by `vp dev` only, never built for the app. The
// screen of the project page over the fake adapter; DevToolsVite adds the overlay and the MCP server.
import { Effect, Layer } from 'effect';
import { Reactivity } from 'effect/reactivity';
import { BrowserHost } from 'effect/ui/html';
import { FakeTerminalsClient } from './adapter/fake.ts';
import { TermList, TermListUnkeyed } from './adapter/terminals.ts';
import { Terms } from './screens/terms.ts';

const Queries = Layer.mergeAll(TermList.layer, TermListUnkeyed.layer).pipe(Layer.provide(FakeTerminalsClient));
const App = Layer.suspend(() => BrowserHost.mount(Terms, {}, document.getElementById('app')!)).pipe(
  Layer.provide(Queries),
  Layer.provide(Reactivity.layer),
);
Effect.runFork(Layer.launch(App));
