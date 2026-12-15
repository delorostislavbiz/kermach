// The path rule of the link channels and link:has (group app, contract/ipc/app.ts). Moved out of start() of main/app.ts
// in Migration 05 (docs/answers-05-s2.md §2), line for line, so a unit test can call the real handler of link:has
// (test/main-domain/link-answers.test.mts). main/app.ts registers link:has at the same moment as before (serveLinks) and
// keeps link:open, link:project and link:terminal, which share linkPath. `fs` comes from main/app.ts: a
// new module takes no `fs` of its own (test/unit/main-node-debt.ts).
import path from 'path';
import { part } from './adapter.ts';
import * as sender from '../sender.ts';
import * as i18n from '../i18n.ts';
import * as projectWindow from '../project-window.ts';

const MAC = process.platform === 'darwin';

/**
 * A path from a link to a full path (t58, t162, t1209): the tail :line[:column] is dropped; the path is a full one or from the window's project folder (not beyond it);
 * a dot and a space at the end of a name, a ":" beyond the drive, a path from the drive root or from ~ are refused. Shared by link:open and link:has.
 */
export const linkPath = (
  wc: Electron.WebContents,
  target: string,
): { path: string; error?: undefined } | { path?: undefined; error: string } => {
  const t = target.replace(/(?::\d+){1,2}$/, '');
  const full = MAC ? t.startsWith('/') : /^[a-zA-Z]:[\\/]/.test(t);
  // Windows drops a dot and a space at the end of a name ("run.cmd." is run.cmd), and a ":" beyond the drive is an NTFS stream: such paths are not opened.
  // A path from the drive root (\Windows) and from the home folder (~\) is not opened either: it is not the project folder.
  if (/[.\s]$/.test(t) || t.includes(':', full && !MAC ? 2 : 0) || (!full && /^[\\/~]/.test(t)))
    return { error: i18n.t('link.refuse', 'not opening: {t}', { t }) };
  if (full) return { path: path.resolve(t) };
  const p = projectWindow.projectOf(wc);
  if (!p) return { error: i18n.t('link.noProject', 'not opening: {t} — the window has no project', { t }) };
  const rel = path.relative(p.path, path.resolve(p.path, t));
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))
    return { error: i18n.t('link.outside', 'outside the project folder: {t}', { t }) };
  return { path: path.resolve(p.path, t) };
};

/** What link:has takes of node:fs: the stat of the path (main/app.ts passes node:fs itself). */
type LinkFs = { promises: { stat(p: string): Promise<{ isDirectory(): boolean }> } };

/** Register link:has, where main/app.ts registered it before. */
export function serveLinks({ fs }: { fs: LinkFs }): void {
  const serveApp = part('app');
  // Whether a file or folder exists for a link (t1209, d128, d161): the window asks, so as not to underline "and/or" and not to offer opening a file that does not exist.
  // It opens nothing; a refusal by the link:open rules is also "no".
  serveApp('link:has', async (e, target) => {
    if (!sender.allowed(e, 'link:has')) return sender.refused();
    if (typeof target !== 'string' || !target || target.length > 1024) return { has: false };
    const r = linkPath(e.sender, target);
    if (r.error) return { has: false, error: r.error };
    const st = await fs.promises.stat(r.path as string).catch(() => null);
    return { has: !!st, dir: !!st && st.isDirectory() };
  });
}
