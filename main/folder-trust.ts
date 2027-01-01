// "Do you trust this folder?": whether the program may start git, a check command or an agent in a folder. The settings that
// come with a folder can start programs, so until the person has said yes it is only read.
// What is kept lies in the data folder of the program, a file per folder, and does not come with the folder:
//   folder-trust/<name of the real path>.json: { project, answer: "yes" | "no", from, top, at }
//   folder-trust/script-<number of an automation>.json: { folder, at }: no answer of a folder, see scriptTrust
// The answer counts for the real path only. An answer that is damaged or of another folder is a refusal, not a question.
// Only the program writes an answer, at a press of the person in the window: the kermach command does not, or an agent
// would answer for the person.
// Nothing is started here and Electron is not needed: the main process, its threads, a run from the Scheduler and the
// kermach command ask the same question. Nothing is remembered either, so a press counts in all of them at once.
import path from 'node:path';
import { trustFiles } from './adapters/node/trust-files.ts';
import * as dirAlive from './dir-alive.ts';
import { besideOf, copyAt } from './worktree.ts';

/** The edge of the disk; the live one is adapters/node/trust-files.ts. */
export interface TrustFiles {
  /** The text of a file, null if it is not there; throws when it cannot be read or is longer than max. */
  read(file: string, max?: number): string | null;
  /** Writes a whole file in place of the one that is there. */
  replace(file: string, text: string): void;
  /** Writes a whole file; one that is there stays as it is. */
  create(file: string, text: string): void;
  /** What stands at the path, '' for nothing; a link is told apart only without follow. */
  kind(p: string, follow?: boolean): 'dir' | 'file' | 'link' | '';
  /** The first bytes of a file, '' when it cannot be read. */
  head(file: string, bytes: number): string;
  /** The real path, null when the folder is not there or the disk cannot tell. */
  real(p: string): string | null;
  home(): string;
  /** Whether the server of a network folder is known to answer (dir-alive.ts ok). */
  alive(dir: string): boolean;
  /** Asks that server, with the limit of dir-alive.ts; alive knows the answer after it. */
  reach(dir: string): Promise<unknown>;
  now(): number;
}

/**
 * st: only "yes" lets anything be started. "ask": the person has not answered yet; "broken": it cannot be told, see why.
 * project: the folder whose answer it is, or that the question is about. For a copy it is the project the copy was made from, for a
 * submodule the project it is a part of.
 * top: the folder above whose repository git takes the settings of, '' for none. The question shows it.
 * why: "damaged": the answer of project cannot be read, a new answer mends it; "offline": the server of the folder does not
 * answer yet; "list": the projects of the earlier version could not be taken over; "path": not a full path.
 */
export type Trust = {
  st: 'yes' | 'no' | 'ask' | 'broken';
  project: string;
  top: string;
  why?: 'damaged' | 'offline' | 'list' | 'path';
};
/** What the person was shown: a Trust will do. */
export type Seen = { project: string; top: string };
type From = 'person' | 'list' | 'automation' | 'created';

const DIR = 'folder-trust';
/** The mark that the projects of the earlier version are taken over. */
const MARK = 'list-carried.json';
const ANSWER_MAX = 64 * 1024;
/** A file of git's records is small; a longer one is not read. */
const NOTE_MAX = 64 * 1024;
/** Git looks at no more of a HEAD. */
const HEAD_BYTES = 255;
/** The folders of the shared automations in the data folder, their runs and their descriptions: RUNS and commonRoot of plugins/automations/store.js. */
const SHARED = ['automation-runs', 'automations'];
/** With a longer registry all the automations are off: MAX_SIZE there. */
const AUTOMATIONS_MAX = 256 * 1024;
/** A disk that has taken longer is not asked about the other projects of the list, ms. */
const SLOW_MS = 2000;

