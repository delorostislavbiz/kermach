// A full stop (t147): the windows, the main process, the tray icon, the daemon and all tabs in it, in one action.
// "Quit" at the tray icon (t34) closes only the main process: the daemon with its tabs lives on. Here the daemon gets shutdown:
// it appends the tab descriptions to sessions.json and kills the tab trees (daemon/next/Daemon.ts, shutdown), and at the next launch
// the tabs come up again, Claude with --resume. Then the program exits.
// Orca has no single button like this: "Quit" at the tray icon only exits the window and the daemon lives; "Kill all sessions" and "Restart daemon" are
// separate buttons in the status row, always with a question. Here the question appears only if an agent is "working" or "needs an answer".
// A hung daemon (t158): each request has its own reply timeout. If it did not answer shutdown or did not exit, the main process kills it itself:
// the daemon's tree is taken from a process snapshot made before shutdown, and only those with both the same pid and the same start time are killed (as t118, t139).
// We never kill by a bare pid: Windows quickly hands the pid of an exited process to a new one. The program exits in any case:
// if the daemon did not answer shutdown, within 9 s of shutdown; if it answered but did not exit, within 18.5 s (t214, t1028). Usually as soon as the daemon has exited.

import { app, dialog, BrowserWindow } from './adapters/electron/stop-all-ui.ts';
import path from 'node:path';
import { connect, daemonEntry } from '../daemon/client.js';
import { DATA_DIR } from '../daemon/protocol.js';
import { snapshot } from './proc-table.ts';
import { ownDaemon, readTail, lastListening } from './stop-fallback.ts';
import * as i18n from './i18n.ts';

/** The daemon's reply timeout for connect, list and shutdown. A live daemon answers in tens of ms; to shutdown, before it kills the tabs. */
export const ANSWER_MS = 2000;
/**
 * How long to wait for the daemon to exit after it answered shutdown. The daemon waits for the root pid of a new tab (up to 6 s, own-root.js PID_WAIT_MS),
 * checks it (up to 3 s, QUERY_MS, t141), kills the tab trees (up to 5 s, TREE_KILL_MS), with a ceiling of 15 s (CLOSED_MS in daemon/next/Daemon.ts, the sum of those waits plus 1 s),
 * and exits after 0.5 s: the worst case is 15.5 s. Waiting less is not allowed: we would kill the daemon while it kills the trees, and a root born
 * after the snapshot but before shutdown is not in our snapshot, so its children would outlive the program (t1028). Usually the daemon exits in a fraction of a second.
 */
export const DAEMON_EXIT_MS = 16500;
/**
 * The time from sending shutdown to the program's exit. The first process snapshot is taken even before the question, and we wait only for the second:
 * it gets the remainder of the time, but not less than SNAP_MIN_MS. If the daemon answered but did not exit: 16.5 s of waiting + a 2 s snapshot (STOP_MS).
 * If it did not answer: 2 s + up to 7 s for the snapshot (STOP_SILENT_MS), a reserve for when powershell is slow (a full gate run, load).
 * If there was no question and the first snapshot is still running, it ends no later than 5 s after shutdown, leaving the second 4 s or more.
 */
export const STOP_MS = 18500;
export const STOP_SILENT_MS = 9000;
const SNAP_MIN_MS = 2000;
/** The timeout of the first snapshot: it runs while the person reads the question, and is needed only when the daemon has to be killed. */
const SNAP_MS = 5000;

/** The shared Codex server: the person's own Codex uses it, so we never kill it, even if it ended up in the daemon's tree (as in codex-limits.js). */
const SHARED = /app-server\b.*--managed-daemon|pid-update-loop/i;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Whether the process is alive. @param {number} pid */
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as any).code === 'EPERM';
  }
};
/** The reply, or the timeout marker after ms. The losing promise will reject when the link closes, and its rejection is swallowed here. */
const within = (p: Promise<any>, ms: number) =>
  Promise.race([p.catch((e) => ({ failed: e })), sleep(ms).then(() => 'срок')]);

type Proc = { pid: number; ppid: number; started: number; cmd: string };

/**
 * The root and all its descendants from a snapshot. A child older than its parent is foreign: its parent exited and the pid went to our process.
 * @param {Proc[]} all @param {number} root
 * @returns {Proc[]}
 */
function treeOf(all: Proc[], root: number): Proc[] {
  const kids = new Map();
  for (const p of all) {
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid).push(p);
  }
  const top = all.find((p) => p.pid === root);
  const out = [];
  const seen = new Set();
  const q = top ? [top] : [];
  while (q.length) {
    const p = q.shift() as Proc;
    if (seen.has(p.pid)) continue;
    seen.add(p.pid);
    out.push(p);
    for (const c of kids.get(p.pid) || []) if (c.pid !== p.pid && c.started >= p.started) q.push(c);
  }
  return out;
}

