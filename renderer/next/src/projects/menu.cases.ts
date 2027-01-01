// The states of the menu of a project and of the two ways to add one as `Case`s (docs/renderer-design.md §8.3), over the fake
// bridge with made-up projects. The questions of the menu are the shared dialogs: their states are in dialogs.cases.ts.
import { Case } from 'effect/ui/testing';
import type { FakeHandler } from '../adapter/fake.ts';
import { AddProject, How } from './add-project.ts';
import type { Project } from './feed.ts';
import { EMPTY, FULL, OLD, pageOf } from './frame.cases.ts';
import { NewProject, NewProjectMessage } from './new-project.ts';
import { ProjectMenu } from './project-menu.ts';

const at = { x: 40, y: 40 };
const project = FULL.projects[1] as Project;
const props = { project, ...at, groups: FULL.groups, kinds: {} };
/** What main says of a folder: whether it has git, is a copy, can have a history. */
const folder = (git: boolean): Record<string, FakeHandler> => ({
  'projects:canCopy': () => git,
  'projects:isCopy': () => git,
  'projects:canHistory': () => git && { git },
  'trust:look': () => ({ st: 'yes', project: project.path, top: '', ask: 'q1' }),
});
export const ProjectMenuCases = Case.make(ProjectMenu, {
  plain: { props, layer: pageOf(EMPTY, undefined, folder(false)) },
  gitCopy: { props, layer: pageOf(EMPTY, undefined, folder(true)) },
  old: { props, layer: pageOf(EMPTY, OLD, folder(true)) },
});

const presets = {
  base: 'D:/work',
  fromFile: true,
  presets: [
    {
      name: 'Site',
      desc: 'A site with its pages',
      color: '#3366cc',
      icon: 'globe',
      git: true,
      files: 3,
    },
    {
      name: 'Research',
      desc: 'Texts and sources',
      color: '#996633',
      icon: 'search',
      git: false,
      files: 2,
    },
  ],
};
const layer = pageOf(EMPTY, undefined, { 'projects:presets': () => presets });
export const AddProjectCases = Case.make(AddProject, {
  menu: { props: { how: How.cases.Menu.make(at) }, layer },
  create: { props: { how: How.cases.New.make({}) }, layer },
});
export const NewProjectCases = Case.make(NewProject, {
  empty: { props: presets, layer },
  noTemplates: { props: { ...presets, fromFile: false }, layer },
  refused: {
    props: presets,
    layer,
    messages: [
      NewProjectMessage.Named({ name: 'Shop' }),
      NewProjectMessage.Refused({ trouble: { place: 'dir', text: 'The folder exists and has files in it.' } }),
    ],
  },
});
