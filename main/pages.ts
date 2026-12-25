// The two pages of the program's windows, built by Vite into renderer/dist/ (renderer/next/). Until S10 of Migration 05
// each window could load its legacy page instead, by the key `pages` of settings.json or the switch `--pages` (D-034);
// both do nothing now (D-069).

/** The page of each window inside renderer/, as the scheme serves it (main/app-scheme.ts pageUrl). */
export const NEXT_PAGE = { projects: 'dist/projects.html', project: 'dist/project.html' } as const;

const WINDOWS = Object.keys(NEXT_PAGE);

/** Whether the switch of a command line asked for a legacy page: `--pages=legacy`, or `<window>:legacy` in its list. */
const switchAsks = (argv: readonly string[]): boolean => {
  const value = argv.find((a) => a.startsWith('--pages='))?.slice('--pages='.length) ?? '';
  return value === 'legacy' || value.split(',').some((part) => WINDOWS.some((w) => part === `${w}:legacy`));
};
/** Whether the key `pages` of settings.json asked for one. */
const keyAsks = (raw: unknown): boolean =>
  !!raw &&
  typeof raw === 'object' &&
  !Array.isArray(raw) &&
  WINDOWS.some((w) => (raw as Record<string, unknown>)[w] === 'legacy');

let told = false;

/**
 * A person may still have the way back of 1.3.0. One line of the journal in a run of the program says that it does
 * nothing (D-069); without it, nothing is written. Each window calls it when it opens.
 */
export function tellWayBack(log: (m: string) => void): void {
  if (told) return;
  const settings = require('./settings') as typeof import('./settings.ts');
  const asked = [
    ...(keyAsks(settings.pagesKey()) ? ['ключ pages в settings.json'] : []),
    ...(switchAsks(process.argv) ? ['ключ запуска --pages'] : []),
  ];
  if (!asked.length) return;
  told = true;
  log(`страницы окон: старых страниц больше нет, не действует ${asked.join(' и ')}: открыты новые страницы`);
}