/** Which of the list is alive as the same process: the pid is in the snapshot and the start time is the same. @param {Proc[]} list @param {Proc[]} now */
const sameNow = (list: Proc[], now: Proc[]) => {
  const keys = new Set(now.map((p) => `${p.pid} ${p.started}`));
  return list.filter((p) => keys.has(`${p.pid} ${p.started}`));
};

/**
 * Kill the daemon and its tree: from the snapshot taken before shutdown, only those alive now as the same process; the shared Codex server is not killed.
 * @param {(m: string) => void} log @param {number} pid @param {Promise<Proc[]>} before @param {number} until the exit deadline (Date.now)
 */
async function killDaemon(log: (m: string) => void, pid: number, before: Promise<Proc[]>, until: number) {
  const tree = treeOf(await before, pid);
  if (!tree.length) {
    log(`полная остановка: демона ${pid} нет в снимке процессов до остановки — не гашу (голым номером не гашу)`);
    return;
  }
  const now = await snapshot(Math.max(SNAP_MIN_MS, until - Date.now()));
  if (!now.length) {
    log(`полная остановка: демон ${pid} не погашен — снимок процессов не снят`);
    return;
  }
  const left = sameNow(tree, now).filter((p) => !SHARED.test(p.cmd));
  const killed = [];
  // One pid at a time on purpose, not `taskkill /T`: `left` is already the whole tree of the daemon (treeOf over the snapshot
  // before shutdown), and each member is checked by pid and start time against a fresh snapshot (sameNow). A live /T would walk
  // the parent links of now: it would take the shared Codex server (SHARED) and the children of a reused pid. What this misses:
  // a process born after the first snapshot (see DAEMON_EXIT_MS). The start-time check and the kill are milliseconds apart.
  for (const p of left) {
    try {
      process.kill(p.pid);
      killed.push(p.pid);
    } catch {
      /* already exited */
    }
  }
  if (!killed.length)
    log(`полная остановка: демона ${pid} в снимке нет тем же процессом (номер занят другим или он вышел) — не трогаю`);
  else
    log(
      `полная остановка: демон ${pid} погашен по номеру и времени запуска; из дерева (${tree.length}) погашено ${killed.length}: ${killed.join(', ')}`,
    );
}

/**
 * The question «Остановить всё?» (or the tray's «Выключить демона?», t2116) with its journal lines. sessions null: the
 * daemon gave no list. Returns whether the person agreed.
 * @param {{ log: (m: string) => void, tray?: { windows: boolean } }} c @param {any[] | null} sessions @param {number} working @param {number} waiting
 * @returns {Promise<boolean>}
 */
async function confirmStop(
  c: { log: (m: string) => void; tray?: { windows: boolean } },
  sessions: any[] | null,
  working: number,
  waiting: number,
): Promise<boolean> {
  const parts = sessions
    ? [
        working ? i18n.t('stop.working', 'working: {n}', { n: working }) : '',
        waiting ? i18n.t('stop.waiting', 'waiting for a reply: {n}', { n: waiting }) : '',
      ]
        .filter(Boolean)
        .join(', ')
    : i18n.t('stop.unknown', 'unknown: the daemon is not responding');
  const opts = c.tray
    ? trayAsk(sessions, working, waiting, c.tray.windows)
    : {
        type: 'warning' as const,
        title: 'Kermach',
        message: i18n.t('stop.ask', 'Stop all?'),
        detail: sessions
          ? i18n.t(
              'stop.detail',
              'Agents: {parts}. Their work will be interrupted.\nTabs will come back on the next start, and so will Claude conversations.',
              { parts },
            )
          : i18n.t(
              'stop.detailNoDaemon',
              'The terminal daemon is not responding: what the agents are doing is unknown. Their work will be interrupted.\nThe daemon will be shut down together with all tabs.',
            ),
        buttons: [i18n.t('stop.yes', 'Stop all'), i18n.t('common.cancel', 'Cancel')],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      };
  const p = parentWindow();
  asking = p.win;
  let response = 1;
  try {
    ({ response } = await dialog.showMessageBox(p.win, opts));
  } finally {
    asking = null;
    if (p.own && !p.win.isDestroyed()) p.win.destroy();
  }
  const from = c.tray ? ' из значка у часов' : '';
  if (response !== 0) {
    c.log(`полная остановка${from}: отказ (агенты ${parts || 'стоят'})`);
    return false;
  }
  c.log(`полная остановка${from}: подтверждена (агенты ${parts || 'стоят'})`);
  return true;
}

