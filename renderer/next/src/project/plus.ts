// The menu "+" of the project window (docs/renderer-inventory.md P28, §7.2 N2, N3), from renderer/index.html #adds and
// renderer/project-page.js `openMenu`, `closeMenu`, `wireItem`, the items it makes and `refreshAgents`.
// - The items are in the page even while the menu is closed: the style sheet hides #adds until it has the class `open`.
//   The ids, the icons and the colours are those of the legacy page; the plugins and the sessions know the items by them.
// - Opened from "+" or "+ New tab" it has every item; from "More ›" of the empty window it has the class `rest`, which
//   hides Claude, Codex and Terminal: they are buttons beside it (t360). A second press on the same button closes it.
// - A press outside the menu and its button, a blur of the window, Esc and a choice close it. Esc gives the focus back to
//   the terminal on the screen.
// - The agents of the system, "Claude Agent · credits" and "Agents >" are read at the start, at each opening and when the
//   settings change, one read at a time: a read asked during one runs right after it. "Turn on change history" is asked
//   at each opening and shows only while main says that it can be turned on.
// - The items of the plugins (`host.pages.addButton`, plugins/pages.ts) come as `buttons`: "Browser" first after the
//   divider (t1121), the others before the divider of "Agents…" (d177), in the order they came; a press is a choice of the
//   item, and the page calls the plugin.
// - "Companion session…" is shown only while the "Roadmap" plugin is on the page (`roadmap`); what it opens is
//   companions.ts (request 18).
import { Cause, Effect, Layer, Queue, Schema, Stream } from 'effect';
import { Command, Component, Mount, Subscription, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { SettingsClient, TerminalsClient } from '../adapter/clients.ts';
import { EventHub } from '../adapter/events.ts';
import { ProjectCanHistory } from '../adapter/projects.ts';
import { Journal } from '../adapter/terminals.ts';
import { errorText } from '../shared/error-text.ts';
import { Lang, translator } from '../shared/i18n.ts';
import { iconView } from '../shared/icons.ts';
import { TESTID } from '../shared/testids.ts';

/** An item of a plugin: its id, its words without "+", its icon and colour. */
export const PlusButton = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  icon: Schema.String,
  color: Schema.String,
});
export type PlusButton = typeof PlusButton.Type;

/** Where the menu is open from: "+" of the strip, "+ New tab" of the left panel, "More ›" of the empty window. */
export const PlusAt = Schema.NullOr(Schema.Literals(['plus', 'newTab', 'more']));
export type PlusAt = typeof PlusAt.Type;

/** An agent of the system with an item (t183-B): found, turned on and not one of the built-in ones. */
const SystemAgent = Schema.Struct({ id: Schema.String, title: Schema.String });
/** A named agent of Claude (t251, t2028): from the project or of the user; `plugin` '' is none. */
const NamedAgent = Schema.Struct({
  name: Schema.String,
  source: Schema.Literals(['project', 'user']),
  description: Schema.String,
  plugin: Schema.String,
});
type NamedAgent = typeof NamedAgent.Type;

/** What main answered `agents:named`: the agents with a name, in its order, the project's first. */
const namedOf = (list: readonly unknown[]): readonly NamedAgent[] =>
  list.flatMap((a) => {
    if (!a || typeof a !== 'object') return [];
    const o = a as Record<string, unknown>;
    if (typeof o['name'] !== 'string' || !o['name']) return [];
    return [
      {
        name: o['name'],
        source: o['source'] === 'project' ? ('project' as const) : ('user' as const),
        description: typeof o['description'] === 'string' ? o['description'] : '',
        plugin: typeof o['plugin'] === 'string' ? o['plugin'] : '',
      },
    ];
  });

/** One read of the agents. A part main answered with an error is empty; `error` is a call that failed, '' none. */
const Read = Schema.Struct({
  credits: Schema.NullOr(Schema.Boolean),
  system: Schema.NullOr(Schema.Array(SystemAgent)),
  named: Schema.NullOr(Schema.Array(NamedAgent)),
  error: Schema.String,
});

