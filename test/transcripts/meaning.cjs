// kermach-transcript: what a normalized transcript means (docs/main-design.md §7.5, the rows on comparing):
//   - the order within one window (per channel) and within one daemon connection is compared; across them it is not.
//     `term:write` of a window on its new page is compared per terminal (S7, #322; the owners' decision of 22.12.2026,
//     docs/answers-05-s7-parts.md §1.3);
//   - the coarse void events between two steps are compared as "at least one", not by count;
//   - the daemon polls (`list`) of a step: the last one, the state the step settled in;
//   - `term:data` and daemon `data` frames are not compared chunk by chunk: the joined output per sid is compared by
//     its marker lines (test/golden/transcript.ts markerLines);
//   - main.log per step as a set of lines, with the journal lines pages send by term:log;
//   - the calls of a page timer (timerCall below) per launch and window as a set;
//   - the session `plugins` on the new project page: the `list` of the plugin Limits (limitsLists below).
'use strict';

const VOID_EVENTS = new Set([
  'term:changed',
  'projects:changed',
  'project:changed',
  'projects:railChanged',
  // Added for the S4 flakes (§7.5): their count is the clock's.
  //   auto:changed   plugins/automations/app.js:297 changed(): one event per 300 ms, and fs.watch of the folders
  //                  (:370) calls it too, so a step whose calls take longer than 300 ms gets two.
  //   tasks:changed  plugins/tasks/app.js:475 lap(): main's poll of the tasks folders every 2 s.
  'auto:changed',
  'tasks:changed',
  // auto:changed and tasks:changed as the shared pages and the plugins' own windows get them since S5
  // (test/transcripts/moved.json, plugins/automations/app.js changed, plugins/tasks/app.js tell): the same events of
  // the same clocks under their new names (eventOf below).
  'plugin:event automations.changed',
  'plugin:event tasks.changed',
]);
/**
 * What a page asks right after a void event (added for the S4 flakes, §7.5): the first call of the channel in the
 * window after the event is the page's answer to it. Where in the step the event comes is the clock's, so the page's
 * answer reads the state at that moment; of these answers only the last one of the step and window is compared (the
 * state the step settled in, as the daemon polls). The session's own calls of the channel stay at their place.
 *   auto:changed  -> auto:list     plugins/automations/page.js:2117 (render)
 *   auto:changed  -> auto:summary  plugins/automations/side.js:35, renderer/projects-page.js:748
 *   tasks:changed -> tasks:list    plugins/tasks/page.js:1542 (load)
 * Since S5 the shared pages (projects, project:…) get auto:changed as plugin:event automations.changed and ask
 * auto:summary behind plugin:call (test/transcripts/moved.json); the same pair under the new names.
 *   plugin:event automations.changed -> plugin:call automations.auto:summary
 *       plugins/automations/side.js, renderer/projects-page.js:748
 * The automations and tasks windows get the same events as plugin:event through their own preloads and ask behind
 * plugin:call; the same pairs under the new names:
 *   plugin:event automations.changed -> plugin:call automations.auto:list   plugins/automations/page.js (render)
 *   plugin:event tasks.changed       -> plugin:call tasks.tasks:list        plugins/tasks/page.js (load)
 */
const ANSWER_OF = new Map([
  ['auto:changed', ['auto:list', 'auto:summary']],
  ['tasks:changed', ['tasks:list']],
  ['plugin:event automations.changed', ['plugin:call automations.auto:list', 'plugin:call automations.auto:summary']],
  ['plugin:event tasks.changed', ['plugin:call tasks.tasks:list']],
]);
const POLLS = new Set(['list']);
/**
 * The lines of the main-thread watch (main/hang-watch.js start, pauseLine): it measures how late its own 500 ms timer
 * fired, so a line appears when the machine is loaded, not when the program does something else. They are left out of
 * the journal comparison (§7.5, added in S3). Its other lines (started, turned off, the thread fell) stay.
 *   "подвисание главного потока: N мс"                         hang-watch.js:300 (late >= SHORT_MS 300)
 *   "пауза N мс, ..."                                            hang-watch.js:262 (pause > LIMIT_MS 2000)
 *   "ловушка зависания: главный поток не отвечал N с, профиль"   hang-watch.js:312
 */
