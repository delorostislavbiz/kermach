// The Codex hook (t777): SessionStart, UserPromptSubmit, PermissionRequest, Stop. Codex has no http hooks, only a command, so this is a wrapper: the JSON from stdin goes to the daemon's receiver
// (/hook/codex) with the key and the tab number from the terminal environment, as for Claude. The hook and the trust in it are set by -c flags (makeCodexHookArgs in daemon/next/infra/HookFiles.ts),
// ~/.codex is not changed. Only the Kermach hint goes to stdout (t1277, KERMACH_AGENT_HINT): Codex hands the SessionStart output to the model as context.
// Codex waits for the hook until its timeout — the wrapper exits by itself after POST_MS + 1 s, whatever happens.
// Run: node codex-hook.js (stdin is the Codex event)
import fs from 'node:fs';
import http from 'node:http';
import * as platform from './platform.ts';

const envOf = (n: string) => platform.envOf(process.env, n);

// How long to wait for the daemon's receiver, ms. If it does not answer, the fallback search of the rollout log finds the number after the first reply (daemon/next/core/codex-rollout.ts).
const POST_MS = 2000;

setTimeout(() => process.exit(0), POST_MS + 1000).unref();

const chunks = [] as Buffer[];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', () => {
  const body = Buffer.concat(chunks);
  // The hint goes only on SessionStart: for Stop and other events Codex reads stdout as JSON, and text there makes it report "Hook failed" (t1299).
  let event = '';
  try {
    event = String(JSON.parse(body.toString('utf8')).hook_event_name || '');
  } catch {
    /* not JSON — no hint */
  }
  // Synchronous: exiting by process.exit does not wait for an asynchronous write to the pipe.
  const hint = envOf('AGENT_HINT');
  if (hint && event === 'SessionStart')
    try {
      fs.writeSync(1, `${hint}\n`);
    } catch {
      /* Codex closed the pipe — no hint */
    }
  // KERMACH_*, else TERMINALUS_* (t1307): a tab of the old daemon; both header names are sent, the old daemon reads only X-Terminalus-*.
  const token = envOf('HOOK_TOKEN'),
    tab = envOf('TAB_KEY'),
    port = envOf('HOOK_PORT');
  if (!token || !tab || !/^\d+$/.test(port || '')) return;
  if (body.length > 1024 * 1024) return;
  try {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: Number(port),
        path: '/hook/codex',
        method: 'POST',
        timeout: POST_MS,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': body.length,
          'X-Kermach-Token': token,
          'X-Kermach-Tab': tab,
          'X-Terminalus-Token': token,
          'X-Terminalus-Tab': tab,
        },
      },
      (res) => {
        res.resume();
        res.on('end', () => process.exit(0));
      },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => process.exit(0));
    req.end(body);
  } catch {
    process.exit(0);
  }
});
