// The header of the projects window (docs/renderer-inventory.md W17, W18): the sections as words, the menu "…" of those
// that do not fit, "Stop all". In the looks Kermach and Termius Dark the sections stand in the title's line and "Stop all"
// is hidden by the style sheet; the other looks have buttons with icons. The ids and classes are those of the style sheets
// of 1.3.0, which know the window by #barTools.
// The search and "+ Project" stand before it in #bar (frame.ts). "Settings" does nothing until its dialog is here (S5
// PR 11).
import { Layer, Option, Schema, Stream } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { Command, Component, Mount, Subscription, UiSchema } from 'effect/ui';
import { Html, HtmlCommand } from 'effect/ui/html';
import { AppStopAll } from '../adapter/app.ts';
import {
  AutomationsCount,
  AutomationsOpen,
  DashboardOpen,
  SummariesAgain,
  SummariesLayer,
  TasksCount,
  TasksOpen,
} from '../adapter/summaries.ts';
import { Lang, translator, type Translator } from '../shared/i18n.ts';
import { isNewLook, Look } from '../shared/look.ts';
import { Menu, MenuEntry } from '../shared/menu.ts';
import { TESTID } from '../shared/testids.ts';
import { sign } from '../shared/sign.ts';
import { countersAgain } from './asks.ts';
import { Fit, Fitted, isSection, Section, SECTIONS, Step } from './fit.ts';
import { errorText } from './notice.ts';
import { tinted } from './parts.ts';

const More = Html.ref('ProjectsMore', 'button');

export const HeaderMessage = UiSchema.TaggedEnum({
  AskAgain: { tasks: Schema.Boolean, automations: Schema.Boolean },
  Measured: { fitted: Fitted },
  Clicked: { section: Section },
  ClickedMore: {},
  OpenedMenu: { x: Schema.Finite, y: Schema.Finite },
  ClosedMenu: { id: Schema.NullOr(Schema.String) },
  ClickedStop: {},
  Stopped: { stopping: Schema.Boolean },
  Failed: { text: Schema.String },
  Done: {},
});
const Msg = HeaderMessage;
/**
 * For the window: a button was pressed, so the old error goes from its bar of errors; or it failed. And whether the search has
 * no room for the hint of its key, after each measuring.
 */
export const HeaderEvents = UiSchema.TaggedEnum({
  Pressed: {},
  /** "Settings" was pressed (S25): the window opens it. */
  OpenedSettings: {},
  Failed: { text: Schema.String },
  Fitted: { narrow: Schema.Boolean },
});

/** The names of the sections. */
const names = ({ t }: Translator): Readonly<Record<Section, string>> => ({
  autos: t('auto.name', 'Automations'),
  settings: t('projects.nastroyki', 'Settings'),
  navTasks: t('tasks.name', 'Tasks'),
  dash: t('projects.dash', 'Dashboard'),
});
/** The order of the menu: that of the header. */
const IN_MENU: readonly Section[] = ['dash', 'navTasks', 'autos', 'settings'];

type Counters = {
  readonly tasks: AsyncResult.AsyncResult<typeof TasksCount.success.Type, unknown>;
  readonly automations: AsyncResult.AsyncResult<typeof AutomationsCount.success.Type, unknown>;
};
/** "Tasks": null while the plugin is off or has not answered; after a failure the last number stays, without one it is 0. */
const tasksOf = ({ tasks }: Counters): number | null => {
  if (AsyncResult.isInitial(tasks)) return null;
  const last = Option.getOrNull(AsyncResult.value(tasks));
  return last && 'off' in last ? null : (last?.n ?? 0);
};
/** "Automations": null until there is an answer, and while the plugin is off or fails. */
const automationsOf = ({ automations }: Counters) =>
  AsyncResult.isSuccess(automations) && 'n' in automations.value ? automations.value : null;

