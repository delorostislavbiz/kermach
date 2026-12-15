// The spike's one screen: the tabs of the window, one list per query. The project page mounts it over the adapter,
// the workbench (workbench.ts) over the fake adapter.
import { Schema } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { Html } from 'effect/ui/html';
import { TermList, TermListUnkeyed } from '../adapter/terminals.ts';

// One list per query: the probe reads data-sids after it creates a tab.
export const Terms = Html.component({
  name: 'Terms',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    keyed: { query: TermList, args: () => ({}) },
    unkeyed: { query: TermListUnkeyed, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div(
      ...(['keyed', 'unkeyed'] as const).map((name) =>
        AsyncResult.match(h.queries[name], {
          onInitial: () => h.p.attr('id', name).attr('data-state', 'initial').children('…'),
          onFailure: ({ cause }) => h.p.attr('id', name).attr('data-state', 'failure').children(String(cause)),
          onSuccess: ({ value }) =>
            h.ul
              .attr('id', name)
              .attr('data-state', 'success')
              .attr('data-sids', value.sessions.map((s) => s.sid).join(','))
              .children(value.sessions.map((s) => h.li.key(s.sid).children(s.sid))),
        }),
      ),
    ),
});
