// @ts-check
// Automations (t252): Windows Task Scheduler tasks. A task comes only from XML, because schtasks /Create has no switch for a missed start
// (spikes\t252-auto\DESIGN.md item 3, probes spikes\t252-auto\design\). The task name is Kermach\<number>, the command is the program with --automation <number>.
// Before t1305 the tasks lived in the TERMINALUS folder; app.js moves them at start (copyOld, then drop of the old one).
// KERMACH_SCHTASKS is the path to a replacement for schtasks (a .js file is run by the same exe as Node): the t252-auto check sets it, and a person may set it too.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
/** A program variable: KERMACH_<name>, or TERMINALUS_<name> if absent, from before t1307 (platform.envOf). @param {string} n */
const ENV = (n) => require('../../daemon/platform').envOf(process.env, n);

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const esc = (/** @type {string} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The XML trigger for a repeat. A time without a zone is local time. The formula matches store.nextRun. @param {import('./store').Repeat} r @param {string} today YYYY-MM-DD */
function trigger(r, today) {
  const start = `<StartBoundary>${r.date || today}T${r.time}:00</StartBoundary><Enabled>true</Enabled>`;
  if (r.kind === 'once') return `<TimeTrigger>${start}</TimeTrigger>`;
  if (r.kind === 'hours') return `<TimeTrigger><Repetition><Interval>PT${r.hours}H</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>${start}</TimeTrigger>`;
  if (r.kind === 'daily') return `<CalendarTrigger>${start}<ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>`;
  const days = r.kind === 'weekdays' ? DAYS.slice(1, 6) : [DAYS[/** @type {number} */ (r.day)]];
  return `<CalendarTrigger>${start}<ScheduleByWeek><DaysOfWeek>${days.map((d) => `<${d} />`).join('')}</DaysOfWeek><WeeksInterval>1</WeeksInterval></ScheduleByWeek></CalendarTrigger>`;
}

/**
 * The task XML text. Battery: by default the Scheduler does not start a task off mains power and stops it when the power is lost, so both are set to false.
 * ExecutionTimeLimit is 40 minutes: the wrapper itself stops claude after 30.
 * @param {{ id: string, exe: string, args: string[], repeat: import('./store').Repeat, catchUp: boolean, enabled: boolean, today: string }} o
 */
function taskXml(o) {
  const args = argLine(o);
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>${description(o.id)}</Description></RegistrationInfo>
  <Triggers>${trigger(o.repeat, o.today)}</Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>${o.catchUp ? 'true' : 'false'}</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>${o.enabled ? 'true' : 'false'}</Enabled>
    <Hidden>false</Hidden>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT40M</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>${esc(o.exe)}</Command><Arguments>${esc(args)}</Arguments></Exec></Actions>
</Task>
`;
}

/** The task folder in the Scheduler and the old one, from before t1305. */
const FOLDER = 'Kermach';
const OLD_FOLDER = 'TERMINALUS';
const description = (/** @type {string} */ id) => `Kermach: автоматизация ${esc(id)}`;
const taskName = (/** @type {string} */ id, folder = FOLDER) => `${folder}\\${id}`;

/**
 * @typedef {(file: string, args: string[], opts: object) => Promise<{ err: any, stdout: string, stderr: string }>} Run
 * @typedef {{ code: number, out: string }} Answer
 */

/** Runs in this same thread, when no launch thread is passed (plain node, checks). @type {Run} */
const here = (file, args, opts) => new Promise((resolve) => {
  execFile(file, args, { ...opts, encoding: 'utf8' }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
});

/** The schtasks switches that change the Scheduler. /Query (read) is always allowed. */
const WRITES = new Set(['/create', '/delete', '/change', '/run', '/end']);
/**
 * The program runs from src, as electron.exe from node_modules (probes, d897). Its tasks would land in the per-user shared folder \Kermach\
 * with the command "electron.exe probe-path": the Scheduler does not separate data folders. The test is execPath, not app.isPackaged:
 * cli.js and run.js also run under ELECTRON_RUN_AS_NODE, where there is no app. A plain node.exe (kermach from a console) is not a probe and is allowed.
 */
const fromSource = () => /[\\/]node_modules[\\/]electron[\\/]dist[\\/]/i.test(process.execPath);

/**
 * Calls schtasks. Returns { code, out }; code -1 means it did not start or did not finish in time.
 * t450: it used to be spawnSync, so the main process stood still for the whole schtasks run (44–77 ms for /Query, up to 20 s if the Scheduler does not answer).
 * @param {string[]} args @param {Run} [run] how to launch; app.js passes the launch thread (main\exec-worker.js) so the windows do not freeze
 * @returns {Promise<Answer>}
 */
async function schtasks(args, run = here) {
  const alt = ENV('SCHTASKS');
  // Channel "next" (plan 5.3): Task Scheduler folder \Kermach is shared by all builds of one user, so the experimental
  // build never reads or changes it. Automations stay visible but cannot be scheduled there.
  if (!alt && require('../../daemon/protocol').CHANNEL === 'next') return { code: -1, out: 'automations are off in the Kermach-Next build' };
  if (!alt && fromSource() && WRITES.has(String(args[0] || '').toLowerCase())) return { code: -1, out: 'запись в Планировщик — только из установленной программы' };
  const [file, argv, env] = !alt ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe'), args, process.env] // full path (t1191)
    : alt.endsWith('.js') ? [process.execPath, [alt, ...args], { ...process.env, ELECTRON_RUN_AS_NODE: '1' }] : [alt, args, process.env];
  const r = await run(file, argv, { windowsHide: true, timeout: 20000, env });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  if (!r.err) return { code: 0, out };
  // It exited with a code: return the code and the output as is; it did not start (ENOENT) or timed out (killed): -1 and the reason.
  if (typeof r.err.code === 'number' && !r.err.killed) return { code: r.err.code, out };
  return { code: -1, out: out || r.err.message };
}

/** The task arguments as one string. @param {{ id: string, args: string[] }} o */
function argLine(o) {
  return [...o.args, '--automation', o.id].map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' ');
}

/**
 * The tasks of the folder (Kermach by default) in one /Query: number to the "task to run" column (exe and arguments as a string). null means the Scheduler did not answer.
 * Code 1 means the folder does not exist yet. The columns are read by index: Windows prints the headings in the system language.
 * @param {Run} [run] @param {string} [folder] @returns {Promise<Record<string, string> | null>}
 */
async function tasks(run, folder = FOLDER) {
  const r = await schtasks(['/Query', '/TN', `\\${folder}\\`, '/FO', 'CSV', '/V', '/NH'], run);
  if (r.code === 1) return {};
  if (r.code !== 0) return null;
  /** @type {Record<string, string>} */
  const out = {};
  for (const line of r.out.split(/\r?\n/)) {
    // schtasks does not double quotes inside a field ("…exe "D:\a b" --automation …"), so we split on "," — it cannot occur in the command: argLine joins with a space.
    const f = line.trim().replace(/^"|"$/g, '').split('","');
    const m = f.length > 8 ? /^\\([^\\]+)\\(a-[0-9a-f]{8})$/.exec(f[1]) : null;
    if (m && m[1].toLowerCase() === folder.toLowerCase()) out[m[2]] = f[8];
  }
  return out;
}

/**
 * Whether the task has this command. The comparison ignores quotes, edge spaces and case; non-ASCII characters are dropped:
 * schtasks prints in the console encoding, so Cyrillic in a path comes back garbled.
 * @param {string} have @param {{ id: string, exe: string, args: string[] }} o
 */
function sameCommand(have, o) {
  const norm = (/** @type {string} */ s) => s.replace(/[^ -~]/g, '').replace(/"/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return norm(have) === norm(`${o.exe} ${argLine(o)}`);
}

/**
 * Creates or replaces a task. The XML file is UTF-16 LE with a BOM, as the Scheduler itself writes it; it is deleted after the call.
 * @param {{ id: string, exe: string, args: string[], repeat: import('./store').Repeat, catchUp: boolean, enabled: boolean }} o
 * @param {Run} [run] @returns {Promise<Answer>}
 */
async function put(o, run) {
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return create(o.id, taskXml({ ...o, today }), run);
}

/** Writes a task from XML text. @param {string} id @param {string} xml @param {Run} [run] @returns {Promise<Answer>} */
async function create(id, xml, run) {
  const file = path.join(os.tmpdir(), `kermach-${id}-${process.pid}.xml`);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]));
  try { return await schtasks(['/Create', '/TN', taskName(id), '/XML', file, '/F'], run); } finally { try { fs.unlinkSync(file); } catch {} }
}

/**
 * Copies the old task TERMINALUS\<number> to Kermach\<number> as it is: the same trigger, enabled state and command; only the description changes.
 * For automations whose descriptions the program cannot see right now (the project is not in the list, a network path does not answer). The old task is not deleted; the caller does that.
 * schtasks prints XML in the console encoding: non-ASCII characters in the command would come back garbled, so such a task is not copied.
 * @param {string} id @param {Run} [run] @returns {Promise<Answer>}
 */
async function copyOld(id, run) {
  const r = await schtasks(['/Query', '/TN', taskName(id, OLD_FOLDER), '/XML'], run);
  if (r.code !== 0) return r;
  const act = /<Actions[\s\S]*<\/Actions>/.exec(r.out);
  if (!act || !r.out.includes('<Task') || /[^\x00-\x7e\s]|\?/.test(act[0])) return { code: -1, out: 'команда старой задачи не ASCII или не прочитана — не копирую' };
  // URI is the old name, Author is the user name in the console encoding: the Scheduler fills both in itself.
  const xml = r.out.replace(/<Description>[\s\S]*?<\/Description>/, `<Description>${description(id)}</Description>`).replace(/<(URI|Author)>[\s\S]*?<\/\1>/g, '');
  return create(id, xml, run);
}

const drop = (/** @type {string} */ id, /** @type {Run} */ run, folder = FOLDER) => schtasks(['/Delete', '/TN', taskName(id, folder), '/F'], run);
/**
 * The batch polling task (t2137): every POLL_MIN minutes the program runs with --automation-batch. One per data folder (the name comes from its path: a portable copy has its own).
 * 15 minutes: the server usually prepares a batch in under an hour, so the result is at most a quarter of an hour late; a run is one short process,
 * and the task lives only while there is something to wait for. The name does not match the pattern a-XXXXXXXX, so the reconciliation of automation tasks (tasks) does not see it.
 */
const POLL_MIN = 15;
const pollName = (/** @type {string} */ dataDir) => `batch-${require('crypto').createHash('sha1').update(path.resolve(dataDir).toLowerCase()).digest('hex').slice(0, 8)}`;
const p2 = (/** @type {number} */ n) => String(n).padStart(2, '0');

/** @param {string} dataDir @param {{ exe: string, args: string[] }} cmd @param {Run} [run] @returns {Promise<Answer>} */
async function putPoll(dataDir, cmd, run) {
  const d = new Date(Date.now() + POLL_MIN * 60000);
  const today = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const id = pollName(dataDir);
  const xml = taskXml({ id, ...cmd, repeat: /** @type {any} */ ({ kind: 'hours', hours: 1, date: today, time: `${p2(d.getHours())}:${p2(d.getMinutes())}` }), catchUp: true, enabled: true, today })
    .replace('<Interval>PT1H</Interval>', `<Interval>PT${POLL_MIN}M</Interval>`).replace(`--automation ${id}`, '--automation-batch').replace(description(id), 'Kermach: итоги пачек автоматизаций');
  return create(id, xml, run);
}

const exists = async (/** @type {string} */ id, /** @type {Run} */ run) => (await schtasks(['/Query', '/TN', taskName(id)], run)).code === 0;

module.exports = { POLL_MIN, pollName, putPoll, FOLDER, OLD_FOLDER, taskXml, trigger, taskName, schtasks, put, copyOld, drop, exists, tasks, sameCommand, argLine };
