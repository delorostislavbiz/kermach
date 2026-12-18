// The main tab, the companions and the hand-over (docs/renderer-inventory.md P30, P31), from renderer/project-page.js:1296-1335
// (`mainSid`, `compsSet`, `mainAsk`, the events `main` and `companions` of the plugin "Roadmap") and :1739-1758
// (`companionAsk`).
// - The window asks the plugin "Roadmap" once (`mainGet`, `companions`) and hears its events `main` and `companions`: the
//   star after the name of the main tab, the diamond after the name of a companion (and "nobody to tell" when its lines did
//   not reach the main session). Both are drawn in the list and on the strip (tab-list.ts `marks`).
// - The topic of a companion that has no name of its own becomes the name of its tab, once, and then the plugin is told
//   (`companionNamed`): otherwise Claude would change it to the topic of the conversation.
// - "Main tab" of the menu of a tab calls `mainSet` (tab-act.ts); "Companion session…" of the menu "+" asks the topic and
//   the agent (`Companion` here) and calls `companion`. "Hand over" only fires the DOM event `kermach:handoff` with the
//   kind and the conversation ids of the tab: the plugin "History" shows the dialog (`HandOver`).
// - Which plugins are on is what the legacy page asks the document: a tag `[data-plugin="roadmap"]` the loader put in
//   (`roadmapOn`, `historyOn`). `pluginTags` tells it at the start and after each tag that comes to the body.
import { Effect, Queue, Schema, Stream, type Cause } from 'effect';
import { Command } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { UiSchema, Component } from 'effect/ui';
import { Layer } from 'effect';
import { PluginCall } from '../adapter/plugins.ts';
import { Journal } from '../adapter/terminals.ts';
import { errorText } from '../shared/error-text.ts';
import { Lang, translator } from '../shared/i18n.ts';
import { Menu } from '../shared/menu.ts';
import { Rename } from '../shared/rename.ts';

/** What the window knows of the plugins "Roadmap" and "History" and of what "Roadmap" told. */
export const Mate = Schema.Struct({
  roadmap: Schema.Boolean,
  history: Schema.Boolean,
  /** The sid of the main tab, '' none. */
  main: Schema.String,
  /** The companions: the sid and the topic of each. */
  comps: Schema.Array(Schema.Struct({ sid: Schema.String, topic: Schema.String })),
  /** The companions whose lines did not reach the main session (t1514). */
  held: Schema.Array(Schema.String),
  /** "Roadmap" was asked (`mainGet`, `companions`) once the first list of the tabs came (project-page.js:2811). */
  asked: Schema.Boolean,
  /** The companions that are being named now (once each). */
  naming: Schema.Array(Schema.String),
});
export type Mate = typeof Mate.Type;
export const NO_MATE: Mate = {
  roadmap: false,
  history: false,
  main: '',
  comps: [],
  held: [],
  asked: false,
  naming: [],
};

/** The id of the plugin that holds the marks. */
export const ROADMAP = 'roadmap';

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};

/** The plugins that are on: the model takes it as it is; the same flags give the same model. */
export const withTags = (m: Mate, on: { readonly roadmap: boolean; readonly history: boolean }): Mate =>
  m.roadmap === on.roadmap && m.history === on.history ? m : { ...m, ...on };

/** The sid of a plugin's answer or event `{ sid }`: the main tab; a refusal or anything else is none. */
export const mainSidOf = (payload: unknown): string => {
  const p = record(payload);
  return !p['error'] && typeof p['sid'] === 'string' ? p['sid'] : '';
};

/** The main tab: the model changes only when the sid is another one (project-page.js:1328). */
export const withMain = (m: Mate, sid: string): Mate => (m.main === sid ? m : { ...m, main: sid });

/** The companions of a plugin's list: only entries with a sid. */
const entries = (payload: unknown): readonly Record<string, unknown>[] => {
  const list = record(payload)['list'];
  return (Array.isArray(list) ? list : []).filter(
    (c) => c && typeof c === 'object' && typeof (c as { sid?: unknown }).sid === 'string',
  );
};

/**
 * The list of the companions that came (`compsSet`): the model changes only when the list or the marks "held" did; `todo`
 * are the companions to name after their topic (no name of their own yet, a topic, not being named already).
 */
export const withComps = (
  m: Mate,
  payload: unknown,
): { readonly mate: Mate; readonly todo: readonly { readonly sid: string; readonly topic: string }[] } => {
  const list = entries(payload);
  const comps = list.map((c) => ({ sid: c['sid'] as string, topic: typeof c['topic'] === 'string' ? c['topic'] : '' }));
  const held = list.filter((c) => Number(c['held']) > 0).map((c) => c['sid'] as string);
  const same = (a: readonly unknown[], b: readonly unknown[]) => JSON.stringify(a) === JSON.stringify(b);
  const next: Mate = {
    ...m,
    held: same(held, m.held) ? m.held : held,
    comps: same(comps, m.comps) ? m.comps : comps,
  };
  const todo = list
    .filter((c) => !c['named'] && c['topic'] && !m.naming.includes(c['sid'] as string))
    .map((c) => ({ sid: c['sid'] as string, topic: c['topic'] as string }));
  return { mate: next.held === m.held && next.comps === m.comps ? m : next, todo };
};