export const nodeFiles: TrustFiles = trustFiles;
let files = nodeFiles;
/** A stand-in for some of the edge, for the tests; the answer takes it back. */
export function useFiles(part: Partial<TrustFiles>): () => void {
  files = { ...nodeFiles, ...part };
  return () => {
    files = nodeFiles;
  };
}

const names = () =>
  require('../plugins/roadmap/project-key.js') as {
    asWritten(project: string): string;
    hashOf(key: string): string;
  };
/**
 * The name of a folder by its real path: keyOf of project-key.js, but the path is resolved here every time. keyOf keeps its
 * answer for some seconds, and a link may lead elsewhere by then.
 */
const keyOf = (real: string): string => names().asWritten(real);
const fileOf = (dataDir: string, real: string) => path.join(dataDir, DIR, `${names().hashOf(keyOf(real))}.json`);
const scriptFile = (dataDir: string, id: string) => path.join(dataDir, DIR, `script-${id}.json`);

/** A server that is off holds a call for 21 seconds, and with it all the windows. */
const isNet = (p: string): boolean => process.platform === 'win32' && dirAlive.isNet(p);
const isPath = (p: unknown): p is string => typeof p === 'string' && !p.includes('\0') && path.isAbsolute(p);

/** The path the answer is kept under. A network one stays as it is written; so does one that is not there. */
function realOf(dir: string): { real: string; there: boolean } {
  const as = path.resolve(dir);
  const real = isNet(as) ? as : files.real(dir);
  return { real: real ?? as, there: real !== null };
}

// ── The repositories ──

/** A folder that git takes for a repository: .git itself, or one without a working folder. */
const isGitFolder = (d: string): boolean =>
  /^(?:ref:\s*refs\/|[0-9a-f]{40})/i.test(files.head(path.join(d, 'HEAD'), HEAD_BYTES)) &&
  (files.kind(path.join(d, 'commondir'), true) !== '' ||
    (files.kind(path.join(d, 'objects'), true) === 'dir' && files.kind(path.join(d, 'refs'), true) === 'dir'));

/** Whether the folder brings settings of git of its own, or looks like it: then the answer of the folder above is not for it. */
const hasOwnGit = (d: string): boolean => files.kind(path.join(d, '.git')) !== '' || isGitFolder(d);

/** Whether git, looking upwards for its repository, stops here. It passes by a folder .git that is no repository. */
function stopsGit(d: string): boolean {
  const at = path.join(d, '.git');
  return files.kind(at, true) === 'file' || isGitFolder(at) || isGitFolder(d);
}

/** The folder whose repository this one is in: itself or one above, '' for none. */
function repositoryOf(dir: string): string {
  for (let d = dir; ; d = path.dirname(d)) {
    if (stopsGit(d)) return d;
    if (path.dirname(d) === d) return '';
  }
}

/** The folder above whose repository this one is in, '' when it is in none or has its own. Not looked for on a server. */
function topOf(real: string): string {
  const at = isNet(real) ? '' : repositoryOf(real);
  return at === real ? '' : at;
}

// ── A submodule ──

/** The text of a small file of git, '' when it is not there, is a link or cannot be read. */
function noteOf(file: string): string {
  try {
    return files.kind(file) === 'file' ? (files.read(file, NOTE_MAX) ?? '').trim() : '';
  } catch {
    return '';
  }
}

/** The real path of git's own folder of a working folder: .git itself, or the one its file .git names in its only line; '' for none. */
function gitFolderOf(dir: string): string {
  const at = path.join(dir, '.git');
  if (files.kind(at) === 'dir') return files.real(at) ?? '';
  const m = /^gitdir:\s*(.+)$/.exec(noteOf(at));
  return (m && files.real(path.resolve(dir, m[1]!))) ?? '';
}

/**
 * The working folder that the settings of a submodule name (core.worktree), '' when they do not name one for sure: none or two, not
 * as git writes it, or a part of the settings lies in another file.
 */
