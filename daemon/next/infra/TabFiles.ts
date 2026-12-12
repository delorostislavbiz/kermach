// Infrastructure (plan 03 S7.8): the files a tab reads and writes. PORTED from daemon/daemon.js through the shell of
// the tab (Russian comments and ticket numbers kept): the version of Claude from the tail of the transcript (t2046),
// the first lines of the Codex rollout journals (t777, t1057), the screen of a tab written into its log file (t1059).
// The only place where a tab touches the file system; what the files mean is decided by the rules (core/*).
// A domain test gives a fake instead and never looks into the home folder of the user.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Context } from 'effect';
import type { RolloutMeta } from '../core/codex-rollout.ts';
import { orElse } from './safe.ts';

export interface TabFilesApi {
  /** The version of Claude from the conversation log: the last version field in the tail of the file; '' — not found. */
  readonly transcriptVersion: (file: string) => string;
  /**
   * The tail of a Claude Code conversation log as text (the last 64 KB); '' — there is no file, it is busy, or it is not a .jsonl.
   * The first line of the tail is usually cut. What to look for in it is decided by the rule (core/hook-talk.ts).
   */
  readonly transcriptTail: (file: unknown) => string;
  /**
   * The first lines (session_meta) of the Codex conversation logs of today and yesterday that changed not earlier than `from` (t777, t1057).
   * Files are only read: which of them fits a tab is decided by the rule.
   */
  readonly rollouts: (from: number) => RolloutMeta[];
  /** The log of a tab (t1059): the rows of the screen as plain text into a file; the folder is created. If it fails — an exception. */
  readonly writeScreen: (file: string, lines: readonly string[]) => void;
}

export class TabFiles extends Context.Service<TabFiles, TabFilesApi>()('kermach/TabFiles') {}

// The version of Claude and the last reply come from the tail of the conversation log: this many bytes are read from the end (t2046).
const TRANSCRIPT_TAIL = 64 * 1024;

/** The tail of a conversation log as text; '' — there is no file, it is busy, or it is not a .jsonl. */
function tail(file: unknown): string {
  if (typeof file !== 'string' || !file.endsWith('.jsonl')) return '';
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, TRANSCRIPT_TAIL);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, size - n);
    return buf.toString('utf8');
  } catch {
    // There is no log, or it is busy.
    return '';
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // already closed
      }
    }
  }
}

/**
 * The real files. `env` and `home` are read at every call, as before: the folder of the Codex journals is
 * `CODEX_HOME` or `~/.codex`. The days are the days of the system clock — they are compared with the dates of files.
 */
export function liveTabFiles(
  o: { readonly env?: () => NodeJS.ProcessEnv; readonly home?: () => string; readonly now?: () => number } = {},
): TabFilesApi {
  const env = o.env ?? (() => process.env);
  const home = o.home ?? (() => os.homedir());
  const now = o.now ?? (() => Date.now());
  return {
    transcriptTail: tail,
    transcriptVersion: (file) => {
      const all = [...tail(file).matchAll(/"version"\s*:\s*"(\d+\.\d+\.\d+[^"]*)"/g)];
      return all.length ? (all[all.length - 1]![1] ?? '') : '';
    },
    rollouts: (from) => {
      const root = path.join(env().CODEX_HOME || path.join(home(), '.codex'), 'sessions');
      const found: RolloutMeta[] = [];
      for (const back of [0, 1]) {
        const d = new Date(now() - back * 86400000);
        const day = path.join(
          root,
          String(d.getFullYear()),
          String(d.getMonth() + 1).padStart(2, '0'),
          String(d.getDate()).padStart(2, '0'),
        );
        let names: string[] = [];
        try {
          names = fs.readdirSync(day).filter((f) => /^rollout-.*\.jsonl$/.test(f));
        } catch {
          continue;
        }
        for (const f of names) {
          const file = path.join(day, f);
          // the log cannot be read, or its first line is not JSON — it is not ours
          const p = orElse<RolloutMeta | null>(() => {
            if (fs.statSync(file).mtimeMs < from) return null;
            // The first line is session_meta, about 20 KB (the instructions of the model); only the start of the file is read.
            const fd = fs.openSync(file, 'r');
            const b = Buffer.alloc(256 * 1024);
            const n = fs.readSync(fd, b, 0, b.length, 0);
            fs.closeSync(fd);
            const m = JSON.parse(b.subarray(0, n).toString('utf8').split('\n')[0] ?? '');
            return (m && m.type === 'session_meta' && m.payload) || null;
          }, null);
          if (p) found.push(p);
        }
      }
      return found;
    },
    writeScreen: (file, lines) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, lines.join('\n') + '\n');
    },
  };
}
