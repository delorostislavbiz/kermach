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

/** Whether a value of the key `pages` in settings.json asked for a legacy page. */
const keyAsks = (raw: unknown): boolean =>
  !!raw &&
  typeof raw === 'object' &&
  !Array.isArray(raw) &&
  WINDOWS.some((w) => (raw as Record<string, unknown>)[w] === 'legacy');

let told = false;

/**
 * The page of a window: the new one, always (D-069). A person may still have the way back of 1.3.0, the key `pages` in
 * settings.json or the switch `--pages`: it does nothing, and one line of the journal in a run of the program says so.
 */
export function choose(_win: PageWindow, log: (m: string) => void = () => {}): PageKind {
  if (told) return 'next';
  const settings = require('./settings') as typeof import('./settings.ts');
  const asked = [
    ...(keyAsks(settings.pagesKey()) ? ['ключ pages в settings.json'] : []),
    ...(Object.values(parseSwitch(process.argv).pages ?? {}).includes('legacy') ? ['ключ запуска --pages'] : []),
  ];
  if (asked.length) {
    told = true;
    log(`страницы окон: старых страниц больше нет, не действует ${asked.join(' и ')}: открыты новые страницы`);
  }
  return 'next';
}