function workOf(gitDir: string): string {
  if (files.kind(path.join(gitDir, 'commondir')) !== '') return '';
  const own = noteOf(path.join(gitDir, 'config'));
  // Git moves it into the second file when the working folder has settings of its own (git sparse-checkout).
  const text = own && `${own}\n${noteOf(path.join(gitDir, 'config.worktree'))}`;
  if (/^\s*\[include/im.test(text)) return '';
  const said: string[] = [];
  let core = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) core = /^\s*\[core\]\s*$/i.test(line);
    if (!/\bworktree\s*=/i.test(line)) continue;
    const m = /^\s*worktree\s*=\s*(?:"([^"\\]+)"|([^"\\#;]+?))\s*$/i.exec(line);
    said.push((core && (m?.[1] ?? m?.[2])) || '');
  }
  return said.length === 1 ? said[0]! : '';
}

/**
 * The project this folder is a submodule of, '' for none. As with a copy (worktree.ts copyAt) both sides must agree: the folder
 * names a record among the submodules of the very repository it lies in, and the record names the folder. Git is not started.
 */
function projectOfModule(dir: string): string {
  if (files.kind(path.join(dir, '.git')) !== 'file') return '';
  const project = repositoryOf(path.dirname(dir));
  const home = project && gitFolderOf(project);
  const record = home && gitFolderOf(dir);
  if (!record || !keyOf(record).startsWith(keyOf(path.join(home, 'modules')) + path.sep)) return '';
  const work = isGitFolder(record) && workOf(record);
  const back = work && files.real(path.resolve(record, work));
  return back && keyOf(back) === keyOf(files.real(dir) ?? dir) ? project : '';
}

/** What a question about this very folder has to show. */
export function lookAt(dir: string): Seen {
  const { real } = realOf(dir);
  return { project: real, top: topOf(real) };
}

// ── The answers ──

type Answer = { answer: 'yes' | 'no'; top: string };

/** The answer of this very folder, null if there is none. */
function answerOf(dataDir: string, real: string): Answer | null | 'damaged' {
  try {
    const text = files.read(fileOf(dataDir, real), ANSWER_MAX);
    if (text === null) return null;
    const a = JSON.parse(text);
    const good =
      a && a.project === keyOf(real) && (a.answer === 'yes' || a.answer === 'no') && typeof a.top === 'string';
    return good ? { answer: a.answer, top: a.top } : 'damaged';
  } catch {
    return 'damaged';
  }
}

const textOf = (seen: Seen, answer: 'yes' | 'no', from: From): string =>
  `${JSON.stringify({ project: keyOf(seen.project), answer, from, top: seen.top, at: new Date().toISOString() }, null, 1)}\n`;

/**
 * The person has answered in the window. seen is what the question showed (trustOf, lookAt): a folder or a repository above that
 * has come in its place since then is asked about again. Throws if the answer is not written.
 */
export function sayTrust(dataDir: string, seen: Seen, answer: 'yes' | 'no'): void {
  files.replace(fileOf(dataDir, seen.project), textOf(seen, answer, 'person'));
}

/**
 * The program itself has made this folder for a new project, before git is started in it: no question then. Not for a folder with a
 * .git in it, nor inside a repository that is not trusted: its settings are not of the program. The answer is what trustOf says now.
 * A copy of a project does not need it: it goes with its project.
 */
export function trustCreated(dataDir: string, dir: string): Trust {
  const seen = lookAt(dir);
  if (!hasOwnGit(seen.project) && (!seen.top || trustOf(dataDir, seen.top).st === 'yes'))
    files.replace(fileOf(dataDir, seen.project), textOf(seen, 'yes', 'created'));
  return trustOf(dataDir, dir);
}

// ── The projects of the earlier version ──

/** The data folders whose list is known to be taken over. */
const carried = new Set<string>();
/** Those where it has failed for good in this process. */
const refused = new Set<string>();

