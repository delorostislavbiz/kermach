// The menu "New tab" of the project window (docs/renderer-inventory.md P28, §7.2 N2, N3; docs/design/pictures/new-tab.png).
// - Its groups: "Agents" (Claude, Codex, the agents of the system that are found and turned on, the named ones in a menu
//   beside it), "Without an agent" (Terminal, Browser, the other items of the plugins in a menu beside it), "Special", and
//   "Add an agent…". A group with no items is not there. The items keep the ids they always had, as `data-id`.
// - It is the menu of shared/menu.ts: the keys, Esc and a press outside are its own. Esc gives the focus back to the
//   terminal on the screen; after an item that starts a tab the focus is for that tab (`leads`).
// - From "More ›" of the empty window it has no Claude, Codex and Terminal: they are buttons beside it (t360).
// - What it shows is read at the start, at each opening and when the settings change, one read at a time: a read asked
//   during one runs right after it. It opens at once, with what the last read said.
// - The items of the plugins (`host.pages.addButton`, plugins/pages.ts) come as `buttons`; the page calls the plugin.
// - "Companion session…" is there only while the "Roadmap" plugin is on the page (`roadmap`); what it opens is
//   companions.ts (request 18).
import { Effect, Layer, Schema, Stream } from 'effect';
import { Command, Component, Subscription, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { SettingsClient, TerminalsClient } from '../adapter/clients.ts';
import { EventHub } from '../adapter/events.ts';
import { Journal } from '../adapter/terminals.ts';
import { errorText } from '../shared/error-text.ts';
import { Lang, translator } from '../shared/i18n.ts';
import { iconView } from '../shared/icons.ts';
import { isMac } from '../shared/keys.ts';
import { Lucide, Menu, type MenuEntry } from '../shared/menu.ts';
import { TESTID } from '../shared/testids.ts';

/** An item of a plugin: its id, its words without "+", its icon and colour, what it does and its drawing of Lucide. */
export const PlusButton = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  icon: Schema.String,
  color: Schema.String,
  note: Schema.optionalKey(Schema.String),
  sign: Schema.optionalKey(Lucide),
});
export type PlusButton = typeof PlusButton.Type;

/** Where the menu is open from: "+ New tab" of the left panel, "More ›" of the empty window. */
export const PlusAt = Schema.NullOr(Schema.Literals(['newTab', 'more']));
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

/** The face of a button of the empty window: its icon and its words. */
export const itemFace = <M>(h: Html.H<M>, icon: string, color: string, label: string) => [
  iconView(h, {}, icon, { color, size: 16 }),
  h.span.children(label),
];

/** The three items the empty window has as buttons, with their icon and colour. */
export const MAIN_ITEMS = [
  { id: 'addClaude', icon: 'bot', color: '#2091F6' },
  { id: 'addCodex', icon: 'cpu', color: '#9B7BEA' },
  { id: 'addShell', icon: 'terminal', color: '#8D91A5' },
] as const;
/** The words of an item of `MAIN_ITEMS`. */
export const mainLabel = (t: T, id: string): string =>
  id === 'addShell' ? t('page.terminal', 'Terminal') : id === 'addCodex' ? 'Codex' : 'Claude';
type T = ReturnType<typeof translator>['t'];
/** The places of the plugins' items beside "Another page"; an item of another plugin comes after them. */
const PAGES = ['addMarkdownNew', 'addMarkdownOpen', 'addPrompts', 'addGitMulti', 'addGitMultiShow'];
const pagePlace = (id: string): number => (PAGES.includes(id) ? PAGES.indexOf(id) : PAGES.length);

/** What "Another page" has, in its own line: the kinds of the built-in ones, and the names of the others. */
const pagesNote = (t: T, pages: readonly PlusButton[]): string => {
  const kinds = pages.map(({ id, label }) =>
    id.startsWith('addMarkdown')
      ? t('page.plusDocs', 'documents')
      : id === 'addPrompts'
        ? t('page.plusPrompts', 'prompts')
        : id.startsWith('addGitMulti')
          ? t('page.plusSeveral', 'several agents')
          : label,
  );
  const line = [...new Set(kinds)].join(', ');
  return line.charAt(0).toLocaleUpperCase() + line.slice(1);
};

