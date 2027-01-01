// The question "Do you trust this folder?" to the person, for every window that asks it: the project window, the Projects
// window and the window of the automations. Whether a folder is trusted and where the answers lie is folder-trust.ts.
// A window gets the question with a number and answers with the number. The folder of the answer is the one this file has
// shown under it, never a path from a window, and the number counts once, in its own window. A plugin gets its refusal
// (terminals/tab-trust.ts) without a number, so there is nothing it could answer.
import crypto from 'node:crypto';
import path from 'node:path';
import { DATA_DIR } from '../daemon/protocol.js';
import type { TrustView } from '../contract/shapes.ts';
import { automationTrust, lookAt, sayTrust, trustOf, trustSoon, type Seen, type Trust } from './folder-trust.ts';
import * as i18n from './i18n.ts';
import * as ipc from './ipc/adapter.ts';
import * as projectWindow from './project-window.ts';
import { projectId } from './projects.ts';
import { shownPath } from './shown-path.ts';
import * as service from './terminals/service.ts';
import { abandoned, notices } from './terminals/state.ts';
import { keep, saidThere, surelyNot, tabNotTrusted, type NotTrusted, type Start } from './terminals/tab-trust.ts';

/** What of a webContents is needed. */
type Wc = { id: number; once(ev: 'destroyed', fn: () => void): unknown };
type Question = { seen: Seen; st: Trust['st'] };
export type View = typeof TrustView.Type;

let log: (m: string) => void = () => {};
export function init(fn: (m: string) => void): void {
  log = fn;
}

/** The questions of each window, by their numbers, the last one shown at the end. */
const given = new Map<number, Map<string, Question>>();
/** A window that is asked again and again keeps the last ones. */
const KEEP = 20;

const same = (a: Seen, b: Seen) => a.project === b.project && a.top === b.top;

function numberOf(wc: Wc, q: Question): string {
  let of = given.get(wc.id);
  if (!of) {
    given.set(wc.id, (of = new Map()));
    wc.once('destroyed', () => given.delete(wc.id));
  }
  // The window reads the state at every change: the question that is open there keeps its number.
  for (const [n, had] of of) if (had.st === q.st && same(had.seen, q.seen)) return n;
  const n = crypto.randomUUID();
  of.set(n, q);
  for (const old of of.keys()) if (of.size > KEEP) of.delete(old);
  return n;
}

const toSee = <T extends Seen>(trust: T): T => ({
  ...trust,
  project: shownPath(trust.project),
  top: shownPath(trust.top),
});

/** The state for the window; with a number when an answer of the person can change it. */
export function question(wc: Wc, trust: Trust): View {
  if (trust.why && trust.why !== 'damaged') return toSee(trust);
  // Of a damaged answer trustOf does not tell the folder above.
  const seen = trust.why ? lookAt(trust.project) : { project: trust.project, top: trust.top };
  // An automation may be at work there without an answer: a "no" stops it too, and the question says so. Not of what lies deeper
  // than the folder it works in, automation-runs/<number>/<folder>: it goes on after a "no" to that.
  const auto =
    trust.st === 'ask' &&
    automationTrust(DATA_DIR, seen.project).st === 'yes' &&
    path.relative(lookAt(DATA_DIR).project, seen.project).split(path.sep).length <= 3;
  return { ...trust, ...toSee(seen), ...(auto ? { auto } : {}), ask: numberOf(wc, { seen, st: trust.st }) };
}

/** The state of a folder; a server of a network folder is waited for, with the limit of dir-alive.ts. */
export async function look(wc: Wc, dir: string): Promise<View> {
  const trust = await trustSoon(DATA_DIR, dir);
  // "yes" may be the answer of a folder above: what the person takes back is the trust to this one.
  return question(wc, trust.st === 'yes' ? { st: 'yes', ...lookAt(dir) } : trust);
}

/** A refusal of a tab that the person has asked for gets the question with it. */
export const withQuestion = <R extends object>(wc: Wc, r: R): R =>
  'code' in r && r.code === 'UNTRUSTED' && 'trust' in r ? { ...r, trust: question(wc, r.trust as Trust) } : r;

/**
 * One answer after another, of all the windows: "yes" and "no" to the same folder do not mix. Each has its limit: that of
 * dir-alive.ts for a server, STOP_MS for the tabs.
 */
let last: Promise<unknown> = Promise.resolve();
export function answer(wc: Wc, n: unknown, yes: unknown): Promise<View | { error: string }> {
  const mine = last.then(() => take(wc, n, yes));
  last = mine.catch(() => {});
  return mine;
}

/**
 * The person has answered the question of this number. The folder is looked at once more: when it is not what was shown, nothing is
 * written and the answer is the new question. Otherwise the answer is the state after it.
 */
