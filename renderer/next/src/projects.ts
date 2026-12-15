// The spike's projects page (docs/answers-05-outline.md §6 (2)): a blank Effect UI mount and the CSP checks, served
// from kermach-app://app instead of file://.
import { Effect, Layer, Schema } from 'effect';
import { BrowserHost, Html } from 'effect/ui/html';
import { projectsCount } from './adapter/bridge.ts';
import { common, spike } from './checks.ts';

const Blank = Html.component({ name: 'Blank', model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.h1.attr('id', 'mounted').children('projects page'),
});
Effect.runFork(Layer.launch(Layer.suspend(() => BrowserHost.mount(Blank, {}, document.getElementById('app')!))));

void (async () => {
  await common();
  spike.results.projectsList = await Effect.runPromise(
    projectsCount.pipe(Effect.match({ onSuccess: (n) => `ok, ${n} chars`, onFailure: (e) => `failed: ${e._tag}` })),
  );
  spike.done = true;
})();
