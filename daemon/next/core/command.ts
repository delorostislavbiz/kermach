// Pure core (plan 7.1): one place that reads the fields of a client command. The legacy daemon is soft here and the
// app depends on it: a number is turned into text, a text into a number, unknown fields are ignored, a missing field
// is not an error. The same rules, with the same error texts (test/golden/transcripts/crooked.json is the record).
// The checks that need the state of the daemon — hello, shutdown in progress, "no such terminal" — stay in main.ts and
// come before this.

export type Command =
  | { readonly cmd: 'list' | 'detach' | 'seen' | 'kill' | 'shutdown' }
  /** The whole message goes on: the description of a terminal keeps fields this code does not know. */
  | { readonly cmd: 'create'; readonly cwd: unknown }
  | { readonly cmd: 'write'; readonly data: string }
  | { readonly cmd: 'read'; readonly format: unknown }
  /** size — only when both are given and are not zero. */
  | { readonly cmd: 'attach'; readonly size: { readonly cols: any; readonly rows: any } | null }
  | { readonly cmd: 'resize'; readonly cols: any; readonly rows: any }
  | {
      readonly cmd: 'update';
      /** Fields that are present in the message, with the value as it came (a number stays a number, null stays null). */
      readonly fields: readonly (readonly [string, unknown])[];
      readonly meta: Record<string, unknown> | null;
      /** The key `title` is in the message: the name was given by hand. */
      readonly titleGiven: boolean;
    }
  | { readonly cmd: 'runs'; readonly runs: unknown }
  | { readonly cmd: 'sleep'; readonly min: number }
  | {
      readonly cmd: 'codexHook';
      readonly pre: readonly string[];
      /** '' — not given or not a text. */
      readonly file: string;
      readonly cwd: string;
      readonly again: boolean;
    }
  | { readonly cmd: 'unknown'; readonly name: unknown }
  | { readonly cmd: 'error'; readonly error: string };

export const UPDATE_FIELDS = ['title', 'color', 'icon', 'project'] as const;

/** Read a command. `msg` is what came on the line after JSON.parse: an object with `cmd`. */
export function readCommand(msg: Record<string, any>): Command {
  const cmd = msg.cmd;
  switch (cmd) {
    case 'list':
    case 'detach':
    case 'seen':
    case 'kill':
    case 'shutdown':
      return { cmd };
    case 'create':
      return { cmd, cwd: msg.cwd };
    case 'write':
      return { cmd, data: String(msg.data) };
    case 'read':
      return { cmd, format: msg.format };
    case 'attach':
      return { cmd, size: msg.cols && msg.rows ? { cols: msg.cols, rows: msg.rows } : null };
    case 'resize':
      return { cmd, cols: msg.cols, rows: msg.rows };
    case 'update':
      return {
        cmd,
        fields: UPDATE_FIELDS.filter((k) => k in msg).map((k) => [k, msg[k]] as const),
        meta: msg.meta && typeof msg.meta === 'object' ? msg.meta : null,
        titleGiven: 'title' in msg,
      };
    case 'runs':
      return { cmd, runs: msg.runs };
    case 'sleep': {
      const n = Number(msg.min);
      if (!Number.isFinite(n) || n < 0 || n > 1440)
        return { cmd: 'error', error: `порог сна — минуты от 0 до 1440, пришло ${msg.min}` };
      return { cmd, min: n };
    }
    case 'codexHook':
      return {
        cmd,
        pre: Array.isArray(msg.pre) ? msg.pre.map(String) : [],
        file: typeof msg.file === 'string' ? msg.file : '',
        cwd: typeof msg.cwd === 'string' ? msg.cwd : '',
        again: msg.again === true,
      };
    default:
      return { cmd: 'unknown', name: cmd };
  }
}