async function take(wc: Wc, n: unknown, yes: unknown): Promise<View | { error: string }> {
  const of = given.get(wc.id);
  const q = of?.get(String(n));
  if (!of || !q || typeof yes !== 'boolean')
    return { error: i18n.t('trust.old', 'this question is out of date, open it again') };
  const { project } = q.seen;
  const now = await trustSoon(DATA_DIR, project);
  if (now.why && now.why !== 'damaged') return question(wc, now);
  const seen = lookAt(project);
  // Another window may have answered by now. Its "yes" is not taken back by "Not now" to a question from before it.
  const had = now.st === 'yes' && q.st !== 'yes';
  const other = now.st !== 'yes' && now.project !== project;
  if (!same(seen, q.seen) || other || (had && !yes)) {
    of.delete(String(n));
    return question(wc, now);
  }
  const failed = (what: string) => (e: unknown) => log(`доверие папке ${project}: ${what}: ${String(e)}`);
  let were = new Set<string>();
  // Before any answer the tab of an automation may be at work in a repository of its run: "no" is for it too.
  const back = !yes && automationTrust(DATA_DIR, project).st === 'yes';
  if (now.st !== (yes ? 'yes' : 'no')) {
    if (back) were = await inTime(LIST_MS, trustedTabs).catch((e) => (failed('список вкладок')(e), were));
    try {
      sayTrust(DATA_DIR, seen, yes ? 'yes' : 'no');
    } catch (e) {
      failed('ответ не записан')(e);
      return {
        error: i18n.t('trust.unwritten', 'the answer was not written: {err}', {
          err: e instanceof Error ? e.message : String(e),
        }),
      };
    }
    log(`доверие папке ${project}: ${yes ? 'да' : 'нет'}`);
  }
  of.delete(String(n));
  const after = trustOf(DATA_DIR, project);
  let left = false;
  if (after.st === 'yes') void service.startTrusted().catch(failed('запуск вкладок'));
  else if (back)
    await inTime(STOP_MS, (late) => stopTabs(project, were, late)).catch((e) => {
      left = true;
      failed('остановка вкладок')(e);
    });
  for (const w of projectWindow.openWindows()) ipc.emit(w, 'project:changed');
  return { ...question(wc, after), ...(left ? { left } : {}) };
}

/** How long the daemon may take to tell the tabs and to stop them, ms: the person waits for it, and so do the other answers. */
const LIST_MS = 2000;
const STOP_MS = 5000;
/** The work with the daemon, or an error when the time is over; late says that nobody waits for it any more. */
async function inTime<T>(ms: number, work: (late: () => boolean) => Promise<T>): Promise<T> {
  let over = false;
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, no) => {
    timer = setTimeout(() => {
      over = true;
      no(new Error(`не вышло за ${ms / 1000} с`));
    }, ms);
  });
  try {
    return await Promise.race([work(() => over), limit]);
  } finally {
    clearTimeout(timer);
  }
}
const theDaemon = async () => {
  const r = await service.daemon();
  if (!r.c) throw new Error(r.error);
  return r.c;
};

type Live = { cwd?: string; project?: string; meta?: { extra?: Start } };
const autoOf = (s: Live): boolean => s.meta?.extra?.auto === true;
/** Why the folder of a live tab is not trusted, null if it is. */
const tabNot = (s: Live, cwd: string) => tabNotTrusted({ cwd, auto: autoOf(s) }, s.project || cwd);

/** The live tabs whose folder is trusted. */
async function trustedTabs(): Promise<Set<string>> {
  const sids = new Set<string>();
  const d = await theDaemon();
  for (const s of (await d.request('list')).sessions)
    if (typeof s.cwd === 'string' && s.cwd && !(await tabNot(s, s.cwd))) sids.add(s.sid);
  return sids;
}

/**
 * The trust is taken back: of the tabs that were in trusted folders those stop whose folder is not trusted any more, in the copies of the
 * project too. The daemon wakes a sleeping agent by itself, so a tab cannot be left running there. They stay in the file with their
 * conversations and wait for a new "yes", as the tabs that did not start when the window opened.
 * The list is read until none of them is in it: a tab that was being started meanwhile is stopped by its start (service.ts lostTrust),
 * or it has come into the list by now, and then it is one whose folder goes by the answer about this project.
 */
async function stopTabs(project: string, were: Set<string>, late: () => boolean): Promise<void> {
  const d = await theDaemon();
  const told = new Set<string>();
  for (;;) {
    let left = 0;
    for (const s of (await d.request('list')).sessions) {
      const ends = (x: NotTrusted | null): x is NotTrusted => !!x && (were.has(s.sid) || x.trust.project === project);
      let no = s.cwd ? await tabNot(s, s.cwd) : null;
      if (ends(no)) no = await surelyNot(() => tabNot(s, s.cwd as string));
      if (late()) return;
      if (!ends(no)) continue;
      left++;
      if (told.has(s.sid)) continue;
      if (s.project && !abandoned.has(s.sid)) {
        const p = { id: projectId(s.project), path: s.project };
        keep(p, s.sid, {
          dir: s.cwd as string,
          ...(autoOf(s) ? { auto: true } : {}),
          cols: s.cols || 80,
          rows: s.rows || 24,
        });
        notices.set(s.sid, saidThere(no, p));
      }
      told.add(s.sid);
      // It may have ended by itself: the next list tells.
      await d.request('kill', { sid: s.sid }).catch(() => told.delete(s.sid));
    }
    if (!left) return;
    await new Promise((r) => setTimeout(r, 100));
    if (late()) return;
  }
}
