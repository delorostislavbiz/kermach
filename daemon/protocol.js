// @ts-check
// The contract between the terminal daemon and its clients (windows, plugins).
// A frame is one line of JSON and a newline.
// A client request: { id, cmd, ...fields }. A daemon answer: { id, ok: true, ...fields } or { id, ok: false, error }.
// A daemon event (no id): { ev, ...fields }.
// The first request a client sends must be hello with the contract version; with another version the daemon refuses and closes the channel.
// Added fields of version 1 (old clients do not read them): the hello answer has hooksSettings (the path for claude --settings),
// codexHookArgs (the -c flags of the Codex SessionStart hook, t777; the daemon changes meta.codexSessionId itself and sends { ev: 'updated' });
// a terminal has hook { event, at, sessionId, source } — the last hook event; and the event { ev: 'hook', sid, hook }.
// meta.claudeSessionId of a Claude tab is also changed by the daemon itself: when Claude sends a new session_id after /clear, { ev: 'updated' } arrives.
// Every terminal has KERMACH_TAB_KEY = its sid in its environment: the hook sends it in the header X-Kermach-Tab (before t1307 — TERMINALUS_TAB_KEY and X-Terminalus-Tab, the daemon accepts both).
// Agent state (t13): a terminal has state — a code from STATES, or '' (no state: a plain terminal, or an agent before its first question),
// stateAt — when the agent last reported a state; the event { ev: 'state', sid, state, by, at }, by — how it was learned (hook, title, osc9, input, screen — the Codex turn line, t609;
// kind — the tab kind was changed by the update command, state '' — no state, t628).
// From hook and osc9 the event always goes out, except for working (t129: the sound is not lost if input or the title set the same state earlier); from title and input — on a change.
// The exit event carries state: 'exited' or 'error' (the agent exited with a non-zero code). updated is not sent because of a state.
// The conversation of a tab (t1469): a terminal has prompt { text, at } — the last command to the agent (UserPromptSubmit), reply { text, at } — the start of the answer (Stop:
// last_assistant_message; for Claude without it, the tail of transcript_path up to 64 KB); null — none yet. text is one line up to 300 characters, secrets hidden.
// A new value arrives in the prompt or reply field of an { ev: 'hook' } event. Only in the daemon's memory: it is not written to sessions.json and is null after a restart.
// How long a tab has been in its state is counted from stateAt.
// "Not looked at" (t1470): a terminal has unseen — the agent finished (state done) and the project window has not opened the tab on screen since.
// It is set on the move to done, and cleared by the command { cmd: 'seen', sid } (the window opened the tab) and by a new turn (working). The unseen field is also in the state event;
// the clearing by command is broadcast as the event { ev: 'seen', sid }. Only in the daemon's memory: a window restart does not reset it, a daemon restart makes it false.

/** The agent state codes. The Russian words are STATE_WORDS in main\terminals.js. */
const STATES = /** @type {const} */ (['working', 'waiting', 'done', 'error', 'exited']);

const os = require('os');
const fs = require('fs');
const path = require('path');
const platform = require('./platform');

const PROTOCOL_VERSION = 1;

// KERMACH_PIPE and KERMACH_DATA are only for checks: a separate daemon that does not touch the working one (before t1307 — TERMINALUS_*, still read as a fallback).
// The paths by system are in platform.js (t222-B): on macOS the pipe is a socket file in the data folder.
// The folder is Kermach; a portable data folder next to the exe; the old TERMINALUS is moved to Kermach (t1304, which cancels d300 and the t501 agreement about the folder).
const USER = os.userInfo().username;
const ENV_DATA = platform.envOf(process.env, 'DATA');
const ENV_PIPE = platform.envOf(process.env, 'PIPE');
// Build channel (plan 5.3): '' — stable, 'next' — experimental build with its own data dir and pipe.
const CHANNEL = platform.channelOf(process.env);
// [kermach-next] D-012: a working tree that nobody told its channel does not become the stable app by itself.
try {
  platform.assertChannelNamed(process.env, CHANNEL);
} catch (e) {
  // The legacy daemon and the `kermach` command are entries of this tree that handle no error of their own here:
  // they leave with the one line and code 1 instead of a stack. The window (it shows the error) and a process that
  // only loads this file (a test) get the error itself. The built CLI at dist/bin/ is such an entry too (decision 19).
  const main = require.main && require.main.filename;
  const entry = !!main && process.type !== 'browser'
    && /^(daemon|bin|plugins|dist[\\/]bin)[\\/]/.test(path.relative(path.dirname(__dirname), main));
  if (!entry) throw e;
  process.stderr.write(`${/** @type {any} */ (e).message}\n`);
  process.exit(1);
}
const picked = ENV_DATA ? null
  : platform.pickDataDir({ platform: process.platform, env: process.env, home: os.homedir(), execPath: process.execPath, exists: (f) => fs.existsSync(f), channel: CHANNEL });
