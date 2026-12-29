/**
 * The new ids of the tabs that were started again: when the terminal of a tab is gone (the computer was restarted, the
 * daemon was replaced), the tab comes back as a new terminal with a new sid. A plugin that remembers a tab by its sid learns
 * the new one here. In memory only: the sids of the tabs in the file are the new ones already.
 */
const byProject = new Map<string, Map<string, string>>();

/** The tab `old` of the project runs as `now`. A tab that came back twice is known by both of its earlier ids. */
export function remember(project: string, old: string, now: string): void {
  const ids = byProject.get(project) ?? new Map<string, string>();
  for (const [from, to] of ids) if (to === old) ids.set(from, now);
  ids.set(old, now);
  byProject.set(project, ids);
}

/** The earlier id to the present one, for the tabs that live. */
export function movedTo(project: string, live: ReadonlySet<string>): Record<string, string> {
  return Object.fromEntries([...(byProject.get(project) ?? [])].filter(([, now]) => live.has(now)));
}