/** The read of `refreshAgents`, one call after another; it stops at a call that fails, as the legacy `try`. */
export class AgentsRead extends Command.Service<AgentsRead>()('kermach/AgentsRead', { success: Read }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const settings = yield* SettingsClient;
      const terminals = yield* TerminalsClient;
      return () =>
        Effect.gen(function* () {
          const out = { credits: null, system: null, named: null, error: '' } as {
            credits: boolean | null;
            system: readonly (typeof SystemAgent.Type)[] | null;
            named: readonly NamedAgent[] | null;
            error: string;
          };
          /** An answer of main with an error is no list (the legacy `Array.isArray`); a failed call ends the read. */
          const step = <A>(work: Effect.Effect<A, Parameters<typeof errorText>[0]>, none: A) =>
            work.pipe(
              Effect.map((value) => ({ value, failed: '' })),
              Effect.catch((error) =>
                Effect.succeed(
                  errorText(error)
                    ? { value: none, failed: '' }
                    : { value: none, failed: error.message || String(error) },
                ),
              ),
            );
          const key = yield* step(settings('apikey:get', [] as never), null);
          // What a failed call would have read stays as it was (null), as the legacy `try` leaves it.
          if (key.failed) return { ...out, error: key.failed };
          out.credits = !!key.value?.has;
          const all = yield* step(terminals('agents:list', [] as never), []);
          if (all.failed) return { ...out, error: all.failed };
          out.system = all.value
            .filter((a) => a.found && a.enabled && !a.builtin)
            .map(({ id, title }) => ({ id, title }));
          const named = yield* step(terminals('agents:named', [] as never), []);
          if (named.failed) return { ...out, error: named.failed };
          return { ...out, named: namedOf(Array.isArray(named.value) ? named.value : []) };
        });
    }),
  );
}

/** The face of an item, as the legacy `wireItem` draws it: its icon and its words. The empty window copies it. */
export const itemFace = <M>(h: Html.H<M>, icon: string, color: string, label: string) => [
  iconView(h, {}, icon, { color, size: 16 }),
  h.span.children(label),
];

/** The grey of an item without a colour of its own (`Theme.color('muted')` of the legacy page). */
const MUTED = '#8D91A5';
/** The three items the empty window has as buttons, with their icon and colour. */
export const MAIN_ITEMS = [
  { id: 'addClaude', icon: 'bot', color: '#2091F6' },
  { id: 'addCodex', icon: 'cpu', color: '#9B7BEA' },
  { id: 'addShell', icon: 'terminal', color: '#8D91A5' },
] as const;
/** The words of an item of `MAIN_ITEMS`. */
export const mainLabel = (t: ReturnType<typeof translator>['t'], id: string): string =>
  id === 'addShell' ? t('page.terminal', 'Terminal') : id === 'addCodex' ? 'Codex' : 'Claude';
const TESTIDS: Readonly<Record<string, string>> = {
  addClaude: TESTID.projectPlusClaude,
  addCodex: TESTID.projectPlusCodex,
  addShell: TESTID.projectPlusShell,
};

/**
 * The work of #adds: its place under the button it is open from, and the list "Agents >" beside it, as the legacy
 * `openMenu` and `agentsItem.onclick`; and what closes it. It tells 'close' for a press outside or a blur, 'esc' for Esc.
 */