/** The folders of projects.json, of its first version too. A damaged list is none: the program begins it anew (projects.ts load). */
function listed(dataDir: string): string[] {
  const text = files.read(path.join(dataDir, 'projects.json'));
  if (text === null) return [];
  let raw: { projects?: unknown } | null = null;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const all = raw && Array.isArray(raw.projects) ? raw.projects : [];
  return all.map((p) => p?.path).filter(isPath);
}

/**
 * The automations that are on at this computer, their numbers and the folders of their projects: by the registry in the data folder (automations.json of
 * plugins/automations/store.js), not by what lies in a project. One that an agent has made or changed is off until the person has looked. A
 * shared one has no project, it works in the folder of the runs. A damaged or too long registry is none: all of them are off then.
 */
function automated(dataDir: string): { projects: string[]; ids: string[] } {
  const none = { projects: [], ids: [] };
  const text = files.read(path.join(dataDir, 'automations.json'));
  if (text === null || Buffer.byteLength(text) > AUTOMATIONS_MAX) return none;
  let all: Record<string, { project?: unknown; on?: unknown; agent?: unknown } | null> | null = null;
  try {
    all = JSON.parse(text);
  } catch {
    return none;
  }
  const on = Object.entries(all ?? {}).filter(([, r]) => r?.on === true && !r.agent);
  return { projects: on.map(([, r]) => r?.project).filter(isPath), ids: on.map(([id]) => id) };
}

/**
 * The folder of the script of an automation that is on, '' for none. Only of the very script the person has allowed: what is written in the
 * project may have been changed since. On a server that has not answered yet nothing is read, the folder is asked about later.
 */
function scriptFolder(dataDir: string, id: string): string {
  try {
    const store = require('../plugins/automations/store.js') as {
      find(dataDir: string, id: string): { on: boolean; project: string } | null;
      scriptAt(item: object): string;
      scriptRun(dataDir: string, item: object): { hash: string; approved: string } | null;
    };
    const item = store.find(dataDir, id);
    const file = item?.on ? store.scriptAt(item) : '';
    if (!item || !file || (isNet(file) && !files.alive(path.dirname(file)))) return '';
    const s = store.scriptRun(dataDir, item);
    return s?.hash && s.hash === s.approved ? path.dirname(file) : '';
  } catch {
    return '';
  }
}

/**
 * The projects that were in the list when this version first ran, and those of the automations that were on, are trusted, once. Of a script
 * of such an automation only its folder is noted, for scriptTrust: other projects may lie beside it. Whoever
 * asks first does it: after an update that may be a run from the Scheduler or the kermach command. The program does it before it reads the list, because a folder
 * from --project comes into the list with no question. false: it did not work, and until it does nothing is trusted.
 * last: this process goes on to add folders to the list, so there is no second try. What has not been taken over is asked about,
 * and if even the mark is not written, this process trusts nothing.
 */
export function carryProjects(dataDir: string, log: (m: string) => void = () => {}, last = false): boolean {
  const at = path.resolve(dataDir);
  if (carried.has(at)) return true;
  if (refused.has(at)) return false;
  const mark = path.join(at, DIR, MARK);
  try {
    if (files.read(mark) === null) {
      // First the list, then the mark once more: with no mark after it, the list is from before any folder of this version.
      const dirs = listed(at);
      const autos = automated(at);
      if (files.read(mark) === null) {
        const slow = new Set<string>();
        const take = (dir: string, why: From) => {
          const { root } = path.parse(path.resolve(dir));
          const from = files.now();
          const seen = slow.has(root) ? { project: path.resolve(dir), top: '' } : lookAt(dir);
          if (files.now() - from > SLOW_MS) slow.add(root);
          files.create(fileOf(at, seen.project), textOf(seen, 'yes', why));
        };
        for (const dir of dirs) take(dir, 'list');
        for (const dir of autos.projects) take(dir, 'automation');
        for (const id of autos.ids) {
          const dir = scriptFolder(at, id);
          const note = { folder: keyOf(realOf(dir).real), at: new Date().toISOString() };
          if (dir) files.create(scriptFile(at, id), `${JSON.stringify(note, null, 1)}\n`);
        }
        // Last: a transfer that was cut off begins again.
        files.create(mark, `${JSON.stringify({ at: new Date().toISOString(), projects: dirs.length })}\n`);
        if (dirs.length || autos.projects.length)
          log(
            `доверие папкам: приняты проекты из списка (${dirs.length}) и папки автоматизаций (${autos.projects.length})`,
          );
      }
    }
    carried.add(at);
    return true;
  } catch (e) {
    log(`доверие папкам: список проектов не перенесён: ${String(e)}`);
    if (!last) return false;
    try {
      files.create(mark, `${JSON.stringify({ at: new Date().toISOString(), failed: String(e) })}\n`);
      carried.add(at);
      return true;
    } catch {
      refused.add(at);
      return false;
    }
  }
}