const MACHINE_LOAD = [
  /^(\[[^\]]*\] )?подвисание главного потока: /,
  // After normalization the duration is `<ms>` («пауза <ms>, …»); the raw form stays for a line not normalized yet.
  /^(\[[^\]]*\] )?пауза (\S+ мс|<ms>), /,
  /^(\[[^\]]*\] )?ловушка зависания: главный поток не отвечал /,
  // A wrapped synchronous call that took longer than its threshold (main/hang-watch.js:189 syncLog), part 3 of S3.
  /^(\[[^\]]*\] )?синхронный вызов <ms>: /,
  // A page's own measure (renderer/terminal.js:389): the tab switch is logged only when it took more than SLOW 300 ms.
  /^(\[[^\]]*\] )?(\[окно\] )?переключение вкладки: /,
];
/** @param {string} l */
const machineLoad = (l) => MACHINE_LOAD.some((re) => re.test(l));
/**
 * Added for the hang-watch files (§7.5; for the owners' OK): the hang trap of main/hang-watch.js (:74-84) writes
 * <data folder>\diag\hang-<time>.cpuprofile and a .txt summary when the main thread did not answer, that is under the
 * machine's load, not when the program does something else; the same code as 1.1.1, and its journal line
 * («ловушка зависания: …») is already left out by the S3 part 2 row of MACHINE_LOAD. Seen in the sessions agents
 * (CI) and settings (locally). Only these two names in diag/ of the data folder; every other file is compared.
 */
const HANG_FILE = /^diag\/hang-[^/]+\.(cpuprofile|txt)$/;
/** @param {string} root @param {Record<string, any>} files */
const hangless = (root, files) =>
  root === '<data>' ? Object.fromEntries(Object.entries(files).filter(([k]) => !HANG_FILE.test(k))) : files;
/**
 * Who wrote a reflog line of a project's repository (`.git/logs/...`: `<old> <new> NAME <EMAIL> <time> <zone>\t...`):
 * git takes it from the machine's own git settings and host name, not from the app (the app sets no identity), and a
 * runner's host name is new on every run (`runneradmin@runnervm…`). Compared as `<who>` (§7.5, added in part 4 of S3).
 * @param {Record<string, any>} files
 */
