// The menu "New tab" as `Case`s: docs/design/pictures/new-tab.png with its made-up names (plan 1.5.0 §4.5), so that the
// picture and the real menu can stand side by side. The items of Markdown, Prompts and Git are put in by the real
// plugins/*/window.js, which the loader of the page runs as in the program.
import { Effect, Layer } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Case } from 'effect/ui/testing';
import gitCode from '../../../../plugins/git/window.js?raw';
import markdownCode from '../../../../plugins/markdown/window.js?raw';
import promptsCode from '../../../../plugins/prompts/window.js?raw';
import { installGlobals } from '../shared/globals.ts';
import { script } from './bottom.cases.ts';
import { measured, projectPage, THREE } from './frame.cases.ts';
import { ProjectFrame, ProjectMessage } from './frame.ts';

const agent = (name: string, source: string, description: string) => ({ name, source, description });
const NAMED = [
  agent('reviewer', 'project', 'Reads a change and says what is wrong'),
  agent('tests', 'project', 'Writes the tests for a change'),
  agent('docs', 'user', 'Keeps the documents up to date'),
  agent('release-notes', 'user', 'Writes the notes of a release'),
  agent('sql', 'user', 'Helps with the database'),
  agent('translator', 'user', 'Ukrainian, English and German'),
];
// The tag of the browser has an address only the program serves, so its item stands in by itself here.
const browserItem = `window.kermachPlugin((host) => {
  host.pages.addButton('addBrowser', I18n.t('browser.brauzer', 'Browser'), () => {}, {
    sign: 'globe',
    note: I18n.t('browser.plusNote', 'A page beside your work'),
  });
  return () => {};
});`;
const PLUGINS = { page: browserItem, markdown: markdownCode, prompts: promptsCode, git: gitCode };

/** What the plugins ask main for. Git has had a task for several agents: "Compare solutions" is there. */
const ANSWERS: Record<string, unknown> = {
  'git multiRuns': { runs: [{ id: 'm' }] },
};

const page = (tabs: readonly unknown[]) =>
  // The names the plugins read from the window (I18n, Icons, Dialogs): in the program the start of the page puts them there.
  Layer.effectDiscard(Effect.map(AtomRegistry.AtomRegistry, installGlobals)).pipe(
    Layer.provideMerge(
      projectPage(tabs, {
        'plugins:list': () => [
          ...Object.entries(PLUGINS).map(([id, code]) => ({ id, url: script(code), enabled: true })),
          { id: 'roadmap', url: script(''), enabled: true },
        ],
        'agents:list': () => [
          { id: 'gemini', title: 'Gemini', cmd: 'gemini', file: 'C:/npm/gemini.cmd', found: true, enabled: true },
        ],
        'agents:named': () => NAMED,
        'apikey:get': () => ({ has: true, masked: 'sk-…', cmd: '', budget: 0, model: '' }),
        'plugin:call': (id: string, cmd: string) => ANSWERS[`${id} ${cmd}`] ?? null,
      }).layer,
    ),
  );

export const NewTabCases = Case.make(ProjectFrame, {
  newTabMenu: {
    props: {},
    layer: page(THREE),
    messages: [...measured, ProjectMessage.PressedPlus({ at: 'newTab', keys: false })],
  },
  /** The empty window: "More ›" opens the same menu without what the buttons beside it are. */
  newTabMore: { props: {}, layer: page([]), messages: measured },
});