/** A companion is being named, or its naming is over. */
export const withNaming = (m: Mate, sid: string, on: boolean): Mate =>
  on === m.naming.includes(sid) ? m : { ...m, naming: on ? [...m.naming, sid] : m.naming.filter((s) => s !== sid) };

/** The topic of a companion by its sid, '' none. */
export const topicOf = (m: Mate, sid: string): string => m.comps.find((c) => c.sid === sid)?.topic ?? '';

/** Which plugins' tags are in the page now. */
export const tagsOf = (doc: Pick<Document, 'querySelector'>): { roadmap: boolean; history: boolean } => ({
  roadmap: !!doc.querySelector('[data-plugin="roadmap"]'),
  history: !!doc.querySelector('[data-plugin="history"]'),
});

/**
 * The plugins that are on: at the start, and after each tag the loader puts in the body (the tags are its direct children).
 * A page with no `MutationObserver` tells the start only.
 */
export const pluginTags: Stream.Stream<{ roadmap: boolean; history: boolean }> = Stream.callback(
  (queue: Queue.Queue<{ roadmap: boolean; history: boolean }, Cause.Done>) =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;
      const tell = (): void => {
        if (typeof document.querySelector !== 'function') return;
        Queue.offerUnsafe(queue, tagsOf(document));
      };
      tell();
      if (typeof MutationObserver === 'undefined' || !document.body) return;
      const watch = new MutationObserver(tell);
      watch.observe(document.body, { childList: true });
      signal.addEventListener('abort', () => watch.disconnect());
    }),
);

/** "Hand over": the DOM event the plugin "History" listens to, with the kind and the conversation ids of the tab. */
export class HandOver extends Command.Service<HandOver>()('kermach/HandOver', {
  args: {
    sid: Schema.String,
    kind: Schema.String,
    runs: Schema.String,
    claudeSessionId: Schema.optional(Schema.String),
    codexSessionId: Schema.optional(Schema.String),
  },
}) {
  static readonly layer = this.toLayer(
    Effect.succeed((detail) =>
      Effect.sync(() => {
        window.dispatchEvent(new CustomEvent('kermach:handoff', { detail }));
      }),
    ),
  );
}

const CompanionMessage = UiSchema.TaggedEnum({
  /** The topic: null, or an empty one, gives nothing. */
  Topic: { name: Schema.NullOr(Schema.String) },
  /** The agent: null is Esc. */
  Agent: { id: Schema.NullOr(Schema.String) },
  Called: {},
  Refused: { text: Schema.String },
});
export const CompanionEvents = UiSchema.TaggedEnum({ Ended: {} });
const Stage = Schema.Literals(['topic', 'agent', 'wait']);

/** "Companion session…": the topic in a dialog, the agent in a short menu under the button "+", then the plugin opens the tab. */
const CompanionNoDeps = Html.component({
  name: 'Companion',
  props: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
  model: Schema.Struct({ stage: Stage, topic: Schema.String }),
  message: CompanionMessage,
  events: CompanionEvents,
  reads: { lang: Lang },
}).make({
  init: () => ({ stage: 'topic' as const, topic: '' }),
  update: ($, message) =>
    CompanionMessage.match(message, {
      Topic: ({ name }) => (name ? $.set({ stage: 'agent', topic: name }) : $.emit(CompanionEvents.Ended())),
      Agent: ({ id }) =>
        id
          ? $.evolve({ stage: 'wait' }).run(
              PluginCall.make({ id: ROADMAP, cmd: 'companion', args: [$.model.topic, id === 'main' ? '' : id] }).pipe(
                Command.match({
                  onSuccess: () => CompanionMessage.cases.Called.make({}),
                  onFailure: (error) =>
                    CompanionMessage.cases.Refused.make({ text: errorText(error) || error.message || String(error) }),
                }),
              ),
            )
          : $.emit(CompanionEvents.Ended()),
      Called: () => $.emit(CompanionEvents.Ended()),
      Refused: ({ text }) =>
        $.run(
          Journal.make({ line: `сопутствующая сессия не открылась: ${text}` }).pipe(
            Command.map(() => CompanionMessage.cases.Called.make({})),
          ),
        ),
    }),
  view: (h, { stage }) => {
    const { t } = translator(h.reads.lang);
    const { x, y } = h.props;
    return h.div.style({ display: 'contents' }).children(
      stage === 'topic' &&
        Rename(h, {
          key: 'topic',
          props: {
            title: t('page.companionTopic', 'Companion session topic'),
            value: '',
            max: 64,
            icon: 'message',
            color: '#9B7BEA',
          },
          onEmit: { Closed: ({ name }) => CompanionMessage.cases.Topic.make({ name }) },
        }),
      stage === 'agent' &&
        Menu(h, {
          key: 'agent',
          props: {
            x,
            y,
            items: [
              { id: 'main', label: t('page.companionMainAgent', 'Main session agent'), icon: 'star' },
              { id: 'claude', label: 'Claude', icon: 'bot' },
              { id: 'codex', label: 'Codex', icon: 'terminal' },
            ],
          },
          onEmit: { Closed: ({ id }) => CompanionMessage.cases.Agent.make({ id }) },
        }),
    );
  },
});

export const Companion = CompanionNoDeps.pipe(Component.provide(Layer.mergeAll(PluginCall.layer, Journal.layer)));