/**
 * D-019 (Fix 1, main/stop-fallback.ts): no client of the daemon was had. The pid of this data folder's daemon from its own
 * journal; when that process is alive, is this app's daemon and started before its «слушаю» line, it is killed as killDaemon
 * kills. A process snapshot is taken only when the journal's pid is alive: with no daemon there is nothing new.
 * Before the kill the person is asked, as for a connected daemon that gives no list (the tabs are not written to
 * sessions.json: the kill skips shutdown). A refusal kills nothing.
 * @param {{ log: (m: string) => void, tray?: { windows: boolean } }} c
 * @returns {Promise<'none' | 'refused' | 'killed'>} none: no daemon of ours by the journal
 */
async function stopByJournal(c: {
  log: (m: string) => void;
  tray?: { windows: boolean };
}): Promise<'none' | 'refused' | 'killed'> {
  const log = c.log;
  const tail = readTail(path.join(DATA_DIR, 'logs', 'daemon.log'));
  const last = lastListening(tail);
  if (!last || !alive(last.pid)) return 'none';
  const snap = await snapshot(SNAP_MS);
  let entry = '';
  try {
    entry = daemonEntry();
  } catch {
    /* no daemon file: nothing can be ours */
  }
  const r = ownDaemon(tail, snap, entry);
  if (!('proc' in r)) {
    log(`полная остановка: демон не на связи, по его журналу pid ${last.pid}, но ${r.why} — не гашу`);
    return 'none';
  }
  if (!(await confirmStop(c, null, 0, 0))) return 'refused';
  stopping = true;
  const t0 = Date.now();
  log(`полная остановка: демон не на связи, по его журналу это ${last.pid} — гашу по номеру и времени запуска`);
  await killDaemon(log, last.pid, Promise.resolve(snap), t0 + STOP_SILENT_MS);
  return 'killed';
}

let running = false;
/** The person agreed and the stop is running: there is no way back, the program will exit (t216: a second launch is deferred until the exit). */
let stopping = false;
/** The window under which the "Stop everything?" question is open now. */
let asking: Electron.BrowserWindow | null = null;

/**
 * The parent of the question: the focused window, otherwise a visible program window, otherwise a hidden always-on-top window (a question from the tray menu, no windows).
 * A question attached to an always-on-top window is also on top: on Windows an owner window is always below its owned windows.
 * @returns {{ win: Electron.BrowserWindow, own: boolean }}
 */
function parentWindow(): { win: Electron.BrowserWindow; own: boolean } {
  const win =
    BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible());
  if (win) return { win, own: false };
  const own = new BrowserWindow({
    show: false,
    width: 1,
    height: 1,
    frame: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'Kermach',
  });
  own.setAlwaysOnTop(true, 'screen-saver');
  return { win: own, own: true };
}

/**
 * The "Switch off the daemon?" question from the tray icon (t2116). What happens to agents, by the code: the daemon's shutdown (daemon/next/Daemon.ts) writes
 * sessions.json and kills the tab trees; at launch the tabs come up again: Claude with --resume, Codex with codex resume
 * by the conversation id, system agents and the Terminal from scratch (terminals.js, the header).
 * @param {any[] | null} sessions @param {number} working @param {number} waiting @param {boolean} windows
 */
