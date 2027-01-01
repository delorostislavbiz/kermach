// The changing state of the terminals of main (Migration 04 S8): one object shared by the parts of main/terminals/.
// Its fields were module variables of terminals.js; a part reads and sets them as state.<name>.
import type { DaemonClient } from '../daemon-wire.ts';
import type { CodexCheck } from '../codex-hook.ts';

/**
 * dataDir is the data folder (tabs\ is there); t0 is the program start time, for the journal lines "from launch N ms".
 * link is the daemon link from main\daemon-link.js: a new client after a break, and raising the daemon at a window's request. If absent, only daemon, without reconnection.

 */
export type Ctx = {
  dataDir: string;
  log: (m: string) => void;
  daemon: Promise<DaemonClient>;
  t0?: number;
  link?: { onClient: (fn: (d: DaemonClient) => void) => void; ensure: () => Promise<DaemonClient> };
};

export const state = {
  ctx: null as Ctx | null,
  client: null as DaemonClient | null,
  /** The result of the last Codex hook check by Codex itself (t797, codexHookCheck in daemon/next/infra/HookFiles.ts, started from daemon/next/Daemon.ts); null means not checked yet. */
  codexCheck: null as CodexCheck | null,
  /** A tab shows the hint "the Codex hook does not work" once per program launch. */
  codexHintShown: false,
  mcpSeq: 0,
};
/** A program variable: KERMACH_<name>, or if absent TERMINALUS_<name> from before t1307 (platform.envOf). */
export const ENV = (n: string) => require('../../daemon/platform').envOf(process.env, n);
/** The window's webContents number to (sid to disconnect). */
export const subs: Map<number, Map<string, () => void>> = new Map();
/**
 * Input typed while a window connects to a terminal (t446): "webContents number + sid" to { q: the keystrokes and pastes in order, n: how many attach calls wait for an answer }.
 * The window draws the tab before the daemon answers attach (t192), and without a queue term:write threw these keystrokes away. As in Orca (pty:write waits for claim):
 * if it connected, the queue goes to the terminal in order; if not, it is thrown away and does not reach another terminal.
 * A paste (term:paste) is { text, mode, done }: done(true|false) answers the window. len is the characters in q, over means the EARLY_MAX limit was already written to main.log,
 * busy means the queue is being sent (a paste waits for the agent check), and size is the last window size during the connection.
 * to is the daemon link of the last successful attach: the queue is written into it.
 */
export const early: Map<
  string,
  {
    q: any[];
    n: number;
    len: number;
    over: boolean;
    busy: boolean;
    size: { cols: number; rows: number } | null;
    to: any;
  }
> = new Map();
/**
 * Why a tab from the file was not started again: sid to the text for the window. Only in memory: the next window opening makes a new attempt.
 * The entry is removed together with the tab (term:close) or at a restart (revive), like exits (t117).
 */
export const notices: Map<string, string> = new Map();
/**
 * The tabs where the previous Claude conversation was not found and a new one was started (t165): the new terminal's sid to a line for the tab.
 * The window receives the line before the screen snapshot on every connection: the daemon does not have it, otherwise it would vanish when the window is opened again.
 * Only in memory; it is removed with the tab (term:close) or at a new restart (revive).
 */
export const fresh: Map<string, string> = new Map();
/** A restart by project: while it runs, the tab list waits for it, otherwise a new terminal would be appended to the file second. */
export const reviving: Map<string, Promise<void>> = new Map();
/** Who waits for the next list a window of the project gets (service.ts startTrusted): the project id to what to call. */
export const listWaits: Map<string, Set<() => void>> = new Map();
/** The project's tabs that revive has not yet restarted (t192): the project id to the old sids. The window sees them as "connecting". */
export const reviveLeft: Map<string, Set<string>> = new Map();
/**
 * The conversation numbers that are being started now (t787): the number to { title, project, sid } of the tab that starts it. The revive calls of two projects
 * run in parallel, and between the daemon's list (runningConversation) and create a second window passed the same check, giving two processes on one journal
 * (probe spikes	781-race, 8 of 10). The main process is one for all windows: the number is recorded synchronously, before the first await, and removed after create.
 */
export const launching: Map<string, { title: string; project: string; sid: string }> = new Map();
/**
 * The windows where revive has already begun (t582): the first term:list with open. Before it, the window's tabs without a live terminal will still be restarted,
 * and a plugin sees them as waiting and not as closed. It is the window's webContents number and not the project: if the project window is opened again, it gets a new number and revive runs again.
 */
export const reviveBegun: Set<number> = new Set();
/** The windows whose first-list deadline countdown is running. */
export const firstListTimers: Set<number> = new Set();
/** Terminals started for a tab that was closed earlier (t192): they are killed and do not get into the tabs file. */
export const abandoned = new Set();
/**
 * Exited with an error: sid to 'error' from the daemon's exit event. Only in memory: a tab from the file with no entry gets 'exited',
 * so 'exited' is not stored. The entry is removed with the tab: when it is closed (term:close) or restarted (revive),
 * otherwise the Map would grow with every exited terminal until the program restarts (t89).
 */
export const exits: Map<string, string> = new Map();
/**
 * The MCP server files of live terminals (t1342): sid to file. Definitions may hold keys, so the file is deleted when the
 * last terminal using it has exited (an identical list in one project is one file). revive writes the file again from the settings.
 */
export const mcpFiles: Map<string, string> = new Map();
/** Typing into a tab goes in a queue (t1760): two tasks at once into one tab would mix the characters. sid to the end of the last typing. */
export const typingIn: Map<string, Promise<any>> = new Map();
/** The tab selection queue for a project + agent pair (t1760, openAgentTask). */
export const choosing: Map<string, Promise<any>> = new Map();
/** The subscriptions to a state change (t276, ctx.onState): the project number and the handler. */
export const stateSubs: Set<{ projectId: string; cb: (m: any) => void }> = new Set();
/**
 * What the parts of main/terminals/ use of a window's webContents: an Electron WebContents fits it, and the parts do not
 * import Electron (plan-migration-04 §3.4).
 */
export type Wc = {
  readonly id: number;
  isDestroyed(): boolean;
  /** The address of its page: attachTo asks whether it is a new one (Migration 05, D-047). Throws when destroyed. */
  getURL(): string;
  once(event: 'destroyed', listener: () => void): unknown;
  send(channel: string, ...args: unknown[]): void;
};
