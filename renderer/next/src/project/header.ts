// The title of the project window (docs/renderer-inventory.md P1, P2), from renderer/index.html #title and
// renderer/project-page.js `paintProject`: the head of the side panel, the places of the command line and of the header
// sections, the project's colour, icon and name, and the window's own buttons.
// - The window's icon for the taskbar and Alt-Tab is a tile in the project's colour with its picture, drawn here as a PNG
//   (shared/icons.ts `tilePNG`) and sent to main. It is drawn again when the project changes (`project:changed` asks
//   the query again) and when the own icons change: the project's icon may be one of them (t2117).
// - On macOS the buttons are the system's: the class `mac` of <html> (shared/shell.ts) hides these by the style sheet.
// - A right click on the head of the side panel has "Turn on change history" while main says it can be turned on
//   (P4, project-page.js:1359); the root asks the question (history.ts). Without it, or when the menu is left, the
//   terminal on the screen gets the focus back.
// - The sections of the header (P8, project-page.js:1980-2010): "Projects" opens the projects window (a refusal is a
//   line of the journal), "Dashboard" is the command of its plugin, "Tasks" and "Automations" are the rows of their
//   plugins (nav.ts, the props), "Settings" the dialog of the window; a press on a row and "Settings" go to the page.
// - The markup is last in the page, as on the legacy page (t761): Chromium takes the drag regions in the order of the
//   document, so the no-drag of these buttons is not covered by the strip of the tabs and the right panel.
import { Effect, Layer, Schema, Stream } from 'effect';
import { Atom, AtomRegistry } from 'effect/reactivity';
import { Command, Component, Subscription, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { PluginCall } from '../adapter/plugins.ts';
import { ProjectCanHistory } from '../adapter/projects.ts';
import { Journal } from '../adapter/terminals.ts';
import { ProjectsWindow, WindowClose, WindowIcon, WindowMaximize, WindowMinimize } from '../adapter/windows.ts';
import { Lang, translator } from '../shared/i18n.ts';
import { ownAtom, ProjectArt, safeColor, tilePNG } from '../shared/icons.ts';
import { errorText } from '../shared/error-text.ts';
import { Menu } from '../shared/menu.ts';
import { TESTID } from '../shared/testids.ts';
import { NAV_ROW, NavRows } from './nav.ts';

const Project = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  path: Schema.String,
  color: Schema.String,
  icon: Schema.String,
  image: Schema.optional(Schema.String),
});
type Project = typeof Project.Type;

const Msg = UiSchema.TaggedEnum({
  Got: { project: Project },
  /** The own icons changed. */
  OwnChanged: {},
  Painted: { png: Schema.String },
  ClickedMinimize: {},
  ClickedMaximize: {},
  ClickedClose: {},
  /** A right click on the head of the side panel; whether main can turn the history on; the item of its menu. */
  AskedMenu: { x: Schema.Finite, y: Schema.Finite },
  /** `can`: null when it cannot; else whether the project has a git of its own. */
  Knows: { can: Schema.NullOr(Schema.Struct({ git: Schema.Boolean })), x: Schema.Finite, y: Schema.Finite },
  Chose: { id: Schema.NullOr(Schema.String) },
  /** A section of the header: projects, dash, tasks, automations, settings. */
  Nav: { id: Schema.String },
  /** The answer of `projects:window`: '' it opened, else why not. */
  ProjectsSaid: { error: Schema.String },
  Done: {},
});
/** "Turn on change history" for this project; the menu is left. */
export const HeaderEvents = UiSchema.TaggedEnum({
  History: { id: Schema.String, name: Schema.String, git: Schema.Boolean },
  Left: {},
  /** "Settings" of the header; a press on the section of a plugin, which is a press on its row (by its id). */
  Settings: {},
  Row: { id: Schema.String },
});
const done = { onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() };

/** The PNG of the window's icon, with the own icons of the page; null: it could not be drawn. */
export class WindowIconPaint extends Command.Service<WindowIconPaint>()('kermach/WindowIconPaint', {
  args: { icon: Schema.String, color: Schema.String, image: Schema.String },
  success: Schema.NullOr(Schema.String),
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AtomRegistry.AtomRegistry,
      (registry) =>
        ({ icon, color, image }) =>
          Effect.promise(() =>
            tilePNG(registry.get(ownAtom), icon, color, 256, image).catch((): string | null => null),
          ),
    ),
  );
}
/** A tile that cannot be drawn sends nothing, as the legacy promise that fails does. */
const paint = (p: Project) =>
  WindowIconPaint.make({ icon: p.icon, color: p.color, image: p.image ?? '' }).pipe(
    Command.map((png) => (png === null ? Msg.Done() : Msg.Painted({ png }))),
  );

