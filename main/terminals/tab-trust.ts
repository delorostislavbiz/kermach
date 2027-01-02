// Whether a tab may start in its folder (folder-trust.ts), in the words of the tabs, and which tabs of the file wait for the
// answer of the person. The service (service.ts) asks before anything is started; what the answers are is not known here.
import path from 'node:path';
import { DATA_DIR } from '../../daemon/protocol.js';
import * as alive from '../dir-alive.ts';
import { automationTrust, lookAt, trustOf, trustSoon, type Trust } from '../folder-trust.ts';
import * as i18n from '../i18n.ts';
import { shownPath } from '../shown-path.ts';
import { LINK_DIR } from './launch-spec.ts';

/** No tab was started: the window tells it by its code, trust says what the question is about. */
export type NotTrusted = { error: string; code: 'UNTRUSTED'; trust: Trust };

function refusal(dir: string, trust: Trust): NotTrusted {
  const about = { dir: shownPath(trust.project || dir) };
  const error =
    trust.why === 'offline'
      ? i18n.t(
          'term.trustOffline',
          'the server of the folder {dir} does not answer, so nothing was started there',
          about,
        )
      : trust.why === 'list'
        ? i18n.t(
            'term.trustList',
            'nothing was started in {dir}: Kermach cannot read or write the list of trusted folders in its data folder. Check that the disk is not full and restart Kermach',
            about,
          )
        : trust.why === 'damaged'
          ? i18n.t(
              'term.trustDamaged',
              'nothing was started: the answer about the folder {dir} cannot be read. Try again, and if Kermach asks about the folder once more, answer it',
              about,
            )
          : i18n.t(
              'term.untrusted',
              'nothing was started: the folder {dir} is not trusted. Open it in Kermach and answer the question about it',
              about,
            );
  return { error, code: 'UNTRUSTED', trust };
}

/** null: a tab may start in the folder. A server of a network folder is waited for, with the limit of dir-alive.ts. */
export async function notTrusted(dir: string): Promise<NotTrusted | null> {
  const trust = await trustSoon(DATA_DIR, dir);
  return trust.st === 'yes' ? null : refusal(dir, trust);
}

/** What of a tab tells where it starts: its folder when it is not that of the project, and the mark of "Continue" (launch-spec.ts AUTO_DIR). */
export type Start = { cwd?: string; auto?: boolean } | null | undefined;
/**
 * notTrusted for a tab of the project in this folder. "Continue" of a shared automation goes on with the run in the folder of the
 * runs, so it has the answer of the automation. When the person has opened that folder, or one below it, as a project and it is not
 * trusted, the tab waits for the answer as all the tabs of that window do.
 */
export async function tabNotTrusted(x: Start, project: string): Promise<NotTrusted | null> {
  const dir = x?.cwd || project;
  if (!x?.auto) return notTrusted(dir);
  const at = lookAt(project).project;
  const holds = within(at, dir);
  const no = holds || within(dir, at) ? await notTrusted(project) : null;
  if (no) return holds ? notTrusted(dir) : no;
  const trust = automationTrust(DATA_DIR, dir);
  return trust.st === 'yes' ? null : refusal(dir, trust);
}
const within = (above: string, dir: string): boolean => {
  const rel = path.relative(above, dir);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

/** How often an answer is read before a terminal that is there already is ended for it, and the pause between, ms. */
const READS = 5;
const READ_PAUSE_MS = 150;
/**
 * The same for a terminal that is there already. Another program may hold the file of the answer for a moment: that is no reason to
 * end the terminal, so what could not be read is read a few times more. An answer that was read counts at once.
 */
export async function surelyNot(ask: () => Promise<NotTrusted | null>): Promise<NotTrusted | null> {
  for (let i = 1; ; i++) {
    const no = await ask();
    if (i >= READS || (no?.trust.why !== 'damaged' && no?.trust.why !== 'list')) return no;
    await new Promise((r) => setTimeout(r, READ_PAUSE_MS));
  }
}

/**
 * Before checkExtra, which looks at the folder of a link at once: a server that is off would hold all the windows.
 * null: the folder may be looked at.
 */
export async function linkSilent(o: any): Promise<{ error: string } | null> {
  const dir = o && typeof o === 'object' ? o[LINK_DIR] : undefined;
  if (typeof dir !== 'string' || !alive.isNet(dir)) return null;
  const st = await alive.state(dir);
  if (st === 'missing') return { error: i18n.t('term.noDir', 'no folder {dir}', { dir }) };
  return st === 'slow' ? refusal(dir, { st: 'broken', project: dir, top: '', why: 'offline' }) : null;
}

/** A tab of the file that did not start: the folder it waits for, the mark of "Continue", and the size it would have started with. */
export type Kept = { dir: string; auto?: boolean; cols: number; rows: number };
type Project = { id: string; path: string };
/** By the project id. In memory only: the next opening of the window looks at all the tabs again. */
const kept = new Map<string, { p: Project; tabs: Map<string, Kept> }>();

/** The tab starts after an answer about its folder (service.ts startTrusted). */
export function keep(p: Project, sid: string, tab: Kept): void {
  const of = kept.get(p.id) ?? { p, tabs: new Map<string, Kept>() };
  of.tabs.set(sid, tab);
  kept.set(p.id, of);
}
/** It is being started now, or the person has closed it. */
export function unkeep(id: string, sid: string): void {
  const of = kept.get(id);
  of?.tabs.delete(sid);
  if (of && !of.tabs.size) kept.delete(id);
}
export const keptOf = (id: string): { p: Project; tabs: ReadonlyMap<string, Kept> } | undefined => kept.get(id);
export const keptProjects = (): string[] => [...kept.keys()];
/** The tab waits for an answer of the person about its folder. */
export const waits = (sid: string): boolean => [...kept.values()].some((of) => of.tabs.has(sid));
/** The same in short, for the row of the tab and its header. */
export const whyWaits = (): string => i18n.t('term.untrustedShort', 'The folder is not trusted');
/**
 * What the terminal of a tab that did not start says. The window of the project has the button "Trust" above the terminals, for the
 * folder of the project; of another folder, and of an answer that cannot be read, it says which one and what to do.
 */
export function saidThere(no: NotTrusted, p: { path: string }): string {
  const here = answerable(no) ? trustOf(DATA_DIR, p.path) : null;
  return no.trust.why !== 'damaged' && here && here.st !== 'yes' && here.project === no.trust.project
    ? i18n.t('term.trustAbove', 'The tab was not started. Press “Trust” above the terminal')
    : no.error;
}
/** Whether an answer of the person can mend it; a silent server and a list that cannot be read it cannot. */
export const answerable = ({ trust }: NotTrusted): boolean => trust.why === undefined || trust.why === 'damaged';
