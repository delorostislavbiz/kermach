// kermach-transcript: runs one scripted session (docs/main-design.md §7.3) against one app root and returns its raw
// records. The isolation of every test entry (§7.2 last paragraph): its own folder in the temporary folder (data, TEMP,
// HOME, USERPROFILE, APPDATA, LOCALAPPDATA), its own pipes made by test/guard.cjs, channel next, a PATH with fake
// agents, the daemon started here on P1 (as test/golden/harness.ts startDaemon) and the app given the proxy pipe P2.
// Every process started here is killed by PID as a tree; what is found by the run folder afterwards too, and reported.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn, spawnSync, execFileSync } = require('child_process');
const guard = require('../guard.cjs');
const { appEntry } = require('../app-entry.cjs');
const { trustFolders } = require('../trusted.cjs');
const { ownTemp } = require('../own-temp.cjs');

const HERE = __dirname;
const WORKTREE = path.join(HERE, '..', '..');
const electronExe = () => String(require(path.join(WORKTREE, 'node_modules', 'electron')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A machine that marks "no heavy runs now" with a file names it here; a session does not start while it exists.
const STOP_FLAG = process.env.TRANSCRIPT_STOP_FLAG || '';

/** The folder of a program on this machine's PATH, or ''. @param {string} name */
function whereDir(name) {
  try {
    const out = execFileSync('where.exe', [name], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/)[0].trim();
    return out ? path.dirname(out) : '';
  } catch {
    return '';
  }
}

/** The fake agents: `claude.cmd` and `codex.cmd` run a node script that answers `--version` and otherwise waits. */
function fakeAgents(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'fake-agent.js'),
    [
      "'use strict';",
      '// kermach-transcript: a fake agent; never the real claude or codex.',
      "const kind = process.argv[2] || 'agent';",
      "if (process.argv.includes('--version')) { console.log(kind === 'codex' ? 'codex-cli 0.0.0-transcript' : '0.0.0-transcript (Claude Code)'); process.exit(0); }",
      'console.log(`fake ${kind} ready`);',
      "process.stdin.on('data', () => {});",
      "process.stdin.on('end', () => process.exit(0));",
      '',
    ].join('\n'),
  );
  for (const k of ['claude', 'codex'])
    fs.writeFileSync(path.join(dir, `${k}.cmd`), `@echo off\r\nnode "%~dp0fake-agent.js" ${k} %*\r\n`);
}

/** Can a client connect to the pipe. @param {string} pipe */
const listening = (pipe) =>
  new Promise((resolve) => {
    const s = net.connect(pipe);
    s.once('connect', () => {
      s.destroy();
      resolve(true);
    });
    s.once('error', () => resolve(false));
  });