/** A change of the own icons after the first list of them. */
const owns = Atom.toStream(ownAtom).pipe(Stream.drop(1));

const svgOf = <M>(h: Html.H<M>, shape: 'path' | 'rect', attrs: Readonly<Record<string, string>>) =>
  h
    .el('svg')
    .attrs({ width: '10', height: '10', viewBox: '0 0 10 10' })
    .children(h.el(shape).attrs({ ...attrs, stroke: 'currentColor', 'stroke-width': '1' }));

/** main's answer to canHistory: any answer but an error is a yes, as the legacy `if (!hist)`; `git` as `hist.git`. */
const canOf = (can: unknown): { git: boolean } | null =>
  !can || (typeof can === 'object' && 'error' in can)
    ? null
    : { git: typeof can === 'object' && 'git' in can && can.git === true };

const HeaderNoDeps = Html.component({
  name: 'ProjectHeader',
  /**
   * The rows of the plugins for the sections "Tasks" and "Automations"; the project comes from the frame, which asks main
   * for it: the legacy page asks once (project-page.js:39).
   */
  props: Schema.Struct({ nav: NavRows, project: Schema.NullOr(Project) }),
  model: Schema.Struct({
    project: Schema.NullOr(Project),
    /** Where the menu of the head is open, null closed. */
    menu: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
    /** The answer of main the menu was opened with: the project has a git of its own; the question takes it (P33). */
    git: Schema.Boolean,
  }),
  message: Msg,
  events: HeaderEvents,
  reads: { lang: Lang },
}).make({
  init: ($) =>
    $.set({ project: $.props.project, menu: null, git: false }).run(
      ...($.props.project ? [paint($.props.project)] : []),
    ),
  onPropsChange: (props, previous) =>
    props.project && props.project !== previous.project ? Msg.Got({ project: props.project }) : undefined,
  update: {
    Got: ($, { project }) => $.evolve({ project }).run(paint(project)),
    OwnChanged: ($) => ($.model.project ? $.run(paint($.model.project)) : $.model),
    Painted: ($, { png }) => $.run(WindowIcon.make({ payload: png }).pipe(Command.match(done))),
    ClickedMinimize: ($) => $.run(WindowMinimize.make().pipe(Command.match(done))),
    ClickedMaximize: ($) => $.run(WindowMaximize.make().pipe(Command.match(done))),
    ClickedClose: ($) => $.run(WindowClose.make().pipe(Command.match(done))),
    AskedMenu: ($, { x, y }) => {
      const p = $.model.project;
      if (!p) return $.emit(HeaderEvents.Left());
      return $.run(
        ProjectCanHistory.make({ payload: [p.id] }).pipe(
          Command.match({
            onSuccess: (can) => Msg.Knows({ can: canOf(can), x, y }),
            onFailure: () => Msg.Knows({ can: null, x, y }),
          }),
        ),
      );
    },
    Knows: ($, { can, x, y }) => (can ? $.evolve({ menu: { x, y }, git: can.git }) : $.emit(HeaderEvents.Left())),
    Chose: ($, { id }) => {
      const p = $.model.project;
      const closed = $.evolve({ menu: null });
      return id === 'history' && p
        ? closed.emit(HeaderEvents.History({ id: p.id, name: p.name, git: $.model.git }))
        : closed.emit(HeaderEvents.Left());
    },
    Nav: ($, { id }) =>
      id === 'projects'
        ? $.run(
            ProjectsWindow.make().pipe(
              Command.match({
                onSuccess: (r) => Msg.ProjectsSaid({ error: r && 'error' in r ? String(r.error) : '' }),
                onFailure: (e) => Msg.ProjectsSaid({ error: errorText(e) || String(e) }),
              }),
            ),
          )
        : id === 'dash'
          ? $.run(PluginCall.make({ id: 'dashboard', cmd: 'dashboard:open', args: [] }).pipe(Command.match(done)))
          : id === 'settings'
            ? $.emit(HeaderEvents.Settings())
            : id === 'tasks' || id === 'automations'
              ? $.emit(HeaderEvents.Row({ id: NAV_ROW[id] }))
              : $.model,
    ProjectsSaid: ($, { error }) =>
      error ? $.run(Journal.make({ line: `окно «Проекты» не открыто: ${error}` })) : $.model,
    Done: ($) => $.model,
  },
  subscriptions: () => [Subscription.make('own', owns.pipe(Stream.map(() => Msg.OwnChanged())))],
  view: (h, model) => {
    const { t } = translator(h.reads.lang);
    const p = model.project;
    const color = safeColor(p?.color);
    // Until main tells the project, no tile and no "— Kermach" stand without a name (D-065); the places stay.
    const known = p ? {} : { visibility: 'hidden' };
    const art = (key: string, size: number) =>
      p ? [ProjectArt(h, { key, props: { icon: p.icon, image: p.image, color, size } })] : [];
    const button = (
      id: string,
      title: string,
      press: typeof Msg.Type,
      svg: ReturnType<typeof svgOf<typeof Msg.Type>>,
    ) => h.div.id(id).attr('title', title).on('click', press).children(svg);
    return h.div.id('title').children(
      h.div
        .id('sideHead')
        .on('contextmenu', ({ x, y }) => Msg.AskedMenu({ x, y }), { preventDefault: 'always' })
        .children(
          h.div
            .class('tile')
            .style(known)
            .children(
              h.i.id('sideTint').style(p ? { background: color } : {}),
              h.span.id('sideIcon').children(...art('side', 17)),
            ),
          h.div.class('pt').children(
            h.div.id('sideName').children(p?.name ?? ''),
            h.div
              .id('sidePath')
              .attrs(p ? { title: p.path } : {})
              .children(p?.path ?? ''),
          ),
        ),
      // The place of the command line of Ctrl K (t2108: not in the first screen).
      h.div.id('hdrCmd'),
      // The sections of the header (P8): ids and order of project-page.js:1990-1995.
      h.div.id('hdrNav').children(
        h.div
          .id('hdrProjects')
          .on('click', Msg.Nav({ id: 'projects' }))
          .children(t('page.hdrProjects', 'Projects')),
        h.div
          .id('hdrDash')
          .on('click', Msg.Nav({ id: 'dash' }))
          .children(t('projects.dash', 'Dashboard')),
        ...(['tasks', 'automations'] as const).map((id) => {
          const row = h.props.nav[id];
          return h.div
            .id(id === 'tasks' ? 'hdrTasks' : 'hdrAuto')
            .attrs(row ? {} : { hidden: '' })
            .on('click', Msg.Nav({ id }))
            .children(
              row?.text ?? '',
              row?.dot &&
                h.span.class('dot').attr('title', t('page.navNew', 'new result')).style({
                  display: 'inline-block',
                  width: '6px',
                  height: '6px',
                  borderRadius: '3px',
                  background: 'var(--accent)',
                  marginLeft: '6px',
                  verticalAlign: 'middle',
                }),
            );
        }),
        h.div
          .id('hdrSet')
          .on('click', Msg.Nav({ id: 'settings' }))
          .children(t('dialogs.nastroyki', 'Settings')),
      ),
      h.div
        .class('name')
        .style(known)
        .children(
          h.span.id('pColor').style(p ? { background: color } : {}),
          h.span.id('pIcon').children(...art('title', 14)),
          h.span.id('pName').children(p?.name ?? ''),
          h.span.class('muted').children('— Kermach'),
        ),
      h.div
        .class('btns')
        .children(
          button('min', t('common.minimize', 'Minimize'), Msg.ClickedMinimize(), svgOf(h, 'path', { d: 'M0 5h10' })),
          button(
            'max',
            t('common.maximize', 'Maximize'),
            Msg.ClickedMaximize(),
            svgOf(h, 'rect', { x: '.5', y: '.5', width: '9', height: '9', fill: 'none' }),
          ),
          button(
            'close',
            t('common.close', 'Close'),
            Msg.ClickedClose(),
            svgOf(h, 'path', { d: 'M0 0l10 10M10 0L0 10' }),
          ).attr('data-testid', TESTID.projectClose),
        ),
      model.menu &&
        Menu(h, {
          key: 'head',
          props: {
            x: model.menu.x,
            y: model.menu.y,
            items: [{ id: 'history', label: t('projects.history', 'Turn on change history'), icon: 'clock' }],
          },
          onEmit: { Closed: ({ id }) => Msg.Chose({ id }) },
        }),
    );
  },
});

export const ProjectHeader = HeaderNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ProjectCanHistory.layer,
      WindowIconPaint.layer,
      WindowMinimize.layer,
      WindowMaximize.layer,
      WindowClose.layer,
      WindowIcon.layer,
      ProjectsWindow.layer,
      PluginCall.layer,
      Journal.layer,
    ),
  ),
);
