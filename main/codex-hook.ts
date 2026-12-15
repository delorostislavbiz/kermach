// The daemon's answer to `codexHook` for a new Codex tab (t797), with a time limit (D-020, docs/main-design.md §6.8).
// The daemon asks Codex at most twice, 5 s each (daemon/next/infra/HookFiles.ts CODEX_ASK_MS), and asks with the
// same key share one check, so a live daemon answers well within 15 s. A hung daemon used to keep the Codex tab from
// opening forever: the request had no limit. Now the limit is ANSWER_MS of daemon/client.js (15 s), and a timeout
// is a failure like any other: no hook flags, the tab opens.

/** The limit of the `codexHook` request, ms: ANSWER_MS of daemon/client.js (test/unit/codex-hook.test.mts checks it). */
export const CODEX_HOOK_MS = 15000;

/** What of the daemon client this needs. */
export interface CodexHookClient {
  readonly codexHookArgs: readonly string[];
  request(cmd: string, fields?: Record<string, unknown>, sync?: undefined, ms?: number): Promise<any>;
}

/**
 * The daemon's check of the Codex hook (CodexHookCheck of daemon/next/infra/HookFiles.ts), as codexHook:status and
 * codexHook:recheck answer it (contract/ipc/terminals.ts).
 */
export type CodexCheck = {
  args: string[];
  state: 'ok' | 'fixed' | 'off';
  version: string;
  why: string;
  at: number;
};

/** The fields of the request: the Codex to ask, the tab folder, "Check again". */
export interface CodexHookAsk {
  readonly file: string;
  readonly pre: readonly string[];
  readonly cwd: string;
  readonly again: boolean;
}

/**
 * The hook flags for the tab. `check` is the daemon's check result when it answered (null when it sent none), and is
 * absent when it did not: then the last known check stays.
 */
export async function askCodexHook(
  d: CodexHookClient,
  ask: CodexHookAsk,
  ms: number = CODEX_HOOK_MS,
): Promise<{ args: string[]; check: CodexCheck | null } | { args: string[] }> {
  try {
    // The frame's fields in the order of 1.1.1 (the transcripts compare frames).
    const fields = { file: ask.file, pre: ask.pre, cwd: ask.cwd, again: ask.again };
    const r = await d.request('codexHook', fields, undefined, ms);
    return { args: Array.isArray(r.args) ? r.args.map(String) : [], check: r.check || null };
  } catch (err) {
    // An old daemon: the flags from hello, as before t797; any other failure (a timeout too) means no hook, since an
    // unchecked hook would show the "Hooks need review" menu in Codex.
    const text = String((err as { message?: unknown } | null)?.message || err);
    return { args: /неизвестная команда/.test(text) ? [...d.codexHookArgs] : [] };
  }
}