/** PIDs whose command line names the run folder or one of its pipes (as test/smoke/run.cjs cleans up). */
function foundByRun(marks) {
  if (process.platform !== 'win32') return [];
  const esc = (s) => s.replace(/'/g, "''");
  const cond = marks.map((m) => `$_.CommandLine -like '*${esc(m)}*'`).join(' -or ');
  const q = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.Name -ne 'powershell.exe' -and $_.CommandLine -and (${cond}) } | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`;
  try {
    return execFileSync('powershell', ['-NoProfile', '-Command', q], { encoding: 'utf8', windowsHide: true })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    return [];
  }
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
const killTree = (pid) =>
  spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });

/**
 * @param {string} name the session (test/transcripts/sessions/<name>.cjs)
 * @param {{ appRoot: string, keep?: boolean, log?: (m: string) => void, twin?: boolean, start?: number, record?: boolean }} o `twin`: the
 *   steps of test/transcripts/next/, on the new pages; without it the session's own, on the legacy pages of an old tree;
 *   `start`: which start of the session it is (starts.cjs); `record`: for the small record (test/record/), see record.cjs
 */
async function runSession(name, o) {
  const log = o.log || (() => {});
  if (STOP_FLAG && fs.existsSync(STOP_FLAG)) throw new Error(`the load flag is set (${STOP_FLAG}): no session now`);
  const file = path.join(HERE, o.twin ? 'next' : 'sessions', `${name}.cjs`);
  const session = require(file);
  const appRoot = path.resolve(o.appRoot);
  // The tree's own entry (its package.json `main`): main/main.js on v1.1.1, dist/main/main.js, the build, from S4 on.
  // A missing or old build of the tree under test fails here, before a daemon starts.
  const { entry } = appEntry(appRoot);
  // Not when the file is loaded: the tests read the sessions without running one. A folder that is kept stays outside.
  if (!o.keep) ownTemp();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-transcript-'));
  // The run folder is this run's own for the leftover guard (scripts/leftover-guard.cjs ownFolders): replay.cjs starts
  // it with this process's environment, and a live run of another worktree then is not this run's leftover. Both
  // spellings: on the runner the temporary folder is an 8.3 short name.
  {
    const own = new Set(
      String(process.env.KERMACH_LEFTOVER_OWN || '')
        .split(path.delimiter)
        .filter(Boolean),
    );
    own.add(base);
    own.add(fs.realpathSync.native(base));
    process.env.KERMACH_LEFTOVER_OWN = [...own].join(path.delimiter);
  }
  // TEMP of the app is the run folder itself: test/guard.cjs takes a data folder only inside the temporary folder of
  // the process that checks it, and the app's %TEMP%\kermach-* files are then the run's own.
  const dirs = {
    tmp: base,
    data: path.join(base, 'data'),
    home: path.join(base, 'home'),
    bin: path.join(base, 'bin'),
  };
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });
  const appdata = path.join(dirs.home, 'AppData', 'Roaming');
  const localappdata = path.join(dirs.home, 'AppData', 'Local');
  fs.mkdirSync(appdata, { recursive: true });
  fs.mkdirSync(localappdata, { recursive: true });
  const fix = session.fixture(base);
  for (const p of fix.projects) fs.mkdirSync(p, { recursive: true });
  // What a session needs inside its folders before the first launch (a git repository with a commit, …): run here,
  // with the run's own home folder, never the owner's.
  if (typeof fix.prepare === 'function') fix.prepare({ base, home: dirs.home, projects: fix.projects });
  // The person has answered for them before: a session shows what the app does in a trusted folder, git included.
  trustFolders(dirs.data, ...fix.projects);
  fakeAgents(dirs.bin);
  // The carry-over of the old localStorage is over: on a slow machine main gives it up after 3 s and does not write this
  // file (main/legacy-storage.ts), so the record would have it or not.
  if (o.record) fs.writeFileSync(path.join(dirs.data, 'legacy-storage.done'), '2026-11-27T12:00:00.000Z');
  /** The long spelling of each folder (normalize.cjs addPath): os.tmpdir() may be an 8.3 short name. */
  const long = {};
  for (const p of [...Object.values(dirs), ...fix.projects]) {
    try {
      long[p] = fs.realpathSync.native(p);
    } catch {
      long[p] = p;
    }
  }

  const p1 = guard.mintPipe('test');
  const p2 = guard.mintPipe('test');
  guard.assertIsolated({ pipe: p1, data: dirs.data }, 'transcript');
  guard.assertIsolated({ pipe: p2, data: dirs.data }, 'transcript');

  const sys = process.env.SystemRoot || 'C:\\Windows';
  const PATH = [
    path.join(sys, 'System32'),
    sys,
    path.join(sys, 'System32', 'Wbem'),
    path.join(sys, 'System32', 'WindowsPowerShell', 'v1.0'),
    path.dirname(process.execPath),
    whereDir('git'),
    dirs.bin,
  ]
    .filter(Boolean)
    .join(';');
  // Never a real agent: the app takes the first claude/codex .exe on PATH, then the first .cmd (main/find-program.js
  // findProgram), so no folder of this PATH but the fake one may hold either.
  for (const d of PATH.split(';'))
    if (path.resolve(d) !== path.resolve(dirs.bin))
      for (const n of ['claude', 'codex', 'grok', 'agy'])
        for (const ext of ['.exe', '.cmd', '.bat', '.ps1'])
          if (fs.existsSync(path.join(d, n + ext)))
            throw new Error(`a real agent on the session's PATH: ${path.join(d, n + ext)}`);
  const env0 = guard.scrub(process.env);
  for (const k of Object.keys(env0))
    if (/^(CLAUDE|CODEX|ORCA_|ANTHROPIC|OPENAI|ELECTRON_|NODE_OPTIONS$|TERMINALUS)/i.test(k) || /^path$/i.test(k))
      delete env0[k];
  const env = guard.childOptions({
    ...env0,
    PATH,
    HOME: dirs.home,
    USERPROFILE: dirs.home,
    APPDATA: appdata,
    LOCALAPPDATA: localappdata,
    TEMP: dirs.tmp,
    TMP: dirs.tmp,
    KERMACH_DATA: dirs.data,
    KERMACH_CHANNEL: 'next',
    KERMACH_CODEX_LIMITS: '0',
    KERMACH_AGENT_LIMITS: '0',
    // One time zone on every machine: the month start of "Credits" (plugins/credits) and every local date main
    // computes are in the zone of the process; Node takes TZ on Windows too.
    TZ: 'UTC',
    // The git the app runs (history points, a copy's worktree): commits with a fixed date, so their hashes are the
    // same every run, and without the installed Git's system settings, which differ between machines (part 3).
    GIT_AUTHOR_DATE: '2026-11-27T12:00:00Z',
    GIT_COMMITTER_DATE: '2026-11-27T12:00:00Z',
    GIT_CONFIG_NOSYSTEM: '1',
    // A seam of the app itself that a session may set (part 4 of S3): KERMACH_SCHTASKS, the schtasks the app runs
    // instead of System32\schtasks.exe (plugins/automations/schedule.js:87-94). Nothing else.
    ...Object.fromEntries(
      Object.entries(fix.env || {}).map(([k, v]) => {
        if (k !== 'KERMACH_SCHTASKS') throw new Error(`a session may set only KERMACH_SCHTASKS, not ${k}`);
        return [k, String(v)];
      }),
    ),
  });

  const exe = electronExe();
  const own = fs.existsSync(path.join(appRoot, 'dist', 'daemon-next.cjs'));
  const daemonFile = path.join(own ? appRoot : WORKTREE, 'dist', 'daemon-next.cjs');
  if (!fs.existsSync(daemonFile)) throw new Error(`no daemon build: ${daemonFile} (run "pnpm run build:daemon")`);
  const pids = [];
  const started = [];
  const result = {
    name,
    base,
    dirs,
    long,
    projects: fix.projects,
    appRoot,
    exe,
    p1,
    p2,
    pids,
    daemonFile,
    launches: [],
  };
  try {
    const denv = { ...env, KERMACH_PIPE: p1, ELECTRON_RUN_AS_NODE: '1' };
    guard.assertIsolated({ pipe: denv.KERMACH_PIPE, data: denv.KERMACH_DATA }, 'transcript daemon');
    const d = spawn(exe, [daemonFile], { env: denv, stdio: 'ignore', windowsHide: true, cwd: dirs.home });
    started.push(d);
    pids.push(d.pid);
    result.daemonPid = d.pid;
    const t0 = Date.now();
    while (!(await listening(p1))) {
      if (Date.now() - t0 > 30000) throw new Error('the daemon did not listen on P1 in 30 s');
      if (d.exitCode !== null) throw new Error(`the daemon exited with ${d.exitCode}`);
      await sleep(100);
    }
    for (let i = 0; i < session.launches.length; i++) {
      const out = path.join(base, `launch-${i}.jsonl`);
      const ctxFile = path.join(base, `launch-${i}.ctx.json`);
      const ctx = {
        session: name,
        file,
        launch: i,
        start: o.start || 1,
        appRoot,
        entry,
        out,
        p1,
        p2,
        data: dirs.data,
        tmp: dirs.tmp,
        home: dirs.home,
        projects: fix.projects,
        // A tree with both kinds of page opens the legacy ones by the switch; an older one does not know it.
        args: [...session.launches[i].args({ projects: fix.projects }), ...(o.twin ? [] : ['--pages=legacy'])],
        // Part 4 of S3: every powershell with an encoded or stdin script doubled too (record.cjs installProcesses).
        strict: !!session.strictProcesses,
        record: !!o.record,
      };
      fs.writeFileSync(ctxFile, JSON.stringify(ctx, null, 2));
      fs.writeFileSync(out, '');
      const aenv = { ...env, KERMACH_PIPE: p2, TRANSCRIPT_CTX: ctxFile };
      // After its limit the git plugin asks git again with other arguments: another command line on a slow machine.
      if (o.record) aenv.KERMACH_GIT_STATUS_MS = '60000';
      guard.assertIsolated({ pipe: aenv.KERMACH_PIPE, data: aenv.KERMACH_DATA }, 'transcript app');
      const a = spawn(exe, [path.join(HERE, 'record.cjs')], {
        env: aenv,
        stdio: 'ignore',
        windowsHide: true,
        cwd: appRoot,
      });
      started.push(a);
      pids.push(a.pid);
      const code = await new Promise((resolve) => {
        const t = setTimeout(() => {
          log(`launch ${i}: no exit in 200 s, killed`);
          killTree(a.pid);
        }, 200000);
        a.on('exit', (c) => {
          clearTimeout(t);
          resolve(c);
        });
      });
      // The renderer and GPU processes of the app go with it; give them a moment, then check.
      await sleep(500);
      const records = fs
        .readFileSync(out, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l));
      let diag = '';
      try {
        diag = fs.readFileSync(`${out}.diag.txt`, 'utf8');
      } catch {
        diag = '';
      }
      result.launches.push({ code, records, diag, pid: a.pid });
      log(`launch ${i}: exit ${code}, ${records.length} records`);
      if (code !== 0) break;
    }
    try {
      result.daemonKey = fs.readFileSync(path.join(dirs.data, 'daemon.key'), 'utf8').trim();
    } catch {
      result.daemonKey = '';
    }
    try {
      result.daemonLog = fs.readFileSync(path.join(dirs.data, 'logs', 'daemon.log'), 'utf8');
    } catch {
      result.daemonLog = '';
    }
  } finally {
    for (const c of started) if (c.pid && c.exitCode === null && alive(c.pid)) killTree(c.pid);
    await sleep(500);
    let left = foundByRun([base, p1.split('\\').pop(), p2.split('\\').pop()]);
    for (const l of left) killTree(l.split(' ')[0]);
    if (left.length) await sleep(1000);
    left = foundByRun([base]);
    result.leftovers = left;
    if (!o.keep) {
      try {
        fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch (e) {
        log(`run folder not removed: ${e.message}`);
      }
    }
  }
  return result;
}

module.exports = { runSession };
