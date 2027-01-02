// The dialog "New project" (docs/renderer-inventory.md W13: t1174, t1265), from renderer/projects-page.js: a variant, a name,
// a folder that follows the name until it is changed by hand, the history. Main makes the folder and opens the project.
// Enter creates from a field and from the check box, and from nowhere else: after a click on a variant it does nothing.
import { Layer, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import * as P from '../adapter/projects.ts';
import '../shared/css/new-project.css';
import { Lang, translator } from '../shared/i18n.ts';
import { iconView } from '../shared/icons.ts';
import { Look, toneOf } from '../shared/look.ts';
import { Modal } from '../shared/modal.ts';
import { errorSign } from '../shared/sign.ts';
import { TESTID } from '../shared/testids.ts';
import { ProjectValue } from './feed.ts';
import { errorText } from './notice.ts';
import { tinted } from './parts.ts';

const Preset = Schema.Struct({
  name: Schema.String,
  label: Schema.optionalKey(Schema.String),
  desc: Schema.String,
  color: Schema.String,
  icon: Schema.String,
  git: Schema.Boolean,
  files: Schema.Finite,
});
/** The answer of `projects:presets`. `base` is where new projects go; `fromFile`: the file of the templates is there. */
export const Presets = Schema.Struct({
  base: Schema.String,
  fromFile: Schema.Boolean,
  presets: Schema.Array(Preset),
});
/** The folder of a project named `name`; its separator is that of the system `base` is a path of. */
export const folderOf = (base: string, name: string): string => {
  const sep = /^[a-zA-Z]:\\|\\\\/.test(base) ? '\\' : '/';
  return name.trim() ? `${base}${base.endsWith(sep) ? '' : sep}${name.trim()}` : '';
};

/** Where an error stands: under the name, under the folder, over the buttons. */
const Place = Schema.Literals(['name', 'dir', 'all']);
const Trouble = Schema.Struct({ place: Place, text: Schema.String });
const NONE: typeof Trouble.Type = { place: 'all', text: '' };

/** `warn`: the project is there, but something of it is not (its history). */
const Made = { project: ProjectValue, warn: Schema.String };
export const NewProjectMessage = UiSchema.TaggedEnum({
  Chose: { index: Schema.Finite },
  Named: { name: Schema.String },
  Typed: { dir: Schema.String },
  ClickedPick: {},
  Picked: { dir: Schema.String },
  Checked: { git: Schema.Boolean },
  Agreed: {},
  Created: Made,
  Refused: { trouble: Trouble },
  Left: {},
  Done: {},
});
const Msg = NewProjectMessage;
export const NewProjectEvents = UiSchema.TaggedEnum({ Created: Made, Closed: {} });

const NewProjectView = Html.component({
  name: 'NewProject',
  props: Presets,
  model: Schema.Struct({
    index: Schema.Finite,
    name: Schema.String,
    dir: Schema.String,
    /** The folder was changed by hand. */
    touched: Schema.Boolean,
    git: Schema.Boolean,
    trouble: Trouble,
    /** Main makes the project. The dialog can be closed meanwhile: the project is made all the same. */
    busy: Schema.Boolean,
    left: Schema.Boolean,
  }),
  message: NewProjectMessage,
  events: NewProjectEvents,
  reads: { lang: Lang, look: Look },
}).make({
  init: ({ props }) => ({
    index: 0,
    name: '',
    dir: '',
    touched: false,
    git: props.presets[0]?.git ?? false,
    trouble: NONE,
    busy: false,
    left: false,
  }),
  update: {
    Chose: ($, { index }) => $.evolve({ index, git: $.props.presets[index]?.git ?? false }),
    Named: ($, { name }) =>
      $.evolve({ name, trouble: NONE, ...($.model.touched ? {} : { dir: folderOf($.props.base, name) }) }),
    // An emptied field follows the name again.
    Typed: ($, { dir }) => $.evolve({ dir, touched: !!dir.trim(), trouble: NONE }),
    ClickedPick: ($) =>
      $.run(
        P.ProjectPick.make({ payload: ['new'] }).pipe(
          Command.match({ onSuccess: (dir) => Msg.Picked({ dir }), onFailure: () => Msg.Done() }),
        ),
      ),
    Picked: ($, { dir }) => (dir ? $.evolve({ dir, touched: true }) : $.model),
    Checked: ($, { git }) => $.evolve({ git }),
    Agreed: ($) => {
      const { name, dir, git, index, busy } = $.model;
      if (busy) return $.model;
      return $.evolve({ busy: true, trouble: NONE }).run(
        P.ProjectCreate.make({ name, dir, preset: $.props.presets[index]?.name ?? '', git }).pipe(
          Command.match({
            onSuccess: ({ project, warn }) => Msg.Created({ project, warn }),
            onFailure: (error) => {
              const field = error._tag === 'IpcError' ? error.detail?.['field'] : undefined;
              const place = field === 'name' || field === 'dir' ? field : 'all';
              return Msg.Refused({ trouble: { place, text: errorText(error) } });
            },
          }),
        ),
      );
    },
    Created: ($, { project, warn }) => $.emit(NewProjectEvents.Created({ project, warn })),
    Refused: ($, { trouble }) =>
      $.model.left ? $.emit(NewProjectEvents.Closed()) : $.evolve({ busy: false, trouble }),
    Left: ($) => ($.model.busy ? $.evolve({ left: true }) : $.emit(NewProjectEvents.Closed())),
    Done: ($) => $.model,
  },
  view: (h, model) => {
    const { presets, fromFile } = h.props;
    const { look } = h.reads;
    const { t } = translator(h.reads.lang);
    const trouble = (place: typeof Place.Type) => {
      const text = model.trouble.place === place ? model.trouble.text : '';
      return h.span.class('err', `e-${place}`).children(text && errorSign(h), text);
    };
    const enter = ({ key }: Html.KeyPayload) => (key === 'Enter' ? Msg.Agreed() : undefined);
    const dialog = Modal(h, {
      key: 'new-project',
      props: {
        title: t('projects.newProject', 'New project'),
        width: 640,
        kind: 'np',
        scroll: true,
        cross: toneOf(look, 'text', '#C9D0DC'),
      },
      onEmit: { Cancelled: () => Msg.Left(), Entered: () => Msg.Done() },
      slots: {
        body: [
          h.div
            .class('lead')
            .children(
              fromFile
                ? t(
                    'projects.newLead',
                    'Kermach will create the folder and a template: CLAUDE.md, PLAN.md, SESSION.md and the folders of the type.',
                  )
                : t(
                    'projects.newLeadBare',
                    'There is no template file project-setup.md — Kermach will create only the folder.',
                  ),
            ),
          h.div.class('tiles').children(
            presets.map((p, i) =>
              h.div
                .key(p.name)
                .class('tl', i === model.index && 'on')
                .attrs({ 'data-testid': TESTID.projectsNewPreset, 'data-i': `${i}` })
                .on('click', Msg.Chose({ index: i }))
                .children(
                  h.div
                    .class('ti')
                    .style({ background: p.color })
                    .children(iconView(h, {}, p.icon, { color: '#FFFFFF', size: 17 })),
                  h.div(h.b(p.label ?? p.name), h.span.class('d').children(p.desc)),
                ),
            ),
          ),
          h.label.class('fl').children(
            h.span.class('cap').children(t('projects.newNameCap', 'Name')),
            h.input
              .class('field', 'nm')
              .attrs({
                'data-testid': TESTID.projectsNewName,
                'data-focus': '',
                spellcheck: 'false',
                maxlength: '120',
              })
              .value(model.name)
              .on('input', ({ value }) => Msg.Named({ name: value }))
              .on('keydown', enter),
            trouble('name'),
          ),
          h.div.class('fl').children(
            h.span.class('cap').children(t('projects.newDirCap', 'Folder')),
            h.div.class('row2').children(
              h.input
                .class('field', 'dir')
                .attrs({ 'data-testid': TESTID.projectsNewFolder, spellcheck: 'false' })
                .value(model.dir)
                .on('input', ({ value }) => Msg.Typed({ dir: value }))
                .on('keydown', enter),
              h.div
                .class('pick')
                .attrs({ 'data-testid': TESTID.projectsNewPick, title: t('projects.newPick', 'Choose folder') })
                .on('click', Msg.ClickedPick())
                .children(tinted(h, { look }, 'folder', 'muted', '#8D91A5', 15)),
            ),
            trouble('dir'),
          ),
          h.label.class('chk').children(
            h.input
              .class('git')
              .attrs({ 'data-testid': TESTID.projectsNewGit, type: 'checkbox' })
              .checked(model.git)
              .on('change', ({ checked }) => Msg.Checked({ git: checked }))
              .on('keydown', enter),
            h.div.children(
              t('projects.newGit', 'Keep change history (git)'),
              h.div
                .class('hint')
                .children(
                  t(
                    'projects.newGitHint',
                    'Restore points after agents work: what changed and undo with one button. Off by default for Research.',
                  ),
                ),
            ),
          ),
          trouble('all'),
          h.div
            .class('btns')
            .children(
              h.button
                .class('cancel')
                .attr('data-testid', TESTID.dialogCancel)
                .on('click', Msg.Left())
                .children(t('common.cancel', 'Cancel')),
              h.button
                .class('ok')
                .attr('data-testid', TESTID.dialogOk)
                .disabled(model.busy)
                .on('click', Msg.Agreed())
                .children(t('projects.newCreate', 'Create')),
            ),
        ],
      },
    });
    return h.div.style({ display: 'contents' }).children(!model.left && dialog);
  },
});

export const NewProject = NewProjectView.pipe(
  Component.provide(Layer.mergeAll(P.ProjectPick.layer, P.ProjectCreate.layer)),
);