const wholess = (files) => {
  /** @type {Record<string, any>} */
  const o = {};
  for (const [name, v] of Object.entries(files)) {
    const who = (/** @type {any} */ l) =>
      typeof l === 'string' ? l.replace(/^(\S+ \S+ )[^<\t]*<[^>\t]*>( (?:<time>|\d+) [+-]\d{4})/, '$1<who>$2') : l;
    // The repository's own reflogs and those of its worktrees (`.git/worktrees/<name>/logs/HEAD`, a project copy).
    o[name] = /(^|\/)\.git\/(worktrees\/[^/]+\/)?logs\//.test(name) ? (Array.isArray(v) ? v.map(who) : who(v)) : v;
  }
  return o;
};
/** The order of a set: by the text, the same on every machine. @param {string} a @param {string} b */
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const MARK = 'kermach-transcript-mark-';
// The escapes of a terminal's output: CSI, OSC, and the two-byte ones.
// oxlint-disable-next-line no-control-regex -- the escape character is what the pattern is about
const ANSI = /\x1b\[[0-9;?<=>!]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

/**
 * Lines with a marker, the shell prompt in front of a command cut (transcript.ts markerLines). transcript.ts reads a
 * drawn screen; this is the raw output stream, where the line being typed is drawn again after each key by the shell
 * (PSReadLine), as many times as the keys it got before it redrew, and that is the machine's pace. So the typed
 * command (`echo <marker>`) is left out, and the lines the command printed stay (§7.5, added in S3).
 * @param {string} s
 */
const markerLines = (s) =>
  String(s)
    .replace(ANSI, '')
    .split(/\r?\n|\r/)
    .map((l) => l.trimEnd())
    .filter((l) => l.includes(MARK) && !l.includes(`echo ${MARK}`))
    .map((l) => l.replace(/^.*>(?=\S)/, '<prompt>'));

/**
 * Calls a page makes on its own timer. When the timer fires falls into one step or the next by wall-clock time, so
 * these are compared per launch and window as a set of distinct calls with their answers, not by step, count or order.
 *   plugin:call git status     plugins/git/window.js:1241 (GIT_TICK_MS 2 s; loads by its own age)
 *   plugin:call limits get     plugins/limits/window.js (LIMITS_POLL_MS 30 s)
 *   plugin:call tasks summary  plugins/tasks/side.js:29 (30 s)
 *   tasks:summary (projects)   renderer/projects-page.js:712 (30 s)
 *   plugin:call credits list   plugins/credits/window.js:793 (3 s while the panel is seen, 15 s while not; added for
 *                              the S4 flakes, §7.5)
 *   plugin:call tasks tasks:summary (projects)   the same call behind plugin:call since S5 (test/transcripts/moved.json)
 */
const timerCall = (r) =>
  r.k === 'ipc' &&
  ((r.ch === 'plugin:call' &&
    Array.isArray(r.args) &&
    ['git status', 'limits get', 'tasks summary', 'credits list'].includes(`${r.args[0]} ${r.args[1]}`)) ||
    (r.ch === 'tasks:summary' && r.win === 'projects') ||
    (r.ch === 'plugin:call' &&
      Array.isArray(r.args) &&
      `${r.args[0]} ${r.args[1]}` === 'tasks tasks:summary' &&
      r.win === 'projects'));

/**
 * The git a list of a project's copies runs (main/worktree.ts copies: `worktree list --porcelain`, then per copy
 * `rev-list --count HEAD..kermach/…` and `status --porcelain`). Main calls it on its own 1 s timer while the Projects
 * window is open (main/projects-window.ts syncCopies, its round in main/copies-poll.ts, when .git\worktrees changed),
 * and the git plugin from its tick (plugins/git/multi.js:107): where these land among the other git of a step is the
 * timer's. Per launch as a set, like the page timers (§7.5, added in part 3 of S3). Since D-105 every git says
 * `-c core.fsmonitor=false` first and since D-106 `-c safe.bareRepository=explicit` after it (git-first.cjs), so the
 * list is known behind them too: in the runs 53179880821 and 53219282464 one more round of the timer fell into a step.
 */
const FIRST_WORDS = ['core.fsmonitor=false', 'safe.bareRepository=explicit'];
const copiesEdge = (r) => {
  if (r.k !== 'edge' || r.what !== 'execFile' || !Array.isArray(r.args)) return false;
  let a = r.args.map(String);
  for (const word of FIRST_WORDS) if (a[0] === '-c' && a[1] === word) a = a.slice(2);
  return (
    (a.length === 3 && a[0] === 'worktree' && a[1] === 'list' && a[2] === '--porcelain') ||
    (a.length === 3 && a[0] === 'rev-list' && a[1] === '--count' && a[2].startsWith('HEAD..kermach/')) ||
    (a.length === 2 && a[0] === 'status' && a[1] === '--porcelain')
  );
};

/** The channel of a record; a plugin's method behind `plugin:call` counts as its own channel. */
const channelOf = (r) =>
  r.ch === 'plugin:call' && Array.isArray(r.args) ? `plugin:call ${r.args[0]}.${r.args[1]}` : r.ch;
/** The name of an event; a plugin's event behind `plugin:event` counts as its own event (VOID_EVENTS, ANSWER_OF). */
const eventOf = (r) =>
  r.ch === 'plugin:event' && r.payload && typeof r.payload.id === 'string'
    ? `plugin:event ${r.payload.id}.${r.payload.event}`
    : r.ch;

/**
 * Calls a page makes to ask again after a void event (the events of §7.5 that mean "ask again"). Their count follows
 * the count of those events, which is timing; repeated identical ones (same arguments, same answer) in a step and
 * window count once.
 *   projects:rail             after projects:railChanged   renderer/project-page.js:419
 *   term:list                 after term:changed (sync)    renderer/project-page.js:2340, 2212
 *   project:info              after project:changed        renderer/project-page.js:43
 *   projects:list             after projects:changed       renderer/projects-page.js:1348 (refreshSoon)
 *   history:waits             after projects:changed       renderer/projects-page.js:1348 (waitsSoon)
 *   plugin:call history history:waits   the same call behind plugin:call since S5 (test/transcripts/moved.json)
 *   plugin:call history waitCount   on tab changes          plugins/history/window.js:1011
 *   plugin:call roadmap sync        on tab changes          plugins/roadmap/window.js:3782
 */
const ASK_AGAIN = new Set([
  'projects:rail',
  'term:list',
  'project:info',
  'projects:list',
  'history:waits',
  'plugin:call history.history:waits',
  'plugin:call history.waitCount',
  'plugin:call roadmap.sync',
]);
/**
 * The same of a window on its new page only (docs/renderer-design.md §7.3): there `settings:get` and `prefs:get` are
 * queries asked again by an event. In a window that is not a new page their count is compared.
 */
const ASK_AGAIN_NEXT = new Set(['settings:get', 'prefs:get']);
/**
 * The same of a plugin's own window (`plugin:<id>`) only: renderer/theme.js and renderer/i18n.js ask again after
 * settings:changed. A window that is still loading when the event is sent asks once, one that has loaded asks again (main's
 * run 49954022155). The calls of any other page on these channels are counted, as before.
 */
const ASK_AGAIN_PLUGIN = new Set(['pluginWin:look', 'pluginWin:dict']);

/**
 * @param {any[]} records the normalized records of one session
 * @param {(win: string) => boolean} [isNext] is this window on its new page (the second driver, next-pages.cjs)
 * @returns {{ steps: any[], counts: Record<string, number> }}
 */
function meaning(records, isNext = () => false) {
  const askAgain = (r) =>
    r.k === 'ipc' &&
    (ASK_AGAIN.has(channelOf(r)) ||
      (ASK_AGAIN_NEXT.has(r.ch) && isNext(r.win)) ||
      (ASK_AGAIN_PLUGIN.has(r.ch) && String(r.win).startsWith('plugin:')));
  const steps = [];
  const counts = {};
  /** @type {any} */
  let cur = null;
  let launch = 0;
  /** @type {Map<string, number>} how many times a launch has logged each plugin's main part attached */
  let attached = new Map();
  const output = {};
  /** @type {Record<string, Set<string>>} the calls of a page's timer, per launch and window */
  const timers = {};
  const open = (name) => {
    cur = {
      name: `${launch}:${name}`,
      windows: {},
      voids: {},
      conns: {},
      edges: [],
      files: {},
      log: [],
      errors: [],
      starting: new Set(),
    };
    steps.push(cur);
  };
  open('(before the first step)');
  /** @type {Map<string, any>} calls of a connection waiting for their reply, by `conn id` */
  const pending = new Map();
  /** @type {Map<string, string>} `win channel` -> the void event whose answer the next call of it is (ANSWER_OF) */
  const answers = new Map();
  for (const r of records) {
    counts[r.k] = (counts[r.k] || 0) + 1;
    if (r.k === 'launch') {
      launch = r.index;
      attached = new Map();
      answers.clear();
      open('(launch)');
      cur.windows['(exit)'] = [{ code: r.code }];
      continue;
    }
    if (r.k === 'step') {
      open(r.name);
      continue;
    }
    if (r.k === 'error') {
      cur.errors.push(r);
      continue;
    }
    if (r.k === 'ipc' || r.k === 'event') {
      if (r.k === 'event' && r.ch === 'term:data') {
        const sid = r.payload && r.payload.sid;
        output[`window ${sid}`] = (output[`window ${sid}`] || '') + String((r.payload && r.payload.data) || '');
        continue;
      }
      if (r.k === 'event' && VOID_EVENTS.has(eventOf(r))) {
        const name = eventOf(r);
        (cur.voids[r.win] ??= new Set()).add(name);
        for (const ch of ANSWER_OF.get(name) || []) answers.set(`${r.win} ${ch}`, name);
        continue;
      }
      // The page's answer to a void event (ANSWER_OF): the last one of the step and window.
      if (r.k === 'ipc' && answers.has(`${r.win} ${channelOf(r)}`)) {
        const ch = channelOf(r);
        const ev = answers.get(`${r.win} ${ch}`);
        answers.delete(`${r.win} ${ch}`);
        const { k, win, ...rest } = r;
        cur.windows[`${win} ${ch} (the page's answer to ${ev}: the last)`] = [{ k, ...rest }];
        continue;
      }
      // A page's journal line goes to main.log: compared with it, per step as a set.
      if (r.k === 'ipc' && r.ch === 'term:log') {
        if (!machineLoad(String(r.args && r.args[0])))
          cur.log.push(`(term:log ${r.win}) ${JSON.stringify(r.args)}${r.threw ? ` threw ${r.threw}` : ''}`);
        continue;
      }
      // The history plugin's index progress (plugins/history/scan.js work -> progress): besides the scan the session's
      // steps start, the thread scans again every 60 s (scan.js:712 setInterval), so how many scans a launch sees and
      // the step each lands in are the clock's. Per launch and window as a set of distinct events (§7.5, added in
      // part 4 of S3).
      if (
        r.k === 'event' &&
        r.ch === 'plugin:event' &&
        r.payload &&
        r.payload.id === 'history' &&
        r.payload.event === 'progress'
      ) {
        (timers[`${launch} ${r.win} (history progress)`] ??= new Set()).add(JSON.stringify(r));
        continue;
      }
      if (timerCall(r)) {
        if (isLimits(r)) cur.limits = true;
        (timers[`${launch} ${r.win}`] ??= new Set()).add(JSON.stringify(r));
        continue;
      }
      // A launch after the first asks storage:legacy again when the carry-over mark the previous launch's preload
      // set (main/preload.cjs: localStorage kermach.legacy) did not reach Chromium's disk: seen on a loaded machine,
      // where the page's later kermach.moved (renderer/theme.js:25) was on disk and the mark was not. Main answers
      // null (main/legacy-storage.js:63, already carried over) and the preload does nothing with it. Left out (§7.5,
      // added in S3); the first launch's call, which carries the snapshot, stays.
      if (r.k === 'ipc' && r.ch === 'storage:legacy' && r.answer === null && launch > 0) continue;
      // Within a window the order is compared per channel: a page runs independent chains at once (the terminal's
      // own input, a handler of an event of main, a timer), and how their calls interleave is the page's scheduling.
      // `plugin:call` carries the channels of the plugins: each plugin's method is a channel of its own.
      const { k, win, ...rest } = r;
      // The new project page attaches its tabs at once, the legacy one after another, so what two terminals answer by
      // themselves (`term:write`) comes in either order: there it is compared per terminal, as within a connection below.
      const of = r.ch === 'term:write' && isNext(win) ? ` ${r.args && r.args[0] && r.args[0].sid}` : '';
      const key = `${win} ${channelOf(r)}${of}`;
      const list = (cur.windows[key] ??= []);
      // A call that asks again after a void event: its repeats follow the count of the events.
      if (askAgain(r) && list.some((x) => JSON.stringify(x) === JSON.stringify({ k, ...rest }))) continue;
      list.push({ k, ...rest });
      continue;
    }
    if (r.k === 'daemon') {
      const m = r.msg || {};
      if (r.dir === 'd2c' && m.ev === 'data') {
        output[`daemon ${m.sid}`] = (output[`daemon ${m.sid}`] || '') + String(m.data || '');
        continue;
      }
      // Within a connection the order is compared per terminal (calls and events that name no terminal together):
      // main sends the calls of all its windows over one connection, and how those interleave is concurrency.
      const sid = m.sid || (m.session && m.session.sid) || '-';
      const list = (cur.conns[`${r.conn} ${sid}`] ??= []);
      if (r.dir === 'c2d') {
        const { id, ...request } = m;
        const call = { cmd: request.cmd, request, reply: null };
        pending.set(`${r.conn} ${id}`, call);
        list.push(call);
      } else if (m.id !== undefined) {
        const call = pending.get(`${r.conn} ${m.id}`);
        const { id: _id, ...reply } = m;
        // The screen snapshot of the attach that main makes right after `create` (main/terminals.js openTabRun,
        // attachTo): it holds what the shell printed before the attach landed, and the rest comes as live `data`
        // (daemon/client.js attach: "the screen snapshot first, then the live output — with no gaps and no repeats").
        // Where the line falls between the two is the shell's start-up speed, so for a terminal created in this step
        // the snapshot joins the output stream of the sid, compared there by its marker lines (§7.5, added in S3).
        if (call && call.cmd === 'attach' && typeof reply.snapshot === 'string' && cur.starting.has(call.request.sid)) {
          const sid = call.request.sid;
          output[`daemon ${sid}`] = (output[`daemon ${sid}`] || '') + reply.snapshot;
          reply.snapshot = '<starting: in the output>';
        }
        if (call) {
          call.reply = reply;
          pending.delete(`${r.conn} ${m.id}`);
        } else list.push({ reply });
      } else {
        if (m.ev === 'created' && m.session && m.session.sid) cur.starting.add(m.session.sid);
        list.push({ event: m });
      }
      continue;
    }
    if (r.k === 'edge') {
      // What a worker thread starts (record.cjs installProcesses in the thread): it reaches main by a message, so its
      // place among main's own records is the threads' scheduling, and a thread works for callers on timers too
      // (main/exec-worker.js runs the git of the git plugin's 2 s tick). Per launch, as a set of distinct records.
      if (r.thread) {
        // The process snapshot (main/proc-table.js PS_COMMAND) a thread takes when a program's output pipes stay open
        // EXIT_QUIET_MS (1 s) after it exited (main/exec-worker.js execTree, leftovers): on a loaded machine `close`
        // lags `exit` by that much without any descendant. Left out (§7.5, added in S3).
        if (Array.isArray(r.args) && r.args.some((a) => PROC_TABLE.test(String(a)))) continue;
        // What a stopped thread kills: whether the git of the 2 s tick still runs when its plugin is switched off is the
        // clock's (main/exec-worker.ts killKids). Left out (§7.5, the run 53184208781).
        if (threadKill(r)) continue;
        (timers[`${launch} (worker threads)`] ??= new Set()).add(JSON.stringify(r));
        continue;
      }
      // The start of the launch thread main/exec-worker.js: with no requests for IDLE_MS (60 s) the thread ends and the
      // next request starts a new one, so whether a launch restarts it, how often and in which step is the clock's (in
      // `plugins` it idles while the git plugin is off). Every start of it, the first one too, is compared per launch as
      // a set: equal records fold into one, so what is compared is that the launch started the thread (§7.5, added in
      // part 4 of S3). Only this thread: the others (the history scan) are started by the session's own steps.
      if (r.what === 'worker' && /[\\/]main[\\/]exec-worker\.js$/.test(String(r.file))) {
        (timers[`${launch} (exec-worker starts)`] ??= new Set()).add(JSON.stringify(r));
        continue;
      }
      // The live PowerShell of the process table of plain terminals (main/agents.ts psRows): which agent runs in a plain
      // terminal, asked on a timer of 10 s (SHELL_POLL_MS), so its start falls into one step or the one before by the
      // clock. Per launch as a set, as the starts of exec-worker (§7.5, #223, the owners' OK of 17.12.2026). Known by its
      // whole command line: every other start of PowerShell stays in its step.
      if (shellTable(r)) {
        (timers[`${launch} (process table of plain terminals)`] ??= new Set()).add(JSON.stringify(r));
        continue;
      }
      if (copiesEdge(r)) {
        (timers[`${launch} (copies list)`] ??= new Set()).add(JSON.stringify(r));
        continue;
      }
      cur.edges.push(r);
      continue;
    }
    if (r.k === 'files') {
      cur.files[r.root] = r.files && typeof r.files === 'object' ? wholess(hangless(r.root, r.files)) : r.files;
      continue;
    }
    if (r.k === 'log') {
      for (const l of r.lines) {
        if (machineLoad(l)) continue;
        // A plugin's main part is attached on the first plugin:call for the project (main/plugin-bridge.js callIn ->
        // instOf), again after the plugin was switched off and on. That call comes from a page's timer (the side
        // panel's polls), so the step the line lands in is the timer's. Per launch, with the number of times each line
        // came (§7.5, added in part 4 of S3).
        if (/^\[<pid>\] плагин [\w-]+: главная часть подключена для /.test(l)) {
          const n = (attached.get(l) || 0) + 1;
          attached.set(l, n);
          (timers[`${launch} (plugin main parts)`] ??= new Set()).add(`${l} #${n}`);
          continue;
        }
        // The same git ended by itself in the moment of the stop, so taskkill found nothing and main looked at the process
        // table once (main/exec-worker.ts watchKids, sweep). Only when nothing was alive: the line goes, and with it that
        // one look, in this step or the one before. A line that names a killed program stays, and so does its look.
        if (NOTHING_LEFT.test(l)) {
          for (const s of [cur, steps[steps.indexOf(cur) - 1]]) {
            const at = s ? s.edges.findLastIndex(tableLook) : -1;
            if (!s || at < 0) continue;
            s.edges.splice(at, 1);
            break;
          }
          continue;
        }
        cur.log.push(l);
      }
      continue;
    }
  }
  for (const s of steps) {
    // The polls of a step: the last one, the state the step settled in. A poll comes on a timer or after a void
    // event, so where it falls between the other calls of the connection is timing, and so is the state it samples
    // in the middle of a change: a `list` during "hide" may see the tab hidden but still attached (§7.5, added in
    // S3; the earlier rule kept every distinct answer, and a loaded machine sampled one more).
    s.polls = {};
    for (const [conn, list] of Object.entries(s.conns)) {
      let last = '';
      s.conns[conn] = list.filter((c) => {
        if (!c.cmd || !POLLS.has(c.cmd)) return true;
        last = JSON.stringify([c.request, c.reply]);
        return false;
      });
      if (last) s.polls[conn] = [last];
      if (conn === `${MAIN_CONN} -`) s.listsQuiet = !list.some((c) => c.cmd === 'list' && !noSessions(c.reply));
    }
    for (const w of Object.keys(s.voids)) s.voids[w] = [...s.voids[w]].sort(byText);
    s.log = [...new Set(s.log)].sort(byText);
  }
  const out = Object.fromEntries(Object.entries(output).map(([sid, s]) => [sid, markerLines(s)]));
  const timed = Object.fromEntries(Object.entries(timers).map(([k, v]) => [k, [...v].sort(byText)]));
  return { steps, output: out, timers: timed, counts };
}

/** The command of main/proc-table.ts, PS_COMMAND. */
const PROC_TABLE = /Get-CimInstance Win32_Process/;
/** One look at the process table from main itself. @param {any} r */
const tableLook = (r) =>
  r.what === 'execFile' &&
  Array.isArray(r.args) &&
  r.args.some((/** @type {unknown} */ a) => PROC_TABLE.test(String(a)));
/** `taskkill /T /F /PID n`, started by a thread. @param {any} r */
const threadKill = (r) =>
  r.what === 'execFileSync' && Array.isArray(r.args) && /^\/T \/F \/PID \S+$/.test(r.args.join(' '));
/**
 * The line of watchKids when the programs of a stopped thread had already ended. The thread may be stopped before it says
 * when its program ended; then the line has one more part, that the children of that number are left alone. Nothing was
 * killed in that case either (the run 53319168720).
 */
const NOTHING_LEFT =
  /поток запуска вышел, его программы не догашены \([^)]*\) — погашены по снимку: живых уже не было(?:; не гасил [\d, ]+: номера нет в снимке, а когда вышла программа, неизвестно — её потомков не отличить от чужих)?$/;

