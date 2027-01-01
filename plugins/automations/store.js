// @ts-check
// Automations (t252): what lives where. No Electron, so it works in the program window, in a run from the Scheduler (run.js), and in a check under node.
// Design: spikes\t252-auto\DESIGN.md, items 4, 6, 7.
//   Description: a shared one lives in <data>\automations\<id>\, a project one in <project>\.kermach\automations\automations\<id>\; the folder holds automation.json and the task .md file.
//   The computer registry: <data>\automations.json, { "<id>": { dir, project, on, seen } }. Enabled on this computer means an entry with the same dir.
//   Runs: a shared one in <data>\automation-runs\<id>\, a project one in <project>\.kermach\automations\automation-runs\<id>\ (the user's decision of 07.10:
//   "global ones in the program folder, project ones in the project folder"; a project automation's runs go into git with the project, as he chose).
//   Inside: the work folder (the agent's permanent working folder; its name is Russian), <time>\ (one run), running.json (running now).
//   Before t1305 the project folder was called <project>\.terminalus; it moves to .kermach\automations on first access (home).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const ownFiles = require('../roadmap/own-files');
// Whether a folder is alive, without freezing windows on a dead network path (t1300); outside the program it is existsSync.
const dirAlive = (() => { try { return require('../../dist/main/dir-alive'); } catch { return { ok: (/** @type {string} */ p) => fs.existsSync(p), isNet: () => false }; } })();
/**
 * Whether a project folder is there. In the main process a network folder has the answer of dir-alive: a read would hold all windows while the server is silent.
 * A run is a process of its own with one automation: it asks the folder itself and may wait. @param {string} p
 */
const there = (p) => (noWait ? dirAlive.ok(p) : fs.existsSync(p));
/** The project is on a server that does not answer now: nothing is known about its files, which is not "there are none". @param {string} p */
const silent = (p) => !!noWait && !!p && dirAlive.isNet(p) && !dirAlive.ok(p);

/** The name of the runs folder: in the data folder for shared automations, in the project's .kermach\automations for project ones. */
const RUNS = 'automation-runs';
/** How many runs to keep per automation. */
const KEEP = 50;
/** Above this size we neither read nor write automation.json and the task .md file: "too big" (t524). Same as for the Roadmap board. */
const MAX_SIZE = 256 * 1024;
const ID_RE = /^a-[0-9a-f]{8}$/;
const MODELS = ['auto', 'haiku', 'sonnet', 'opus'];
/** The run agents (t1908, the automation functions spec, item 1): for each one, a start without a person and its permissions are verified. No agent key means claude, as before t1908. */
const AGENTS = ['claude', 'codex'];
/** The codex model: auto means as in the codex settings, otherwise a model name. The model list changes on the server, so the shape of the name is checked, not the list. */
const CODEX_MODEL_RE = /^[A-Za-z0-9][\w.:-]{0,63}$/;
/** How a run is paid (t1909, the automation functions spec, item 2): sub is the agent's subscription (no pay key also means subscription), key is the API key from "Credits" (claude only). */
const PAYS = ['sub', 'key'];
const KINDS = ['once', 'daily', 'weekdays', 'weekly', 'hours'];
const KEYS = ['name', 'agent', 'model', 'budget', 'repeat', 'catchUp', 'notify', 'writeProject', 'internet', 'commands', 'conditions', 'memory', 'telegram', 'pay', 'script', 'skills', 'events', 'browser', 'sites', 'batch'];
/**
 * The "batch" kind (t2134, phase f88): a scheduled run sends a batch of requests to Claude (the "Batches" plugin, credits\batch.js) and ends at once.
 * The batch field: prompt is the instruction for all requests, or recipe is a built-in "Batches" recipe (custom recipes from .kermach\batch\recipes are not taken:
 * the person's "yes" does not cover their file); files are project file masks and/or lines is a list of strings; web is web search; maxTokens and effort work as in "Batches".
 * The model is cfg.model (haiku, sonnet, opus). No agent, no script, no events; payment only by key (pay: key); repeat is required.
 */
const BATCH_KEYS = ['prompt', 'recipe', 'files', 'lines', 'web', 'maxTokens', 'effort'];
const BATCH_RECIPES = ['summary', 'review', 'research', 'cards'];
const BATCH_MODELS = ['haiku', 'sonnet', 'opus'];
/** The description keys that make no sense for the "batch" kind: their presence is an error, not a quiet "has no effect". */
const BATCH_NOT = ['agent', 'script', 'skills', 'commands', 'browser', 'writeProject', 'internet', 'sites', 'events'];
const BATCH_PROMPT_MAX = 20000;
const BATCH_FILES_MAX = 50;
const BATCH_LINES_MAX = 2000;
const BATCH_LINE_MAX = 4000;
const BATCH_TOKENS_MAX = 64000;
/**
 * The Roadmap events (t1917, the automation functions spec, item 7): card-done means a card closed, phase-cards-done means all cards of a phase are ready,
 * phase-accepted means the phase was accepted, card-waiting means a card has waited for an answer longer than waitHours hours, card-error means a card stopped with an error,
 * board-note means a new note on the board. Only a project with a "Roadmap" has them: the window shows them when the project has a board folder.
 * The events listed in EVENTS below follow the same rules; the first four are not Roadmap events.
 * Start on an event (t1916, the automation functions spec, item 6): commit is a commit in the project's git, merge is a merge, tab-done means the agent in a tab finished,
 * tab-waiting means the agent in a tab waits for an answer. A chain "after another automation" is the key after. The open program watches for them (events.js).
 */
const BOARD_EVENTS = ['card-done', 'phase-cards-done', 'phase-accepted', 'card-waiting', 'card-error', 'board-note'];
const EVENTS = ['commit', 'merge', 'tab-done', 'tab-waiting', ...BOARD_EVENTS];
const EVENT_KEYS = ['on', 'after', 'perHour', 'waitHours', 'folder'];
/**
 * Folder watching (t1918, the automation functions spec, item 8): events.folder = { path, mask, each }. path is the full folder path (subfolders
 * are not watched), mask is name masks separated by a comma or semicolon ("*.pdf, *.docx"; empty means all files), each: true means a separate run
 * for each file; without the key it is a batch: one run with the list of all new files once they stop appearing (events.js FOLDER_QUIET_MS).
 */