// ── The question ──

/** Whether the folder answers for itself only: the root of a disk, the home folder and what the home folder lies in. */
function onlyItself(real: string): boolean {
  if (path.dirname(real) === real) return true;
  const home = files.home();
  if (!home) return false;
  const [me, of] = [keyOf(real), keyOf(realOf(home).real)];
  return of === me || of.startsWith(me + path.sep);
}

/** part: the answer is of the project that the folder is a copy or a submodule of. */
type Found = Trust & { part?: true };
/**
 * near: whether the disk may be asked. hops: the copies gone through, a link can lead a project into its own copy.
 * auto: an automation asks for itself (automationTrust).
 */
type Way = { dataDir: string; near: () => boolean; hops: Set<string>; auto: boolean };

/** The answer for a real path: its own, that of its project if it is a copy or a submodule, that of the folder it lies in. */
function find(way: Way, real: string): Found {
  const own = answerOf(way.dataDir, real);
  if (own === 'damaged') return { st: 'broken', project: real, top: '', why: 'damaged' };
  if (own?.answer === 'no') return { st: 'no', project: real, top: topOf(real) };
  if (own) {
    const top = topOf(real);
    if (!top || keyOf(top) === keyOf(own.top || real)) return { st: 'yes', project: real, top };
  }
  const offline: Found = { st: 'broken', project: real, top: '', why: 'offline' };
  const ask = (): Found => ({ st: 'ask', project: real, top: topOf(real) });

  const beside = besideOf(real);
  if (beside && !way.hops.has(keyOf(real))) {
    if (!way.near()) return offline;
    // Not the word of the folder itself: the records of git in the project have to name it too.
    if (copyAt(beside, real)) {
      const hops = new Set([...way.hops, keyOf(real)]);
      return { ...find({ ...way, hops }, realOf(beside).real), part: true };
    }
  }

  // The program has made these folders itself. The data folder by its real path, the folders in it not through a link.
  const home = realOf(way.dataDir).real;
  const shared = SHARED.map((name) => keyOf(path.join(home, name)));
  if (shared.includes(keyOf(real)) && (way.auto || !hasOwnGit(real))) return { st: 'yes', project: real, top: '' };

  const above = path.dirname(real);
  if (onlyItself(above)) return ask();
  const up = find(way, above);
  if (up.why === 'offline') return { ...offline };
  const goes = up.st === 'yes' || up.part;
  if (!way.near()) return goes ? offline : ask();
  // The path of a local folder is real already; on a server a link is seen only here.
  if (isNet(real) && files.kind(real) === 'link') return ask();
  // An automation works in its folder whatever its agent has made there, a repository too. Of all else a repository there is asked about.
  if (way.auto && up.st === 'yes' && shared.some((name) => keyOf(real).startsWith(name + path.sep))) return up;
  const project = projectOfModule(real);
  if (project && !onlyItself(project)) {
    const its = find(way, project);
    // A folder between the two that the person has refused does not let the "yes" of the project through.
    return its.st === 'yes' && !goes ? ask() : { ...its, part: true };
  }
  return goes && !hasOwnGit(real) ? up : ask();
}