/** The start of the process table's PowerShell, main/agents.ts psRows: its arguments as a whole, the file named any way. @param {any} r */
function shellTable(r) {
  return (
    r.what === 'spawn' &&
    /(^<path>$|[\\/]powershell\.exe$)/i.test(String(r.file)) &&
    JSON.stringify(r.args) === JSON.stringify(['-NoProfile', '-NonInteractive', '-Command', '-'])
  );
}

const MAIN_CONN = 'window:main <pid>';
/** @param {any} r */
const isLimits = (r) => r.ch === 'plugin:call' && r.args[0] === 'limits' && r.args[1] === 'get';
/** @param {any} reply */
const noSessions = (reply) => !!reply && Array.isArray(reply.sessions) && reply.sessions.length === 0;

/**
 * The plugin Limits asks its main part on a timer of 30 s (plugins/limits/window.js), and for each `limits get` main
 * asks the daemon for the `list` twice. The clock says into which step that falls; `limits get` itself is compared per
 * launch (timerCall above). So in the session `plugins` on the new project page these `list` calls are taken out of a step
 * when all of this holds: that side has a `limits get` in the step, every `list` of the step on main's connection says
 * that there are no sessions, and the other side has none there. Every other `list` is compared as before.
 * @param {string} session @param {any} a @param {any} b the two meanings @param {(win: string) => boolean} isNext
 */
function limitsLists(session, a, b, isNext) {
  if (session !== 'plugins' || !isNext('project:<p1>')) return;
  const conn = `${MAIN_CONN} -`;
  for (const [i, x] of a.steps.entries()) {
    const y = b.steps[i];
    if (!y || !!x.polls[conn] === !!y.polls[conn]) continue;
    const s = x.polls[conn] ? x : y;
    if (s.limits && s.listsQuiet) delete s.polls[conn];
  }
}

module.exports = { meaning, markerLines, limitsLists, MAIN_CONN, VOID_EVENTS };
