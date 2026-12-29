// Infrastructure (plan 7.2): sessions.json — the descriptions of live terminals, by which a window offers to bring the
// tabs back after a restart. Ported from daemon/daemon.js: the first write goes at once, the next ones within SAVE_MS
// become one write at the end of the window; a failed write is a log line, never a crash. The file system, the clock and
// the timer come in as `deps`, so the throttle and the failures are unit-tested with fakes
// (test/unit/infra/session-store.test.mts).
import fs from 'node:fs';
import { Context } from 'effect';
import { sessionsFile } from '../core/protocol.ts';
import type { LogFn } from './Log.ts';
import { RETRY_CODES, codeOf, renameWaiting } from './Rename.ts';

// Writing sessions.json: the first write is at once; the following ones within SAVE_MS become one write at the end of the window (as in daemon.js).
export const SAVE_MS = 1000;
/** A file that another process holds is written again after each SAVE_MS, so many times in a row; then the journal says it. */
export const HELD_TRIES = 10;

export interface SessionStoreDeps {
  readonly file: string;
  readonly log: LogFn;
  /** The descriptions of the live terminals at the moment of writing. */
  readonly list: () => readonly unknown[];
  readonly now: () => number;
  readonly exists: (file: string) => boolean;
  readonly writeFile: (file: string, text: string) => void;
  /** One try: the thread of the daemon does not wait. */
  readonly rename: (from: string, to: string) => void;
  /** Waits a little for a file that is held: at the start and at the end of the daemon, where there is no later. */
  readonly renameWaiting: (from: string, to: string) => void;
  /** Call `fire` of the store after `ms` (in the daemon — as a signal into the common inbox); returns the cancel function. */
  readonly schedule: (ms: number) => () => void;
  readonly saveMs?: number;
}

export interface SessionStoreApi {
  /** The descriptions left by the previous daemon (reboot, crash) are not overwritten: the file becomes sessions.previous.json. */
  readonly keepPrevious: () => void;
  /** Write: at once, or as one write at the end of the window. */
  readonly save: () => void;
  /** The deadline of the delayed write has come. */
  readonly fire: () => void;
  /** A delayed write is pending — write it now (the daemon is stopping). */
  readonly flush: () => void;
}

export class SessionStore extends Context.Service<SessionStore, SessionStoreApi>()('kermach/SessionStore') {}

/** What the daemon gives a store when it starts: the list to write and its own timer (a signal into the inbox). */
export interface SessionStoreWiring {
  readonly list: () => readonly unknown[];
  /** The time of the daemon: the clock of Effect (plan 03 S5). */
  readonly now: () => number;
  readonly schedule: (ms: number) => () => void;
}

/**
 * The service (plan 03 S3): a store is made when the daemon starts, not when the layer is built — it needs the list of
 * tabs and the inbox of the daemon. Making it writes nothing.
 */
export class SessionStores extends Context.Service<
  SessionStores,
  { readonly make: (w: SessionStoreWiring) => SessionStoreApi }
>()('kermach/SessionStores') {}

export function makeSessionStore(deps: SessionStoreDeps): SessionStoreApi {
  const { file, log } = deps;
  const saveMs = deps.saveMs ?? SAVE_MS;
  // No write yet: the first one goes at once, whatever the clock says (a test clock starts at 0).
  let lastSave = -Infinity;
  let cancel: (() => void) | null = null;
  // The defect of the last write that was told to the journal: a tab that makes one stays for many writes.
  let told = '';
  // How many times in a row the file was held.
  let held = 0;

  const write = (last = false): void => {
    lastSave = deps.now();
    const tmp = file + '.tmp';
    try {
      // The edge of the written document (plan 03 S8): built through its Schema. Not by the Schema — a bug of the
      // daemon: a defect line, and the file is written all the same, in the form of legacy.
      const built = sessionsFile(new Date(deps.now()).toISOString(), deps.list());
      if (built.defect && built.defect !== told)
        log(`ДЕФЕКТ — sessions.json не по схеме, записан как есть: ${built.defect}`);
      told = built.defect;
      deps.writeFile(tmp, JSON.stringify(built.doc, null, 2));
    } catch (e) {
      log(`не записал ${file}: ${e}`);
      return;
    }
    try {
      (last ? deps.renameWaiting : deps.rename)(tmp, file);
      held = 0;
    } catch (e) {
      // Another process holds the file. If no other change of a tab comes, the last one would stay off the disk (#354).
      if (!last && RETRY_CODES.has(codeOf(e)) && ++held <= HELD_TRIES) {
        cancel = deps.schedule(saveMs);
        return;
      }
      held = 0;
      log(`не записал ${file}: ${e}`);
    }
  };

  return {
    keepPrevious: () => {
      try {
        if (deps.exists(file)) deps.renameWaiting(file, file.replace(/\.json$/, '.previous.json'));
      } catch (e) {
        log(`не переименовал ${file}: ${e}`);
      }
    },
    save: () => {
      if (cancel) return;
      const wait = lastSave + saveMs - deps.now();
      if (wait <= 0) return write();
      cancel = deps.schedule(wait);
    },
    fire: () => {
      cancel = null;
      write();
    },
    flush: () => {
      if (!cancel) return;
      cancel();
      cancel = null;
      write(true);
    },
  };
}

/** The real store: a file on disk, the system clock. */
export function liveSessionStore(o: {
  readonly file: string;
  readonly log: LogFn;
  readonly list: () => readonly unknown[];
  readonly now: () => number;
  readonly schedule: (ms: number) => () => void;
}): SessionStoreApi {
  return makeSessionStore({
    ...o,
    exists: (f) => fs.existsSync(f),
    writeFile: (f, text) => fs.writeFileSync(f, text),
    rename: (a, b) => fs.renameSync(a, b),
    renameWaiting: (a, b) => renameWaiting(a, b),
  });
}