export const ProjectsHeader = Html.component({
  name: 'ProjectsHeader',
  model: Schema.Struct({
    /** What does not fit (fit.ts). */
    away: Schema.Array(Step),
    menu: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite, items: Schema.Array(MenuEntry) })),
    /** "Stop all" waits for main, or the program is stopping. */
    stopping: Schema.Boolean,
  }),
  message: Msg,
  events: HeaderEvents,
  reads: { lang: Lang, look: Look },
  queries: {
    tasks: { query: TasksCount, args: () => ({}) },
    automations: { query: AutomationsCount, args: () => ({}) },
  },
})
  .make({
    init: () => ({ away: [], menu: null, stopping: false }),
    update: ($, message) => {
      const press = (section: Section) => {
        const opened = {
          onSuccess: () => Msg.Done(),
          onFailure: (error: Parameters<typeof errorText>[0]) => Msg.Failed({ text: errorText(error) }),
        };
        const open = $.evolve({ menu: null }).emit(HeaderEvents.Pressed());
        // "Settings" opens a window of the page itself, not a command of main (frame.ts).
        return section === 'dash'
          ? open.run(DashboardOpen.make().pipe(Command.match(opened)))
          : section === 'navTasks'
            ? open.run(TasksOpen.make().pipe(Command.match(opened)))
            : section === 'autos'
              ? open.run(AutomationsOpen.make().pipe(Command.match(opened)))
              : $.evolve({ menu: null }).emit(HeaderEvents.OpenedSettings());
      };
      return Msg.match(message, {
        AskAgain: (again) => $.run(SummariesAgain.make(again)),
        Measured: ({ fitted: { away, narrow } }) =>
          (away.join() === $.model.away.join() ? $.evolve({}) : $.evolve({ away })).emit(
            HeaderEvents.Fitted({ narrow }),
          ),
        Clicked: ({ section }) => press(section),
        ClickedMore: () =>
          $.run(
            HtmlCommand.measure(More, (rect) =>
              Option.isSome(rect) ? Msg.OpenedMenu({ x: rect.value.left, y: rect.value.bottom + 4 }) : Msg.Done(),
            ),
          ),
        OpenedMenu: ({ x, y }) => {
          const name = names(translator($.reads.lang));
          const tasks = tasksOf($.queries);
          const count = {
            navTasks: tasks || null,
            autos: automationsOf($.queries)?.n ?? null,
            dash: null,
            settings: null,
          };
          const items = IN_MENU.filter((id) => $.model.away.includes(id)).map((id) => ({
            id,
            label: count[id] === null ? name[id] : `${name[id]} · ${count[id]}`,
          }));
          return $.evolve({ menu: { x, y, items } });
        },
        ClosedMenu: ({ id }) => {
          const section = SECTIONS.find((s) => s === id);
          return section ? press(section) : $.evolve({ menu: null });
        },
        ClickedStop: () =>
          $.evolve({ stopping: true })
            .emit(HeaderEvents.Pressed())
            .run(
              AppStopAll.make().pipe(
                Command.match({
                  onSuccess: (stopping) => Msg.Stopped({ stopping }),
                  onFailure: (error) => Msg.Failed({ text: errorText(error) }),
                }),
              ),
            ),
        Stopped: ({ stopping }) => $.evolve({ stopping }),
        Failed: ({ text }) => $.evolve({ stopping: false }).emit(HeaderEvents.Failed({ text })),
        Done: () => $.model,
      });
    },
    subscriptions: () => [
      Subscription.make('counters', countersAgain().pipe(Stream.map((again) => Msg.AskAgain(again)))),
    ],
    view: (h, model) => {
      const { lang, look } = h.reads;
      const tr = translator(lang);
      const { t } = tr;
      const name = names(tr);
      const tasks = tasksOf(h.queries);
      const automations = automationsOf(h.queries);
      const away = (id: Section | 'navProjects') => model.away.includes(id) && 'away';
      const label = (text: string) => h.span.class('lbl').children(text);
      const icon = (id: string, sign: string, tone: string, base: string) =>
        h.span.id(id).children(tinted(h, { look }, sign, tone, base, 14));
      const words = [t('page.hdrProjects', 'Projects'), ...IN_MENU.map((id) => name[id])];
      return h.span
        .id('barTools')
        .onMount(
          // The sections and their numbers are what the width of the header depends on.
          Fit({ fold: isNewLook(look), words: JSON.stringify([words, tasks, automations, lang?.lang]) }).pipe(
            Mount.map((fitted) => Msg.Measured({ fitted })),
          ),
        )
        .children(
          h.button
            .id('navProjects')
            .class('bbtn', 'on', away('navProjects'))
            .attr('data-testid', TESTID.projectsSection)
            .children(label(words[0] ?? '')),
          h.button
            .id('dash')
            .class('bbtn', away('dash'))
            .attrs({
              'data-testid': TESTID.projectsDashboard,
              title: t('projects.dashTitle', 'Pinned projects on one map: phase, agents, what is being done now'),
            })
            .on('click', Msg.Clicked({ section: 'dash' }))
            .children(icon('dashIcon', 'grid', 'accent', '#21B568'), label(name.dash)),
          h.button
            .id('navTasks')
            .class('bbtn', away('navTasks'))
            .attr('hidden', tasks === null ? '' : undefined)
            .attrs({
              'data-testid': TESTID.projectsTasks,
              title: t('projects.tasksTitle', 'Tasks of all projects: the number is due today and overdue'),
            })
            .on('click', Msg.Clicked({ section: 'navTasks' }))
            .children(label(name.navTasks), h.span.id('navTasksN').children(tasks ? ` · ${tasks}` : '')),
          h.button
            .id('autos')
            .class('bbtn', away('autos'))
            .attr('hidden', automations === null ? '' : undefined)
            .attrs({
              'data-testid': TESTID.projectsAutomations,
              title: t('auto.buttonTitle', 'Scheduled tasks for the agent'),
            })
            .on('click', Msg.Clicked({ section: 'autos' }))
            .children(
              icon('autosIcon', 'clock', 'accent', '#21B568'),
              h.span.id('autosName').class('lbl').children(name.autos),
              h.span
                .id('autosN')
                .class('tag', automations?.unseen && 'new')
                .children(automations ? `${automations.n}` : ''),
            ),
          h.button
            .id('settings')
            .class('bbtn', away('settings'))
            .attrs({
              'data-testid': TESTID.projectsSettings,
              title: t('projects.razmerShriftaOkonI', 'Appearance, general, plugins, browser, agents'),
            })
            .on('click', Msg.Clicked({ section: 'settings' }))
            .children(icon('setIcon', 'gear', 'text', '#C9D0DC'), label(name.settings)),
          h.button
            .id('navMore')
            .ref(More)
            .class('bbtn', model.away.includes('autos') && automations?.unseen && 'new')
            .attr('hidden', !model.away.some(isSection) ? '' : undefined)
            .attrs({
              'data-testid': TESTID.projectsMore,
              title: t('projects.navMore', 'Other sections'),
              'aria-haspopup': 'menu',
            })
            .on('click', Msg.ClickedMore())
            .children(sign(h, 'more', 16), h.i.class('dot')),
          h.button
            .id('stopAll')
            .class('bbtn', 'danger')
            .disabled(model.stopping)
            .attrs({
              'data-testid': TESTID.projectsStopAll,
              title: t(
                'projects.zakrytProgrammuVseVkladki',
                'Close the program, all tabs and agents. Tabs will come back on the next start, and so will Claude conversations',
              ),
            })
            .on('click', Msg.ClickedStop())
            .children(icon('stopIcon', 'power', 'danger', '#F24E50'), label(t('projects.ostanovitVse', 'Stop all'))),
          model.menu &&
            Menu(h, {
              key: 'menu',
              props: model.menu,
              onEmit: { Closed: ({ id }) => Msg.ClosedMenu({ id }) },
            }),
        );
    },
  })
  .pipe(Component.provide(Layer.mergeAll(SummariesLayer, AppStopAll.layer)));