const FOLDER_KEYS = ['path', 'mask', 'each'];
const FOLDER_PATH_MAX = 260;
const FOLDER_MASK_MAX = 200;
/** One name mask: no folders and none of the characters that Windows names cannot have; * and ? work as in Explorer. */
const MASK_PART_RE = /^[^\\/:"<>|\u0000-\u001f]{1,100}$/;
/** Runs per hour on an event, unless the setting says otherwise (item 6, safeguard 2). */
const PER_HOUR = 6;
/** How many hours a card waits for an answer before this event fires (t1917, item 7: 2 by default). */
const WAIT_HOURS = 2;
/** How many automations can be named in "Start after". */
const AFTER_MAX = 10;
/** A script instead of an agent (t1911, the automation functions spec, item 4): the program that runs a file, by extension. A command goes through cmd.exe (outside Windows, sh). */
const SCRIPT_EXT = { '.js': 'node', '.ps1': 'powershell', '.sh': 'bash' };
const SCRIPT_KEYS = ['file', 'command', 'agent'];
/** A skill name (t1912, item 18): the skill's folder name, with no slashes and no "..", because the name becomes the path <skills>\<name>\SKILL.md. */
const SKILL_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** How many skills one automation can have. */
const SKILLS_MAX = 10;
/**
 * Commands that may act outside the computer (t1912, item 18; the allow list is t1978): they are red in the window,
 * and a run goes only after a separate "yes" from the person for each one. The answer '' means the command is known to be local; otherwise it says why it is red:
 * 'ssh', 'scp', 'curl', 'git push', 'npm publish' are the original five (t1912; the first word without a folder, .exe/.cmd/.bat and case,
 * and for git and npm the subcommand anywhere among the words: git -C x push is also push); 'wrapper' is an interpreter wrapper (sh -c, powershell -c, env, npx, node...) in any word;
 * 'address' is a server address (\\server, //server, http:, user@host); 'other' is everything not on the allow list.
 * Without a "yes" only these run: a command whose first word is in LOCAL (after stripping quotes, backslashes, .exe and case; a path to the program no longer counts),
 * git with a read subcommand right after git (an option before it, git -c alias..., is red), or an exact command from EXACT. A mistake may only err toward an extra "yes".
 * A copy lives in page.js (the window loads the file with a script tag and has no require): the body is identical letter for letter, and the t1978 check compares the text and the answers.
 * check no longer lets chains and asterisks through.
 * @param {string} cmd
 */
function externalOf(cmd) {
  const s = String(cmd || '').trim();
  if (!s) return '';
  const words = s.split(/\s+/).map((w) => w.replace(/^["']+|["']+$/g, ''));
  const prog = (words[0].split(/[\\/]/).pop() || '').toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
  if (prog === 'ssh' || prog === 'scp' || prog === 'curl') return prog;
  const rest = words.slice(1).map((w) => w.toLowerCase());
  if (prog === 'git' && rest.includes('push')) return 'git push';
  if (prog === 'npm' && (rest.includes('publish') || rest.includes('pub'))) return 'npm publish';
  // The allow list (t1978): known local read commands that start no other programs and do not touch the network themselves.
  const LOCAL = ['dir', 'ls', 'tree', 'cat', 'type', 'head', 'tail', 'wc', 'grep', 'findstr', 'diff', 'cmp', 'cut', 'uniq', 'stat', 'file', 'du', 'df',
    'pwd', 'date', 'echo', 'ver', 'whoami', 'hostname', 'uname', 'where', 'which', 'md5sum', 'sha256sum'];
  const GIT_READ = ['status', 'log', 'diff', 'show', 'blame', 'shortlog', 'describe', 'rev-parse', 'ls-files'];
  const EXACT = ['claude --version', 'codex --version', 'git --version'];
  const WRAPPERS = ['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'cmd', 'powershell', 'pwsh', 'wsl', 'env', 'npx', 'node', 'deno', 'bun',
    'python', 'python3', 'py', 'pythonw', 'perl', 'ruby', 'php', 'cscript', 'wscript', 'mshta', 'rundll32', 'start', 'call', 'xargs', 'busybox'];
  const bare = s.replace(/["']/g, '');
  const norm = (/** @type {string} */ w) => w.replace(/["'\\]/g, '').toLowerCase().replace(/\.(exe|com)$/, '');
  const base = (/** @type {string} */ w) => (w.replace(/["']/g, '').split(/[\\/]/).pop() || '').toLowerCase().replace(/\.(exe|com|cmd|bat)$/, '');
  if (bare.split(/[\s=,]+/).some((w) => WRAPPERS.includes(base(w)) || WRAPPERS.includes(norm(w)))) return 'wrapper';
  // A network path is two slashes in a row in any combination (\\, //, \/, /\) and the prefix \??\ (\??\UNC\server): Windows and Git Bash treat them as an address.
  if (/[\\/]{2}|[\\/]\?\?[\\/]|@|\b(https?|s?ftps?|ssh|smb|file|git):/i.test(bare)) return 'address';
  // A line break, control characters and a comma are red: two commands in one line, and gluing with a neighbouring permission in --allowedTools.
  if (/[\u0000-\u001f\u007f\u0085\u2028\u2029,]/.test(s)) return 'other';
  if (EXACT.includes(bare.split(/\s+/).join(' ').toLowerCase())) return '';
  const first = norm(words[0]);
  if (LOCAL.includes(first)) return '';
  if (first === 'git' && words.length > 1 && GIT_READ.includes(norm(words[1]))) return '';
  return 'other';
}

/**
 * Whether a command is red for this automation (t2057, d930, t1981): externalOf, plus git with any subcommand when the run has "Write to the project folder".
 * An agent with write permission can put core.fsmonitor, core.pager or diff.external into the project's .git/config, and then git status, log and diff will run any program.
 * The answer 'git' comes only for this reason. A copy of the rule is in page.js (extOf). @param {string} cmd @param {Config | null | undefined} cfg
 */
function externalFor(cmd, cfg) {
  const k = externalOf(cmd);
  if (k || !cfg || !cfg.writeProject) return k;
  const first = (String(cmd || '').trim().split(/\s+/)[0] || '').replace(/["'\\]/g, '').toLowerCase().replace(/\.(exe|com|cmd|bat)$/, '');
  return first === 'git' ? 'git' : '';
}

/**
 * The network commands in an automation script's text (t2034): the only place for this list. A script whose text has at least one
 * can send data outside: it waits for a separate red "yes" (scriptRun, code net), and the ordinary "yes" to the text is not enough.
 * Only programs and PowerShell commands: network calls from code (fetch in .js, Net.WebClient) are not caught by a word search; they are visible in the text.
 */
const NET_CMDS = ['curl', 'wget', 'invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm', 'start-bitstransfer', 'bitsadmin', 'ssh', 'scp', 'sftp', 'ftp', 'rsync', 'telnet'];
const NET_RE = new RegExp(`(?<![\\w-])(${NET_CMDS.join('|')})(?:\\.exe)?(?![\\w-])`, 'gi');

/**
 * Which network commands from NET_CMDS are in the script text (t2034), in order of first appearance, lowercase. The word is searched whole
 * (curly, my-curl, curl_x do not count) and again after stripping the characters used to hide it: the PowerShell backtick (c`url),
 * the cmd caret (c^url), quotes and the bash backslash (c''url, c\url). A UTF-16 file (byte order mark FF FE or FE FF) is read as UTF-16.
 * A mistake may only err toward an extra red "yes". @param {string | Buffer | null} body
 */
function netOf(body) {
  if (!body) return [];
  let text = '';
  if (Buffer.isBuffer(body)) {
    if (body[0] === 0xff && body[1] === 0xfe) text = body.subarray(2).toString('utf16le');
    else if (body[0] === 0xfe && body[1] === 0xff) { const b = Buffer.from(body.subarray(2)); if (b.length % 2) b[b.length - 1] = 0; text = b.swap16().toString('utf16le'); }
    else text = body.toString('utf8');
  } else text = String(body);
  text = text.replace(/\0/g, '');
  /** @type {string[]} */
  const found = [];
  for (const t of [text, text.replace(/[`^"'\\]/g, '')]) for (const m of t.matchAll(NET_RE)) { const w = m[1].toLowerCase(); if (!found.includes(w)) found.push(w); }
  return found;
}

/**
 * @typedef {{ kind: string, date?: string, time: string, day?: number, hours?: number }} Repeat
 * kind: once means one time (date), daily, weekdays means Mon-Fri, weekly means the day day (0 is Sunday), hours means every hours hours from date and time.
 * @typedef {{ name?: string, agent?: 'claude' | 'codex', model: string, budget: number, repeat?: Repeat, catchUp?: boolean, notify?: boolean, writeProject?: boolean, internet?: boolean, commands?: string[], conditions?: import('./conditions').Conditions, memory?: number, telegram?: 'text' | 'status' | 'off', pay?: 'sub' | 'key', script?: Script, skills?: string[], browser?: { pages: string[] }, sites?: string[], events?: { on?: string[], after?: string[], perHour?: number, waitHours?: number, folder?: Folder } }} Config
 * @typedef {{ path: string, mask?: string, each?: boolean }} Folder
 * agent is what runs the run (t1908): claude or codex; no key means claude. For codex, budget is stored but has no effect: codex does not stop on money.
 * pay is how the run pays (t1909): sub is the subscription, key is the "Credits" API key (the spending goes to their journal); no key means subscription.
 * memory is how many past results to add to the task (t1905, item 15): 0-5, no key means 1.
 * script is a script instead of an agent (t1911, item 4): file is run.js, run.ps1 or run.sh (a name without a folder lives in the description folder; a path is relative to the project folder or full),
 * or command is a ready command; agent: true is a combination: the agent starts only if the script returned 1. Exit code: 0 is quiet, 1 means there is something to report, anything else is a failure.
 * @typedef {{ file?: string, command?: string, agent?: boolean }} Script
 * skills are skills by name (t1912, item 18): <claude folder>\skills\<name>\SKILL.md or <project>\.claude\skills\<name>\SKILL.md; the text goes into the task, only after the person's "yes".
 * @typedef {{ dir: string, project: string, on: boolean, seen?: string, script?: { hash: string, at: string, net?: string }, skills?: Record<string, { hash: string, at: string }>, external?: { cmd: string, at: string }[], agent?: AgentMark, desc?: DescMark }} RegEntry
 * agent means the automation was created or edited by an agent with the kermach auto command (t1915, item 16): until the person looks at "was and now"
 * and presses "Review and enable", it is switched off and a run refuses. It lives in the computer registry, so an agent cannot remove it from the project.
 * @typedef {{ kind: 'new' | 'edit', at: string, last: string, edits: number }} AgentMark
 * desc is the description the person approved (t1973): the hash of the settings and the task after "Enable", a save in the window, or "Review and enable".
 * A snapshot of the same text is in <data>\automation-approved\<id>\. If the files in the folder do not match the hash, they were edited outside the window and the kermach auto command:
 * a run refuses and the window shows "was and now". Entries without desc (enabled before t1973) get it on the first window open or the first run (adopt).
 * @typedef {{ hash: string, at: string }} DescMark
 * skills is the person's "yes" to a skill (t1912): name to the hash of the text he saw; external is the "yes" to commands that act outside the computer: the exact command text and when.
 * project is the project folder, or '' for a shared one; seen is the time of the last viewed run.
 * script is the person's "yes" to a script (t1911): the hash of what he saw; net is the red "yes" to a network script (t2034): the same hash. It lives in the computer registry, not in automation.json: a project's description travels through git
 * and an agent can edit it, so only a person can allow a script, with a button in the window.
 * @typedef {{ id: string, dir: string, project: string, cfg: Config | null, raw: any, task: string, error: string, on: boolean, foreign: boolean, agent?: '' | 'new' | 'edit' | 'outside' | 'foreign' }} Item
 * agent: an own registry entry has an agent mark (t1915), or the description files do not match the approved hash, which gives 'outside' (t1973): then on is always false.
 * agent 'foreign' (t2141) is an own registry entry of a batch without an approved hash: the person on this computer never confirmed it (lookOf).
 * foreign means it is not in this computer's registry (or the registry has another folder): it came with a project folder, or a shared one was put as files into the data folder outside the window (t2033).
 * Such an automation is switched off, a run does not find it (find returns null), and it has no Scheduler task until the person presses "Enable".
 * raw is automation.json as read, unchecked (null means unreadable): the window shows the name and the description fields with the error from it (t377). A run and the Scheduler take only cfg.
 * @typedef {{ stamp: string, start: string, end: string, exit: number, status: string, cost?: number, agent?: string, model?: string, session?: string, thread?: string,
 *   denials?: number, files?: string[], error?: string, quiet?: boolean, costUnknown?: boolean, reasons?: string[], merged?: number, pay?: string, limit?: string, monthLimit?: { spent: number, limit: number }, boardNote?: string,
 *   copy?: { name: string, branch: string, path: string, files: number, list?: string[], error?: string }, paused?: string[] }} Result
 * copy is the run's edit in a project copy (t1920, item 20), paused is the unmerged copies that put the run on pause.
 * skipped means skipped by a run condition (t1907): reasons are the reasons, merged is how many skips were merged into a waiting catch-up;
 * or the subscription limit ran out (t1909): limit is the limit line from the agent's output, and there is no catch-up. pay is how the run paid (key is the API key).
 * status: done is ready, error is an error, budget means stopped by the limit, refused means refused before claude started, stopped means stopped by time, cancelled means stopped by you ("Stop", t1903; costUnknown means the price did not arrive).
 */

/**
 * Translation of an error text (t1950): (key, Russian text, substitutions {name}) gives the text in the person's language.
 * @typedef {(key: string, ru: string, vars?: Record<string, any>) => string} Say
 */
/** The Russian text (ru.json), used when no translator was given. Read at the first text, not at load. @type {Say} */
let ruSay = /** @type {Say | null} */ (null);
const RU = (/** @type {string} */ key, /** @type {string} */ en, /** @type {Record<string, any> | undefined} */ vars) =>
  (ruSay || (ruSay = require('./lang').sayer('', '')))(key, en, vars);
/**
 * A translator into the language of the data folder (the lang field in settings.json, as for a run, see lang.js). The dictionary is read at the first error text:
 * list is called on every change in the window, and errors in descriptions are rare. @param {string} dataDir @returns {Say}
 */
function sayOf(dataDir) {
  /** @type {Say | null} */
  let f = null;
  return (key, ru, vars) => (f || (f = require('./lang').sayer(dataDir)))(key, ru, vars);
}

/** Checks automation.json. Returns the error text or ''. The rules come from the probes in spikes\t252-auto\ (the analysis document, section 1). @param {any} cfg @param {Say} [say] the error language (t1950) */
function check(cfg, say = RU) {
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return say('auto.chk.notObject', 'automation.json is not an object');
  const text = JSON.stringify(cfg);
  if (/add[-_]?dir/i.test(text)) return say('auto.chk.addDir', '--add-dir is forbidden: it allows writing outside the automation folder (probe i)');
  if (/mcp__/i.test(text)) return say('auto.chk.mcp', 'MCP is off: mcp__ tools are not accepted in automation.json');
  for (const k of Object.keys(cfg)) if (!KEYS.includes(k)) return say('auto.chk.unknownKey', 'unknown key “{k}”: allowed {list}', { k, list: KEYS.join(', ') });
  if (cfg.batch !== undefined) return checkBatch(cfg, say);
  if (cfg.agent !== undefined && !AGENTS.includes(cfg.agent)) return say('auto.chk.agent', 'agent — one of {list}', { list: AGENTS.join(', ') });
  if (cfg.agent === 'codex') {
    if (typeof cfg.model !== 'string' || !(cfg.model === 'auto' || CODEX_MODEL_RE.test(cfg.model))) return say('auto.chk.codexModel', 'codex model — auto (as in codex settings) or a model name, e.g. gpt-6-luna');
  } else if (!MODELS.includes(cfg.model)) return say('auto.chk.model', 'model — one of {list}', { list: MODELS.join(', ') });
  if (cfg.pay !== undefined && !PAYS.includes(cfg.pay)) return say('auto.chk.pay', 'pay — sub (subscription) or key (API key from “Credits”)');
  if (cfg.pay === 'key' && cfg.agent === 'codex') return say('auto.chk.keyCodex', 'the API key from “Credits” is for claude only: codex is paid by subscription only (pay: sub)');
  if (typeof cfg.budget !== 'number' || !(cfg.budget > 0) || cfg.budget > 100) return say('auto.chk.budget', 'no money limit: key budget, a number greater than 0 (dollars per run)');
  for (const k of ['catchUp', 'notify', 'writeProject', 'internet']) if (cfg[k] !== undefined && typeof cfg[k] !== 'boolean') return say('auto.chk.bool', '{k} — true or false', { k });
  if (cfg.memory !== undefined && !(Number.isInteger(cfg.memory) && cfg.memory >= 0 && cfg.memory <= 5)) return say('auto.chk.memory', 'memory — a whole number from 0 to 5 (how many past results to remember)');
  if (cfg.telegram !== undefined && !['text', 'status', 'off'].includes(cfg.telegram)) return say('auto.chk.telegram', 'telegram — text (with the result text), status (status only) or off (do not send)');
  if (cfg.name !== undefined && (typeof cfg.name !== 'string' || cfg.name.length > 200)) return say('auto.chk.name', 'name — a string up to 200 characters');
  if (cfg.repeat !== undefined) { const bad = checkRepeat(cfg.repeat, say); if (bad) return bad; }
  if (cfg.events !== undefined) { const bad = checkEvents(cfg.events, say); if (bad) return bad; } // start on an event (t1916)
  { const bad = require('./conditions').check(cfg.conditions); if (bad) return bad; } // run conditions (t1907)
  if (cfg.script !== undefined) { const bad = checkScript(cfg.script, say); if (bad) return bad; } // a script instead of an agent (t1911)
  if (cfg.browser !== undefined) { const bad = require('./browser').check(cfg.browser, say); if (bad) return bad; } // the built-in browser (t1922)
  if (cfg.sites !== undefined) { const bad = checkSites(cfg.sites, say); if (bad) return bad; } // site addresses for the script (t2102)
  if (cfg.skills !== undefined) { // skills by name (t1912, item 18)
    if (!Array.isArray(cfg.skills) || cfg.skills.length > SKILLS_MAX) return say('auto.chk.skills', 'skills — a list of skill names, at most {max}, for example ["wp-backup"]', { max: SKILLS_MAX });
    for (const s of cfg.skills) if (typeof s !== 'string' || !SKILL_RE.test(s)) return say('auto.chk.skillName', 'skill name "{s}" — Latin letters, digits, "-" and "_", up to 64 characters: it is the name of the skill folder', { s: String(s) });
    if (new Set(cfg.skills.map((s) => s.toLowerCase())).size !== cfg.skills.length) return say('auto.chk.skillTwice', 'a skill is listed in skills twice');
    if (cfg.skills.length && cfg.agent === 'codex') return say('auto.chk.skillCodex', 'skills are for claude only: codex does not get them');
  }
  const cmds = cfg.commands === undefined ? [] : cfg.commands;
  if (!Array.isArray(cmds)) return say('auto.chk.commands', 'commands — a list of commands, e.g. ["git status"]');
  for (const c of cmds) {
    if (typeof c !== 'string' || !c.trim()) return say('auto.chk.emptyCmd', 'empty command in commands');
    if (/^(write|edit)\b/i.test(c.trim())) return say('auto.chk.bareWrite', 'bare {c} is not accepted: writing is allowed only in its own folder (probe j3)', { c: c.trim() });
    if (/^bash\b/i.test(c.trim()) || /[*;&|<>`$()]/.test(c)) return say('auto.chk.notNamed', 'command “{c}” is not specific: use one command without wildcards or chains, e.g. "git status"', { c });
  }
  return '';
}

/**
 * A description of the "batch" kind (t2134): the common keys are as for the others, plus the batch field; an agent, a script, events and agent permissions are an error.
 * The monthly limit (required) is checked not by this function but by create and writeDesc: it needs the data folder (spend.limitSet). @param {any} cfg @param {Say} say
 */
function checkBatch(cfg, say) {
  const b = cfg.batch;
  for (const k of BATCH_NOT) if (cfg[k] !== undefined) return say('auto.chk.batchNot', 'the “batch” kind has no key “{k}”: a batch is requests to Claude without an agent, script or events', { k });
  if (!b || typeof b !== 'object' || Array.isArray(b)) return say('auto.chk.batchObj', 'batch is an object: prompt or recipe, files and/or lines, web, maxTokens, effort');
  for (const k of Object.keys(b)) if (!BATCH_KEYS.includes(k)) return say('auto.chk.batchKey', 'unknown key batch.{k}: allowed are {list}', { k, list: BATCH_KEYS.join(', ') });
  if (cfg.pay !== 'key') return say('auto.chk.batchPay', 'a batch is paid only with the API key from “Credits”: pay: key is required');
  if (!BATCH_MODELS.includes(cfg.model)) return say('auto.chk.batchModel', 'the batch model is one of {list}', { list: BATCH_MODELS.join(', ') });
  if (!cfg.repeat) return say('auto.chk.batchRepeat', 'a batch needs a schedule (repeat): one batch per scheduled time');
  { const bad = checkRepeat(cfg.repeat, say); if (bad) return bad; }
  if (b.prompt !== undefined && (typeof b.prompt !== 'string' || b.prompt.length > BATCH_PROMPT_MAX)) return say('auto.chk.batchPrompt', 'batch.prompt is text of up to {max} characters', { max: BATCH_PROMPT_MAX });
  if (b.recipe !== undefined && !BATCH_RECIPES.includes(b.recipe)) return say('auto.chk.batchRecipe', 'batch.recipe is one of the built-in recipes: {list}', { list: BATCH_RECIPES.join(', ') });
  if (!(typeof b.prompt === 'string' && b.prompt.trim()) && !b.recipe) return say('auto.chk.batchNoPrompt', 'the batch has no instruction: batch.prompt or batch.recipe is required');
  const list = (/** @type {any} */ v, /** @type {number} */ max, /** @type {number} */ len) => v === undefined || (Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && x.trim() && x.length <= len));
  if (!list(b.files, BATCH_FILES_MAX, FOLDER_MASK_MAX)) return say('auto.chk.batchFiles', 'batch.files is a list of project file masks, at most {max}, for example ["docs/*.md"]', { max: BATCH_FILES_MAX });
  if (!list(b.lines, BATCH_LINES_MAX, BATCH_LINE_MAX)) return say('auto.chk.batchLines', 'batch.lines is a list of lines, at most {max}, each up to {len} characters', { max: BATCH_LINES_MAX, len: BATCH_LINE_MAX });
  if (!((b.files || []).length || (b.lines || []).length)) return say('auto.chk.batchNoSource', 'the batch has no source: batch.files or batch.lines is required');
  for (const f of b.files || []) if (/^[\\/]|^[A-Za-z]:|(^|[\\/])\.\.([\\/]|$)/.test(f.trim())) return say('auto.chk.batchOutside', 'the mask “{f}” leads outside the project folder', { f });
  if (b.web !== undefined && typeof b.web !== 'boolean') return say('auto.chk.bool', '{k} — true or false', { k: 'batch.web' });
  if (b.maxTokens !== undefined && !(Number.isInteger(b.maxTokens) && b.maxTokens > 0 && b.maxTokens <= BATCH_TOKENS_MAX)) return say('auto.chk.batchTokens', 'batch.maxTokens is an integer from 1 to {max}', { max: BATCH_TOKENS_MAX });
  if (b.effort !== undefined && !['low', 'medium', 'high'].includes(b.effort)) return say('auto.chk.batchEffort', 'batch.effort is low, medium or high');
  if (cfg.budget !== undefined && (typeof cfg.budget !== 'number' || !(cfg.budget > 0) || cfg.budget > 100)) return say('auto.chk.budget', 'no money limit: key budget, a number greater than 0 (dollars per run)');
  for (const k of ['catchUp', 'notify']) if (cfg[k] !== undefined && typeof cfg[k] !== 'boolean') return say('auto.chk.bool', '{k} — true or false', { k });
  if (cfg.memory !== undefined && !(Number.isInteger(cfg.memory) && cfg.memory >= 0 && cfg.memory <= 5)) return say('auto.chk.memory', 'memory — a whole number from 0 to 5 (how many past results to remember)');
  if (cfg.telegram !== undefined && !['text', 'status', 'off'].includes(cfg.telegram)) return say('auto.chk.telegram', 'telegram — text (with the result text), status (status only) or off (do not send)');
  if (cfg.name !== undefined && (typeof cfg.name !== 'string' || cfg.name.length > 200)) return say('auto.chk.name', 'name — a string up to 200 characters');
  { const bad = require('./conditions').check(cfg.conditions); if (bad) return bad; }
  return '';
}

/**
 * A batch needs a monthly limit set by the person (t2134): without it the description is not written. If dataDir is empty there is nothing to check against, and the run decides.
 * @param {any} cfg @param {string} dataDir @param {Say} say
 */
function batchLimit(cfg, dataDir, say) {
  if (!cfg || cfg.batch === undefined || !dataDir) return '';
  return require('./spend').limitSet(dataDir) ? '' : say('auto.chk.batchLimit', 'the batch has no monthly money limit: set the “Monthly limit on the API key” in the “Automations” window — a scheduled batch is not saved without it');
}

/**
 * The events key (t1916): on is the events from EVENTS, after is the numbers of automations to start after, perHour is runs per hour on an event (1-60).
 * waitHours (t1917) is after how many hours of waiting for an answer a card fires the card-waiting event (1-168, no key means WAIT_HOURS).
 * At least one event or one automation in after. An own number in after and a loop in the chain are caught by chainLoop: they need the registry. @param {any} e @param {Say} [say]
 */
function checkEvents(e, say = RU) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return say('auto.chk.events', 'events is an object: { "on": ["commit"], "after": ["a-1234abcd"], "perHour": 6 }');
  for (const k of Object.keys(e)) if (!EVENT_KEYS.includes(k)) return say('auto.chk.eventsKey', 'events: unknown key "{k}": allowed are {list}', { k, list: EVENT_KEYS.join(', ') });
  const on = e.on === undefined ? [] : e.on;
  if (!Array.isArray(on) || on.some((/** @type {any} */ x) => !EVENTS.includes(x)) || new Set(on).size !== on.length) return say('auto.chk.eventsOn', 'events.on — a list without repeats from {list}', { list: EVENTS.join(', ') });
  const after = e.after === undefined ? [] : e.after;
  if (!Array.isArray(after) || after.length > AFTER_MAX || after.some((/** @type {any} */ x) => typeof x !== 'string' || !ID_RE.test(x)) || new Set(after).size !== after.length) return say('auto.chk.eventsAfter', 'events.after — automation numbers like a-1234abcd, no repeats, at most {max}', { max: AFTER_MAX });
  if (e.perHour !== undefined && !(Number.isInteger(e.perHour) && e.perHour >= 1 && e.perHour <= 60)) return say('auto.chk.perHour', 'events.perHour — how many times per hour it may run on events: a whole number from 1 to 60');
  if (e.waitHours !== undefined && !(Number.isInteger(e.waitHours) && e.waitHours >= 1 && e.waitHours <= 168)) return say('auto.chk.waitHours', 'events.waitHours — how many hours a card waits for a reply before the run: a whole number from 1 to 168');
  if (e.folder !== undefined) { const bad = checkFolder(e.folder, say); if (bad) return bad; }
  if (!on.length && !after.length && e.folder === undefined) return say('auto.chk.eventsEmpty', 'events: no event selected');
  return '';
}

/** Name masks from a string: "*.pdf, *.docx" gives ['*.pdf', '*.docx']. An empty string gives []. @param {any} mask */
const maskParts = (mask) => String(mask || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);

/**
 * The events.folder key (t1918): the folder is a full path, the mask is name masks separated by commas, each is true or false. The error text or ''.
 * @param {any} f @param {Say} [say]
 */
function checkFolder(f, say = RU) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return say('auto.chk.folder', 'events.folder — an object: { "path": "D:\\\\Inbox", "mask": "*.pdf", "each": false }');
  for (const k of Object.keys(f)) if (!FOLDER_KEYS.includes(k)) return say('auto.chk.folderKey', 'events.folder: unknown key "{k}": allowed are {list}', { k, list: FOLDER_KEYS.join(', ') });
  const p = f.path;
  if (typeof p !== 'string' || !p.trim() || p.length > FOLDER_PATH_MAX || /[\u0000-\u001f"<>|*?]/.test(p) || !path.isAbsolute(p)) return say('auto.chk.folderPath', 'events.folder.path — the full path of a folder, for example D:\\Inbox, no longer than {max} characters', { max: FOLDER_PATH_MAX });
  if (f.mask !== undefined && (typeof f.mask !== 'string' || f.mask.length > FOLDER_MASK_MAX || !maskParts(f.mask).every((x) => MASK_PART_RE.test(x)))) return say('auto.chk.folderMask', 'events.folder.mask — file name masks separated by commas, for example *.pdf, *.docx; no folders, no longer than {max} characters', { max: FOLDER_MASK_MAX });
  if (f.each !== undefined && typeof f.each !== 'boolean') return say('auto.chk.folderEach', 'events.folder.each — true (a run for every file) or false (one run for a batch of files)');
  return '';
}

/**
 * Whether a file name fits the masks (t1918): with no masks any name fits; * is any characters, ? is one character; case does not matter, as in Windows.
 * @param {string} name @param {any} mask
 */
function maskHit(name, mask) {
  const key = String(mask || '');
  let re = MASK_RES.get(key);
  if (re === undefined) {
    const parts = maskParts(key);
    // One expression per mask string: the folder watcher calls maskHit for every name in the folder every 5 s.
    re = parts.length ? new RegExp(`^(?:${parts.map((m) => m.toLowerCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')).join('|')})$`) : null;
    if (MASK_RES.size > 200) MASK_RES.clear();
    MASK_RES.set(key, re);
  }
  return !re || re.test(String(name).toLowerCase());
}
/** The built mask expressions: a mask string to an expression (null means no masks, everything fits). @type {Map<string, RegExp | null>} */
const MASK_RES = new Map();

/** Whether the description has at least one start event (t1916). @param {any} cfg */
const hasEvents = (cfg) => !!(cfg && cfg.events && ((Array.isArray(cfg.events.on) && cfg.events.on.length) || (Array.isArray(cfg.events.after) && cfg.events.after.length) || (cfg.events.folder && typeof cfg.events.folder === 'object')));

/**
 * A chain closed into a loop (t1916, item 6, safeguard 3): "B" starts after "A", and "A" again after "B". The graph is all own automations of this computer
 * (the registry and the shared folder) with a description on disk; for the automation id it uses the cfg being saved right now instead of its file. The answer is the refusal text or ''.
 * The edge X to Y: Y starts after X (X is in Y.events.after). We look for a path from id back to id; an own number in after is a loop of one.
 * @param {string} dataDir @param {string} id @param {any} cfg @param {Say} [say]
 */
function chainLoop(dataDir, id, cfg, say = RU) {
  if (!dataDir) return '';
  const afterOf = (/** @type {any} */ c) => (c && c.events && Array.isArray(c.events.after) ? c.events.after.filter((/** @type {any} */ x) => typeof x === 'string') : []);
  /** @type {Map<string, { name: string, after: string[] }>} */
  const g = new Map();
  /** @type {Map<string, string>} */
  const dirs = new Map();
  const reg = registry(dataDir);
  for (const k of Object.keys(reg)) if (ID_RE.test(k) && reg[k] && reg[k].dir) dirs.set(k, reg[k].dir);
  for (const d of idDirs(commonRoot(dataDir))) if (!dirs.has(path.basename(d))) dirs.set(path.basename(d), d);
  for (const [k, d] of dirs) {
    if (k === id) continue;
    try { const c = JSON.parse(readSmall(path.join(d, 'automation.json'))); g.set(k, { name: String((c && c.name) || k), after: afterOf(c) }); } catch { /* no file, so no links */ }
  }
  g.set(id, { name: String((cfg && cfg.name) || id), after: afterOf(cfg) });
  /** Who starts after x. @param {string} x */
  const next = (x) => [...g.keys()].filter((y) => /** @type {any} */ (g.get(y)).after.includes(x));
  /** @type {string[] | null} */
  let loop = null;
  const seen = new Set();
  /** @param {string} x @param {string[]} way */
  const walk = (x, way) => {
    for (const y of next(x)) {
      if (loop) return;
      if (y === id) { loop = [...way, y]; return; }
      if (seen.has(y)) continue;
      seen.add(y);
      walk(y, [...way, y]);
    }
  };
  walk(id, [id]);
  if (!loop) return '';
  const names = /** @type {string[]} */ (loop).map((x) => `«${/** @type {any} */ (g.get(x)).name}»`).join(' → ');
  return say('auto.chk.chainLoop', 'the chain closes into a loop: {path}. The automation would start itself — remove one of the "Run after" links', { path: names });
}

/** The script key (t1911): exactly one of file and command; agent is true or false. The error text or ''. @param {any} s @param {Say} [say] the error language (t1950) */
function checkScript(s, say = RU) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return say('auto.chk.scriptObj', 'script — an object: { "file": "run.js" } or { "command": "…" }');
  for (const k of Object.keys(s)) if (!SCRIPT_KEYS.includes(k)) return say('auto.chk.scriptKey', 'script: unknown key “{k}”: allowed {list}', { k, list: SCRIPT_KEYS.join(', ') });
  if ((s.file === undefined) === (s.command === undefined)) return say('auto.chk.scriptOne', 'script — either file (a script file) or command (a command), one of the two');
  if (s.file !== undefined) {
    if (typeof s.file !== 'string' || !s.file.trim() || s.file.length > 500 || /[\0\r\n]/.test(s.file)) return say('auto.chk.scriptFile', 'script.file — path to the script file, up to 500 characters');
    if (!Object.prototype.hasOwnProperty.call(SCRIPT_EXT, path.extname(s.file.trim()).toLowerCase())) return say('auto.chk.scriptExt', 'script.file — a {list} file', { list: Object.keys(SCRIPT_EXT).join(', ') });
  }
  if (s.command !== undefined && (typeof s.command !== 'string' || !s.command.trim() || s.command.length > 2000 || /[\0\r\n]/.test(s.command))) return say('auto.chk.scriptCmd', 'script.command — a single-line command up to 2000 characters');
  if (s.agent !== undefined && typeof s.agent !== 'boolean') return say('auto.chk.scriptAgent', 'script.agent — true or false');
  return '';
}

/** How many addresses the "Site addresses" field holds (t2102). */
const SITES_MAX = 50;

/**
 * A site address from the "Site addresses" field (t2102): spaces at the edges are trimmed, and an address without a scheme gets https://.
 * A copy of the rule is in page.js (siteOf): the window hints at once, and checkSites decides. @param {any} s
 */
function normSite(s) {
  const x = String(s === undefined || s === null ? '' : s).trim();
  return !x || /^[a-z][a-z0-9+.-]*:\/\//i.test(x) ? x : `https://${x}`;
}

/** Whether an address is fit: http or https, a host name with a dot (or localhost, or [IPv6]), no spaces and no login in the address. @param {any} s */
function siteOk(s) {
  if (typeof s !== 'string' || !s || s.length > 500 || /\s/.test(s)) return false;
  let u;
  try { u = new URL(s); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  const h = u.hostname;
  return h === 'localhost' || h.startsWith('[') || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h);
}

/**
 * The sites key (t2102): the site addresses that the automation script gets in the KERMACH_SITES variable (one address per line).
 * An empty list is allowed: the run then does not start and asks for addresses. The error text or ''. @param {any} v @param {Say} [say]
 */
function checkSites(v, say = RU) {
  if (!Array.isArray(v) || v.length > SITES_MAX) return say('auto.chk.sites', 'Site addresses — a list of at most {max} addresses', { max: SITES_MAX });
  for (const s of v) if (!siteOk(s)) return say('auto.chk.siteBad', 'Site addresses: “{s}” is not a site address. Write one per line, for example https://example.com', { s: String(s).slice(0, 80) });
  return '';
}

/** @param {any} r @param {Say} [say] the error language (t1950) */
function checkRepeat(r, say = RU) {
  if (!r || typeof r !== 'object' || !KINDS.includes(r.kind)) return say('auto.chk.repeatKind', 'repeat — one of {list}', { list: KINDS.join(', ') });
  if (typeof r.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) return say('auto.chk.repeatTime', 'repeat time — HH:MM');
  if ((r.kind === 'once' || r.kind === 'hours') && !(typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date))) return say('auto.chk.repeatDate', 'the repeat has no date YYYY-MM-DD');
  if (r.kind === 'weekly' && !(Number.isInteger(r.day) && r.day >= 0 && r.day <= 6)) return say('auto.chk.repeatDay', 'day of the week — a number 0–6');
  if (r.kind === 'hours' && !(Number.isInteger(r.hours) && r.hours >= 1 && r.hours <= 24)) return say('auto.chk.repeatHours', 'every N hours — N from 1 to 24');
  return '';
}

/** The nearest start after from by the repeat; null means there will be no more (once is in the past). The same formula as the XML triggers (schedule.js). @param {Repeat} r @param {Date} from */
function nextRun(r, from) {
  const [hh, mm] = r.time.split(':').map(Number);
  const at = (/** @type {Date} */ d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0);
  const ofDate = (/** @type {string} */ s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, hh, mm, 0, 0); };
  if (r.kind === 'once') { const t = ofDate(/** @type {string} */ (r.date)); return t > from ? t : null; }
  if (r.kind === 'hours') {
    const start = ofDate(/** @type {string} */ (r.date));
    if (start > from) return start;
    const step = /** @type {number} */ (r.hours) * 3600000;
    return new Date(start.getTime() + (Math.floor((from.getTime() - start.getTime()) / step) + 1) * step);
  }
  for (let i = 0; i < 8; i++) {
    const d = at(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));
    if (d <= from) continue;
    const wd = d.getDay();
    if (r.kind === 'daily' || (r.kind === 'weekdays' && wd >= 1 && wd <= 5) || (r.kind === 'weekly' && wd === r.day)) return d;
  }
  return null;
}

/**
 * The last due time by the repeat that is not later than now; null means there has been none yet (t2134: the key for "one batch per due time"). The formula is the same as nextRun.
 * @param {Repeat} r @param {Date} now @returns {Date | null}
 */
function lastRun(r, now) {
  const [hh, mm] = r.time.split(':').map(Number);
  const ofDate = (/** @type {string} */ s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, hh, mm, 0, 0); };
  if (r.kind === 'once') { const t = ofDate(/** @type {string} */ (r.date)); return t <= now ? t : null; }
  if (r.kind === 'hours') {
    const start = ofDate(/** @type {string} */ (r.date));
    if (start > now) return null;
    const step = /** @type {number} */ (r.hours) * 3600000;
    return new Date(start.getTime() + Math.floor((now.getTime() - start.getTime()) / step) * step);
  }
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, hh, mm, 0, 0);
    if (d > now) continue;
    const wd = d.getDay();
    if (r.kind === 'daily' || (r.kind === 'weekdays' && wd >= 1 && wd <= 5) || (r.kind === 'weekly' && wd === r.day)) return d;
  }
  return null;
}

const newId = () => `a-${crypto.randomBytes(4).toString('hex')}`;
const commonRoot = (/** @type {string} */ dataDir) => path.join(dataDir, 'automations');

/** The automations folder in a project (t1305): its own .kermach subfolder, next to the roadmap and the reports, not mixed in. */
const HOME = ['.kermach', 'automations'];
/** The old location, before t1305. */
const OLD_HOME = '.terminalus';
/** Projects where the move has already been done in this process or is not needed. */
const moved = new Set();

/**
 * The project's automations folder; the old .terminalus moves into it with a single rename. A run from the old folder keeps
 * files open in it, so the rename fails on Windows and the folder stays until the next call; if the process from running.json is alive, we do not even try.
 * If the new folder already exists, we move over, one by one, what it lacks; the emptied old folder is deleted.
 * If the move was postponed or failed, the answer is the old folder: descriptions and runs are read and written where they lie until the move.
 * @param {string} project
 */
function home(project) {
  const dir = path.join(project, ...HOME);
  const key = path.resolve(project).toLowerCase();
  if (moved.has(key)) return dir;
  const old = path.join(project, OLD_HOME);
  if (!fs.existsSync(old)) { moved.add(key); return dir; }
  if (busy(old)) return old;
  try {
    ownFiles.stays(project, path.join(...HOME));
    if (!fs.existsSync(dir)) { ownFiles.folder(project, HOME[0]); fs.renameSync(old, dir); }
    else {
      for (const sub of ['automations', RUNS]) {
        const from = path.join(old, sub);
        for (const n of fs.existsSync(from) ? fs.readdirSync(from) : []) {
          const to = path.join(dir, sub, n);
          ownFiles.stays(project, path.join(OLD_HOME, sub, n));
          if (!fs.existsSync(to)) { ownFiles.folder(project, path.join(...HOME, sub)); fs.renameSync(path.join(from, n), to); }
        }
        try { fs.rmdirSync(from); } catch {}
      }
      fs.rmdirSync(old);
    }
    moved.add(key);
  } catch {}
  return fs.existsSync(old) ? old : dir;
}

/** Whether a run from the folder is in progress: a running.json with a live process for any automation. @param {string} base */
function busy(base) {
  /** @type {string[]} */
  let ids = [];
  try { ids = fs.readdirSync(path.join(base, RUNS)); } catch { return false; }
  return ids.some((id) => {
    let r = null;
    try { r = readJson(path.join(base, RUNS, id, 'running.json')); } catch {}
    return !!(r && Number.isInteger(r.pid) && !(r.host && r.host !== os.hostname()) && alive(r.pid));
  });
}

/**
 * Turns a registry path with the old location into the new one, if the description has already moved (the old path is gone, the new one exists); the registry file itself is corrected on the next write.
 * @param {RegEntry} r
 */
function fixDir(r) {
  if (!r || !r.project || typeof r.dir !== 'string') return r;
  const old = path.join(r.project, OLD_HOME) + path.sep;
  if (!r.dir.toLowerCase().startsWith(old.toLowerCase())) return r;
  if (!there(r.project)) return r;
  const dir = path.join(r.project, ...HOME, r.dir.slice(old.length));
  return !fs.existsSync(r.dir) && fs.existsSync(dir) ? { ...r, dir } : r;
}

const projectRoot = (/** @type {string} */ project) => path.join(home(project), 'automations');

/**
 * Why nothing of the program is written at a path of a project (t523, own-files.js: a link on the way to it, also one that leads into the project);
 * '' means it lies there. A path that cannot be read is refused too. @param {string} project @param {string} file
 */
function outside(project, file) {
  try { ownFiles.stays(project, path.relative(project, file)); return ''; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

/** The project of a path in its folder of the automations, and the path from it; null: a place in the data folder. @param {string} file @returns {[string, string] | null} */
function inProject(file) {
  // By the parts of the path: in lower case some names have another length.
  const parts = path.resolve(file).split(path.sep);
  for (const own of [HOME, [OLD_HOME]]) {
    for (let i = parts.length - own.length; i > 0; i--) {
      if (own.every((name, n) => parts[i + n].toLowerCase() === name)) return [parts.slice(0, i).join(path.sep), parts.slice(i).join(path.sep)];
    }
  }
  return null;
}

/** A folder of the automations, in a project or in the data folder. @param {string} dir @returns {string} */
function folder(dir) {
  const at = inProject(dir);
  if (at) ownFiles.folder(...at); else fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** To the end of a file of the automations. @param {string} file @param {string | Uint8Array} data */
function append(file, data) {
  const at = inProject(file);
  if (at) ownFiles.append(...at, data); else fs.appendFileSync(file, data);
}

/** A file of the automations that is not there yet; one that is there stays as it is. @param {string} file @param {string} text */
function createOnce(file, text) {
  const at = inProject(file);
  try { if (at) ownFiles.create(...at, text); else fs.writeFileSync(file, text, { flag: 'wx' }); } catch (e) { if (/** @type {any} */ (e).code !== 'EEXIST') throw e; }
}

/** None is turned on in a folder the person has not trusted; a shared one has no project. It does not wait: the window has asked the server before. @param {string} project */
function trusted(project) {
  const no = project ? require('../../dist/main/run-trust').refusedNow(project) : null;
  if (no) throw no;
}

/** Refuses if a path in the project leads outside it. @param {string} project @param {string} file */
function ownPath(project, file) {
  if (!there(project)) throw new Error(`нет папки проекта ${project}`);
  const away = outside(project, file);
  if (away) throw new Error(away);
}

/**
 * The runs folder. The project comes from this computer's registry. With no entry or no project folder (the refusal "no project folder") it is the data folder:
 * do not create a folder for a vanished project. If the runs folder in the project leads outside it, that is also the data folder: the run's refusal (readItem) lands there, not in a foreign folder.
 * @param {string} dataDir @param {string} id
 */
function runsOf(dataDir, id) {
  const p = (registry(dataDir)[id] || {}).project;
  const own = p && there(p) ? path.join(home(p), RUNS, id) : '';
  return own && !outside(p, own) ? own : path.join(dataDir, RUNS, id);
}
const workOf = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(runsOf(dataDir, id), 'работа');
const regFile = (/** @type {string} */ dataDir) => path.join(dataDir, 'automations.json');
const same = (/** @type {string} */ a, /** @type {string} */ b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** Writes a whole file: first next to it, then rename, so a run and the window never read half of it. In a project through own-files.js. @param {string} file @param {string | Uint8Array} text */
function writeAtomic(file, text) {
  const at = inProject(file);
  if (at) return ownFiles.write(...at, text);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  // t1675: if there is no space or the file is busy, a partly written .tmp does not stay next to the result and the registry.
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* was not created */ }
    throw e;
  }
}

/** The "too big" error code of readSmall. */
const TOO_BIG = 'TOO_BIG';

/**
 * The JSON of the registry or a run (t527). A missing or broken file gives null. Above MAX_SIZE it is a "too big" error: a file of hundreds of MB would hang the main process,
 * and the caller decides what to do with such a file. @param {string} file
 */
function readJson(file) {
  let text;
  try { text = readSmall(file); } catch (e) { if (/** @type {any} */ (e).code === TOO_BIG) throw e; return null; }
  try { return JSON.parse(text); } catch { return null; }
}

/**
 * Whether a file is a symbolic link or leads out of its own folder (t1684): such a file is not read, otherwise the window would show a foreign file
 * outside the project. Linked folders (junctions) above it are checked by outside() and readRun. @param {string} file
 */
function linkOut(file) {
  if (fs.lstatSync(file).isSymbolicLink()) return true;
  const rel = path.relative(fs.realpathSync(path.dirname(file)), fs.realpathSync(file));
  return !rel || rel.includes(path.sep) || rel === '..' || path.isAbsolute(rel);
}

/** A description file as text; above MAX_SIZE it is a "too big" error and the file is not loaded into memory. A link is refused (t1684). @param {string} file */
function readSmall(file) {
  if (linkOut(file)) throw new Error(`файл — ссылка, не читаю: ${file}`);
  const size = fs.statSync(file).size;
  if (size > MAX_SIZE) throw Object.assign(new Error(`слишком большой: ${size} байт, предел ${MAX_SIZE}`), { code: TOO_BIG });
  return fs.readFileSync(file, 'utf8');
}

/** A description to be written: the check and the size limit of the task. The error text or ''. @param {Config} cfg @param {string} task @param {Say} [say] the error language (t1950) */
function checkSave(cfg, task, say = RU) {
  const size = Buffer.byteLength(task);
  // Start on an event (t1916) may have no repeat: then only events start it.
  return check(cfg, say) || (cfg.repeat || hasEvents(cfg) ? '' : say('auto.chk.noWhen', 'no repeat and no start event: the automation will never run'))
    || (size > MAX_SIZE ? say('auto.chk.taskBig', 'задание.md is too large: {size} bytes, limit {max}', { size, max: MAX_SIZE }) : '');
}

/**
 * The computer registry. A broken or missing file gives an empty one. A too-big one is also empty: the descriptions in folders are read but all are foreign and switched off (t2033),
 * and writing to such a registry is forbidden (regWritable), so the entries of the other automations in it are not overwritten. @param {string} dataDir @returns {Record<string, RegEntry>}
 */
function registry(dataDir) {
  let r = null;
  try { r = readJson(regFile(dataDir)); } catch {}
  if (!r || typeof r !== 'object' || Array.isArray(r)) return {};
  for (const id of Object.keys(r)) r[id] = fixDir(r[id]);
  return r;
}

/** Refuses if the registry is above MAX_SIZE (t527): it was read as empty, and a write would erase all its entries. It is called before the first changes on disk. @param {string} dataDir */
function regWritable(dataDir) {
  let size = 0;
  try { size = fs.statSync(regFile(dataDir)).size; } catch { return; }
  if (size > MAX_SIZE) throw new Error(`реестр ${regFile(dataDir)} слишком большой: ${size} байт, предел ${MAX_SIZE} — автоматизации не меняю, пока его не уменьшить или не удалить`);
}

/** @param {string} dataDir @param {Record<string, RegEntry>} reg */
function saveRegistry(dataDir, reg) {
  regWritable(dataDir);
  const text = JSON.stringify(reg, null, 2);
  // A new registry above the limit is not written (t1684): the next read would take it as empty, and writing would be forbidden.
  const size = Buffer.byteLength(text);
  if (size > MAX_SIZE) throw new Error(`реестр вышел бы ${size} байт, предел ${MAX_SIZE} — автоматизации не меняю`);
  writeAtomic(regFile(dataDir), text);
}

/** A description from a folder. @param {string} dir @param {string} project @param {Record<string, RegEntry>} reg @param {Say} [say] the language of the check error (t1950) @returns {Item} */
function readItem(dir, project, reg, say = RU) {
  const id = path.basename(dir);
  let cfg = null;
  let error = '';
  let task = '';
  let cfgText = '';
  const away = project ? outside(project, dir) || outside(project, path.join(home(project), RUNS, id)) : '';
  if (away) error = away;
  else {
    try { cfgText = readSmall(path.join(dir, 'automation.json')); cfg = JSON.parse(cfgText); error = check(cfg, say); } catch (e) { error = `automation.json не прочитан: ${e instanceof Error ? e.message : e}`; }
    try { task = readSmall(path.join(dir, 'задание.md')); } catch (e) {
      if (!error) error = /** @type {any} */ (e).code === 'ENOENT' ? 'нет задание.md' : `задание.md не прочитан: ${e instanceof Error ? e.message : e}`;
    }
  }
  const r = reg[id];
  const mine = !!r && same(r.dir, dir);
  // Outside the window (t1973): an approved hash exists but the files on disk differ. An agent mark takes priority: its "was and now" already starts from the person's version.
  const agent = !mine ? '' : agentOf(r) || (!away && driftOf(r, cfgText, task) ? 'outside' : !away && lookOf(r, cfgText) ? 'foreign' : '');
  return { id, dir, project, cfg: error ? null : cfg, raw: cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : null, task, error, on: mine && !!r.on && !agent, foreign: !mine, agent };
}

/** The description files do not match the approved hash (t1973). If there is no hash (an entry from before t1973, created by an agent), there is nothing to compare with. @param {RegEntry | undefined | null} r @param {string} cfgText @param {string} task */
function driftOf(r, cfgText, task) {
  const d = r && r.desc;
  return !!d && typeof d === 'object' && typeof d.hash === 'string' && d.hash !== descHash(cfgText, task);
}

/**
 * A batch the person on this computer has not confirmed (t2141, d1064): there is no registry entry (it came with the project folder) or the entry has no
 * approved hash. A batch pays by key, so only the screen with the price (review, then approveReview) enables it, not the switch.
 * An agent mark is its own route to the same screen. @param {RegEntry | undefined | null} r @param {string} cfgText automation.json
 */
function lookOf(r, cfgText) {
  if (r && (agentOf(r) || (r.desc && typeof r.desc === 'object' && typeof r.desc.hash === 'string'))) return false;
  try { const c = JSON.parse(cfgText); return !!c && typeof c === 'object' && c.batch !== undefined; } catch { return false; }
}

/** The agent mark in a registry entry (t1915): 'new', 'edit' or ''. @param {RegEntry | undefined | null} r @returns {'' | 'new' | 'edit'} */
function agentOf(r) {
  const a = r && r.agent;
  return a && typeof a === 'object' && (a.kind === 'new' || a.kind === 'edit') ? a.kind : '';
}

/** The folders named by an automation number inside root. @param {string} root */
function idDirs(root) {
  try { return fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && ID_RE.test(d.name)).map((d) => path.join(root, d.name)); } catch { return []; }
}

/**
 * All automations: shared ones and those from project folders. A shared one is own if its number is in the computer registry: the path is not compared, because the data folder may have been moved (t1304).
 * A shared one with no entry (put as files into the data folder outside the window, d927; the entry vanished from the registry) is foreign and switched off, like a project one (t2033).
 * @param {string} dataDir @param {string[]} projects @returns {Item[]}
 */
function list(dataDir, projects) {
  const live = projects.filter((p) => dirAlive.ok(p));
  for (const p of live) home(p); // move before reading the registry: otherwise an entry with the old path would look foreign
  const reg = registry(dataDir);
  const say = sayOf(dataDir);
  const out = idDirs(commonRoot(dataDir)).map((d) => {
    const r = reg[path.basename(d)];
    const it = readItem(d, '', reg, say);
    const agent = agentOf(r) || (it.agent === 'outside' || it.agent === 'foreign' ? it.agent : '');
    return { ...it, foreign: !r, on: !!r && !!r.on && !agent, agent };
  });
  // A dead network project: readdirSync would hold all windows for 21 s (t1300).
  for (const p of live) for (const d of idDirs(projectRoot(p))) out.push(readItem(d, p, reg, say));
  for (const it of out) DATA_OF.set(it, dataDir);
  return out;
}

/**
 * A fingerprint of what list() depends on (t2095): the registry, the live projects, the description folders, and the time and size of their files.
 * No realpath and no file reads: the watcher (events.js) re-reads the list only when the fingerprint changes, because a full read of 49 descriptions
 * held the main thread for 110-130 ms every 10 s. The fingerprint may miss a folder replaced by a link: a run reads
 * the description again anyway (find) and refuses one that is switched off or unreadable. @param {string} dataDir @param {string[]} projects
 */
function listStamp(dataDir, projects) {
  const st = (/** @type {string} */ f) => { try { const s = fs.statSync(f); return `${s.mtimeMs}:${s.size}`; } catch { return '-'; } };
  const parts = [st(regFile(dataDir))];
  const dirs = (/** @type {string} */ root) => { for (const d of idDirs(root)) parts.push(`${d}|${st(path.join(d, 'automation.json'))}|${st(path.join(d, 'задание.md'))}`); };
  dirs(commonRoot(dataDir));
  for (const p of projects) {
    if (!dirAlive.ok(p)) { parts.push(`${p}|нет`); continue; }
    parts.push(p);
    dirs(projectRoot(p));
  }
  return parts.join('\n');
}

/** A description by number from the registry: this is how a run finds it. null means the number is not in the registry or the description folder is missing. @param {string} dataDir @param {string} id */
function find(dataDir, id) {
  if (!ID_RE.test(id)) return null;
  // A shared one without an entry gives null, like a project one (t2033, d927): an agent could have put the folder into <data>\automations outside the window, and the person never saw it.
  // A run refuses with "no description" until the person presses "Enable" in the window (setOn writes the entry).
  const was = registry(dataDir)[id];
  if (was && was.project && there(was.project)) home(was.project); // move before reading the path: a registry path is converted only when the description is already in the new place
  const r = was ? registry(dataDir)[id] : null;
  if (!r || silent(r.project) || !fs.existsSync(r.dir)) return null;
  const it = readItem(r.dir, r.project || '', { [id]: r }, sayOf(dataDir));
  DATA_OF.set(it, dataDir);
  return it;
}

/**
 * The data folder a description was read from (t1973): store.update uses it to remember the hash of the approved description.
 * The window and the checks call update with a description from find or list, so no new parameter is needed in every call. @type {WeakMap<object, string>}
 */
const DATA_OF = new WeakMap();

/** A new automation: the folder, the files, a registry entry (enabled; on: false means switched off at once, as from a template t1913). @param {string} dataDir @param {{ project?: string, cfg: Config, task: string, on?: boolean, agent?: boolean }} o agent (t1915) means marked "created by an agent" and always switched off @returns {string} the number */
function create(dataDir, o) {
  const bad = checkSave(o.cfg, o.task, sayOf(dataDir)) || batchLimit(o.cfg, dataDir, sayOf(dataDir));
  if (bad) throw new Error(bad);
  if (silent(o.project || '')) throw new Error(`нет папки проекта ${o.project}`);
  if (!o.agent && o.on !== false) trusted(o.project || '');
  regWritable(dataDir);
  const id = newId();
  { const loop = chainLoop(dataDir, id, o.cfg, sayOf(dataDir)); if (loop) throw new Error(loop); } // a loop in the chain (t1916)
  const dir = path.join(o.project ? projectRoot(o.project) : commonRoot(dataDir), id);
  // If the project folder does not exist yet, mkdir creates it whole, so there can be no links inside it.
  if (o.project && fs.existsSync(o.project)) { ownPath(o.project, dir); ownPath(o.project, path.join(home(o.project), RUNS, id)); }
  folder(dir);
  writeAtomic(path.join(dir, 'automation.json'), JSON.stringify(o.cfg, null, 2));
  writeAtomic(path.join(dir, 'задание.md'), o.task);
  const reg = registry(dataDir);
  const now = new Date().toISOString();
  // Created by a person (window, template): the description is approved at once (t1973). Created by an agent: there is no hash, and "Review and enable" sets it.
  reg[id] = { dir, project: o.project || '', on: o.agent ? false : o.on !== false, ...(o.agent ? { agent: { kind: 'new', at: now, last: now, edits: 0 } } : { desc: approvedPut(dataDir, id, dir) }) };
  saveRegistry(dataDir, reg);
  return id;
}

/**
 * Changes a description: an edit by a person in the window. The hash of the approved description (t1973) is updated if the files matched it before the edit:
 * an edit in the window does not stop runs. If they were edited outside the window or have an agent mark, the hash stays and the automation waits for "was and now":
 * saving the form does not "launder" it. The data folder is dataDir or the one the description was read from (find, list).
 * @param {Item} item @param {Config} cfg @param {string} task @param {Say} [say] the error language (t1950); without it, Russian @param {string} [dataDir]
 */
function update(item, cfg, task, say = RU, dataDir = '') {
  const data = dataDir || DATA_OF.get(item) || '';
  const clean = !!data && cleanNow(data, item);
  writeDesc(item, cfg, task, say, data);
  if (clean) stampDesc(data, item);
}

/**
 * Writes the description files, without a hash (an agent edit t1915 and update). If the data folder is known, a chain closed into a loop is not written (t1916).
 * @param {Item} item @param {Config} cfg @param {string} task @param {Say} say @param {string} [dataDir]
 */
function writeDesc(item, cfg, task, say, dataDir = '') {
  const bad = checkSave(cfg, task, say) || chainLoop(dataDir || DATA_OF.get(item) || '', item.id, cfg, say) || batchLimit(cfg, dataDir || DATA_OF.get(item) || '', say);
  if (bad) throw new Error(bad);
  if (item.project) ownPath(item.project, item.dir);
  writeAtomic(path.join(item.dir, 'automation.json'), JSON.stringify(cfg, null, 2));
  writeAtomic(path.join(item.dir, 'задание.md'), task);
}

/**
 * An own entry without an agent mark, whose files on disk match the approved hash or which has no hash yet (an entry from before t1973): a new hash may be remembered.
 * It is read from disk again: the description from the window may be stale. @param {string} dataDir @param {Item} item
 */
function cleanNow(dataDir, item) {
  const r = registry(dataDir)[item.id];
  if (!r || !same(r.dir, item.dir) || agentOf(r)) return false;
  let now;
  try { now = descText(item.dir); } catch { return false; }
  return !driftOf(r, now.cfg, now.task) && !lookOf(r, now.cfg); // saving the form does not approve an unconfirmed batch (t2141)
}

/**
 * Enables on this computer (also one that came with a project folder). If the number is taken by another folder (a project copy), the folder gets a new number.
 * A batch the person has not confirmed here (t2141) is enabled only by the screen with the price: seen is the text he saw (approveReview).
 * @param {string} dataDir @param {Item} item @param {boolean} on @param {{ cfg: string, task: string }} [seen] @returns {string} the number after enabling
 */
function setOn(dataDir, item, on, seen) {
  if (on) trusted(item.project);
  if (item.project) ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  let { id, dir } = item;
  // An agent's edit (t1915): only "Review and enable" on the "was and now" screen (approveReview) enables it, not the switch.
  if (on && reg[id] && same(reg[id].dir, dir) && agentOf(reg[id])) throw new Error(sayOf(dataDir)('auto.rev.needLook', 'an agent changed this automation — review "before — after" first'));
  // Read once: what is checked is what gets approved. The folder could have been swapped after the list was shown.
  const text = seen || (on ? descText(dir) : undefined);
  if (on && !seen && text && lookOf(reg[id] && same(reg[id].dir, dir) ? reg[id] : null, text.cfg)) throw new Error(sayOf(dataDir)('auto.rev.needLookForeign', 'the batch came with the project folder — first review what it will send and what it costs'));
  // Outside the window (t1973): the same, only "Enable" on the "was and now" screen. Checked against the disk again: the description from the window may be stale.
  if (on && !seen && reg[id] && same(reg[id].dir, dir) && (item.agent === 'outside' || !cleanNow(dataDir, item))) throw new Error(sayOf(dataDir)('auto.rev.needLookOutside', 'the description was changed outside the window — review "before — after" first'));
  // A loop in the chain (t1916): a description with one is not enabled, even if the files were assembled outside the window.
  if (on && item.cfg) { const loop = chainLoop(dataDir, id, item.cfg, sayOf(dataDir)); if (loop) throw new Error(loop); }
  if (reg[id] && !same(reg[id].dir, dir)) {
    id = newId();
    const moved = path.join(path.dirname(dir), id);
    fs.renameSync(dir, moved);
    dir = moved;
  }
  // "Enable" by a person (t1973) approves the description: the hash and a snapshot. This is also where an entry without a hash, or one that came with a project folder, gets its first hash.
  reg[id] = { ...(reg[id] || {}), dir, project: item.project, on, ...(on ? { desc: approvedPut(dataDir, id, dir, text) } : {}) };
  saveRegistry(dataDir, reg);
  // Enabled by a person (t2035): the count of consecutive failures starts again, otherwise the first failure would switch the automation off again.
  if (on) failsReset(dataDir, id);
  return id;
}

/** Deletes: the description, the runs, the registry entry. One that came with a project folder (not own) loses only the description in the project folder. @param {string} dataDir @param {Item} item */
function remove(dataDir, item) {
  // Through a junction rmSync would erase a foreign folder outside the project (t523). If the project folder is already gone there is nothing to delete there, and we remove the registry entry.
  if (item.project && fs.existsSync(item.dir)) ownPath(item.project, item.dir);
  // If the registry cannot be read, the entry and the runs would be left without a description; the deletion refuses entirely (t527).
  regWritable(dataDir);
  fs.rmSync(item.dir, { recursive: true, force: true });
  const reg = registry(dataDir);
  if (reg[item.id] && same(reg[item.id].dir, item.dir)) {
    // The runs path is taken before the entry is deleted: a project automation's project comes from the entry.
    const runs = runsOf(dataDir, item.id);
    delete reg[item.id];
    saveRegistry(dataDir, reg);
    fs.rmSync(runs, { recursive: true, force: true });
    fs.rmSync(reviewDir(dataDir, item.id), { recursive: true, force: true });
    fs.rmSync(approvedDir(dataDir, item.id), { recursive: true, force: true });
  }
}

/**
 * The trash (t2109, the owner's words of 21.11: the agent not only created automations but also deleted them): kermach auto delete does not erase, it moves.
 * A project automation's description and runs go to <project>\.kermach\automations\automation-trash\<id>\ (next to automations and automation-runs, not inside them:
 * idDirs, busy and the home move walk those); a shared one goes to <data>\automation-trash\<id>\. The registry entry (the agent mark, the hash of the approved description,
 * the permissions) and the "was" snapshots always stay in the data folder: an agent can edit the project's trash, and restore must not become a way around "only a person enables".
 * After TRASH_DAYS days the cleanup erases the trash for good.
 */
const TRASH = 'automation-trash';
const TRASH_DAYS = 30;
const trashData = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(dataDir, TRASH, id);
const trashProj = (/** @type {string} */ project, /** @type {string} */ id) => path.join(home(project), TRASH, id);
/** Where the description and the runs go in the trash. @param {string} dataDir @param {string} project @param {string} id */
const trashBox = (dataDir, project, id) => (project ? trashProj(project, id) : trashData(dataDir, id));

/**
 * @typedef {{ id: string, project: string, name: string, at: string, until: string, by: string, reg: RegEntry | null, runsIn: 'data' | 'project' | '' }} TrashMeta
 */

/** Moves a folder if it exists; the answer says whether it was moved. @param {string} from @param {string} to */
function moveIf(from, to) {
  if (!fs.existsSync(from)) return false;
  folder(path.dirname(to));
  fs.renameSync(from, to);
  return true;
}

/**
 * Into the trash (t2109). If a run is in progress it refuses: its files are open, the move would fail on Windows, and the run would write into a vanished folder.
 * It also refuses if the registry cannot be read (t527) or a path in the project leads outside (t523). If the move failed, what was already moved goes back.
 * @param {string} dataDir @param {Item} item @param {string} [by] who deleted: 'agent' or 'human' @returns {TrashMeta}
 */
function trash(dataDir, item, by = 'agent') {
  const say = sayOf(dataDir);
  regWritable(dataDir);
  if (running(dataDir, item.id)) throw new Error(say('auto.trash.running', 'automation {id} has a run in progress — it cannot be deleted. Wait until it finishes, or stop it in the “Automations” window', { id: item.id }));
  const reg = registry(dataDir);
  const own = reg[item.id] && same(reg[item.id].dir, item.dir) ? reg[item.id] : null;
  const box = trashBox(dataDir, item.project, item.id);
  const meta = trashData(dataDir, item.id);
  if (fs.existsSync(meta) || fs.existsSync(box)) throw new Error(say('auto.trash.busy', 'the trash already holds an automation with number {id} — bring it back first: kermach auto restore {id}', { id: item.id }));
  const runs = own ? runsOf(dataDir, item.id) : '';
  const runsIn = !runs ? '' : same(path.dirname(runs), path.join(dataDir, RUNS)) ? 'data' : 'project';
  if (item.project) {
    ownPath(item.project, item.dir);
    ownPath(item.project, box);
    if (runsIn === 'project') ownPath(item.project, runs);
  }
  const now = new Date();
  /** @type {TrashMeta} */
  const m = {
    id: item.id, project: item.project || '', name: (item.cfg && item.cfg.name) || (item.raw && typeof item.raw.name === 'string' ? item.raw.name : '') || item.id,
    at: now.toISOString(), until: new Date(now.getTime() + TRASH_DAYS * 86400000).toISOString(), by, reg: own ? { ...own, on: false } : null, runsIn,
  };
  /** @type {[string, string][]} */
  const done = [];
  const step = (/** @type {string} */ from, /** @type {string} */ to) => { if (moveIf(from, to)) done.push([from, to]); };
  try {
    fs.mkdirSync(meta, { recursive: true });
    writeAtomic(path.join(meta, 'meta.json'), JSON.stringify(m, null, 2));
    step(item.dir, path.join(box, 'desc'));
    if (runsIn) step(runs, path.join(runsIn === 'data' ? meta : box, 'runs'));
    if (own) { step(reviewDir(dataDir, item.id), path.join(meta, 'review')); step(approvedDir(dataDir, item.id), path.join(meta, 'approved')); }
    if (own) { delete reg[item.id]; saveRegistry(dataDir, reg); }
  } catch (e) {
    for (const [from, to] of done.reverse()) { try { fs.renameSync(to, from); } catch {} }
    try { fs.rmSync(meta, { recursive: true, force: true }); } catch {}
    if (item.project) { try { fs.rmdirSync(box); } catch {} }
    throw e;
  }
  return m;
}

/** The trash description from the data folder; a broken one gives null. @param {string} dataDir @param {string} id @returns {TrashMeta | null} */
function trashMeta(dataDir, id) {
  let m = null;
  try { m = readJson(path.join(trashData(dataDir, id), 'meta.json')); } catch {}
  return m && typeof m === 'object' && m.id === id ? m : null;
}

/** Erases trash whose time has expired (t2109). A project's trash is erased only inside the project (t523). The answer is the erased numbers. @param {string} dataDir */
function trashPurge(dataDir) {
  /** @type {string[]} */
  const out = [];
  for (const d of idDirs(path.join(dataDir, TRASH))) {
    const id = path.basename(d);
    const m = trashMeta(dataDir, id);
    if (!m || !(Date.parse(m.until) < Date.now())) continue;
    if (silent(m.project)) continue; // the part in the project cannot be erased now: next time, both together
    try {
      if (m.project && fs.existsSync(m.project)) {
        const box = trashProj(m.project, id);
        ownPath(m.project, box);
        fs.rmSync(box, { recursive: true, force: true });
      }
      fs.rmSync(d, { recursive: true, force: true });
      out.push(id);
    } catch {}
  }
  return out;
}

/**
 * A project's trash (proj '' means shared ones): the newest first. Expired ones are erased first. @param {string} dataDir @param {string | null} proj null means all
 * @returns {TrashMeta[]}
 */
function trashList(dataDir, proj) {
  trashPurge(dataDir);
  /** @type {TrashMeta[]} */
  const out = [];
  for (const d of idDirs(path.join(dataDir, TRASH))) {
    const m = trashMeta(dataDir, path.basename(d));
    if (!m) continue;
    if (proj !== null && (proj ? !m.project || !same(m.project, proj) : !!m.project)) continue;
    out.push(m);
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

/**
 * Restores from the trash (t2109) switched off: the registry entry is the one that existed (the agent mark, the hash of the approved description), with on: false.
 * Where to restore is decided by the number and the project from the data folder, not from the project's trash files. If the files in the trash were edited, the hash will not match,
 * and enabling is possible only through "was and now" (t1973). If the number is already taken, it refuses.
 * @param {string} dataDir @param {string} id @returns {TrashMeta}
 */
function restore(dataDir, id) {
  const say = sayOf(dataDir);
  if (!ID_RE.test(id)) throw new Error(say('auto.trash.badId', 'an automation number like a-1234abcd is needed'));
  regWritable(dataDir);
  const m = trashMeta(dataDir, id);
  if (!m) throw new Error(say('auto.trash.none', 'there is no automation {id} in the trash. What is in the trash — kermach auto list --deleted', { id }));
  if (m.project && !there(m.project)) throw new Error(`нет папки проекта ${m.project}`);
  const meta = trashData(dataDir, id);
  const box = trashBox(dataDir, m.project, id);
  const dir = path.join(m.project ? projectRoot(m.project) : commonRoot(dataDir), id);
  const reg = registry(dataDir);
  if (reg[id] || fs.existsSync(dir)) throw new Error(say('auto.trash.taken', 'number {id} is already taken by another automation — it cannot be brought back', { id }));
  if (m.project) { ownPath(m.project, box); ownPath(m.project, dir); }
  if (!fs.existsSync(path.join(box, 'desc'))) throw new Error(say('auto.trash.lost', 'the files of automation {id} are not in the trash — nothing to bring back', { id }));
  /** @type {[string, string][]} */
  const done = [];
  const step = (/** @type {string} */ from, /** @type {string} */ to) => { if (moveIf(from, to)) done.push([from, to]); };
  try {
    step(path.join(box, 'desc'), dir);
    if (m.reg) {
      reg[id] = { ...m.reg, dir, project: m.project, on: false };
      saveRegistry(dataDir, reg);
      const runs = runsOf(dataDir, id);
      if (m.project && !same(path.dirname(runs), path.join(dataDir, RUNS))) ownPath(m.project, runs);
      step(path.join(m.runsIn === 'data' ? meta : box, 'runs'), runs);
      step(path.join(meta, 'review'), reviewDir(dataDir, id));
      step(path.join(meta, 'approved'), approvedDir(dataDir, id));
    }
  } catch (e) {
    for (const [from, to] of done.reverse()) { try { fs.renameSync(to, from); } catch {} }
    try { const r = registry(dataDir); if (r[id] && same(r[id].dir, dir)) { delete r[id]; saveRegistry(dataDir, r); } } catch {}
    throw e;
  }
  try { fs.rmSync(meta, { recursive: true, force: true }); } catch {}
  if (m.project) { try { fs.rmSync(box, { recursive: true, force: true }); } catch {} }
  return m;
}

/** The "was" of an agent's edit (t1915): <data>\automation-review\<id>\, the version the person saw. It is outside the project, so an agent cannot swap it. */
const REVIEW = 'automation-review';
const reviewDir = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(dataDir, REVIEW, id);

/**
 * The description hash, for "Review and enable" and for the check before a run (t1973): the person enables exactly what he saw.
 * Line endings are normalised to \n, as in the window's "was and now": a change of line endings alone (git autocrlf) is not an edit. @param {string} cfgText @param {string} task
 */
const descHash = (cfgText, task) => {
  const n = (/** @type {string} */ s) => String(s).replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update('auto\0').update(n(cfgText)).update('\0').update(n(task)).digest('hex');
};

/** The version approved by a person (t1973): <data>\automation-approved\<id>\, the "was" for an edit outside the window. It is outside the project, so it cannot be swapped from the project folder. */
const APPROVED = 'automation-approved';
const approvedDir = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(dataDir, APPROVED, id);

/** The description texts on disk; a missing file gives ''. @param {string} dir */
function descText(dir) {
  return { cfg: textOr(path.join(dir, 'automation.json')), task: textOr(path.join(dir, 'задание.md')) };
}

/**
 * A snapshot of the description into the approved ones, and its hash (t1973). It does not write the registry: the caller puts desc into the same registry entry.
 * @param {string} dataDir @param {string} id @param {string} dir @param {{ cfg: string, task: string }} [text] what is approved (by default, what is on disk) @returns {DescMark}
 */
function approvedPut(dataDir, id, dir, text) {
  const t = text || descText(dir);
  const snap = approvedDir(dataDir, id);
  writeAtomic(path.join(snap, 'automation.json'), t.cfg);
  writeAtomic(path.join(snap, 'задание.md'), t.task);
  return { hash: descHash(t.cfg, t.task), at: new Date().toISOString() };
}

/** Remembers what is on disk now as approved (t1973). The registry is re-read right before the write: both the window and a run write it. @param {string} dataDir @param {Item} item */
function stampDesc(dataDir, item) {
  regWritable(dataDir);
  const desc = approvedPut(dataDir, item.id, item.dir);
  const reg = registry(dataDir);
  const r = reg[item.id];
  if (!r || !same(r.dir, item.dir)) return;
  reg[item.id] = { ...r, desc };
  saveRegistry(dataDir, reg);
}

/**
 * The first hash for entries enabled before t1973 (they have no desc). The decision of card t1973: such automations do not stop;
 * the version on disk at the first window open after the update, or at the first run, whichever comes first, counts as approved.
 * An edit outside the window made before that moment cannot be told apart, as there is nothing to compare with. Reading (list, find, the kermach auto command) does not write the registry;
 * only the window at start-up and a run do. Skipped: an agent mark (the hash is set by "Review and enable"), a description error, a folder outside the project, a missing folder.
 * @param {string} dataDir @param {string} [only] a number, only this entry @returns {string[]} the numbers that got a hash
 */
function adopt(dataDir, only) {
  const reg0 = registry(dataDir);
  /** @type {Record<string, DescMark>} */
  const got = {};
  for (const id of Object.keys(reg0)) {
    if (only && id !== only) continue;
    const r = reg0[id];
    if (!ID_RE.test(id) || !r || typeof r !== 'object' || typeof r.dir !== 'string' || r.desc || agentOf(r)) continue;
    if (r.project && (!dirAlive.ok(r.project) || !fs.existsSync(r.project))) continue;
    if (!fs.existsSync(r.dir)) continue;
    const it = readItem(r.dir, r.project || '', { [id]: r });
    // A batch without a hash is not an old entry (batches are newer than t1973): only a person approves it (t2141).
    if (it.error || !it.cfg || it.agent) continue;
    try { got[id] = approvedPut(dataDir, id, r.dir); } catch { /* the snapshot was not written, so the hash comes next time */ }
  }
  const ids = Object.keys(got);
  if (!ids.length) return [];
  regWritable(dataDir);
  const reg = registry(dataDir);
  /** @type {string[]} */
  const done = [];
  for (const id of ids) {
    const r = reg[id];
    if (!r || r.desc || agentOf(r) || !same(r.dir, reg0[id].dir)) continue;
    reg[id] = { ...r, desc: got[id] };
    done.push(id);
  }
  if (done.length) saveRegistry(dataDir, reg);
  return done;
}

/** The text of a description file, or '' if there is no file. @param {string} file */
function textOr(file) {
  try { return readSmall(file); } catch (e) { if (/** @type {any} */ (e).code === 'ENOENT') return ''; throw e; }
}

/**
 * An agent's edit (t1915, item 16): kermach auto edit. The automation is switched off and the registry gets an agent mark. The "was" is written once,
 * at the first edit after the person's "yes": a second agent edit does not touch it, so the person compares against his own version.
 * If the number is taken by another folder (a project copy enabled here), it refuses: there is nowhere to put the mark.
 * @param {string} dataDir @param {Item} item @param {Config} cfg @param {string} task @returns {{ id: string, wasOn: boolean }}
 */
function agentEdit(dataDir, item, cfg, task) {
  const say = sayOf(dataDir);
  // A loop in the chain (t1916) is checked before the agent mark: a refusal must not switch the automation off and mark it "edited by an agent".
  const bad = checkSave(cfg, task, say) || chainLoop(dataDir, item.id, cfg, say) || batchLimit(cfg, dataDir, say);
  if (bad) throw new Error(bad);
  if (!item.project) throw new Error(say('auto.cli.commonNo', 'an agent does not change shared automations — only automations of its own project'));
  ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  const cur = reg[item.id];
  if (cur && !same(cur.dir, item.dir)) throw new Error(say('auto.cli.idTaken', 'number {id} belongs to another folder on this computer — edit the automation in the "Automations" window', { id: item.id }));
  const now = new Date().toISOString();
  const was = cur && agentOf(cur) ? /** @type {AgentMark} */ (cur.agent) : null;
  if (!was) {
    // The "was" snapshot is taken before the files change; the previous snapshot (no longer needed after the person's "yes") is replaced whole.
    // If there is an approved version (t1973), it is the "was": the agent may have written the files outside the command first, and then the disk no longer holds the person's version.
    const snap = reviewDir(dataDir, item.id);
    const base = approvedText(dataDir, item.id, cur) || descText(item.dir);
    fs.rmSync(snap, { recursive: true, force: true });
    writeAtomic(path.join(snap, 'automation.json'), base.cfg);
    writeAtomic(path.join(snap, 'задание.md'), base.task);
  }
  const wasOn = !!(cur && cur.on);
  // The registry first (switched off, mark), then the files: a failure between them leaves the old version switched off, not the new one switched on.
  reg[item.id] = { ...(cur || { dir: item.dir, project: item.project }), on: false, agent: was ? { ...was, last: now, edits: (was.edits || 0) + 1 } : { kind: 'edit', at: now, last: now, edits: 1 } };
  saveRegistry(dataDir, reg);
  writeDesc(item, cfg, task, say, dataDir);
  return { id: item.id, wasOn };
}

/** The approved snapshot (t1973) if its hash matches the hash in the registry; otherwise null. @param {string} dataDir @param {string} id @param {RegEntry | undefined | null} r */
function approvedText(dataDir, id, r) {
  if (!r || !r.desc || typeof r.desc.hash !== 'string') return null;
  try {
    const t = descText(approvedDir(dataDir, id));
    return descHash(t.cfg, t.task) === r.desc.hash ? t : null;
  } catch { return null; }
}

/**
 * What to show the person (t1915): null means there is no agent mark. was is the version before the agent (empty for one created by an agent), now is what is on disk,
 * hash is of now: the window passes it back to approveReview.
 * @param {string} dataDir @param {Item} item
 */
function review(dataDir, item) {
  const r = ownEntry(dataDir, item);
  if (!r && item.error) return null;
  const now = descText(item.dir);
  const hash = descHash(now.cfg, now.task);
  // A batch not confirmed here (t2141): the same screen, with an empty "was".
  if (lookOf(r, now.cfg)) return { kind: /** @type {'new' | 'edit' | 'outside' | 'foreign'} */ ('foreign'), at: '', last: '', edits: 0, was: { cfg: '', task: '' }, now, hash };
  if (!r) return null;
  const kind = agentOf(r);
  // Outside the window (t1973): the "was" is the approved snapshot; at is when the person approved it, last is when the files changed most recently.
  if (!kind) {
    if (!driftOf(r, now.cfg, now.task)) return null;
    const was = descText(approvedDir(dataDir, item.id));
    const mt = ['automation.json', 'задание.md'].map((n) => { try { return fs.statSync(path.join(item.dir, n)).mtimeMs; } catch { return 0; } });
    const last = Math.max(...mt) > 0 ? new Date(Math.max(...mt)).toISOString() : '';
    return { kind: /** @type {'new' | 'edit' | 'outside'} */ ('outside'), at: String((r.desc && r.desc.at) || ''), last, edits: 0, was, now, hash };
  }
  const a = /** @type {AgentMark} */ (r.agent);
  const was = kind === 'edit' ? descText(reviewDir(dataDir, item.id)) : { cfg: '', task: '' };
  return { kind: /** @type {'new' | 'edit' | 'outside'} */ (kind), at: String(a.at || ''), last: String(a.last || ''), edits: Number(a.edits) || 0, was, now, hash };
}

/**
 * "Review and enable" (t1915): the agent mark is removed and the automation is enabled. The hash is recomputed: if the agent edited it while the person looked, it refuses.
 * @param {string} dataDir @param {Item} item @param {string} hash @returns {string} the number: for one that came with a folder (t2141) it may be new, as with setOn
 */
function approveReview(dataDir, item, hash) {
  const say = sayOf(dataDir);
  const rv = review(dataDir, item);
  if (!rv) throw new Error(say('auto.rev.none', 'no agent changed this automation — nothing to review'));
  // rv.now is what the person saw (the hash is checked below): it becomes the approved version (t1973).
  if (rv.hash !== hash) throw new Error(say('auto.rev.changedWhile', 'the automation changed while you were reviewing it — review it again'));
  if (item.error || !item.cfg) throw new Error(item.error || say('auto.why.unread', 'the description could not be read'));
  if (rv.kind === 'foreign') return setOn(dataDir, item, true, rv.now); // t2141
  trusted(item.project);
  { const loop = chainLoop(dataDir, item.id, item.cfg, say); if (loop) throw new Error(loop); } // a loop in the chain (t1916)
  if (item.project) ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  const { agent, ...rest } = reg[item.id];
  reg[item.id] = { ...rest, on: true, desc: approvedPut(dataDir, item.id, item.dir, rv.now) };
  saveRegistry(dataDir, reg);
  failsReset(dataDir, item.id); // enabled by a person (t2035)
  fs.rmSync(reviewDir(dataDir, item.id), { recursive: true, force: true });
  return item.id;
}

/** The run folders from newest to oldest: the name is the time YYYY-MM-DD_HHMMSS, and such a name sorts like time. @param {string} dataDir @param {string} id */
function runDirs(dataDir, id) {
  try {
    return fs.readdirSync(runsOf(dataDir, id), { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}_\d{6}(-\d+)?$/.test(d.name)).map((d) => d.name).sort().reverse();
  } catch { return []; }
}

/** The runs with their results, newest first. A run without a result .json (interrupted, or in progress) has status: ''. @param {string} dataDir @param {string} id @param {number} [max] @returns {Result[]} */
function runs(dataDir, id, max = KEEP) {
  const dir = runsOf(dataDir, id);
  return runDirs(dataDir, id).slice(0, max).map((stamp) => ({ ...readResult(path.join(dir, stamp)), stamp }));
}

/**
 * A run's result from its folder. A missing or broken one gives status '' ("Interrupted"). Above MAX_SIZE (t527) it gives status error with a reason:
 * the run stays in the list and is not "Interrupted", because nothing about the run itself is known from such a file. @param {string} dir @returns {any}
 */
function readResult(dir) {
  try { return readJson(path.join(dir, 'итог.json')) || { status: '' }; } catch (e) {
    return { status: 'error', error: `итог.json не прочитан: ${e instanceof Error ? e.message : e}` };
  }
}

/** If the agent's answer is longer, the window shows only its beginning with a "truncated" note (t527). */
const ANSWER_MAX = 1024 * 1024;
/** How many paths from the result's files to check (stat) and show. */
const FILES_MAX = 200;

/** The beginning of a text file, at most max bytes: { text, size }. A missing file gives empty text. @param {string} file @param {number} max */
function readHead(file, max) {
  let fd;
  try {
    if (linkOut(file)) return { text: '', size: 0 }; // a link is not read (t1684)
    fd = fs.openSync(file, 'r');
  } catch { return { text: '', size: 0 }; }
  try {
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, max));
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const text = buf.subarray(0, n).toString('utf8');
    // If it was cut in the middle of a UTF-8 character, the incomplete last character is dropped.
    return { text: n < size ? text.replace(/�+$/, '') : text, size };
  } catch { return { text: '', size: 0 }; } finally { fs.closeSync(fd); }
}

/**
 * A run for the window (auto:run): the result, the agent's answer and the files it created. Every read has a limit (t527): the result is readResult,
 * the answer is the first ANSWER_MAX bytes with a "truncated" note, the files are the first FILES_MAX paths. @param {string} dir the run folder
 */
function readRun(dir) {
  // If the run folder is a link (junction) pointing outside, nothing is read from it (t1684).
  let away = true;
  try { const rel = path.relative(fs.realpathSync(path.dirname(dir)), fs.realpathSync(dir)); away = !rel || rel.includes(path.sep) || rel === '..' || path.isAbsolute(rel); } catch {}
  if (away) return { result: { status: 'error', error: `папка прогона — ссылка или её нет: ${dir}` }, md: '', files: [], more: 0 };
  const result = readResult(dir);
  // A run in progress (t1903): the answer .md does not exist yet, so we show the agent's text as it goes, from the progress .md file.
  const a0 = readHead(path.join(dir, 'ответ.md'), ANSWER_MAX);
  const a = a0.size || fs.existsSync(path.join(dir, 'ответ.md')) ? a0 : readHead(path.join(dir, 'ход.md'), ANSWER_MAX);
  const md = a.size > ANSWER_MAX ? `${a.text}\n\n… обрезано: показано ${Math.round(ANSWER_MAX / 1024)} КБ из ${Math.round(a.size / 1024)} КБ, весь ответ — ответ.md в папке прогона` : a.text;
  const list = Array.isArray(result.files) ? result.files.filter((/** @type {any} */ f) => typeof f === 'string') : [];
  const files = list.slice(0, FILES_MAX).map((/** @type {string} */ f) => {
    // A network path is not touched (t1684): stat on "\\server\share" sends Windows to a foreign server and holds the main process.
    let size = -1;
    if (!/^[\\/]{2}/.test(f)) try { size = fs.statSync(f).size; } catch {}
    return { path: f, size };
  });
  return { result, md, files, more: Math.max(0, list.length - FILES_MAX) };
}

/** If the registry is above MAX_SIZE, the text for the window (t527): it was read as empty, and all automations are shown as "foreign" and switched off (t2033). '' means the registry is fine. @param {string} dataDir */
function regWarn(dataDir) {
  // The registry exists but does not parse as JSON (t2057, d992): registry() treats it as empty, so all automations are foreign and switched off, and the person must know why.
  let bad = '';
  try {
    const text = fs.readFileSync(regFile(dataDir), 'utf8');
    if (text.length <= MAX_SIZE) { const r = JSON.parse(text); if (!r || typeof r !== 'object' || Array.isArray(r)) bad = sayOf(dataDir)('auto.reg.notMap', 'it is not a list of entries'); }
  } catch (e) { if (/** @type {any} */ (e).code !== 'ENOENT') bad = e instanceof Error ? e.message : String(e); }
  if (bad) return sayOf(dataDir)('auto.reg.unread', 'registry {file} could not be read ({msg}). All automations are shown as off, as if not enabled on this computer: enable the ones you need again or restore the file from a backup.', { file: regFile(dataDir), msg: bad });
  try { regWritable(dataDir); return ''; } catch (e) { return `${e instanceof Error ? e.message : e}. Все автоматизации показаны выключенными, как не включённые на этом компьютере.`; }
}

/** Whether the process is alive. EPERM means alive but foreign. @param {number} pid */
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; }
}

/**
 * Whether a run is in progress: a running.json from this computer and a live process. If there is no process, the run was interrupted and the file was left behind.
 * A foreign computer (the file came with the project folder through git) means it is not in progress: the same pid here may be any live process.
 * @param {string} dataDir @param {string} id
 */
function running(dataDir, id) {
  const c = lockState(dataDir, id);
  return c && c.state !== 'no' ? c.run : null;
}

/** The tolerance of the start-time check (d636): rounding and clock shift. */
const PID_SLACK = 5000;
/** The "process number and start time" check has already passed: the key is pid|start. While the process is alive its number goes to no one else, so we do not check again. */
const verified = new Set();
/**
 * The number belongs to another process (t2043): the key is pid|start, and the process with this number was started later than the lock. The answer does not change: a process started
 * later than the lock, and any later one with the same number, will never become the run with this start. Without the cache the window would call the shell again on every refresh.
 */
const foreign = new Set();
/**
 * The program's main process (t2043, d940): the check does not wait for the shell. The synchronous lockState() answers from the cache, and on a miss answers 'unknown'
 * and checks in the background; when the answer comes it calls this callback (the window re-reads the list). null means waiting is fine: a separate run process, the kermach command.
 * @type {(() => void) | null}
 */
let noWait = null;
/** The background checks: the key pid|start to a promise of the answer. Identical requests are merged, so a list with N locks does not start N shells on every refresh. @type {Map<string, Promise<'yes'|'no'|'unknown'>>} */
const inflight = new Map();
/** A background check could not learn the time (key to when): a retry comes no sooner than UNKNOWN_RETRY_MS, otherwise the window refresh on the answer would start the shell again. @type {Map<string, number>} */
const unknownAt = new Map();
const UNKNOWN_RETRY_MS = 30000;

/** A command that prints a process's start time. @param {number} pid @returns {{ file: string, args: string[], timeout: number }} */
function startCmd(pid) {
  if (process.platform === 'win32') {
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return { file: ps, args: ['-NoProfile', '-NonInteractive', '-Command',
      `[DateTimeOffset]::new((Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()`], timeout: 15000 };
  }
  return { file: 'ps', args: ['-o', 'etimes=', '-p', String(Number(pid))], timeout: 5000 };
}

/** The output of the startCmd command, converted to ms since 1970; 0 means unknown. @param {boolean} good exit code 0 @param {any} out */
function startOf(good, out) {
  const s = String(out || '').trim();
  if (!good) return 0;
  if (process.platform === 'win32') { const t = Number(s); return t > 0 ? t : 0; }
  return /^\d+$/.test(s) ? Date.now() - Number(s) * 1000 : 0;
}

/**
 * A process's start time, ms since 1970; 0 means it could not be learned. It waits for the shell (PowerShell, up to 15 s), so use it only outside the program's main process
 * (a run, the kermach command); the main process calls procStartAsync (t2043). A fake answer for checks is KERMACH_PROCSTART_FAKE=0 ("unknown").
 * @param {number} pid
 */
function procStart(pid) {
  if (process.env.KERMACH_PROCSTART_FAKE === '0') return 0;
  const { spawnSync } = require('child_process');
  try {
    const c = startCmd(pid);
    const r = spawnSync(c.file, c.args, { windowsHide: true, encoding: 'utf8', timeout: c.timeout });
    return startOf(r.status === 0, r.stdout);
  } catch { return 0; }
}

/** The same without the main thread waiting (t2043): the shell runs through execFile. It does not throw: a failure gives 0. @param {number} pid @returns {Promise<number>} */
function procStartAsync(pid) {
  if (process.env.KERMACH_PROCSTART_FAKE === '0') return Promise.resolve(0);
  const { execFile } = require('child_process');
  return new Promise((resolve) => {
    try {
      const c = startCmd(pid);
      execFile(c.file, c.args, { windowsHide: true, encoding: 'utf8', timeout: c.timeout }, (err, out) => resolve(startOf(!err, out)));
    } catch { resolve(0); }
  });
}

/** The check's answer from start time s, and the caches. @param {string} key @param {number} at the lock's start @param {number} s @returns {'yes'|'no'|'unknown'} */
function verdict(key, at, s) {
  if (!s) return 'unknown';
  if (s > at + PID_SLACK) { verified.delete(key); foreign.add(key); return 'no'; }
  verified.add(key);
  return 'yes';
}

/**
 * A lock without a check: a ready answer (done) or what must be checked by start time.
 * @param {string} dataDir @param {string} id @param {boolean} [fresh]
 * @returns {{ done: LockState } | { run: { pid: number, start: string, stamp: string }, key: string, at: number }}
 */
function lockHead(dataDir, id, fresh) {
  // Too big counts as broken (t527): the run is not in progress, and the run's lock (run.js, lock) treats the file as abandoned.
  let r = null;
  try { r = readJson(path.join(runsOf(dataDir, id), 'running.json')); } catch {}
  if (!r || !Number.isInteger(r.pid) || (r.host && r.host !== os.hostname()) || !alive(r.pid)) return { done: null };
  const run = { pid: r.pid, start: String(r.start || ''), stamp: String(r.stamp || '') };
  if (r.pid === process.pid) return { done: { run, state: 'yes' } };
  const key = `${r.pid}|${run.start}`;
  if (!fresh && verified.has(key)) return { done: { run, state: 'yes' } };
  if (!fresh && foreign.has(key)) return { done: { run, state: 'no' } };
  const at = Date.parse(run.start);
  if (!at) return { done: { run, state: 'no' } };
  return { run, key, at };
}

/** A check with the cache through a background shell; identical keys are merged. @param {{ run: { pid: number }, key: string, at: number }} h */
function lookup(h) {
  let p = inflight.get(h.key);
  if (!p) {
    p = procStartAsync(h.run.pid).then((s) => {
      const st = verdict(h.key, h.at, s);
      if (st === 'unknown') unknownAt.set(h.key, Date.now()); else unknownAt.delete(h.key);
      return st;
    }).finally(() => inflight.delete(h.key));
    inflight.set(h.key, p);
  }
  return p;
}

/**
 * @typedef {{ run: { pid: number, start: string, stamp: string }, state: 'yes'|'no'|'unknown' } | null} LockState
 */

/**
 * A run's lock with a process-number check (t1940, d636): Windows hands out numbers again, and the number in the lock of a dead run may belong to a foreign program.
 * start in the lock is written by the run after it starts, so our process started no later than start (+5 s); a foreign one started later.
 * The answer: null means there is no lock, it belongs to another computer, or the process is dead; otherwise run and state: 'yes' is our run; 'no' means the number belongs to another process;
 * 'unknown' means the start time cannot be learned. For running(), 'unknown' counts as in progress (a second run next to a live one would be a second payment); "Stop" kills only 'yes'.
 * fresh means without the cache: for "Stop". The cache remembers the pid|start pair, not the process itself: the run may have died after the check and given up its number.
 * In the main process (noWait, t2043) it does not wait for the shell: a cache miss gives 'unknown' now and a background check; the exact answer is lockStateAsync.
 * @param {string} dataDir @param {string} id @param {boolean} [fresh]
 * @returns {LockState}
 */
function lockState(dataDir, id, fresh) {
  const h = lockHead(dataDir, id, fresh);
  if ('done' in h) return h.done;
  if (noWait) {
    const u = unknownAt.get(h.key);
    if (!inflight.has(h.key) && !(u && Date.now() - u < UNKNOWN_RETRY_MS)) {
      lookup(h).then(() => { if (noWait) noWait(); }, () => {});
    }
    return { run: h.run, state: 'unknown' };
  }
  return { run: h.run, state: verdict(h.key, h.at, procStart(h.run.pid)) };
}

/**
 * lockState without the main thread waiting (t2043): the shell runs in the background and the answer is a promise. fresh bypasses the cache and any check already in flight.
 * @param {string} dataDir @param {string} id @param {boolean} [fresh] @returns {Promise<LockState>}
 */
async function lockStateAsync(dataDir, id, fresh) {
  const h = lockHead(dataDir, id, fresh);
  if ('done' in h) return h.done;
  const state = fresh ? verdict(h.key, h.at, await procStartAsync(h.run.pid)) : await lookup(h);
  return { run: h.run, state };
}

/** running() without the main thread waiting (t2043). @param {string} dataDir @param {string} id */
async function runningAsync(dataDir, id) {
  const c = await lockStateAsync(dataDir, id);
  return c && c.state !== 'no' ? c.run : null;
}

/**
 * Switches on main-process mode (t2043): the synchronous running(), lockState() and state() no longer wait for the shell.
 * onSettled is called when a background check finishes (the window re-reads the list). @param {() => void} onSettled
 */
function mainProcess(onSettled) { noWait = onSettled; }

/** The state for the list: running now, the last run, whether there is an unseen one. @param {string} dataDir @param {string} id */
function state(dataDir, id) {
  const now = running(dataDir, id);
  const last = runs(dataDir, id, 2).find((r) => !now || r.stamp !== now.stamp) || null;
  const seen = (registry(dataDir)[id] || {}).seen || '';
  const newest = runDirs(dataDir, id)[0] || '';
  return { running: now, last, unseen: !!newest && newest > seen && (!now || newest !== now.stamp) };
}

/** Marks runs up to and including stamp as seen; the answer says whether the mark changed (t1903). @param {string} dataDir @param {string} id @param {string} stamp */
function markSeen(dataDir, id, stamp) {
  const reg = registry(dataDir);
  if (!reg[id] || (reg[id].seen || '') >= stamp) return false;
  reg[id].seen = stamp;
  saveRegistry(dataDir, reg);
  return true;
}

/**
 * The number of failures in a row after which an automation switches itself off (t2035): otherwise a failure that costs nothing (claude on a key fails
 * before its first answer, $0, t1970) repeats on schedule without end, and the person gets only a stream of identical notifications.
 */
const FAILS_STOP = 3;
/** The counter of failures in a row (t2035) lives in the runs folder: each run is a separate process. The file name is Russian. */
const FAILS_FILE = 'сбои-подряд.json';

/**
 * @typedef {{ n: number, stamp?: string, error?: string, stopped?: { at: string, n: number, stamp: string, error: string } }} Fails
 * The counter of failures in a row; stopped is when and why the automation switched itself off (until a person enables it).
 */

/** The counter of failures in a row; a missing or broken file means zero. @param {string} dataDir @param {string} id @returns {Fails} */
function fails(dataDir, id) {
  try {
    const f = readJson(path.join(runsOf(dataDir, id), FAILS_FILE));
    if (f && typeof f === 'object' && Number.isInteger(f.n) && f.n >= 0) return f;
  } catch {}
  return { n: 0 };
}

/**
 * A run's result into the counter (t2035): an error adds one, a success (done) resets to zero; other results (a skip, a refusal before start,
 * "Stop", a stop by time or by limit) leave the counter unchanged. The answer is the counter after writing.
 * @param {string} dataDir @param {string} id @param {string} status @param {string} stamp @param {string} [error] @returns {Fails}
 */
function failCount(dataDir, id, status, stamp, error = '') {
  const was = fails(dataDir, id);
  if (status !== 'error' && status !== 'done') return was;
  // A success after self-switch-off (the person pressed "Run now") means the switch-off mark is no longer needed.
  const now = status === 'error' ? { ...was, n: was.n + 1, stamp, error } : { n: 0 };
  writeAtomic(path.join(runsOf(dataDir, id), FAILS_FILE), JSON.stringify(now, null, 2));
  return now;
}

/**
 * Switches off after failures in a row (t2035): on: false in the registry, the counter starts from zero, and the reason goes into stopped. The run switches off the Scheduler task.
 * The answer says whether it was enabled: one switched off by a person is not touched.
 * @param {string} dataDir @param {string} id @param {{ n: number, stamp: string, error: string }} why @returns {boolean}
 */
function autoStop(dataDir, id, why) {
  regWritable(dataDir);
  const reg = registry(dataDir);
  if (!reg[id] || !reg[id].on) return false;
  reg[id] = { ...reg[id], on: false };
  saveRegistry(dataDir, reg);
  writeAtomic(path.join(runsOf(dataDir, id), FAILS_FILE), JSON.stringify({ n: 0, stopped: { at: new Date().toISOString(), ...why } }, null, 2));
  return true;
}

/** A person enabled it (t2035): failures before enabling are not counted. @param {string} dataDir @param {string} id */
function failsReset(dataDir, id) {
  try { fs.rmSync(path.join(runsOf(dataDir, id), FAILS_FILE), { force: true }); } catch {}
}

/**
 * Deletes old runs beyond keep; it does not touch the work folder or running.json. The repeats of a refusal about a folder that is not trusted go first,
 * all but the newest run: there is nothing in them, and on a schedule they would push out the runs with answers. @param {string} dataDir @param {string} id @param {number} [keep]
 */
function prune(dataDir, id, keep = KEEP) {
  const dir = runsOf(dataDir, id);
  const old = runDirs(dataDir, id).reverse();
  const over = old.length - keep;
  if (over <= 0) return;
  const isRepeat = (/** @type {string} */ stamp) => { const r = readResult(path.join(dir, stamp)); return !!r.muted && !!r.folderState; };
  const gone = new Set(old.slice(0, -1).filter(isRepeat).slice(0, over));
  for (const stamp of old) if (gone.size < over) gone.add(stamp);
  for (const stamp of gone) fs.rmSync(path.join(dir, stamp), { recursive: true, force: true });
}

/**
 * Where the script file is (t1911): a name without a folder is in the description folder (run.js next to automation.json); a full path is used as is;
 * a path with folders is relative to the project folder (for a shared automation, to the description folder). @param {Item} item @param {string} file
 */
function scriptPath(item, file) {
  const f = file.trim();
  if (!/[\\/]/.test(f)) return path.join(item.dir, f);
  if (path.isAbsolute(f)) return path.resolve(f);
  return path.resolve(item.project || item.dir, f);
}

/** The script file of the automation by its description, '' for a command and for none. Nothing is read. @param {Item} item */
const scriptAt = (item) => {
  const s = item.cfg && item.cfg.script;
  return s && typeof s.command !== 'string' ? scriptPath(item, String(s.file || '')) : '';
};

/** Whether a file lies inside a folder; on Windows, case-insensitively (t1948). @param {string} dir @param {string} file */
function scriptInside(dir, file) {
  if (!dir) return false;
  const norm = (/** @type {string} */ x) => (process.platform === 'win32' ? path.resolve(x).toLowerCase() : path.resolve(x));
  const rel = path.relative(norm(dir), norm(file));
  // A folder named "..name" inside the project is inside; only ".." and "..\..." lead outside.
  return !!rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * The automation script, its hash and its bytes (t1911, t1948). The file is read once: the hash and the bytes to run come from one read.
 * @param {Item} item @param {Say} [say] the error language (t1950): the error goes to the window, the history, the answer and Telegram
 */
function readScript(item, say = RU) {
  const s = item && item.cfg && item.cfg.script;
  if (!s) return null;
  // The "script, then agent" combination (t2057, d900): the agent flag is part of the hash, so enabling the agent after a "yes" to a script without one needs a new "yes".
  // Without the agent the hash is unchanged: "yes" answers already given for such scripts stay valid.
  const tail = s.agent === true ? '\0agent' : '';
  const sha = (/** @type {(string | Buffer)[]} */ ...parts) => { const h = crypto.createHash('sha256'); for (const p of parts) h.update(p); if (tail) h.update(tail); return h.digest('hex'); };
  /** @type {Buffer | null} */
  const none = null;
  if (typeof s.command === 'string') {
    const text = s.command.trim();
    return { kind: /** @type {'file' | 'command'} */ ('command'), runner: 'cmd', path: '', text, hash: sha('command\0', text), error: '', outside: false, net: netOf(text), bytes: none };
  }
  const file = scriptPath(item, String(s.file || ''));
  const runner = /** @type {Record<string, string>} */ (SCRIPT_EXT)[path.extname(file).toLowerCase()] || '';
  // Outside the project (t1948, the decision on question 1 of review f75): such a path is allowed, but the "Yes" screen says the file is outside the project.
  const outside = !scriptInside(item.project || '', file) && !scriptInside(item.dir, file);
  const base = { kind: /** @type {'file' | 'command'} */ ('file'), runner, path: file, text: '', hash: '', outside, net: /** @type {string[]} */ ([]), bytes: none };
  if (!fs.existsSync(file)) return { ...base, error: say('auto.scr.noFile', 'script file not found: {file}', { file }) };
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return { ...base, error: say('auto.scr.link', 'the script file is a link, not running it: {file}', { file }) };
    const size = fs.statSync(file).size;
    if (size > MAX_SIZE) return { ...base, error: say('auto.scr.big', 'the script file is too large: {size} bytes, limit {max}', { size, max: MAX_SIZE }) };
    const buf = fs.readFileSync(file);
    if (buf.length > MAX_SIZE) return { ...base, error: say('auto.scr.big', 'the script file is too large: {size} bytes, limit {max}', { size: buf.length, max: MAX_SIZE }) };
    return { ...base, text: buf.toString('utf8'), hash: sha(`file\0${runner}\0${file.toLowerCase()}\0`, buf), error: '', net: netOf(buf), bytes: buf };
  } catch (e) { return { ...base, error: say('auto.scr.unread', 'the script file could not be read: {msg}', { msg: e instanceof Error ? e.message : String(e) }) }; }
}

/**
 * The automation script and its hash (t1911). null means an automation without a script. error means the file is missing, is a link, or is larger than MAX_SIZE.
 * The hash is sha256 of the launch kind, the full path and the file bytes (for a command, of its text): if the path, the file or the command changes, the "yes" is void.
 * outside means the file is outside the project folder and the description folder (t1948). net is the network commands in the text (t2034, netOf): if there are any, a red "yes" is needed.
 * @param {Item} item @param {Say} [say] the error language (t1950)
 * @returns {{ kind: 'file' | 'command', runner: string, path: string, text: string, hash: string, error: string, outside: boolean, net: string[] } | null}
 */
function scriptOf(item, say = RU) {
  const r = readScript(item, say);
  if (!r) return null;
  const { bytes, ...sc } = r;
  return sc;
}

/**
 * Whether the script may run (t1911): code ok means the person said "yes" to exactly this file; none means there was no "yes" yet; changed means the file or command
 * changed after the "yes"; bad means the file was not read (error); net means a "yes" for this text exists but it is the ordinary one, and the text has network commands (t2034):
 * a separate red "yes" is needed (entries from before t2034 too). One that came with a project folder has no "yes": the registry entry with this number is foreign.
 * @param {string} dataDir @param {Item} item
 */
function scriptState(dataDir, item) {
  const r = scriptRun(dataDir, item);
  if (!r) return null;
  const { bytes, ...st } = r;
  return st;
}

/**
 * The same as scriptState, plus the bytes the hash was computed from (t1948). A run starts a copy of them, not the file on disk:
 * a file swapped after the hash check does not run without a new "yes". bytes exist only for a file with code ok.
 * @param {string} dataDir @param {Item} item
 */
function scriptRun(dataDir, item) {
  const sc = readScript(item, sayOf(dataDir));
  if (!sc) return null;
  const r = registry(dataDir)[item.id];
  const approved = r && same(r.dir, item.dir) && r.script && typeof r.script.hash === 'string' ? r.script.hash : '';
  // The red "yes" (t2034) is net in the registry entry: the hash of the same text it was given for. An ordinary "yes" for a network script gives code net.
  const red = !sc.net.length || (!!r && !!r.script && r.script.net === approved);
  const code = sc.error ? 'bad' : !approved ? 'none' : approved !== sc.hash ? 'changed' : !red ? 'net' : 'ok';
  return { ...sc, bytes: code === 'ok' ? sc.bytes : null, code, approved, at: approved && r && r.script ? String(r.script.at || '') : '' };
}

/**
 * The person's "yes" to a script (t1911): the hash he saw in the window goes into the computer registry. The main process recomputes the hash:
 * if the file changed while the person read, it refuses and he must look again. One that came with a project folder is enabled on this computer first.
 * net (t2034) is the network commands the person saw on the red screen. The main process finds them in the text itself (netOf) and does not trust the window:
 * if the text has a network command that is not in net, it refuses; without net a network script gets no "yes". The red "yes" is script.net = the hash.
 * @param {string} dataDir @param {Item} item @param {string} hash @param {string[]} [net]
 */
function approveScript(dataDir, item, hash, net) {
  const say = sayOf(dataDir);
  if (item.foreign) throw new Error(say('auto.scr.foreign', 'the automation came with the project folder — enable it on this computer first'));
  const sc = scriptOf(item, say);
  if (!sc) throw new Error(say('auto.scr.none', 'the automation has no script'));
  if (sc.error) throw new Error(sc.error);
  if (sc.hash !== hash) throw new Error(say('auto.scr.changedWhile', 'the script changed while you were reviewing it — review it again'));
  const seen = Array.isArray(net) ? net.map((w) => String(w).toLowerCase()) : [];
  if (sc.net.some((w) => !seen.includes(w))) throw new Error(say('auto.scr.netRed', 'the script contains commands that go to the network ({list}) — allow it on the red screen in the "Automations" window', { list: sc.net.join(', ') }));
  if (item.project) ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  const was = reg[item.id] && same(reg[item.id].dir, item.dir) ? reg[item.id] : { dir: item.dir, project: item.project, on: item.on };
  reg[item.id] = { ...was, script: { hash, at: new Date().toISOString(), ...(sc.net.length ? { net: hash } : {}) } };
  saveRegistry(dataDir, reg);
}

/** The claude settings folder: CLAUDE_CONFIG_DIR, otherwise ~\.claude, where claude also looks for the person's skills. */
const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

/**
 * Where to look for a skill (t1912, item 18), in claude's order: the person's skills before the project's. Only these two folders: the skill name
 * is checked by SKILL_RE, so the path built from it cannot escape. @param {Item} item @param {string} name
 */
function skillPlaces(item, name) {
  return [path.join(claudeHome(), 'skills', name, 'SKILL.md')].concat(item.project ? [path.join(item.project, '.claude', 'skills', name, 'SKILL.md')] : []);
}

/**
 * A skill by name: the path, the text, the hash and the bytes from one read (like readScript). Only SKILL.md goes to the model: the skill's neighbouring files
 * are not given to the run. The hash is sha256 of the full path and the bytes: if the skill changed or was found in another folder, the "yes" is void.
 * @param {Item} item @param {string} name @param {Say} [say]
 */
function readSkill(item, name, say = RU) {
  const places = skillPlaces(item, name);
  const file = places.find((f) => fs.existsSync(f)) || '';
  const base = { name, path: file, text: '', hash: '', bytes: /** @type {Buffer | null} */ (null) };
  if (!file) return { ...base, error: say('auto.skill.noFile', 'skill "{name}" not found: no {list}', { name, list: places.join(', ') }) };
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return { ...base, error: say('auto.skill.link', 'SKILL.md of skill "{name}" is a link, not reading it: {file}', { name, file }) };
    const buf = fs.readFileSync(file);
    if (buf.length > MAX_SIZE) return { ...base, error: say('auto.skill.big', 'skill "{name}" is too large: {size} bytes, limit {max}', { name, size: buf.length, max: MAX_SIZE }) };
    const h = crypto.createHash('sha256').update(`skill\0${file.toLowerCase()}\0`).update(buf);
    // The neighbouring files of the skill folder (t2057, d928): SKILL.md may tell the run to read them, and the run has Read. Any edit to them needs a new "yes".
    // A skill made of SKILL.md alone gives the old hash: "yes" answers already given for such skills stay valid.
    const side = skillSide(path.dirname(file), say);
    if (side.error) return { ...base, error: say('auto.skill.unread', 'skill "{name}" could not be read: {msg}', { name, msg: side.error }) };
    for (const f of side.files) h.update(`\0side\0${f.rel.toLowerCase()}\0`).update(f.buf);
    return { ...base, text: buf.toString('utf8'), hash: h.digest('hex'), error: '', bytes: buf };
  } catch (e) { return { ...base, error: say('auto.skill.unread', 'skill "{name}" could not be read: {msg}', { name, msg: e instanceof Error ? e.message : String(e) }) }; }
}

/** How many neighbouring skill files go into the hash (t2057) and their total byte limit: above that the skill counts as unread and no "yes" can be given. */
const SKILL_SIDE_MAX = 200;
const SKILL_SIDE_BYTES = 4 * MAX_SIZE;

/**
 * The neighbouring files of a skill folder, except SKILL.md in its root (t2057, d928), in path order. A link inside the folder is an error:
 * through it an agent could swap a file outside the folder. @param {string} dir @param {Say} [say] @returns {{ files: { rel: string, buf: Buffer }[], error: string }}
 */
function skillSide(dir, say = RU) {
  /** @type {{ rel: string, buf: Buffer }[]} */
  const files = [];
  let bytes = 0;
  /** @param {string} rel @returns {string} */
  const walk = (rel) => {
    const ents = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (!rel && e.name.toLowerCase() === 'skill.md') continue;
      if (e.isSymbolicLink()) return say('auto.skill.sideLink', 'the skill folder contains a link {file}', { file: r });
      if (e.isDirectory()) { const w = walk(r); if (w) return w; continue; }
      if (!e.isFile()) continue;
      if (files.length >= SKILL_SIDE_MAX) return say('auto.skill.sideMany', 'the skill folder has more than {max} files', { max: SKILL_SIDE_MAX });
      const buf = fs.readFileSync(path.join(dir, r));
      bytes += buf.length;
      if (bytes > SKILL_SIDE_BYTES) return say('auto.skill.sideBig', 'the skill folder files exceed {max} bytes', { max: SKILL_SIDE_BYTES });
      files.push({ rel: r, buf });
    }
    return '';
  };
  try { const error = walk(''); return { files: error ? [] : files, error }; } catch (e) { return { files: [], error: e instanceof Error ? e.message : String(e) }; }
}

/** An automation's own registry entry, or null (one that came with a project folder is foreign). @param {string} dataDir @param {Item} item */
function ownEntry(dataDir, item) {
  const r = registry(dataDir)[item.id];
  return r && same(r.dir, item.dir) ? r : null;
}

/**
 * The automation's permissions that need the person's "yes" (t1912, item 18): skills by name and commands from commands that act outside the computer.
 * Each has a code: ok means there is a "yes"; none means there was none; changed means the skill changed after the "yes"; bad means the skill was not found or not read.
 * ok means everything is allowed. null means there is nothing to allow. For codex it is null: check gives it no skills, and its command list has no effect (run.js codexFlags).
 * A skill's bytes exist only with code ok: the run puts exactly them into the task.
 * @param {string} dataDir @param {Item} item
 */
function permsRun(dataDir, item) {
  const cfg = item && item.cfg;
  if (!cfg || cfg.agent === 'codex') return null;
  const names = Array.isArray(cfg.skills) ? cfg.skills : [];
  const cmds = (cfg.commands || []).map((c) => c.trim()).filter((c) => externalFor(c, cfg));
  if (!names.length && !cmds.length) return null;
  const say = sayOf(dataDir);
  const r = ownEntry(dataDir, item);
  const skills = names.map((n) => {
    const sk = readSkill(item, n, say);
    const a = r && r.skills && Object.prototype.hasOwnProperty.call(r.skills, n) && r.skills[n] && typeof r.skills[n].hash === 'string' ? r.skills[n] : null;
    const code = sk.error ? 'bad' : !a ? 'none' : a.hash !== sk.hash ? 'changed' : 'ok';
    return { ...sk, bytes: code === 'ok' ? sk.bytes : null, code, approved: a ? a.hash : '', at: a ? String(a.at || '') : '' };
  });
  const said = r && Array.isArray(r.external) ? r.external : [];
  const external = cmds.map((cmd) => {
    const a = said.find((/** @type {any} */ x) => x && x.cmd === cmd);
    return { cmd, kind: externalFor(cmd, cfg), code: a ? 'ok' : 'none', at: a ? String(a.at || '') : '' };
  });
  return { skills, external, ok: skills.every((s) => s.code === 'ok') && external.every((x) => x.code === 'ok') };
}

/**
 * A network watched folder (t2087): an events.folder.path that begins with two slashes (\\server\folder, //server/folder, \\?\UNC, \??\UNC).
 * Even looking at it is a call to a foreign server (Windows hands it the sign-in data), so watching takes it only after a separate red "yes",
 * like an address in commands ('address'). The "yes" is the same external list of the registry with the exact path text. The answer is the path or ''. @param {Config | null | undefined} cfg
 */
function netFolderOf(cfg) {
  const f = cfg && cfg.events && cfg.events.folder;
  const p = f && typeof f.path === 'string' ? f.path.trim() : '';
  return p && /^[\\/]{2}/.test(p) ? p : '';
}

/**
 * The network watched folder and the "yes" for it (t2087): null means the folder is not a network one; otherwise { cmd: the path, kind: 'address', code: ok | none, at }.
 * @param {string} dataDir @param {Item} item
 */
function netFolderState(dataDir, item) {
  const p = netFolderOf(item && item.cfg);
  if (!p) return null;
  const r = ownEntry(dataDir, item);
  const a = r && Array.isArray(r.external) ? r.external.find((/** @type {any} */ x) => x && x.cmd === p) : null;
  return { cmd: p, kind: 'address', code: a ? 'ok' : 'none', at: a ? String(a.at || '') : '' };
}

/**
 * The same as permsRun, without the skills' bytes: for the window. A network watched folder (t2087) is one more external row with its own "yes";
 * permsRun does not have it: a run does not look at the folder, and the watcher asks netFolderState itself. @param {string} dataDir @param {Item} item
 */
function permsState(dataDir, item) {
  const p = permsRun(dataDir, item);
  const nf = netFolderState(dataDir, item);
  if (!p && !nf) return null;
  const base = p ? { ...p, skills: p.skills.map(({ bytes, ...s }) => s) } : { skills: [], external: [], ok: true };
  return nf ? { ...base, external: [...base.external, nf], ok: base.ok && nf.code === 'ok' } : base;
}

/** The registry entry for a "yes": the own one, or a new one with the current state. One that came with a project folder must be enabled here first. @param {string} dataDir @param {Item} item @param {Say} say */
function approveBase(dataDir, item, say) {
  if (item.foreign) throw new Error(say('auto.scr.foreign', 'the automation came with the project folder — enable it on this computer first'));
  if (item.project) ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  const was = reg[item.id] && same(reg[item.id].dir, item.dir) ? reg[item.id] : { dir: item.dir, project: item.project, on: item.on };
  return { reg, was };
}

/**
 * The person's "yes" to a skill (t1912): the hash of what he saw goes into the computer registry. The hash is recomputed: if the skill changed while the person read, it refuses.
 * @param {string} dataDir @param {Item} item @param {string} name @param {string} hash
 */
function approveSkill(dataDir, item, name, hash) {
  const say = sayOf(dataDir);
  const names = item.cfg && Array.isArray(item.cfg.skills) ? item.cfg.skills : [];
  if (!names.includes(name)) throw new Error(say('auto.skill.notListed', 'skill "{name}" is not in the automation settings', { name }));
  const sk = readSkill(item, name, say);
  if (sk.error) throw new Error(sk.error);
  if (sk.hash !== hash) throw new Error(say('auto.skill.changedWhile', 'the skill changed while you were viewing it — review it again'));
  const { reg, was } = approveBase(dataDir, item, say);
  reg[item.id] = { ...was, skills: { ...(was.skills || {}), [name]: { hash, at: new Date().toISOString() } } };
  saveRegistry(dataDir, reg);
}

/**
 * The person's "yes" to one command that acts outside the computer (t1912): the exact command text goes into the computer registry. A different text needs a new "yes".
 * @param {string} dataDir @param {Item} item @param {string} cmd
 */
function approveExternal(dataDir, item, cmd) {
  const say = sayOf(dataDir);
  const c = String(cmd || '').trim();
  const cmds = item.cfg && Array.isArray(item.cfg.commands) ? item.cfg.commands.map((x) => x.trim()) : [];
  const net = netFolderOf(item.cfg);
  if (!c || !((cmds.includes(c) && externalFor(c, item.cfg)) || (net && c === net))) throw new Error(say('auto.ext.notListed', 'command "{cmd}" is not among the automation commands that act outside the computer', { cmd: c }));
  const { reg, was } = approveBase(dataDir, item, say);
  const list = (Array.isArray(was.external) ? was.external : []).filter((/** @type {any} */ x) => x && x.cmd !== c);
  reg[item.id] = { ...was, external: [...list, { cmd: c, at: new Date().toISOString() }] };
  saveRegistry(dataDir, reg);
}

module.exports = {
  externalOf, externalFor, SKILL_RE, SKILLS_MAX, skillPlaces, readSkill, permsRun, permsState, netFolderOf, netFolderState, approveSkill, approveExternal,
  sayOf, SCRIPT_EXT, checkScript, checkSites, normSite, siteOk, SITES_MAX, scriptPath, scriptAt, scriptOf, scriptState, scriptRun, approveScript, NET_CMDS, netOf,
  EVENTS, BOARD_EVENTS, PER_HOUR, WAIT_HOURS, AFTER_MAX, checkEvents, hasEvents, chainLoop, FOLDER_KEYS, checkFolder, maskParts, maskHit,
  RUNS, KEEP, MAX_SIZE, ID_RE, MODELS, AGENTS, PAYS, CODEX_MODEL_RE, KINDS, check, checkRepeat, nextRun, readJson, newId, commonRoot, projectRoot, home, OLD_HOME, runsOf, folder, append, createOnce, workOf, writeAtomic,
  REVIEW, agentEdit, review, approveReview, APPROVED, adopt, descHash,
  registry, saveRegistry, list, listStamp, find, create, update, setOn, remove, trash, restore, trashList, trashPurge, trashMeta, TRASH, TRASH_DAYS, runDirs, runs, readResult, readRun, regWarn, running, lockState, state, markSeen, prune,
  runningAsync, lockStateAsync, mainProcess,
  FAILS_STOP, FAILS_FILE, fails, failCount, autoStop, failsReset,
  BATCH_KEYS, BATCH_RECIPES, BATCH_MODELS, BATCH_NOT, checkBatch, batchLimit, lastRun,
};