/** What the menu is made of. */
type Has = {
  readonly at: 'newTab' | 'more';
  readonly roadmap: boolean;
  readonly buttons: readonly PlusButton[];
  readonly credits: boolean;
  readonly bypass: boolean;
  readonly system: readonly (typeof SystemAgent.Type)[];
  readonly named: readonly NamedAgent[];
};

/** The entries of the menu. */
export const plusEntries = (t: T, has: Has): readonly MenuEntry[] => {
  const { buttons, named } = has;
  const main = has.at === 'newTab';
  const asks = t('page.plusAsks', 'Asks before it changes or runs something');
  const asksNot = t('page.plusAsksNot', 'Runs commands without asking you');
  /** An agent of Claude with a name. */
  const claudes = (source: NamedAgent['source']): readonly MenuEntry[] =>
    named
      .filter((a) => a.source === source)
      .map((a) => ({
        id: `addClaudeAgent-${a.name}`,
        label: a.name,
        ...(a.description && { note: a.description }),
        lucide: 'bot',
        leads: true,
        title: t('page.claudeAgent', 'Claude, agent {name}{v2}{v3}', {
          name: a.name,
          v2: source === 'project' ? t('page.proekt', ' (project)') : '',
          v3: a.description ? ` — ${a.description}` : '',
        }),
      }));
  const page = ({ id, label, note, sign, icon }: PlusButton) => ({
    id,
    label,
    ...(note && { note }),
    ...(sign ? { lucide: sign } : { icon }),
  });
  const browser = buttons.filter((b) => b.id === 'addBrowser');
  const pages = buttons.filter((b) => b.id !== 'addBrowser').toSorted((a, b) => pagePlace(a.id) - pagePlace(b.id));
  /** Groups with their heads, a line between them; an empty one is left out. */
  const groups = (list: readonly (readonly [string, readonly (MenuEntry | false)[]])[]): readonly MenuEntry[] =>
    list
      .map(([head, all]) => [head, all.filter((it) => it !== false)] as const)
      .filter(([, items]) => items.length > 0)
      .flatMap(([head, items], i) => [...(i ? ['-' as const] : []), { head }, ...items]);
  return [
    ...groups([
      [
        t('page.plusAgents', 'Agents'),
        [
          main && {
            id: 'addClaude',
            label: 'Claude',
            note: has.bypass ? asksNot : asks,
            warn: has.bypass,
            agent: 'claude',
            leads: true,
            testid: TESTID.projectPlusClaude,
          },
          main && {
            id: 'addCodex',
            label: 'Codex',
            note: asks,
            agent: 'codex',
            leads: true,
            testid: TESTID.projectPlusCodex,
          },
          ...has.system.map((a) => ({
            id: `addAgent-${a.id}`,
            label: a.title,
            note: t('page.plusFound', 'Found on this computer'),
            agent: a.id,
            lucide: 'bot' as const,
            leads: true,
          })),
          named.length > 0 && {
            id: 'addAgents',
            label: t('page.plusNamed', 'A named agent'),
            note: t('page.plusNamedNote', '{n} from your folders and this project', { n: named.length }),
            lucide: 'bot',
            items: groups([
              [t('page.plusOurs', 'From this project'), claudes('project')],
              [t('page.plusYours', 'Yours'), claudes('user')],
            ]),
          },
        ],
      ],
      [
        t('page.plusWithout', 'Without an agent'),
        [
          main && {
            id: 'addShell',
            label: t('page.terminal', 'Terminal'),
            note: isMac()
              ? t('page.plusShell', "The command line in the project's folder")
              : t('page.plusPowerShell', "PowerShell in the project's folder"),
            lucide: 'terminal',
            leads: true,
            testid: TESTID.projectPlusShell,
          },
          ...browser.map(page),
          pages.length > 0 && {
            id: 'addPages',
            label: t('page.plusPages', 'Another page'),
            note: pagesNote(t, pages),
            lucide: 'files',
            items: pages.map(page),
          },
        ],
      ],
      [
        t('page.plusSpecial', 'Special'),
        [
          has.roadmap && {
            id: 'addCompanion',
            label: t('page.companion', 'Companion session…'),
            note: t('page.plusCompanion', 'A second talk about one topic'),
            lucide: 'messages-square',
          },
          has.credits && {
            id: 'addCredits',
            label: t('page.plusCredits', 'Claude on API credits'),
            note: t('page.plusPaid', 'Paid from your key, not from the plan'),
            lucide: 'coins',
            leads: true,
          },
          {
            id: 'addClaudeBypass',
            label: t('page.claudeBypass', 'Claude without permission prompts'),
            note: asksNot,
            lucide: 'shield-off',
            warn: true,
            leads: true,
          },
        ],
      ],
    ]),
    '-',
    { id: 'addAgentsDlg', label: t('page.plusAdd', 'Add an agent…'), lucide: 'plus' },
  ];
};