/**
 * Whether anything may be started in this folder: only when st is "yes". It never waits for a server; a caller that can wait
 * takes trustSoon. A repository in the folders of the shared automations is a question as any other: what starts there for the
 * automation itself takes automationTrust.
 */
export const trustOf = (dataDir: string, dir: string): Trust => answerFor(dataDir, dir, false);

/**
 * trustOf for what a shared automation starts itself in its own folders: its script, its agent and the tab that goes on with its
 * conversation. A repository made there is no question then; a "no" of the person counts as ever. For nothing else.
 */
export const automationTrust = (dataDir: string, dir: string): Trust => answerFor(dataDir, dir, true);

function answerFor(dataDir: string, dir: string, auto: boolean): Trust {
  if (!isPath(dir)) return { st: 'broken', project: String(dir ?? ''), top: '', why: 'path' };
  const { real, there } = realOf(dir);
  if (!carryProjects(dataDir)) return { st: 'broken', project: real, top: '', why: 'list' };
  if (!there) {
    // Nothing to look at: only what was said of the path itself counts.
    const own = answerOf(dataDir, real);
    if (own === 'damaged') return { st: 'broken', project: real, top: '', why: 'damaged' };
    return { st: own ? own.answer : 'ask', project: real, top: '' };
  }
  const way: Way = { dataDir, near: () => !isNet(path.resolve(dir)) || files.alive(dir), hops: new Set(), auto };
  const { st, project, top, why } = find(way, real);
  return { st, project, top, ...(why ? { why } : {}) };
}

/** trustOf after the server of a network folder has been asked, with the limit of dir-alive.ts: for a caller that can wait. */
export async function trustSoon(dataDir: string, dir: string): Promise<Trust> {
  if (isPath(dir) && isNet(path.resolve(dir))) await files.reach(dir);
  return trustOf(dataDir, dir);
}

// ── The script of an automation ──

/** Whether the person has refused the folder, or the nearest one above it that has an answer. One that cannot be read is no "yes". */
function saidNo(dataDir: string, real: string): boolean {
  for (let d = real; ; d = path.dirname(d)) {
    const a = answerOf(dataDir, d);
    if (a) return a === 'damaged' || a.answer === 'no';
    if (onlyItself(path.dirname(d))) return false;
  }
}

/** Whether the folder is one of those the program has made for the automation of this number: of its runs or of its description. */
function isOwn(dataDir: string, id: string, dir: string): boolean {
  if (!id || !isPath(dir)) return false;
  const home = realOf(dataDir).real;
  const real = keyOf(realOf(dir).real) + path.sep;
  return SHARED.some((name) => real.startsWith(keyOf(path.join(home, name, id)) + path.sep));
}

/**
 * Whether the script of this automation may be started from the folder it lies in: automationTrust in its own folders, trustOf in
 * any other, that of another automation too. Where that is a question, the note of the update is enough. The owners' word: an
 * automation that was on goes on. It holds for this automation while it is on, for the script the person has allowed as it is now,
 * and for nothing else in the folder: git, an agent, a tab and the window ask trustOf.
 */
export function scriptTrust(dataDir: string, id: string, dir: string): Trust {
  const trust = answerFor(dataDir, dir, isOwn(dataDir, id, dir));
  if (trust.st !== 'ask') return trust;
  const { real } = realOf(dir);
  let noted: unknown = null;
  try {
    noted = JSON.parse(files.read(scriptFile(dataDir, id), ANSWER_MAX) ?? 'null')?.folder;
  } catch {}
  if (noted !== keyOf(real) || saidNo(dataDir, real)) return trust;
  const now = scriptFolder(dataDir, id);
  return now && keyOf(realOf(now).real) === noted ? { ...trust, st: 'yes' } : trust;
}

/** The same as trustSoon. */
export async function scriptTrustSoon(dataDir: string, id: string, dir: string): Promise<Trust> {
  await trustSoon(dataDir, dir);
  return scriptTrust(dataDir, id, dir);
}
