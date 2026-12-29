// The pictures of docs/design as `Case`s, with the same made-up names and numbers, so that the picture and the real part
// can stand side by side (plan 1.5.0 §4). `listOfTabs` is list-of-tabs.png: a row of each kind in the list on the left.
import { Case } from 'effect/ui/testing';
import { measured, projectPage, railProject, session } from './frame.cases.ts';
import { ProjectFrame, ProjectMessage } from './frame.ts';
import { PAGE_END } from './tabs.ts';

/** The time `min` minutes before the workbench was opened, as main writes it. */
const ago = (min: number) => new Date(Date.now() - min * 60_000 - 5000).toISOString();
const claude = (sid: string, title: string, more: Record<string, unknown> = {}) =>
  session(sid, title, { kind: 'claude', color: '#2091F6', icon: 'sparkle', ...more });
const codex = (sid: string, title: string, more: Record<string, unknown> = {}) =>
  session(sid, title, { kind: 'codex', color: '#ECA855', icon: 'code', ...more });
const asks = (tool: string) => ({ state: 'waiting', hook: { event: 'PermissionRequest', tool } });

/** The tabs of the picture, in the order of its rows. */
export const PICTURE_TABS = [
  codex('invoice', 'Invoice export', asks('shell')),
  claude('phone', 'Phone layout', { state: 'done', unseen: true, reply: { ask: true } }),
  claude('notes', 'Release notes', { ...asks('AskUserQuestion'), hidden: true }),
  claude('database', 'Database upgrade', { state: 'error' }),
  session('shots', 'Screenshots', {
    kind: 'agent:gemini',
    agentName: 'Gemini',
    alive: false,
    failed: true,
    notice: 'Gemini not found, no gemini.exe in PATH',
  }),
  claude('checkout', 'Checkout tests', { state: 'working', stateAt: ago(3), warm: true }),
  claude('prices', 'Old prices', { state: 'working', stateAt: ago(40), bypass: true }),
  codex('search', 'Search index', { state: 'waiting', hushed: true }),
  claude('cart', 'Fix the cart total', { state: 'done', stateAt: ago(1), unseen: true }),
  claude('payments', 'Payments', {
    state: 'done',
    stateAt: ago(50),
    warm: true,
    warmLast: { how: 'skip', why: 'draft', at: 0 },
    color: '#A000A0',
    icon: 'card',
    ownLook: true,
  }),
  codex('stock', 'Stock check', { state: 'done', stateAt: ago(5) }),
  claude('orders', 'Old orders', { state: 'exited', stateAt: ago(180), alive: false }),
  session('shell1', 'PowerShell', { connecting: true }),
  session('shell2', 'PowerShell'),
  claude('import', 'Nightly import', { state: 'working', stateAt: ago(120), hidden: true }),
  codex('translations', 'Translations', { state: 'done', stateAt: ago(20), hidden: true }),
];

const { PluginTold } = ProjectMessage;
const page = (sid: string, kind: string, title: string, icon: string, color: string) =>
  PluginTold({ told: { what: 'page', sid, kind, title, icon, color, pos: PAGE_END } });
const at = (sid: string, url: string, busy: boolean) => PluginTold({ told: { what: 'pageSet', sid, url, busy } });

export const listOfTabs = [
  ...measured,
  page('br:shop', 'browser', 'Shop', 'globe', '#62B0FA'),
  at('br:shop', 'http://localhost:5173/cart', true),
  page('md:readme', 'markdown', 'README.md', 'file', '#E0A458'),
  at('md:readme', 'docs/README.md', false),
  page('prompts:', 'prompts', 'Prompts', 'book', '#7FB2E5'),
];

/** What the plugin "Roadmap" says of the tabs: the main one and the companions. */
const MATES: Readonly<Record<string, unknown>> = {
  mainGet: { sid: 'checkout' },
  companions: {
    list: [
      { sid: 'notes', topic: 'Release notes', named: true },
      { sid: 'search', topic: 'Search index', named: true },
      { sid: 'stock', topic: 'Stock check', named: true, held: 1 },
    ],
  },
};

/** The projects of window-termius-dark.png, this window's first. */
const PROJECTS = [
  railProject('p1', 'shop-backend', 0, { color: '#FF8A00', icon: 'cart', open: true, tabs: 15, waiting: 2 }),
  railProject('p2', 'mobile-app', 1, { color: '#A000A0', icon: 'phone', open: true, tabs: 3, waiting: 1 }),
  railProject('p3', 'landing-page', 2, { color: '#2091F6', icon: 'globe', open: true, tabs: 2, working: 2 }),
];

export const PictureCases = Case.make(ProjectFrame, {
  listOfTabs: {
    props: {},
    layer: projectPage(PICTURE_TABS, {
      'plugin:call': (_id: unknown, cmd: unknown) => MATES[String(cmd)] ?? null,
      'projects:rail': () => ({ current: 'p1', projects: PROJECTS }),
    }).layer,
    messages: listOfTabs,
  },
});