const Msg = UiSchema.TaggedEnum({
  /** A read is asked: the menu opened, or the settings changed. Then its answer. */
  Asked: {},
  Read: Read.fields,
  Closed: { id: Schema.NullOr(Schema.String), esc: Schema.Boolean },
  Done: {},
});

export const PlusEvents = UiSchema.TaggedEnum({
  /** An item that opens a tab, or "Companion session…". The menu is to close. */
  Chose: { id: Schema.String },
  /** The menu is left: `esc` gives the focus back to the terminal. */
  Left: { esc: Schema.Boolean },
  /** "Add an agent…": the window of the agents. */
  Agents: {},
});
const Say = PlusEvents;

const read = () => AgentsRead.make().pipe(Command.map((answer) => Msg.Read(answer)));
const say = (line: string) => Journal.make({ line }).pipe(Command.map(() => Msg.Done()));

const PlusNoDeps = Html.component({
  name: 'PlusMenu',
  props: Schema.Struct({
    at: PlusAt,
    /** It was opened by a key. */
    keys: Schema.Boolean,
    roadmap: Schema.Boolean,
    /** The project's own setting: its new Claude tabs ask nothing (t851). */
    bypass: Schema.Boolean,
    buttons: Schema.Array(PlusButton),
  }),
  model: Schema.Struct({
    credits: Schema.Boolean,
    system: Schema.Array(SystemAgent),
    named: Schema.Array(NamedAgent),
    /** A read is under way; another one is asked after it. */
    reading: Schema.Boolean,
    again: Schema.Boolean,
  }),
  message: Msg,
  events: PlusEvents,
  reads: { lang: Lang },
}).make({
  init: ($) => $.set({ credits: false, system: [], named: [], reading: true, again: false }).run(read()),
  onPropsChange: (props, previous) => (props.at === previous.at || props.at === null ? undefined : Msg.Asked()),
  update: {
    Asked: ($) => ($.model.reading ? $.evolve({ again: true }) : $.evolve({ reading: true }).run(read())),
    Read: ($, { credits, system, named, error }) => {
      const { model } = $;
      return $.evolve({
        credits: credits ?? model.credits,
        system: system ?? model.system,
        named: named ?? model.named,
        reading: model.again,
        again: false,
      }).run(...(error ? [say(`агенты из системы: ${error}`)] : []), ...(model.again ? [read()] : []));
    },
    Closed: ($, { id, esc }) =>
      $.emit(id === null ? Say.Left({ esc }) : id === 'addAgentsDlg' ? Say.Agents() : Say.Chose({ id })),
    Done: ($) => $.model,
  },
  subscriptions: () => [
    Subscription.make(
      'settings',
      Stream.unwrap(EventHub.useSync((hub) => hub.stream('settings:changed'))).pipe(Stream.map(() => Msg.Asked())),
    ),
  ],
  view: (h, model) => {
    const { at, keys, roadmap, bypass, buttons } = h.props;
    // It stands in the top layer of the page: this element is only where it hangs, and has no box.
    const place = h.div.id('adds').attr('style', 'display: contents');
    if (!at) return place;
    const menu = Menu(h, {
      props: {
        under: at === 'newTab' ? 'newTab' : 'emptyMore',
        keys,
        testid: TESTID.projectPlus,
        items: plusEntries(translator(h.reads.lang).t, { ...model, at, roadmap, bypass, buttons }),
      },
      onEmit: { Closed: ({ id, esc }) => Msg.Closed({ id, esc: esc === true }) },
    });
    return place.children(menu);
  },
});

export const PlusMenu = PlusNoDeps.pipe(Component.provide(Layer.mergeAll(AgentsRead.layer, Journal.layer)));
