// The menu of a project (docs/renderer-inventory.md W11 and §7.2: t164, t774, t851, t916, t1071, t1171, t1761, t2171), from
// renderer/projects-page.js: a right click on a row or a tile, the questions it asks first, and what each item does.
// One instance is one right click, from the questions to main's last answer. The window keeps it until `Closed`, so a copy
// that is still being made is not forgotten when another menu opens; the menu itself is closed by the new one (surface.ts).
// The project is the one that was clicked, as it was then.
import { Layer, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import * as P from '../adapter/projects.ts';
import { TrustAnswer, TrustOf, TrustView, type TrustState } from '../adapter/trust.ts';
import { ColorIcon, LookChoice } from '../shared/color-icon.ts';
import { Confirm } from '../shared/confirm.ts';
import { Lang, translator, type Translator } from '../shared/i18n.ts';
import { isNewLook, Look } from '../shared/look.ts';
import { Menu, type MenuEntry } from '../shared/menu.ts';
import { Rename } from '../shared/rename.ts';
import { TrustDialog } from '../shared/trust-lazy.ts';
import { NO_GROUP, ProjectValue, type Project } from './feed.ts';
import { errorText } from './notice.ts';
import { whoRuns } from './parts.ts';

const GroupRef = Schema.Struct({ id: Schema.String, name: Schema.String });
/** What main said of the folder: it can have a copy (git), it is a copy, its history can be turned on (`git`: it has its own). */
const Facts = {
  canCopy: Schema.Boolean,
  isCopy: Schema.Boolean,
  history: Schema.NullOr(Schema.Struct({ git: Schema.Boolean })),
  /** Whether it is trusted; null when an answer of the person changes nothing. */
  trust: Schema.NullOr(TrustView),
};
const Stage = Schema.TaggedUnion({
  /** Main is asked or is at work: nothing is drawn. */
  Waiting: {},
  Menu: Facts,
  /** The second menu, at the same point: the groups. */
  Groups: { groups: Schema.Array(GroupRef) },
  NewGroup: {},
  Look: {},
  Bypass: {},
  Trust: { trust: TrustView },
  /** The trust is to be taken back. `changed`: the folder was another than the one shown before, and nothing was written. */
  Distrust: { trust: TrustView, changed: Schema.Boolean },
  History: { git: Schema.Boolean },
  RemoveCopy: {},
  /** The copy `id` is made, and git sees settings files in it. */
  Seen: { id: Schema.String, files: Schema.String },
  /** The copy has unsaved files. */
  Dirty: { files: Schema.Array(Schema.String) },
  /** `who` will go on working. */
  Remove: { who: Schema.String },
});

const ProjectMenuMessage = UiSchema.TaggedEnum({
  KnowsCopy: { canCopy: Schema.Boolean },
  KnowsIsCopy: { isCopy: Schema.Boolean },
  KnowsHistory: { history: Facts.history },
  KnowsTrust: { history: Facts.history, trust: Facts.trust },
  Distrusted: { trust: TrustView },
  Chose: { id: Schema.NullOr(Schema.String) },
  ChoseGroup: { id: Schema.NullOr(Schema.String) },
  Named: { name: Schema.NullOr(Schema.String) },
  Looked: { look: LookChoice },
  Answered: { yes: Schema.Boolean },
  Copied: { id: Schema.String, seen: Schema.optionalKey(Schema.String) },
  Moved: { key: Schema.String },
  FoundDirty: { files: Schema.Array(Schema.String) },
  Failed: { text: Schema.String },
  Finished: {},
});
const Msg = ProjectMenuMessage;

export const ProjectMenuEvents = UiSchema.TaggedEnum({
  /** A new attempt: the old error goes from the bar of errors. */
  Began: {},
  Failed: { text: Schema.String },
  /** The project is in the group `key` now (NO_GROUP: in none); its block is to be open. */
  Moved: { key: Schema.String },
  /** The copy that was made: the window opens it. */
  Copied: { id: Schema.String },
  Closed: {},
});
const Say = ProjectMenuEvents;

const finished = {
  onSuccess: () => Msg.Finished(),
  onFailure: (error: Parameters<typeof errorText>[0]) => Msg.Failed({ text: errorText(error) }),
};
/** The files of a refused deletion, or null when it was refused for something else. */
const dirtyOf = (error: Parameters<typeof errorText>[0]): readonly string[] | null => {
  const files = error._tag === 'IpcError' ? error.detail?.['dirty'] : undefined;
  return Array.isArray(files) ? files.map(String) : null;
};
/** Without `force` a copy with unsaved files is not deleted, and its tabs are not stopped. */
const removeCopy = (id: string, force: boolean) =>
  P.ProjectRemoveCopy.make({ payload: [id, force] }).pipe(
    Command.match({
      onSuccess: () => Msg.Finished(),
      onFailure: (error) => {
        const files = force ? null : dirtyOf(error);
        return files ? Msg.FoundDirty({ files }) : Msg.Failed({ text: errorText(error) });
      },
    }),
  );

/** The first files of a list, and how many more there are. */
const DIRTY_SHOWN = 20;
const dirtyText = (files: readonly string[]): string =>
  files.slice(0, DIRTY_SHOWN).join('\n') + (files.length > DIRTY_SHOWN ? `\n… ${files.length - DIRTY_SHOWN}` : '');

/** Under the question about taking the trust back: the folder, and what else is not started in it. */
const distrustNote = ({ t }: Translator, { project }: TrustState, changed: boolean): string =>
  [
    ...(changed
      ? [
          t(
            'trust.changed',
            'The folder is not the same as when it was shown, so nothing was written. Look at it once more.',
          ),
        ]
      : []),
    project,
    t('trust.offGit', 'Git, check commands and automations are not started in it either.'),
    t('trust.offRuns', 'An automation or a checker that is already running works to its end.'),
  ].join('\n');

/** The items. Only the looks Kermach and Termius Dark have the captions of the groups (t2171). */
const itemsOf = (
  { t }: Translator,
  captions: boolean,
  p: Project,
  { canCopy, isCopy, history, trust }: typeof Stage.cases.Menu.Type,
): readonly MenuEntry[] => {
  const head = (text: string) => (captions ? [{ head: text }] : []);
  return [
    ...head(t('projects.menuProject', 'Project')),
    {
      id: 'pin',
      label: p.pinned ? t('projects.otkrepit', 'Unpin') : t('projects.zakrepit', 'Pin'),
      icon: 'pin',
    },
    { id: 'look', label: t('projects.cvetIZnachok', 'Color and icon'), icon: 'palette' },
    // With a check mark when it is on.
    {
      id: 'bypass',
      label: t('projects.bypass', 'Claude without permission prompts'),
      icon: p.bypass ? 'check' : 'bolt',
    },
    ...(trust
      ? [
          {
            id: 'trust',
            label:
              trust.st === 'yes'
                ? t('trust.menuOff', 'Stop trusting the folder…')
                : t('trust.menuOn', 'Trust the folder…'),
            icon: 'shield',
          },
        ]
      : []),
    ...head(t('projects.menuGroup', 'Group')),
    // The text has the sign for the legacy page, which reads the same key; here the menu draws it.
    { id: 'move', label: t('projects.vGruppu', 'Move to group ▸').replace(/\s*▸$/, ''), icon: 'layers', sub: true },
    { id: 'newGroup', label: t('projects.novayaGruppaMenu', 'New group…'), icon: 'plus' },
    ...(canCopy || history ? head(t('projects.menuGit', 'Git')) : []),
    ...(canCopy
      ? [{ id: 'copy', label: t('projects.sozdatKopiyu', 'Create a copy (git worktree)'), icon: 'layers' }]
      : []),
    ...(history ? [{ id: 'history', label: t('projects.history', 'Turn on change history'), icon: 'clock' }] : []),
    '-',
    ...(isCopy
      ? [{ id: 'removeCopy', label: t('projects.removeCopy', 'Delete copy'), icon: 'trash', danger: true }]
      : []),
    { id: 'remove', label: t('projects.ubratIzSpiska', 'Remove from list'), icon: 'trash', danger: true },
  ];
};
/** An item of the second menu that is a group; `g:` alone is "No group". */
const IN_GROUP = 'g:';
const groupItems = ({ t }: Translator, p: Project, groups: readonly (typeof GroupRef.Type)[]): readonly MenuEntry[] => {
  const current = groups.find((g) => g.id === p.group)?.id ?? null;
  return [
    ...groups.map((g) => ({ id: `${IN_GROUP}${g.id}`, label: g.name, icon: g.id === current ? 'check' : 'folder' })),
    { id: IN_GROUP, label: t('projects.bezGruppy', 'No group'), icon: current ? 'folder' : 'check' },
    '-',
    { id: 'new', label: t('projects.novayaGruppaMenu', 'New group…'), icon: 'plus' },
  ];
};

const ProjectMenuView = Html.component({
  name: 'ProjectMenu',
  props: Schema.Struct({
    project: ProjectValue,
    x: Schema.Finite,
    y: Schema.Finite,
    /** The groups, and the terminals of the project by kind, as the list has them now. */
    groups: Schema.Array(GroupRef),
    kinds: Schema.Record(Schema.String, Schema.Finite),
  }),
  model: Schema.Struct({ canCopy: Schema.Boolean, isCopy: Schema.Boolean, stage: Stage }),
  message: ProjectMenuMessage,
  events: ProjectMenuEvents,
  reads: { lang: Lang, look: Look },
}).make({
  // One question after another, as in 1.3.0: the menu opens with the last answer. A call that fails opens no menu.
  init: ($) =>
    $.set({ canCopy: false, isCopy: false, stage: Stage.cases.Waiting.make({}) }).run(
      P.ProjectCanCopy.make({ payload: [$.props.project.id] }).pipe(
        Command.match({ onSuccess: (canCopy) => Msg.KnowsCopy({ canCopy }), onFailure: () => Msg.Finished() }),
      ),
    ),
  update: ($, message) => {
    const p = $.props.project;
    const waiting = $.evolve({ stage: Stage.cases.Waiting.make({}) });
    const show = (stage: typeof Stage.Type) => $.evolve({ stage });
    const update = (look: typeof P.ProjectLook.Type) =>
      waiting.run(P.ProjectUpdate.make({ id: p.id, look }).pipe(Command.match(finished)));
    const closed = $.emit(Say.Closed());
    return Msg.match(message, {
      KnowsCopy: ({ canCopy }) =>
        $.evolve({ canCopy }).run(
          P.ProjectIsCopy.make({ payload: [p.id] }).pipe(
            Command.match({ onSuccess: (isCopy) => Msg.KnowsIsCopy({ isCopy }), onFailure: () => Msg.Finished() }),
          ),
        ),
      KnowsIsCopy: ({ isCopy }) =>
        $.evolve({ isCopy }).run(
          P.ProjectCanHistory.make({ payload: [p.id] }).pipe(
            Command.match({
              onSuccess: (can) => Msg.KnowsHistory({ history: typeof can === 'object' ? { git: can.git } : null }),
              onFailure: () => Msg.Finished(),
            }),
          ),
        ),
      KnowsHistory: ({ history }) =>
        $.run(
          TrustOf.make({ payload: [p.id] }).pipe(
            Command.match({
              onSuccess: (trust) => Msg.KnowsTrust({ history, trust: trust.ask ? trust : null }),
              onFailure: () => Msg.KnowsTrust({ history, trust: null }),
            }),
          ),
        ),
      KnowsTrust: ({ history, trust }) =>
        show(Stage.cases.Menu.make({ canCopy: $.model.canCopy, isCopy: $.model.isCopy, history, trust })),
      Chose: ({ id }) => {
        const { stage } = $.model;
        switch (id) {
          case 'pin':
            return update({ pinned: !p.pinned });
          case 'look':
            return show(Stage.cases.Look.make({}));
          case 'bypass':
            // The mode is dangerous, so turning it on is asked about. Open tabs do not change.
            return p.bypass ? update({ bypass: false }) : show(Stage.cases.Bypass.make({}));
          case 'trust': {
            const trust = stage._tag === 'Menu' ? stage.trust : null;
            if (!trust) return closed;
            return show(
              trust.st === 'yes'
                ? Stage.cases.Distrust.make({ trust, changed: false })
                : Stage.cases.Trust.make({ trust }),
            );
          }
          case 'move':
            return show(Stage.cases.Groups.make({ groups: $.props.groups }));
          case 'newGroup':
            return show(Stage.cases.NewGroup.make({})).emit(Say.Began());
          case 'copy':
            return waiting.run(
              P.ProjectCopy.make({ payload: [p.id] }).pipe(
                Command.match({
                  ...finished,
                  onSuccess: ({ project, seen }) => Msg.Copied({ id: project.id, ...(seen && { seen }) }),
                }),
              ),
            );
          case 'history':
            return show(Stage.cases.History.make({ git: (stage._tag === 'Menu' && stage.history?.git) === true }));
          case 'removeCopy':
            return show(Stage.cases.RemoveCopy.make({}));
          case 'remove':
            return show(Stage.cases.Remove.make({ who: whoRuns(translator($.reads.lang), $.props.kinds) }));
          default:
            return closed;
        }
      },
      ChoseGroup: ({ id }) => {
        if (id === 'new') return show(Stage.cases.NewGroup.make({})).emit(Say.Began());
        if (!id?.startsWith(IN_GROUP)) return closed;
        const group = id.slice(IN_GROUP.length) || null;
        // The group it is in already: there is nothing to do.
        if ((p.group || null) === group) return $.emit(Say.Began(), Say.Closed());
        return waiting
          .emit(Say.Began())
          .run(
            P.ProjectSetGroup.make({ payload: [p.id, group] }).pipe(
              Command.match({ ...finished, onSuccess: () => Msg.Moved({ key: group ?? NO_GROUP }) }),
            ),
          );
      },
      Named: ({ name }) =>
        name ? waiting.run(P.GroupAdd.make({ payload: [name, p.id] }).pipe(Command.match(finished))) : closed,
      Looked: ({ look }) => {
        if (!look) return closed;
        // A name that did not change is not sent: the journal would have a renaming with every colour.
        const { name, ...rest } = look;
        return update(name === p.name ? rest : look);
      },
      Answered: ({ yes }) =>
        !yes
          ? closed
          : Stage.matchOrElse(
              $.model.stage,
              {
                Bypass: () => update({ bypass: true }),
                Distrust: ({ trust }) =>
                  waiting.run(
                    TrustAnswer.make({ payload: [trust.ask ?? '', false] }).pipe(
                      Command.match({ ...finished, onSuccess: (now) => Msg.Distrusted({ trust: now }) }),
                    ),
                  ),
                History: () =>
                  waiting.run(P.ProjectEnableHistory.make({ payload: [p.id] }).pipe(Command.match(finished))),
                RemoveCopy: () => waiting.run(removeCopy(p.id, false)),
                Seen: ({ id }) => $.emit(Say.Copied({ id }), Say.Closed()),
                Dirty: () => waiting.run(removeCopy(p.id, true)),
                Remove: () => waiting.run(P.ProjectRemove.make({ payload: [p.id] }).pipe(Command.match(finished))),
              },
              () => $.model,
            ),
      Distrusted: ({ trust }) =>
        trust.st === 'yes' && trust.ask
          ? show(Stage.cases.Distrust.make({ trust, changed: true }))
          : trust.left
            ? $.emit(
                Say.Failed({
                  text: translator($.reads.lang).t(
                    'trust.left',
                    'The folder is not trusted any more, but its tabs could not be stopped. Agents and terminals may still be working in them: close these tabs yourself.',
                  ),
                }),
                Say.Closed(),
              )
            : closed,
      // As `kermach copy new` says it: the person reads about the files first, then the copy opens.
      Copied: ({ id, seen }) =>
        seen ? show(Stage.cases.Seen.make({ id, files: seen })) : $.emit(Say.Copied({ id }), Say.Closed()),
      Moved: ({ key }) => $.emit(...(p.pinned ? [] : [Say.Moved({ key })]), Say.Closed()),
      FoundDirty: ({ files }) => show(Stage.cases.Dirty.make({ files })),
      Failed: ({ text }) => $.emit(Say.Failed({ text }), Say.Closed()),
      Finished: () => closed,
    });
  },
  view: (h, { stage }) => {
    const { project: p, x, y } = h.props;
    const tr = translator(h.reads.lang);
    const { t } = tr;
    const answered = { Closed: ({ yes }: { readonly yes: boolean }) => Msg.Answered({ yes }) };
    const what = Stage.match(stage, {
      Waiting: () => null,
      Menu: (facts) =>
        Menu(h, {
          key: 'menu',
          props: { x, y, items: itemsOf(tr, isNewLook(h.reads.look), p, facts) },
          onEmit: { Closed: ({ id }) => Msg.Chose({ id }) },
        }),
      Groups: ({ groups }) =>
        Menu(h, {
          key: 'groups',
          props: { x, y, items: groupItems(tr, p, groups) },
          onEmit: { Closed: ({ id }) => Msg.ChoseGroup({ id }) },
        }),
      NewGroup: () =>
        Rename(h, {
          key: 'new-group',
          props: { title: t('projects.novayaGruppa', 'New group'), value: '' },
          onEmit: { Closed: ({ name }) => Msg.Named({ name }) },
        }),
      Look: () =>
        ColorIcon(h, {
          key: 'look',
          props: { name: p.name, sub: p.path, color: p.color, icon: p.icon, image: p.image ?? '', rename: true },
          onEmit: { Closed: ({ look }) => Msg.Looked({ look }) },
        }),
      Bypass: () =>
        Confirm(h, {
          key: 'bypass',
          props: {
            title: t('projects.bypass', 'Claude without permission prompts'),
            text: t('projects.bypassAsk', 'New Claude tabs in “{name}” will run without permission prompts?', {
              name: p.name,
            }),
            note: t(
              'projects.bypassNote',
              'Claude edits files and runs commands without asking. Open tabs do not change.',
            ),
            ok: t('projects.bypassOk', 'Turn on'),
            danger: true,
          },
          onEmit: answered,
        }),
      Trust: ({ trust }) =>
        TrustDialog(h, { key: 'trust', props: { trust }, onEmit: { Closed: () => Msg.Finished() } }),
      Distrust: ({ trust, changed }) =>
        Confirm(h, {
          key: `distrust ${trust.ask}`,
          props: {
            title: t('trust.offTitle', 'Stop trusting this folder?'),
            text: t(
              'trust.offText',
              'The agents and terminals in its tabs stop now. The tabs and the conversations stay and start again when you trust the folder.',
            ),
            note: distrustNote(tr, trust, changed),
            ok: t('trust.offYes', 'Stop trusting'),
            danger: true,
          },
          onEmit: answered,
        }),
      History: ({ git }) =>
        Confirm(h, {
          key: 'history',
          props: {
            title: t('projects.history', 'Turn on change history'),
            text: t(
              'projects.historyAsk',
              'Keep change history in “{name}”? Restore points will appear after agents’ work.',
              { name: p.name },
            ),
            // The project's own git keeps its branch and its commits.
            note: git
              ? t(
                  'projects.historyNoteOwn',
                  'The project has its own git. Restore points are stored separately: the branch, commits and .gitignore don’t change.',
                )
              : t(
                  'projects.historyNote',
                  'A .git folder will be created. Videos, archives, node_modules and database dumps won’t go into history. The list is in the .gitignore file.',
                ),
            ok: t('projects.historyOk', 'Turn on'),
          },
          onEmit: answered,
        }),
      RemoveCopy: () =>
        Confirm(h, {
          key: 'remove-copy',
          props: {
            title: t('projects.removeCopy', 'Delete copy'),
            text: t('projects.removeCopyAsk', 'Delete the copy «{name}» from disk?', { name: p.name }),
            note: t(
              'projects.removeCopyNote',
              "Folder: {path}\nThe copy's tabs will be stopped. An unmerged git branch stays in the main project.",
              { path: p.path },
            ),
            ok: t('projects.removeCopyOk', 'Delete'),
            danger: true,
          },
          onEmit: answered,
        }),
      Seen: ({ files }) =>
        Confirm(h, {
          key: 'seen',
          props: {
            title: t('projects.copyMade', 'The copy is made'),
            text: t('projects.copySeen', 'git in the copy sees {files}', { files }),
            note: t(
              'projects.copySeenNote',
              'Do not add them to git: put them into .gitignore and commit .gitignore, or the copy will not be merged.',
            ),
            ok: t('projects.copyOpen', 'Open the copy'),
          },
          onEmit: answered,
        }),
      Dirty: ({ files }) =>
        Confirm(h, {
          key: 'dirty',
          props: {
            title: t('projects.removeCopy', 'Delete copy'),
            text: t('projects.removeCopyDirty', 'The copy has unsaved changes'),
            note: dirtyText(files),
            ok: t('projects.removeCopyForce', 'Delete anyway'),
            danger: true,
          },
          onEmit: answered,
        }),
      Remove: ({ who }) =>
        Confirm(h, {
          key: 'remove',
          props: {
            title: t('projects.ubratIzSpiska', 'Remove from list'),
            text: t('projects.ubratIzSpiskaProektov', 'Remove “{name}” from the project list?', { name: p.name }),
            note: t('projects.papkaOstanetsyaNaDiske', 'The folder stays on disk: {path}{v2}', {
              path: p.path,
              v2: who ? t('projects.prodolzhatRabotat', '\nWill keep running: {who}.', { who }) : '',
            }),
            ok: t('projects.ubrat', 'Remove'),
            danger: true,
          },
          onEmit: answered,
        }),
    });
    return h.div.style({ display: 'contents' }).children(what);
  },
});

export const ProjectMenu = ProjectMenuView.pipe(
  Component.provide(
    Layer.mergeAll(
      P.ProjectCanCopy.layer,
      P.ProjectIsCopy.layer,
      P.ProjectCanHistory.layer,
      P.ProjectUpdate.layer,
      P.ProjectCopy.layer,
      P.ProjectEnableHistory.layer,
      P.ProjectRemoveCopy.layer,
      P.ProjectRemove.layer,
      P.ProjectSetGroup.layer,
      P.GroupAdd.layer,
      TrustOf.layer,
      TrustAnswer.layer,
    ),
  ),
);
