// Which page each window loads (Migration 05, docs/renderer-design.md §4): the legacy page, or the new one that Vite
// builds into renderer/dist/ (renderer/next/). The choice is per window: each can be taken back on its own.
// The order: the switch `--pages` of this launch, then `pages` in settings.json, then the default of the channel.
// No environment variable selects the page (docs/plan-migration-05.md §1 (4)): the environment reaches every tab and
// agent.
// main/settings.ts cleans the setting with cleanSetting below, so this module requires it only when a window opens.

export type PageKind = 'legacy' | 'next';
export type PageWindow = 'projects' | 'project';
export type Pages = { readonly projects: PageKind; readonly project: PageKind };

export const WINDOWS: readonly PageWindow[] = ['projects', 'project'];
const KINDS: readonly PageKind[] = ['legacy', 'next'];

/**
 * The default of each channel, changed by the steps that flip a window (docs/renderer-design.md §4.2). In channel next the
 * projects window is on `next` since the end of S5 (docs/answers-05-pages-ab.md §3.1), the project window since the close
 * of S8, with no speed gate (docs/answers-05-s9.md §3.1). Stable flips in S9, both windows in one release, after one
 * measurement for each window on the build that ships: a row more than 50 % worse than the legacy page stops the flip,
 * and one from +10 % to +50 % is written down, not fixed (§3.2, §3.3). The legacy pages stay until S10: `--pages=legacy`
 * or the key `pages` of settings.json bring them back.
 */
export const DEFAULTS: { readonly next: Pages; readonly stable: Pages } = {
  next: { projects: 'next', project: 'next' },
  stable: { projects: 'next', project: 'next' },
};

/** The page of each window inside renderer/, as the scheme serves it (main/app-scheme.ts pageUrl). */
export const NEXT_PAGE: { readonly [W in PageWindow]: string } = {
  projects: 'dist/projects.html',
  project: 'dist/project.html',
};

const isKind = (v: unknown): v is PageKind => typeof v === 'string' && (KINDS as readonly string[]).includes(v);
const isWindow = (v: unknown): v is PageWindow => typeof v === 'string' && (WINDOWS as readonly string[]).includes(v);

/**
 * The switch of a command line: `--pages=next`, `--pages=legacy` (both windows), or per window
 * `--pages=projects:next,project:legacy`. The first `--pages=` counts. A value that is not one of these is not a
 * switch: null, and `bad` names it. A window the switch leaves out is not in the answer.
 */
export function parseSwitch(argv: readonly string[]): {
  pages: Partial<Record<PageWindow, PageKind>> | null;
  bad: string;
} {
  const arg = argv.find((a) => a.startsWith('--pages='));
  if (arg === undefined) return { pages: null, bad: '' };
  const value = arg.slice('--pages='.length);
  if (isKind(value)) return { pages: { projects: value, project: value }, bad: '' };
  const pages: Partial<Record<PageWindow, PageKind>> = {};
  for (const part of value.split(',')) {
    const [win, kind, ...rest] = part.split(':');
    if (rest.length || !isWindow(win) || !isKind(kind)) return { pages: null, bad: arg };
    pages[win] = kind;
  }
  return { pages, bad: '' };
}

/** The value of `pages` in settings.json, cleaned (main/settings.ts clean): only known windows and kinds. */
export function cleanSetting(raw: unknown): Partial<Record<PageWindow, PageKind>> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Partial<Record<PageWindow, PageKind>> = {};
  for (const w of WINDOWS) {
    const v = (raw as Record<string, unknown>)[w];
    if (isKind(v)) out[w] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * The choice for a window, from its three sources. Pure: `choose` below gives it the launch's switch, the settings and
 * the channel.
 */
export function pick(
  win: PageWindow,
  from: {
    switch: Partial<Record<PageWindow, PageKind>> | null;
    setting: Partial<Record<PageWindow, PageKind>> | undefined;
    channel: 'next' | 'stable';
  },
): PageKind {
  return from.switch?.[win] ?? from.setting?.[win] ?? DEFAULTS[from.channel][win];
}

let launch: ReturnType<typeof parseSwitch> | null = null;
let told = false;

/**
 * The switch of this launch, read once from process.argv. It survives the app's own restart, which keeps every
 * argument but `--project` (main/app.ts, the `quit` handler); a second launch's arguments never reach it.
 */
function launchSwitch(log: (m: string) => void): ReturnType<typeof parseSwitch> {
  launch ??= parseSwitch(process.argv);
  if (launch.bad && !told) {
    told = true;
    log(`страницы окон: ключ ${launch.bad.slice(0, 100)} не понят, взяты настройки`);
  }
  return launch;
}

/** The channel of this program: `next` for Kermach-Next, `stable` otherwise (daemon/protocol.js CHANNEL). */
const channel = (): 'next' | 'stable' =>
  (require('../daemon/protocol') as { CHANNEL: string }).CHANNEL === 'next' ? 'next' : 'stable';

/**
 * The page a window loads now. Each window reads it when it opens. `log`: the journal, for one line about a switch it
 * does not understand.
 */
export function choose(win: PageWindow, log: (m: string) => void = () => {}): PageKind {
  const settings = require('./settings') as typeof import('./settings.ts');
  return pick(win, { switch: launchSwitch(log).pages, setting: settings.get().pages, channel: channel() });
}

/** The choice for both windows (the first read gives it to the page, docs/renderer-design.md §2.1). */
export function chosen(): Pages {
  return { projects: choose('projects'), project: choose('project') };
}