function trayAsk(sessions: any[] | null, working: number, waiting: number, windows: boolean) {
  const agents = sessions ? sessions.filter((s) => s.meta && s.meta.kind && s.meta.kind !== 'shell').length : 0;
  const what = sessions
    ? i18n.t(
        'tray.askCounts',
        'Agents in tabs: {agents}, of them working: {working}, waiting for a reply: {waiting}. Tabs in total: {tabs}.',
        { agents, working, waiting, tabs: sessions.length },
      )
    : i18n.t(
        'stop.detailNoDaemon',
        'The terminal daemon is not responding: what the agents are doing is unknown. Their work will be interrupted.\nThe daemon will be shut down together with all tabs.',
      );
  return {
    type: 'warning' as const,
    title: 'Kermach',
    message: i18n.t('tray.ask', 'Turn off the daemon?'),
    detail: [
      what,
      sessions
        ? i18n.t(
            'tray.askWhat',
            "The daemon will save the list of tabs and close their processes: the agents' work will stop where it is now.",
          )
        : '',
      windows ? i18n.t('tray.askWindows', 'Kermach windows will close.') : '',
      i18n.t(
        'tray.askBack',
        'On the next Kermach start the tabs will come back: Claude and Codex will continue their conversations, other agents and terminals will start anew.',
      ),
    ]
      .filter(Boolean)
      .join('\n'),
    buttons: [i18n.t('tray.stopYes', 'Turn off the daemon'), i18n.t('common.cancel', 'Cancel')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
}

/**
 * Stop everything. Returns false if the person refused or a stop is already running.
 * If the question is already open, a repeated call brings it to the front (t158), and there is no second question.
 * The tray icon (t2116) calls with tray: the question always appears, even when the agents are idle, with the number of agents and what will happen to them;
 * tray.windows says whether Kermach windows are open (then they will close). The window's "Stop everything" button calls without tray, as before.
 * @param {{ log: (m: string) => void, link: { current: () => any, stop: () => void }, tray?: { windows: boolean } }} c
 * @returns {Promise<boolean>}
 */
async function stopAll(c: {
  log: (m: string) => void;
  link: { current: () => any; stop: () => void };
  tray?: { windows: boolean };
}): Promise<boolean> {
  if (running) {
    if (asking && !asking.isDestroyed()) {
      c.log('полная остановка: вопрос уже открыт — вывожу вперёд');
      asking.moveTop();
      asking.focus();
    } else {
      c.log('полная остановка: уже идёт');
    }
    return false;
  }
  running = true;
  try {
    // We do not start the daemon: if there is none, there is nothing to stop, only the exit.
    let d = c.link.current();
    let own = false;
    if (!d) {
      const r = await within(connect({ role: 'window', name: `stop ${process.pid}` }), ANSWER_MS);
      d = r && r !== 'срок' && !r.failed ? r : null;
      own = !!d;
      if (r === 'срок') c.log(`полная остановка: демон не ответил на подключение за ${ANSWER_MS} мс`);
    }
    if (d) {
      const pid = d.daemonPid;
      // The snapshot is taken before shutdown, while the daemon and its tabs are alive: we finish it off by the snapshot if the daemon hangs. We wait for it only then.
      const before = snapshot(SNAP_MS);
      const r = await within(d.request('list'), ANSWER_MS);
      const sessions = r && r !== 'срок' && !r.failed ? r.sessions : null;
      const working = sessions ? sessions.filter((s: any) => s.state === 'working').length : 0;
      const waiting = sessions ? sessions.filter((s: any) => s.state === 'waiting').length : 0;
      if (!sessions) c.log(`полная остановка: демон ${pid} не ответил на list за ${ANSWER_MS} мс`);
      if (c.tray || !sessions || working || waiting) {
        if (!(await confirmStop(c, sessions, working, waiting))) {
          if (own) d.close();
          return false;
        }
      }
      stopping = true;
      c.log(`полная остановка: демон ${pid}, вкладок ${sessions ? sessions.length : 'неизвестно'}`);
      const t0 = Date.now();
      const answer = await within(d.request('shutdown'), ANSWER_MS);
      if (answer === 'срок') c.log(`полная остановка: демон ${pid} не ответил на shutdown за ${ANSWER_MS} мс`);
      else if (answer && answer.failed) c.log(`полная остановка: shutdown не ответил: ${answer.failed}`);
      // We close the link ourselves right after the answer: otherwise the break after shutdown would keep the channel polling going (daemon-link.js); stop() removes it.
      c.link.stop();
      if (own) d.close();
      // If it did not answer there is nothing to wait for: it hung.
      if (answer !== 'срок') while (pid && alive(pid) && Date.now() - t0 < DAEMON_EXIT_MS) await sleep(100);
      if (pid && alive(pid)) {
        if (answer !== 'срок') c.log(`полная остановка: демон ${pid} не вышел за ${DAEMON_EXIT_MS} мс`);
        await killDaemon(c.log, pid, before, t0 + (answer === 'срок' ? STOP_SILENT_MS : STOP_MS));
      } else {
        c.log(`полная остановка: демон вышел за ${Date.now() - t0} мс`);
      }
    } else {
      const r = await stopByJournal(c);
      if (r === 'refused') return false;
      stopping = true;
      if (r === 'none') c.log('полная остановка: демона нет');
    }
    app.quit();
    return true;
  } catch (e) {
    // We did not reach app.quit, so the program lives on: a second launch opens a window again instead of waiting for the exit (t216).
    stopping = false;
    throw e;
  } finally {
    running = false;
  }
}

/** The stop is confirmed and running: the program will exit soon. */
const stopping_ = () => stopping;

export { stopAll, trayAsk, stopping_ as stopping, treeOf, sameNow };
