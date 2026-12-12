// @ts-check
// A wrapper for the Claude status line. The daemon puts it into hooks-settings.json as statusLine.command (claude --settings),
// and a statusLine from --settings overrides the user's own line (probe t41). So the wrapper does three things:
// 1) writes the limits (rate_limits from the JSON on stdin) into the file from argv[2] - the main process reads it (t42);
// 2) passes the same stdin to the statusLine command from ~/.claude/settings.json and prints its output unchanged;
// 3) reports session_id to the daemon's receiver (t82): after /clear the new id arrives here before any hook.
// A status line from the project's .claude/settings.json is not supported - only the user's one is read.
// Whatever happens to the user's script, the wrapper exits fast: Claude waits for the status line.
// Run: node claude-statusline.js <limits file>

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

// How long to wait for the user's script, ms. Longer - its output is cut to what has arrived.
const USER_MS = 3000;
// How long to wait for the daemon's receiver, ms. If the daemon did not answer, the id comes with the next status line update or with a hook.
const POST_MS = 1000;
// A mark in the environment of the user's script: if it turns out to be this wrapper itself, the wrapper runs nothing the second time.
const GUARD = 'KERMACH_STATUSLINE';
// The start time: the daemon drops a line that started before the last id change (a late line of the previous conversation).
const STARTED = Date.now();

const limitsFile = process.argv[2] || '';
const nested = !!process.env[GUARD];
const chunks = /** @type {Buffer[]} */ ([]);
/** @type {Promise<void>} */
let posted = Promise.resolve();

// A safety net for everything: if stdin did not close or something hung, exit.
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
 * rate_limits arrives only after the model's first answer (t41); without it the file is not touched.
 * The write goes through a temp file and a rename: there are several tabs, and a reader never sees half a file.
 * @param {Buffer} input
 */
function saveLimits(input) {
  if (!limitsFile) return;
  try {
    const data = JSON.parse(input.toString('utf8'));
    if (!data || !data.rate_limits) return;
    const tmp = `${limitsFile}.${process.pid}.tmp`;
    const now = Date.now();
    // The top fields are like the Codex file (codex-limits.js), so the limits line reads both with one piece of code. savedAt and sessionId are as before.
    fs.writeFileSync(tmp, JSON.stringify({ source: 'claude', status: 'ok', reason: null, message: null, checked_ts: now, ts: now,
      savedAt: new Date(now).toISOString(), sessionId: data.session_id || '', rate_limits: data.rate_limits }, null, 2));
    try { fs.renameSync(tmp, limitsFile); } catch { fs.rmSync(tmp, { force: true }); }
  } catch {}
}

/**
 * session_id goes to the daemon's receiver, with the token and the tab key from the terminal's environment (as for hooks). Outside a TERMINALUS tab
 * there are no such variables and nothing is sent. Errors and the daemon's silence are swallowed: the status line matters more.
 * @param {Buffer} input @returns {Promise<void>}
 */
function report(input) {
  const { KERMACH_HOOK_TOKEN: token, KERMACH_TAB_KEY: tab, KERMACH_HOOK_PORT: port } = process.env;
  if (!token || !tab || !/^\d+$/.test(port || '')) return Promise.resolve();
  let sessionId = '';
  try { sessionId = String(JSON.parse(input.toString('utf8')).session_id || ''); } catch {}
  if (!sessionId) return Promise.resolve();
  const body = JSON.stringify({ hook_event_name: 'StatusLine', session_id: sessionId, startedAt: STARTED });
  return new Promise((resolve) => {
    try {
      const req = http.request({ host: '127.0.0.1', port: Number(port), path: '/hook/claude', method: 'POST', timeout: POST_MS,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Kermach-Token': token, 'X-Kermach-Tab': tab } },
      (res) => { res.resume(); res.on('end', () => resolve()); res.on('error', () => resolve()); });
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve());
      req.on('close', () => resolve());
      req.end(body);
    } catch { resolve(); }
  });
}

/** The user's status line command; empty if there is none or it is the wrapper itself. */
function userCommand() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude', 'settings.json'), 'utf8'));
    const cmd = s && s.statusLine && s.statusLine.type !== 'static' && typeof s.statusLine.command === 'string' ? s.statusLine.command : '';
    return /claude-statusline\.js/i.test(cmd) ? '' : cmd;
  } catch {
    return '';
  }
}

/** @param {string} command @param {Buffer} input */
function runUser(command, input) {
  /** @type {Buffer[]} */
  const out = [];
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    // The line first, then the exit - but not before the id has gone to the daemon (the user's script can be faster than the request). No longer than 300 ms.
    process.stdout.write(Buffer.concat(out), () => Promise.race([posted, new Promise((r) => setTimeout(r, 300))]).then(() => process.exit(0)));
  };
  let child;
  try {
    child = spawn(command, { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, [GUARD]: '1' } });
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
    // The script hung. cmd.exe and its node are a tree: without /T a grandchild would keep the output open.
    // It does not touch foreign processes with /T (t98): it is called only while cmd.exe is alive - Node holds its handle, the pid is not reused;
    // taskkill /T does not touch orphans older than their parent (spikes\t71-find\taskkill-probe.txt). If cmd.exe has already exited and a grandchild
    // holds the output, done is still false but the pid is free (exit-vs-close.txt in the same place): then we do not kill, we just exit.
    if (process.platform !== 'win32') child.kill();
    else if (child.pid && child.exitCode === null && child.signalCode === null) spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true, stdio: 'ignore' });
    finish();
  }, USER_MS).unref();
}