/** What came of moving the old folder — a line for main.log (main.js writes it); '' — there was no move. */
let MOVE_NOTE = '';

/**
 * Whether a live daemon or a live program holds the old folder (t1304). Windows — their pipes in the list of \\.\pipe\ (the list, not
 * a connection: a connection would take the daemon's pipe); macOS — the socket files in the folder itself.
 * @param {string} dir
 */
function oldDirHeld(dir) {
  if (process.platform === 'win32') {
    // Both an old and a new version of the program may hold it (t1307): both prefixes.
    const id = require('crypto').createHash('sha1').update(path.resolve(dir).toLowerCase()).digest('hex').slice(0, 12);
    let names = [];
    try { names = fs.readdirSync('\\\\.\\pipe\\'); } catch { return true; }
    const held = new Set(ENV_PIPE ? [ENV_PIPE.replace(/^\\\\\.\\pipe\\/, '').toLowerCase()]
      : ['kermach', 'terminalus'].flatMap((n) => [`${n}-${USER}`.toLowerCase(), `${n}-main-${id}`]));
    return names.some((n) => held.has(n.toLowerCase()));
  }
  return fs.existsSync(path.join(dir, 'daemon.sock')) || fs.existsSync(path.join(dir, 'main.sock'));
}

// Only the main process of the program moves the folder: the daemon and the kermach command take the folder that exists — otherwise a daemon
// started by the program with the old folder would carry it away from under the program. An automation run (--automation) does not move it: it has no main.log.
if (picked && picked.move && process.type === 'browser' && !process.argv.includes('--automation')) {
  const { from, to } = picked.move;
  if (oldDirHeld(from)) MOVE_NOTE = `папка данных: ${from} держит живой демон или программа — работаю с ней, переезд в ${to} при следующем запуске без демона`;
  else {
    try { fs.renameSync(from, to); picked.dir = to; MOVE_NOTE = `папка данных: ${from} переехала в ${to}`; }
    catch (e) { MOVE_NOTE = `папка данных: ${from} не переименована в ${to} (${/** @type {any} */ (e).code || e}) — работаю со старой`; }
  }
}
const DATA_DIR = ENV_DATA || /** @type {{ dir: string }} */ (picked).dir;
const PIPE = ENV_PIPE || platform.pipePath({ platform: process.platform, user: USER, dataDir: DATA_DIR, portable: !!picked && picked.portable, name: platform.pipeName(CHANNEL) });
// The daemon pipe from before t1307 (terminalus-<user>): a live old daemon listens on it until its own restart, and the client tries it second.
// A pipe taken from the environment, and a portable copy (it has no old daemons), get no fallback; neither does a pipe equal to PIPE (macOS: the socket in the folder).
// Channel "next" has no legacy pipe: neither the daemon's exit-if-alive check nor the client's fallback apply to it.
const OLD_PIPE = ENV_PIPE || (picked && picked.portable) || CHANNEL ? ''
  : platform.pipePath({ platform: process.platform, user: USER, dataDir: DATA_DIR, name: 'terminalus' });
const LEGACY_PIPE = OLD_PIPE === PIPE ? '' : OLD_PIPE;
// The channel key (t275): the daemon writes it here at start, and the client sends it in hello. Without it the channel is open to any process of the user.
// A file only: in the environment the daemon's terminalEnv would hand it out to the tabs.
const KEY_FILE = path.join(DATA_DIR, 'daemon.key');

/**
 * Splits a stream into JSON lines. Broken lines are skipped.
 * @param {(msg: any) => void} onMessage
 */
function lineReader(onMessage) {
  let buf = '';
  return (/** @type {Buffer|string} */ chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      onMessage(msg);
    }
  };
}

/** @param {any} msg */
const frame = (msg) => JSON.stringify(msg) + '\n';

module.exports = { PROTOCOL_VERSION, CHANNEL, PIPE, LEGACY_PIPE, DATA_DIR, MOVE_NOTE, KEY_FILE, STATES, lineReader, frame };
