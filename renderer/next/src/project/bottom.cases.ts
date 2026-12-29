// The bottom line of the project window as `Case`s: docs/design/pictures/bottom-line.png with its made-up names and numbers
// (plan 1.5.0 §4.4), so that the picture and the real parts can stand side by side. Git and the limits are drawn by the real
// plugins/git/window.js and plugins/limits/window.js, which the loader of the page runs as in the program; what they would
// ask main is answered here.
import { Effect, Layer } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Case } from 'effect/ui/testing';
import gitCode from '../../../../plugins/git/window.js?raw';
import limitsCode from '../../../../plugins/limits/window.js?raw';
import { installGlobals } from '../shared/globals.ts';
import { measured, projectPage, session } from './frame.cases.ts';
import { ProjectFrame } from './frame.ts';

const MIN = 60_000;
const ago = (min: number) => new Date(Date.now() - min * MIN).toISOString();
/** The code of a plugin as the address of a script: this server gives out renderer/next/ only. */
export const script = (code: string) => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));

/** What a limits file has: the share of 5 hours, the minutes to its reset, the share of the week. */
const figures = (five: number, left: number, week: number) => ({
  status: 'ok',
  ts: Date.now(),
  rate_limits: {
    five_hour: { used_percentage: five, resets_at: Math.round((Date.now() + left * MIN) / 1000) + 30 },
    seven_day: { used_percentage: week, resets_at: Math.round((Date.now() + 3 * 24 * 60 * MIN) / 1000) },
  },
});
const OFF = { on: false, onTabs: 0, text: '', defaultText: '', claudeSelf: false, timerTabs: 0, cases: [], tabs: [] };
const LIMITS = { claude: figures(72, 100, 38), codex: figures(24, 185, 11), continue: OFF };
const GIT = {
  repo: true,
  branch: 'invoice-csv',
  upstream: 'origin/invoice-csv',
  ahead: 2,
  behind: 1,
  total: 3,
  files: ['src/invoice.ts', 'src/csv.ts', 'test/invoice.test.ts'].map((path) => ({ path, x: ' ', y: 'M' })),
};

const CLAUDE = session('phone', 'Phone layout', { kind: 'claude', state: 'done', stateAt: ago(18) });
const CODEX = session('search', 'Search index', { kind: 'codex', state: 'done', stateAt: ago(5) });
const ASK = session('invoice', 'Invoice export', { kind: 'codex', state: 'waiting' });
const ASK_TOO = session('notes', 'Release notes', { kind: 'claude', state: 'waiting' });

const line = (tabs: readonly unknown[], limits: object, prefs: object = {}) => ({
  props: {},
  // The names the plugins read from the window (I18n, Icons, Dialogs): in the program the start of the page puts them there.
  layer: Layer.effectDiscard(Effect.map(AtomRegistry.AtomRegistry, installGlobals)).pipe(
    Layer.provideMerge(
      projectPage(tabs, {
        'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {}, ...prefs }),
        'plugins:list': () => [
          { id: 'git', url: script(gitCode), enabled: true },
          { id: 'limits', url: script(limitsCode), enabled: true },
        ],
        'plugin:call': (id: unknown, cmd: unknown, more: unknown) =>
          id === 'git' && cmd === 'status'
            ? GIT
            : id === 'limits' && cmd === 'get'
              ? { ...LIMITS, ...limits }
              : cmd === 'lineSet'
                ? (more as readonly unknown[])[0]
                : null,
      }).layer,
    ),
  ),
  messages: measured,
});

export const BottomLineCases = Case.make(ProjectFrame, {
  /** A Claude tab is open: the time of its cache, then its limits. */
  bottomLine: line([CLAUDE, CODEX], {}),
  /** All agents, by the choice in the menu, and "Continue after the limit resets" is on. */
  bottomLineAll: line([CLAUDE, CODEX], { all: true, continue: { ...OFF, on: true } }),
  /** The left panel is hidden and two tabs need the person. */
  bottomLineNeed: line([CODEX, ASK, ASK_TOO], {}, { sideOff: { 'C:/project': true } }),
  /** The limit is used up and a tab waits for the reset. */
  bottomLineWaits: line([CLAUDE, ASK], {
    claude: figures(100, 25, 61),
    continue: { ...OFF, cases: [{ key: 'k', sid: 'invoice', title: 'Invoice export', at: Date.now() + 25 * MIN }] },
  }),
});
