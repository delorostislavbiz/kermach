// The changing state of the terminals of main (Migration 04 S8): one object shared by the parts of main/terminals/.
// Its fields were module variables of terminals.js; a part reads and sets them as state.<name>.
import type { DaemonClient } from '../daemon-wire.ts';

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
  codexCheck: null as any,
  /** A tab shows the hint "the Codex hook does not work" once per program launch. */
  codexHintShown: false,
  mcpSeq: 0,
};