export const PlusPlace = Mount.makeStream(
  'PlusPlace',
  { args: { at: Schema.String, agents: Schema.Boolean } },
  (menu: HTMLElement, first, changes) =>
    Stream.callback<'close' | 'esc'>((queue: Queue.Queue<'close' | 'esc', Cause.Done>) =>
      Effect.gen(function* () {
        const signal = yield* Effect.abortSignal;
        const doc = menu.ownerDocument;
        let { at, agents } = first;
        const anchor = (): HTMLElement | null =>
          at === 'plus' || at === 'newTab'
            ? doc.getElementById(at)
            : at === 'more'
              ? doc.querySelector<HTMLElement>('#emptyBtns [data-for="more"]')
              : null;
        const edge = (side: 'paddingRight' | 'paddingBottom'): number =>
          Math.max(4, parseFloat(getComputedStyle(doc.body)[side]) || 0);
        /** By the real width of the menu and no closer to the edge than the frame of the project (d196). */
        const place = (): void => {
          const from = anchor();
          if (!from) return;
          const r = from.getBoundingClientRect();
          menu.style.top = `${r.bottom + 4}px`;
          const e = edge('paddingRight');
          menu.style.left = `${Math.max(e, Math.min(r.left, window.innerWidth - menu.offsetWidth - e))}px`;
        };
        /** To the right of the menu, or to its left when there is no room; up when there is no room below. */
        const placeAgents = (): void => {
          const list = doc.getElementById('addsAgents');
          const item = doc.getElementById('addAgents');
          if (!list || !item) return;
          const mr = menu.getBoundingClientRect();
          const w = list.offsetWidth;
          const hh = list.offsetHeight;
          list.style.left = `${mr.right + w - 2 > window.innerWidth ? 2 - w : mr.width - 2}px`;
          const e = edge('paddingBottom');
          list.style.top = `${Math.max(e - mr.top, Math.min(item.offsetTop - 7, window.innerHeight - e - hh - mr.top))}px`;
        };
        doc.addEventListener(
          'mousedown',
          (ev) => {
            const target = ev.target as Node;
            if (at && !menu.contains(target) && !anchor()?.contains(target)) Queue.offerUnsafe(queue, 'close');
          },
          { capture: true, signal },
        );
        window.addEventListener(
          'blur',
          () => {
            if (at) Queue.offerUnsafe(queue, 'close');
          },
          { signal },
        );
        window.addEventListener(
          'keydown',
          (ev) => {
            if (ev.key !== 'Escape' || !at) return;
            ev.preventDefault();
            ev.stopPropagation();
            Queue.offerUnsafe(queue, 'esc');
          },
          { capture: true, signal },
        );
        if (at) place();
        yield* changes.pipe(
          Stream.runForEach((args) =>
            Effect.sync(() => {
              const opened = !!args.at && args.at !== at;
              const listed = args.agents && !agents;
              ({ at, agents } = args);
              if (opened) place();
              if (listed) placeAgents();
            }),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);

const Msg = UiSchema.TaggedEnum({
  Got: { id: Schema.String, name: Schema.String },
  Opened: {},
  Closed: {},
  /** A read of the agents is asked, and its answer. */
  Asked: {},
  Read: Read.fields,
  KnowsHistory: { can: Schema.Boolean },
  PressedItem: { id: Schema.String },
  PressedAgents: {},
  PressedHistory: {},
  PressedDialog: {},
  Placed: { how: Schema.Literals(['close', 'esc']) },
  Done: {},
});

export const PlusEvents = UiSchema.TaggedEnum({
  /** An item that opens a tab, or "Companion session…". The menu is to close. */
  Chose: { id: Schema.String },
  /** The menu is left: `esc` gives the focus back to the terminal. */
  Left: { esc: Schema.Boolean },
  /** "Turn on change history", for the project with this id and name. */
  History: { id: Schema.String, name: Schema.String },
  /** "Agents…": the window of the agents. */
  Agents: {},
});
const Say = PlusEvents;

const read = () => AgentsRead.make().pipe(Command.map((answer) => Msg.Read(answer)));
const say = (line: string) => Journal.make({ line }).pipe(Command.map(() => Msg.Done()));

const PlusNoDeps = Html.component({
  name: 'PlusMenu',
  props: Schema.Struct({
    at: PlusAt,
    roadmap: Schema.Boolean,
    buttons: Schema.Array(PlusButton),
    /** From the frame, which asks main once, as the legacy page (project-page.js:39). */
    project: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  }),
  model: Schema.Struct({
    project: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
    /** The first read has answered: the divider shows, as "Claude without permission prompts" is always there. */
    read: Schema.Boolean,
    credits: Schema.Boolean,
    system: Schema.Array(SystemAgent),
    named: Schema.Array(NamedAgent),
    /** A read is under way; another one is asked after it. */
    reading: Schema.Boolean,
    again: Schema.Boolean,
    history: Schema.Boolean,
    /** The list "Agents >" is open. */
    agents: Schema.Boolean,
  }),
  message: Msg,
  events: PlusEvents,
  reads: { lang: Lang },
}).make({
  init: ($) =>
    $.set({
      project: $.props.project ? { id: $.props.project.id, name: $.props.project.name } : null,
      read: false,
      credits: false,
      system: [],
      named: [],
      reading: true,
      again: false,
      history: false,
      agents: false,
    }).run(read()),
  onPropsChange: (props, previous) =>
    props.project && props.project.id !== previous.project?.id
      ? Msg.Got({ id: props.project.id, name: props.project.name })
      : props.at === previous.at
        ? undefined
        : props.at === null
          ? Msg.Closed()
          : Msg.Opened(),
  update: {
    Got: ($, project) => $.evolve({ project }),
    Opened: ($) => {
      const { project, reading } = $.model;
      const asks = project
        ? [
            ProjectCanHistory.make({ payload: [project.id] }).pipe(
              Command.match({
                onSuccess: (can) => Msg.KnowsHistory({ can: !!can && !(typeof can === 'object' && 'error' in can) }),
                onFailure: () => Msg.Done(),
              }),
            ),
          ]
        : [];
      const closed = { history: false, agents: false };
      return reading
        ? $.evolve({ ...closed, again: true }).run(...asks)
        : $.evolve({ ...closed, reading: true }).run(...asks, read());
    },
    Closed: ($) => $.evolve({ agents: false }),
    Asked: ($) => ($.model.reading ? $.evolve({ again: true }) : $.evolve({ reading: true }).run(read())),
    Read: ($, { credits, system, named, error }) => {
      const { model } = $;
      const next = {
        read: true,
        credits: credits ?? model.credits,
        system: system ?? model.system,
        named: named ?? model.named,
        reading: model.again,
        again: false,
      };
      return $.evolve({ ...next, agents: model.agents && next.named.length > 0 }).run(
        ...(error ? [say(`агенты из системы: ${error}`)] : []),
        ...(model.again ? [read()] : []),
      );
    },
    KnowsHistory: ($, { can }) => ($.props.at ? $.evolve({ history: can }) : $.model),
    PressedItem: ($, { id }) => $.emit(Say.Chose({ id })),
    PressedAgents: ($) => $.evolve({ agents: !$.model.agents }),
    PressedHistory: ($) => {
      const p = $.model.project;
      return p ? $.emit(Say.History(p)) : $.emit(Say.Left({ esc: false }));
    },
    PressedDialog: ($) => $.emit(Say.Agents()),
    Placed: ($, { how }) => $.emit(Say.Left({ esc: how === 'esc' })),
    Done: ($) => $.model,
  },
  subscriptions: () => [
    Subscription.make(
      'settings',
      Stream.unwrap(EventHub.useSync((hub) => hub.stream('settings:changed'))).pipe(Stream.map(() => Msg.Asked())),
    ),
  ],
  view: (h, model) => {
    const { t } = translator(h.reads.lang);
    const { at, roadmap, buttons } = h.props;
    /** An item; `color` null is none of its own (the grey), `open` its list is open. */
    const item = (
      id: string,
      icon: string,
      color: string | null,
      label: string,
      msg: typeof Msg.Type,
      { hide = false, open = false } = {},
    ) =>
      h.div
        .class('item', open && 'open')
        .id(id)
        .attrs({
          'data-icon': icon,
          ...(color && { 'data-color': color }),
          ...(TESTIDS[id] && { 'data-testid': TESTIDS[id] }),
          ...(hide && { hidden: '' }),
        })
        .on('click', msg)
        .children(...itemFace(h, icon, color ?? MUTED, label));
    const pick = (id: string) => Msg.PressedItem({ id });
    const sep = (id: string, hide = false) =>
      h.div
        .class('sep')
        .id(id)
        .attrs(hide ? { hidden: '' } : {});
    const [claude, codex, shell] = MAIN_ITEMS.map(({ id, icon, color }) =>
      item(id, icon, color, mainLabel(t, id), pick(id)),
    );
    const { named } = model;
    const projectOnes = named.filter((a) => a.source === 'project').length;
    const list = h.div
      .id('addsAgents')
      .attrs(model.agents ? {} : { hidden: '' })
      .children(
        ...named.flatMap((a, i) => {
          const el = item(`addClaudeAgent-${a.name}`, 'bot', '#2091F6', a.name, pick(`addClaudeAgent-${a.name}`))
            .key(`agent ${a.name}`)
            .attrs({
              'data-claude-agent': a.name,
              'data-source': a.source,
              ...(a.plugin ? { 'data-plugin': a.plugin } : {}),
              title: t('page.claudeAgent', 'Claude, agent {name}{v2}{v3}', {
                name: a.name,
                v2: a.source === 'project' ? t('page.proekt', ' (project)') : '',
                v3: a.description ? ` — ${a.description}` : '',
              }),
            });
          // The divider goes after the last agent of the project, when the user's come after it.
          return i === projectOnes - 1 && projectOnes < named.length
            ? [el, sep('addsAgentsSep').key('agents sep')]
            : [el];
        }),
      );
    const agentsItem = item('addAgents', 'bot', '#2091F6', t('page.agenty', 'Agents'), Msg.PressedAgents(), {
      hide: named.length === 0,
      open: model.agents,
    });
    const own = (b: PlusButton) => item(b.id, b.icon, b.color, b.label, pick(b.id)).key(`plugin ${b.id}`);
    const browser = buttons.filter((b) => b.id === 'addBrowser').map(own);
    const others = buttons.filter((b) => b.id !== 'addBrowser').map(own);
    const system = model.system.map((a) =>
      item(`addAgent-${a.id}`, 'bot', '#20A98C', a.title, pick(`addAgent-${a.id}`))
        .key(`system ${a.id}`)
        .attr('data-agent', a.id),
    );
    return h.div
      .id('adds')
      .class(at && 'open', at === 'more' && 'rest')
      .attrs(at ? { 'data-testid': TESTID.projectPlus } : {})
      .onMount(PlusPlace({ at: at ?? '', agents: model.agents }).pipe(Mount.map((how) => Msg.Placed({ how }))))
      .children(
        claude,
        item(
          'addClaudeBypass',
          'bolt',
          '#2091F6',
          t('page.claudeBypass', 'Claude without permission prompts'),
          pick('addClaudeBypass'),
        ),
        item('addCredits', 'bot', '#20A98C', t('page.credits', 'Claude Agent · credits'), pick('addCredits'), {
          hide: !model.credits,
        }),
        codex,
        shell,
        item('addCompanion', 'message', '#9B7BEA', t('page.companion', 'Companion session…'), pick('addCompanion'), {
          hide: !roadmap,
        }),
        sep('addsSep', !model.read && buttons.length === 0),
        // "Agents >" after the agents of the system (refreshAgents).
        ...(system.length ? [list, ...system, agentsItem] : [agentsItem, list]),
        ...browser,
        ...others,
        sep('addsDlgSep'),
        item('addAgentsDlg', 'gear', null, t('page.agentsDlg', 'Agents…'), Msg.PressedDialog()),
        item('addHistory', 'clock', '#8E8E93', t('projects.history', 'Turn on change history'), Msg.PressedHistory(), {
          hide: !model.history,
        }),
      );
  },
});

export const PlusMenu = PlusNoDeps.pipe(
  Component.provide(Layer.mergeAll(AgentsRead.layer, ProjectCanHistory.layer, Journal.layer)),
);
