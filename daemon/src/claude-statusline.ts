// A wrapper for the Claude status line. The daemon puts it in hooks-settings.json as statusLine.command (claude --settings),
// and a statusLine from --settings overrides the user's own (probe t41). So the wrapper does three things:
// 1) writes the limits (rate_limits from the JSON on stdin) to the file named in argv[2] — the main process reads it (t42);
// 2) hands the same stdin to the statusLine command from ~/.claude/settings.json and prints its output unchanged;
// 3) reports session_id to the daemon's receiver (t82): after /clear the new id arrives here before any hook.
// A statusLine from the project's .claude/settings.json is not supported — only the user's one is read.
// Whatever happens to the user's script, the wrapper exits quickly: Claude waits for the status line.
// Run: node claude-statusline.js <limits file>
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import * as platform from './platform.ts';

import { spawn, spawnSync } from 'node:child_process';
const envOf = (n: string) => platform.envOf(process.env, n);

// How long to wait for the user's script, ms. Longer, and its output is cut to what has arrived.
const USER_MS = 3000;
// How long to wait for the daemon's receiver, ms. If it does not answer, the id comes with the next status-line update or with a hook.
const POST_MS = 1000;
// A mark in the environment of the user's script: if that script turns out to be this wrapper, the second one starts nothing.
const GUARD = 'KERMACH_STATUSLINE';
// Start time: the daemon drops a line started before the last id change (a late line of the previous conversation).
const STARTED = Date.now();

const limitsFile = process.argv[2] || '';
// TERMINALUS_STATUSLINE is the same mark before t1307: the user's script may have started an old wrapper.
const nested = !!process.env[GUARD] || !!process.env.TERMINALUS_STATUSLINE;
const chunks = [] as Buffer[];
let posted: Promise<void> = Promise.resolve();

// A catch-all safety: if stdin never closed or something hung, exit.
setTimeout(() => process.exit(0), USER_MS + 2000).unref();

process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', () => {
  const input = Buffer.concat(chunks);
  if (!nested) saveLimits(input);
  if (!nested) posted = report(input);
  const command = nested ? '' : userCommand();
  if (!command) return;
  runUser(command, input);
});
process.stdin.on('error', () => process.exit(0));

/**
 * rate_limits arrives only after the model's first reply (t41) — without it the file is not touched.
 * The write goes through a temporary file and a rename: there are several tabs, and a reader must never see half a file.
 */
function saveLimits(input: Buffer) {
  if (!limitsFile) return;
  try {
    const data = JSON.parse(input.toString('utf8'));
    if (!data || !data.rate_limits) return;
    const tmp = `${limitsFile}.${process.pid}.tmp`;
    const now = Date.now();
    // The top-level fields match the Codex file (codex-limits.js), so the "Limits" line reads both with one code path. savedAt and sessionId are the older fields.
    fs.writeFileSync(
      tmp,
      JSON.stringify(
        {
          source: 'claude',
          status: 'ok',
          reason: null,
          message: null,
          checked_ts: now,
          ts: now,
          savedAt: new Date(now).toISOString(),
          sessionId: data.session_id || '',
          rate_limits: data.rate_limits,
        },
        null,
        2,
      ),
    );
    try {
      fs.renameSync(tmp, limitsFile);
    } catch {
      fs.rmSync(tmp, { force: true });
    }
  } catch {}
}

/**
 * Sends session_id to the daemon's receiver, with the token and the tab key from the terminal environment (as hooks do). Outside a Kermach tab
 * there are no such variables and nothing is sent. Errors and the daemon's silence are swallowed: the status line matters more.
 */
function report(input: Buffer): Promise<void> {
  // KERMACH_*, else TERMINALUS_* (t1307): a tab of the old daemon; both header names are sent, the old daemon reads only X-Terminalus-*.
  const token = envOf('HOOK_TOKEN'),
    tab = envOf('TAB_KEY'),
    port = envOf('HOOK_PORT');
  if (!token || !tab || !/^\d+$/.test(port || '')) return Promise.resolve();
  let sessionId = '';
  try {
    sessionId = String(JSON.parse(input.toString('utf8')).session_id || '');
  } catch {}
  if (!sessionId) return Promise.resolve();
  const body = JSON.stringify({ hook_event_name: 'StatusLine', session_id: sessionId, startedAt: STARTED });
  return new Promise((resolve) => {
    try {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: Number(port),
          path: '/hook/claude',
          method: 'POST',
          timeout: POST_MS,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            'X-Kermach-Token': token,
            'X-Kermach-Tab': tab,
            'X-Terminalus-Token': token,
            'X-Terminalus-Tab': tab,
          },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve());
          res.on('error', () => resolve());
        },
      );
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve());
      req.on('close', () => resolve());
      req.end(body);
    } catch {
      resolve();
    }
  });
}

/** The user's status-line command (settings.json in CLAUDE_CONFIG_DIR, else in ~/.claude, t1193); empty — there is none, or it is this wrapper itself. */
function userCommand() {
  try {
    const home = process.env.CLAUDE_CONFIG_DIR
      ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
      : path.join(os.homedir(), '.claude');
    const s = JSON.parse(fs.readFileSync(path.join(home, 'settings.json'), 'utf8'));
    const cmd =
      s && s.statusLine && s.statusLine.type !== 'static' && typeof s.statusLine.command === 'string'
        ? s.statusLine.command
        : '';
    return /claude-statusline\.js/i.test(cmd) ? '' : cmd;
  } catch {
    return '';
  }
}

function runUser(command: string, input: Buffer) {
  const out: Buffer[] = [];
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    // The line first, then exit — but not before the id has gone to the daemon (the user's script can be faster than the request). At most 300 ms.
    process.stdout.write(Buffer.concat(out), () =>
      Promise.race([posted, new Promise((r) => setTimeout(r, 300))]).then(() => process.exit(0)),
    );
  };
  let child;
  try {
    // The user's command must not inherit the Node mode of our wrapper (t239: on Mac the wrapper is started by the program binary with ELECTRON_RUN_AS_NODE=1).
    const env = { ...process.env, [GUARD]: '1' } as NodeJS.ProcessEnv;
    delete env.ELECTRON_RUN_AS_NODE;
    child = spawn(command, { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env });
  } catch {
    return;
  }
  child.stdout.on('data', (c) => out.push(c));
  child.on('error', finish);
  child.on('close', finish);
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  setTimeout(() => {
    if (done) return;
    // The script hung. cmd.exe and its node form a tree: without /T a grandchild would hold the output open.
    // It does not hit strangers with /T (t98): it is called only while cmd.exe is alive — Node holds its handle, so the pid is not reused;
    // taskkill /T does not touch orphans older than their parent (spikes\t71-find\taskkill-probe.txt). If cmd.exe has already exited and a grandchild holds
    // the output, done is still false but the pid is free (exit-vs-close.txt there): then nothing is killed, it just exits.
    // taskkill is called by its full path (t802): the PATH of a status-line script can be trimmed.
    if (process.platform !== 'win32') child.kill();
    else if (child.pid && child.exitCode === null && child.signalCode === null)
      spawnSync(
        path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/T', '/F', '/PID', String(child.pid)],
        { windowsHide: true, stdio: 'ignore' },
      );
    finish();
  }, USER_MS).unref();
}
