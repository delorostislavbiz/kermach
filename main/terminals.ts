// The project windows' terminals: the Claude, Codex and Terminal tabs. The terminals themselves live in the daemon, and the window only shows them.
// A window connects to terminals by number (sid). Each window has its own "sid to disconnect" table; it is also used to pick the window
// for a terminal's output and for its exit. When a window closes, all its terminals are disconnected, and the terminals themselves keep working.
// The order of tabs and their description are in tabs\<project number>.json (main\tabs.js).
// A tab from the file without a live terminal (the computer was rebooted, or the daemon was stopped) is started again when the window opens:
// Claude gets claude --resume <conversation number>; if the conversation is not on disk, a new conversation with a line in the tab (t165).
// Codex gets codex resume <conversation number> (codexSessionId from SessionStart), and without a number, afresh; Terminal starts afresh in the project folder. A system agent (agent:<id>, t183) also starts afresh, without continuing a conversation;
// if it was turned off or removed from the system, the tab stays finished with a line saying why.
// Important: a project has one window (project-window.js), and this condition holds the whole scheme together. The daemon keeps one subscription per
// "client and terminal" pair (the subscribers of a terminal are kept by its screen, daemon/next/infra/Screen.ts and domain/TabShell.ts), and the main process is one client for the daemon.
// If two windows showed one terminal, the second connection would silently replace the first.
import { app, webContents } from 'electron';
// The channels of the group terminals (contract/ipc/terminals.ts) go through main's IPC adapter (Migration 04 S6).
import * as ipc from './ipc/adapter.ts';
import sender from './sender.js';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import * as projects from './projects.js';
import * as projectWindow from './project-window.js';
import * as tabs from './tabs.ts';
import { findProgram } from './find-program.ts';
import * as agents from './agents.ts';
import * as claudeImages from './claude-images.ts';
// The tab's kind, name, colour and icon are shared with the notification (sound.js, t645).
import { KINDS, lookOf, kindOf } from './tab-look.ts';
import * as i18n from './i18n.js';
// The time limit for the daemon's answer to the plugin calls readTab, writeTab, terminals (t1999): if it hangs, the answer is { error }, not an endless wait.
// The environment of the kermach browser command (the old name terminalus, t381): the channel, the project signature and the command folder in PATH go into every new terminal of the project.
import type { DaemonClient } from './daemon-wire.ts';
import {
  early,
  reviving,
  reviveLeft,
  notices,
  fresh,
  state,
  subs,
  type Ctx,
  exits,
  abandoned,
  stateSubs,
} from './terminals/state.ts';
import { claudeHome, resumeIdOf } from './terminals/conversations.ts';
import { codexDirect, codexHookArgs } from './terminals/codex-install.ts';
import { ctxWinOk, isCardExtra, mcpRelease, CTX_MIN, CTX_MAX } from './terminals/launch-spec.ts';
import { entryOf, pickConnecting, pickSaved, pickLive, HAND_MARK } from './terminals/tab-view.ts';
import { attachTo, beginRevive, writeIn, onState } from './terminals/dispatch.ts';
import {
  revive,
  projectSessions,
  openTab,
  windowOfSession,
  daemon,
  openAutoContinue,
  openLinkTerminal,
  projectTabs,
  openFromPlugin,
  readTab,
  writeTab,
} from './terminals/service.ts';
import { showFromPlugin, hideFromPlugin, openAgentTask, taskTabsOf } from './terminals/agent-task.ts';

const serveTerminals = ipc.part('terminals');
/**
 * The agent's state in a tab (t13): a code from the daemon to a word on screen. One for the tabs, the side panel and the Projects window.
 * Empty means there is no state: an ordinary terminal, or an agent before its first question.
 */
export const STATE_WORDS = {
  working: 'работает',
  waiting: 'требует ответа',
  done: 'готов',
  error: 'ошибка',
  exited: 'завершён',
} as const;
/** How many characters accumulate before the connection: more is no longer hand typing; the excess is thrown away with a line in main.log. */
const EARLY_MAX = 1 << 20;
/** The windows connected to the terminal. */
function* watchersOf(sid: string) {
  for (const [wcId, m] of subs) {
    if (!m.has(sid)) continue;
    const wc = webContents.fromId(wcId);
    if (wc && !wc.isDestroyed()) yield { wc, m };
  }
}

/** The handlers, once per process. */
export function register(c: Ctx) {
  if (state.ctx) return;
  state.ctx = c;
  const log = c.log;
  const since = () => (c.t0 ? `; от запуска ${Date.now() - c.t0} мс` : '');

  // The event handlers go per client: the first one and the new one after a link break (t125).
  const wire = (d: DaemonClient) => {
    const again = !!lost;
    state.client = d;
    // The window's tabs are updated by the daemon's events: a new terminal, a name or colour change, an exit.
    const changed = (m: any) => {
      const w = windowOfSession(m.session);
      if (w) ipc.emit(w.webContents, 'term:changed');
    };
    d.on('created', changed);
    d.on('updated', changed);
    // The hidden tabs (t1059) by number come from created/updated and one list at connection: the state event without a window watching
    // does not need a list request every time (t1085).
    const hiddenS: Map<string, any> = new Map();
    const noteHidden = (s: any) => {
      if (!s || !s.sid) return;
      if (s.meta && s.meta.hidden) hiddenS.set(s.sid, s);
      else hiddenS.delete(s.sid);
    };
    d.on('created', (m: any) => noteHidden(m.session));
    d.on('updated', (m: any) => noteHidden(m.session));
    d.request('list').then(
      (r: any) => {
        for (const s of r.sessions || []) if (!hiddenS.has(s.sid)) noteHidden(s);
      },
      () => {},
    );
    // The sleep threshold of Claude tabs from Settings (t1771) goes to every new client: after a restart the daemon knows only the default.
    sendSleep(d);
    // The agent changed the conversation (/clear) or Codex sent its first number (SessionStart, t777), and the daemon sent a new meta.claudeSessionId
    // or meta.codexSessionId. It goes to the tabs file at once, even without a window: otherwise after a machine reboot the tab would start
    // with the old conversation, and a Codex whose window was closed before SessionStart would start with a new one (t793).
    d.on('updated', (m: any) => {
      const s = m.session;
      const kind = s && kindOf(s);
      if (kind !== 'claude' && kind !== 'codex') return;
      const field = kind === 'claude' ? 'claudeSessionId' : 'codexSessionId';
      const id = s.meta && s.meta[field];
      if (!id || !s.project) return;
      const pid = projects.projectId(s.project);
      const t = tabs.load(c.dataDir, pid, log).tabs.find((x) => x.sid === s.sid);
      if (!t || (t as any)[field] === id) return;
      tabs.patch(c.dataDir, pid, s.sid, { [field]: id } as any, log);
      log(
        `вкладка ${s.sid} в ${s.project}: разговор ${kind === 'claude' ? 'Claude' : 'Codex'} ${(t as any)[field] || 'нет'} → ${id}`,
      );
    });
    // The agent's state changed, so the window rereads the list, as on a name change. The Projects window does not listen to this event yet (t31).
    d.on('state', (m: any) => {
      const ws = [...watchersOf(m.sid)];
      for (const { wc } of ws) ipc.emit(wc, 'term:changed');
      // The window does not look at a hidden tab (t1059), but the "in background" list shows its state (t1061): for the project window too.
      const hs = ws.length ? null : hiddenS.get(m.sid);
      const w = hs ? windowOfSession(hs) : null;
      if (w) ipc.emit(w.webContents, 'term:changed');
      // The plugin subscribers (t276): the terminal's project comes from the daemon's list, and the event has only the number. One request per event, not per subscriber.
      if (!stateSubs.size) return;
      d.request('list').then(
        (r: any) => {
          const s = (r.sessions || []).find((x: any) => x.sid === m.sid);
          if (!s || !s.project) return;
          const pid = projects.projectId(s.project);
          const ev = { sid: m.sid, state: String(m.state || ''), by: String(m.by || ''), at: m.at };
          for (const sub of [...stateSubs]) {
            if (sub.projectId !== pid) continue;
            try {
              sub.cb(ev);
            } catch (e) {
              log(`состояние ${m.sid}: ошибка у подписчика: ${e instanceof Error ? e.stack : e}`);
            }
          }
        },
        () => {},
      );
    });
    d.on('exit', (m: any) => {
      // An old daemon does not send state in exit, so the tab is simply finished.
      if (m.state === 'error') exits.set(m.sid, 'error');
      else exits.delete(m.sid);
      // The window does not look at a hidden tab (t1059), and without this "in background: N" would count it even after the exit (t1724), like state above.
      const hs = hiddenS.get(m.sid);
      hiddenS.delete(m.sid);
      const hw = hs && ![...watchersOf(m.sid)].length ? windowOfSession(hs) : null;
      if (hw) ipc.emit(hw.webContents, 'term:changed');
      mcpRelease(m.sid);
      for (const { wc, m: table } of [...watchersOf(m.sid)]) {
        const off = table.get(m.sid);
        table.delete(m.sid);
        try {
          off && off();
        } catch {}
        ipc.emit(wc, 'term:exit', { sid: m.sid, code: m.code, state: m.state === 'error' ? 'error' : 'exited' });
        ipc.emit(wc, 'term:changed');
      }
    });
    d.on('close', () => {
      if (state.client !== d) return;
      state.client = null;
      lost = true;
      subs.clear();
      for (const wc of webContents.getAllWebContents())
        if (!wc.isDestroyed() && projectWindow.projectOf(wc)) ipc.emit(wc, 'term:lost');
    });
    // The link returned: the open project windows reread the tab list.
    if (again)
      for (const wc of webContents.getAllWebContents())
        if (!wc.isDestroyed() && projectWindow.projectOf(wc)) ipc.emit(wc, 'term:changed');
  };
  // An agent started by hand in a terminal (t406): if it was recognised or lost, the windows of these tabs reread the list.
  agents.watchShells({
    sessions: async () => (state.client ? (await state.client.request('list')).sessions : []),
    log,
    onQuit: (fn: () => void) => app.on('will-quit', fn),
  });
  agents.onRunning((sids) => {
    const seen = new Set();
    for (const sid of sids)
      for (const { wc } of [...watchersOf(sid)])
        if (!seen.has(wc.id)) {
          seen.add(wc.id);
          ipc.emit(wc, 'term:changed');
        }
    // To the daemon, who was started by hand (t1858, d399): it uses it to set the state from the title. An old daemon does not know the command, so one journal line.
    const d = state.client;
    if (!d || runsRefused === d) return;
    for (const sid of sids) {
      const kind = agents.runningIn(sid);
      d.request('runs', { sid, runs: kind }).catch((err: any) => {
        const msg = String((err && err.message) || err);
        // The tab closed between the poll and the request: this is not a daemon refusal.
        if (/нет терминала/.test(msg) || runsRefused === d) return;
        runsRefused = d;
        log(
          `агент в терминале демону не передан: ${msg} — состояние у такой вкладки появится после перезапуска демона`,
        );
      });
    }
  });
  /** The daemon client that refused the runs command (t1858): an old daemon, so we send no more. */
  let runsRefused: any = null;
  /** The link has already broken once: the next client is new. */
  let lost = false;
  if (c.link) c.link.onClient(wire);
  else c.daemon.then(wire, () => {});
  /** The sleep threshold the daemon has already accepted (t1771): a change of other settings sends no request. */
  let sleepSent = -1;
  /** The daemon client that refused the sleep command (t1836): an old daemon, so we send it no more requests, and Settings says "after a restart". */
  let sleepRefused: any = null;
  /** The sleep threshold from Settings goes to the daemon with a sleep request. An old daemon does not know the command, so one journal line, and the tabs work with its threshold. */
  function sendSleep(d: any) {
    if (sleepRefused === d) return;
    const min = require('./settings').get().sleepMin;
    d.request('sleep', { min }).then(
      (r: any) => {
        sleepSent = min;
        if (sleepRefused !== d) sleepRefused = null;
        if (r && r.env)
          log(
            `порог сна вкладок Claude: в «Настройках» ${min} мин, а у демона переменная KERMACH_SLEEP_MIN — действует ${r.min} мин`,
          );
      },
      (err: any) => {
        if (sleepRefused === d) return;
        sleepRefused = d;
        log(
          `порог сна вкладок Claude демону не передан: ${(err && err.message) || err} — заработает после перезапуска демона`,
        );
      },
    );
  }
  require('./settings').onChange((s: any) => {
    if (state.client && s.sleepMin !== sleepSent) sendSleep(state.client);
  });
  // Settings, General (t1836): whether the daemon accepted the sleep threshold. refused means the current daemon does not know the command.
  serveTerminals('term:sleepState', (e) => {
    if (!sender.allowed(e, 'term:sleepState')) return sender.refused();
    return { refused: !!state.client && sleepRefused === state.client };
  });

  // The window's tab list. open is the first call at window opening: tabs without a live terminal are started again.
  // Only at opening: otherwise a Claude that was exited in an open window would be started again at once.
  serveTerminals('term:list', async (e, o) => {
    if (!sender.allowed(e, 'term:list')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    // The window's first list failed and the window does not repeat it (project-page.js, first.error): there will be no revive in this window, and the tabs are closed for plugins (t582).
    const r = await daemon();
    if (!r.c) {
      if (o && o.open) beginRevive(e.sender);
      return r;
    }
    try {
      let job = reviving.get(p.id);
      if (!job && o && o.open) {
        // The "waiting to start" list comes before the answer to the window, so that the very first list already shows them as "connecting".
        const liveNow = new Set((await projectSessions(r.c, p.id)).map((x: any) => x.sid));
        reviveLeft.set(
          p.id,
          new Set(
            tabs
              .load(c.dataDir, p.id, log)
              .tabs.filter((t) => !liveNow.has(t.sid))
              .map((t) => t.sid),
          ),
        );
        job = revive(c, r.c, p, Number(o.cols) || 80, Number(o.rows) || 24)
          .catch((err) => {
            log(`запуск вкладок заново в ${p.path}: ${err}`);
          })
          .finally(() => {
            reviving.delete(p.id);
            reviveLeft.delete(p.id);
          });
        reviving.set(p.id, job);
      }
      // In the same tick as the reviveLeft queue: projectTabs does not see a gap "the window began, there is no queue" (t582).
      if (o && o.open) beginRevive(e.sender);
      // We do not wait (t192): the window receives the list at once, tabs without a terminal show "connecting"; each started one sends term:changed.
      const live = (await projectSessions(r.c, p.id)).filter((x: any) => !abandoned.has(x.sid));
      const bySid = new Map(live.map((s: any) => [s.sid, s]));
      // The order comes from the tabs file; the file appends terminals that are not in it to the end. The finished ones come with data from the file.
      const order = tabs.arrange(c.dataDir, p.id, live.map(entryOf), log);
      const saved = new Map(tabs.load(c.dataDir, p.id, log).tabs.map((t) => [t.sid, t]));
      const left = reviveLeft.get(p.id);
      const savedPick = (sid: string) => {
        const t = saved.get(sid) as import('./tabs').TabEntry;
        return left && left.has(sid) ? pickConnecting(t, p.path) : pickSaved(t, p.path);
      };
      agents.pokeShells();
      return { sessions: order.map((x) => (x.live ? pickLive(bySid.get(x.sid)) : savedPick(x.sid))) };
    } catch (err) {
      if (o && o.open) beginRevive(e.sender);
      return { error: String(err) };
    }
  });

  // A new tab: a terminal at the daemon and an immediate connection of the window to it. opts come from a plugin (host.openTab, t253) or { agent } of a Claude agent item.
  // The "+" menu and the empty window's buttons add human: true, and the item "Claude without permission questions" adds bypass: true too (t851); host.openTab does not let these fields through.
  // The code of the page's plugins runs in the same window (sender.js), so there is no full boundary here: even now it can write a command into a terminal (term:write).
  serveTerminals('term:create', async (e, { kind, cols, rows, opts }) => {
    if (!sender.allowed(e, 'term:create')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const plain = !!opts && typeof opts === 'object' && !Array.isArray(opts);
    const { human, bypass, ...rest } = plain ? opts : ({} as any);
    return openTab(
      p,
      kind,
      plain ? (Object.keys(rest).length ? rest : undefined) : opts,
      cols,
      rows,
      e.sender,
      human === true ? { bypass: bypass === true } : null,
      false,
      human === true ? { [HAND_MARK]: '1' } : undefined,
    );
  });

  /** The window's queue to a terminal (t446): it exists while attach waits for an answer or the accumulated input is still being sent. */
  const queueOf = (wcId: number, sid: string) => early.get(`${wcId} ${sid}`) || null;

  /** Put into the queue before the connection; beyond EARLY_MAX it is not put, with one line in main.log. */
  function pushEarly(h: any, sid: string, item: any, size: number) {
    if (h.len + size > EARLY_MAX) {
      if (!h.over) log(`ввод до подключения к терминалу ${sid}: больше ${EARLY_MAX} знаков, лишнее выброшено`);
      h.over = true;
      return false;
    }
    h.q.push(item);
    h.len += size;
    return true;
  }

  /**
   * Connected: the queue goes to the terminal in order. A paste checks the agent in its turn (await), and the keystrokes behind it wait, so the queue is not overtaken.
   * Then the last size. A new attach of the same window is still waiting (t210), and the queue and size remain for it.
   * It writes into the link of the last successful attach (h.to). If the link broke while a paste waited for the check (the Codex review), it does not write further:
   * an attach through the new link has already answered, so h.to is new and we write into it; if it is still waiting, the queue is its; if nobody waits, a drop, like typing without a subscription.
   */
  async function drain(key: string, h: any, wc: import('electron').WebContents, sid: string) {
    h.busy = true;
    let keys = 0,
      pastes = 0;
    while (h.q.length && early.get(key) === h && state.client === h.to) {
      const d = h.q.shift();
      h.len -= typeof d === 'string' ? d.length : String(d.text).length;
      if (typeof d === 'string') {
        writeIn(h.to, sid, d);
        keys++;
        continue;
      }
      // Only the pastes that reached the terminal go into the "handed over" line (t459): one that did not pass the agent check is not handed over.
      const sent = await pasteIn(wc, sid, d.text, d.mode).catch(() => false);
      if (sent) pastes++;
      d.done(sent);
    }
    h.busy = false;
    if (early.get(key) !== h) return;
    const size = !h.n && state.client === h.to && h.size && subs.get(wc.id)?.has(sid) ? h.size : null;
    if (keys || pastes || size)
      log(
        `ввод до подключения отдан терминалу ${sid}: нажатий ${keys}, вставок ${pastes}${size ? `, размер ${size.cols}×${size.rows}` : ''}`,
      );
    if (state.client !== h.to) {
      if (!h.n) dropEarly(key, h, sid, 'связь с демоном оборвалась, пока ввод уходил');
      return;
    }
    if (h.n) return;
    early.delete(key);
    if (size) h.to.send('resize', { sid, cols: size.cols, rows: size.rows });
    h.size = null;
  }

  /** Not connected: the queue and size go nowhere, and the pastes get false. */
  function dropEarly(key: string, h: any, sid: string, why: string) {
    if (early.get(key) === h) early.delete(key);
    const q = h.q,
      len = h.len;
    h.q = [];
    h.len = 0;
    h.size = null;
    for (const d of q) if (typeof d !== 'string') d.done(false);
    if (q.length) log(`ввод до подключения к терминалу ${sid} выброшен, знаков: ${len} — ${why}`);
  }

  // First all control characters are struck out (ESC, CR, C1): the page could have closed the brackets and "pressed" Enter.
  // A plain terminal (t406, an edit after Codex): the agent is checked against a fresh process table at the moment of the paste, and if it exited while the snapshot was being fixed,
  // we do not write; and the line breaks become spaces: PowerShell executes lines from inside the paste brackets, and Enter must be pressed by the person.
  /** A paste from a page into a connected terminal. */
  async function pasteIn(wc: import('electron').WebContents, sid: string, text: any, mode: any) {
    if (!state.client) return false;
    let s = null;
    try {
      s = ((await state.client.request('list')).sessions || []).find((x: any) => x.sid === sid);
    } catch {}
    if (!s || s.alive === false) return false;
    const shell = agents.isShell(s);
    if (shell) {
      const k = await agents.agentNow(s);
      if (!agents.takesPics(k)) {
        log(`вставка в терминал ${sid} не сделана: агента в нём уже нет`);
        return false;
      }
    } else if (!agents.takesPics(kindOf(s))) return false;
    const clean = String(text).replace(
      mode === 'path' ? /[\x00-\x1f\x7f-\x9f]/g : /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,
      '',
    );
    const body = shell ? clean.replace(/[\t\n]/g, ' ') : clean.replace(/\n/g, '\r');
    if (!state.client || !subs.get(wc.id)?.has(sid)) return false;
    state.client.send('write', { sid, data: `\x1b[200~${body}\x1b[201~` });
    return true;
  }

  // The connection to a project's live terminal happens at window opening and for terminals opened not from this window.
  serveTerminals('term:attach', async (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:attach')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    // The typing queue is set before the first await: keystrokes come right after the attach request (t446).
    const wcId = e.sender.id;
    const key = `${wcId} ${sid}`;
    const h = early.get(key) || { q: [], n: 0, len: 0, over: false, busy: false, size: null, to: null };
    h.n++;
    early.set(key, h);
    /**
     * The attach answer came: the queue goes to the terminal (to) or nowhere with a reason. A new attach of the same window is still waiting (t210), and the queue is its.
     * If the last one failed but an earlier attach had already connected the window and its subscription is alive (t446b), the queue goes to that one and not nowhere.
     */
    const release = (to: any, why: string) => {
      if (early.get(key) !== h) return;
      if (--h.n > 0 && !to) return;
      if (to) {
        h.to = to;
        if (!h.busy) drain(key, h, e.sender, sid);
        return;
      }
      if (h.to && state.client === h.to && subs.get(wcId)?.has(sid)) {
        if (!h.busy) drain(key, h, e.sender, sid);
        return;
      }
      dropEarly(key, h, sid, why);
    };
    const r = await daemon();
    if (!r.c) {
      release(null, r.error);
      return r;
    }
    try {
      const s = (await projectSessions(r.c, p.id)).find((x: any) => x.sid === sid);
      if (!s) {
        release(null, `у проекта нет терминала ${sid}`);
        return { error: `у проекта нет терминала ${sid}` };
      }
      await attachTo(r.c, e.sender, sid, cols, rows);
      log(
        `подключился к живому ${lookOf(kindOf(s)).title} в ${p.path}: терминал ${sid}, pid ${s.pid}${s.meta && s.meta.claudeSessionId ? `, разговор ${s.meta.claudeSessionId}` : ''}${since()}`,
      );
      // No IPC call gets in between the daemon's answer and this line (the continuation of await is a microtask): the queue goes out before new keystrokes.
      release(state.client === r.c ? r.c : null, 'связь с демоном сменилась');
      return { ok: true };
    } catch (err) {
      const msg = String((err as any).message || err);
      release(null, msg);
      return { error: msg };
    }
  });

  /** A project's live terminal at the daemon; null if there is no daemon or the terminal finished. */
  async function liveOf(r: any, id: string, sid: string) {
    if (!r.c) return null;
    try {
      return (await projectSessions(r.c, id)).find((x: any) => x.sid === sid) || null;
    } catch {
      return null;
    }
  }

  // "Colour and icon", "Rename". For a live terminal the daemon is the main source: otherwise at the next window opening
  // the tabs file would be rewritten with the old name from the daemon (tabs.arrange). For a finished one, only the file.
  serveTerminals('term:update', async (e, { sid, fields }) => {
    if (!sender.allowed(e, 'term:update')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const f = projects.checkLook(fields, ['title', 'color', 'icon']);
    if (!f.fields) return f;
    const r = await daemon();
    const live = await liveOf(r, p.id, sid);
    if (live) {
      try {
        await (r.c as any).request('update', { sid, ...f.fields });
      } catch (err) {
        return { error: String((err as any).message || err) };
      }
    }
    // The daemon sets the manual-name flag itself (titleManual in daemon/next/core/line.ts); for a finished tab, here.
    const inFile = tabs.patch(
      c.dataDir,
      p.id,
      sid,
      'title' in f.fields ? { ...f.fields, titleManual: '1' } : f.fields,
      log,
    );
    if (!live && !inFile) return { error: `у проекта нет вкладки ${sid}` };
    log(`вкладка ${sid} в ${p.path}${live ? '' : ' (завершённая)'}: ${JSON.stringify(f.fields)}`);
    return { ok: true, fields: f.fields };
  });

  // The window opened the tab on screen (t1470): the daemon clears its "not looked at" mark. There is no answer, as the window does not wait; if there is no daemon or tab, nothing.
  serveTerminals('term:seen', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:seen') || !projectWindow.projectOf(e.sender)) return;
    const r = await daemon();
    if (r.c) (r.c as any).request('seen', { sid: String(sid || '') }).catch(() => {});
  });

  // "Show" in the "in background" list (t1061): a window's hidden tab goes the same way as a plugin's ctx.showTab.
  serveTerminals('term:unhide', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:unhide')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return showFromPlugin(p, String(sid || ''));
  });
  // "Hide in background" in the tab menu (d307): back to the "in background" list.
  serveTerminals('term:hide', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:hide')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return hideFromPlugin(p, String(sid || ''));
  });
  // "Cache warm-up" in the Claude tab menu (t1795): the daemon sets or removes meta.warm, and the tabs file gets warm so that revive turns it on again.
  serveTerminals('term:warm', async (e, { sid, on }) => {
    if (!sender.allowed(e, 'term:warm')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const id = String(sid || '');
    const r = await daemon();
    const live = await liveOf(r, p.id, id);
    if (!live) return { error: `у проекта нет живого терминала ${id}` };
    // t2029: also for a terminal with a claude started by hand (runs from the daemon). It can always be turned off: claude could have already exited.
    if (on && (!live.meta || (live.meta.kind !== 'claude' && live.runs !== 'claude')))
      return { error: 'прогрев кеша — только у вкладки Claude или терминала, где запущен claude' };
    try {
      await (r.c as any).request('update', { sid: id, meta: { warm: on ? '1' : null } });
    } catch (err) {
      return { error: String((err as any).message || err) };
    }
    const t = tabs.load(c.dataDir, p.id, log).tabs.find((x) => x.sid === id);
    if (t) tabs.replace(c.dataDir, p.id, id, { ...t, warm: on ? '1' : undefined }, log);
    log(`вкладка ${id} в ${p.path}: прогрев кеша ${on ? 'включён' : 'выключен'}`);
    return { ok: true };
  });

  /**
   * The Claude tab's own for the context window (t2081): a live one, Claude on a subscription, not a Roadmap card's tab.
   * @param r the daemon() answer
   */
  async function ctxTab(r: any, p: { id: string }, id: string): Promise<{ live: any } | { error: string }> {
    const live = await liveOf(r, p.id, id);
    if (!live) return { error: `у проекта нет живого терминала ${id}` };
    if (!live.meta || live.meta.kind !== 'claude')
      return { error: i18n.t('term.ctxOnlyClaude', 'окно контекста — только у вкладки Claude') };
    if (isCardExtra(live.meta.extra))
      return { error: i18n.t('term.ctxCard', 'у вкладки карты окно контекста задаёт «Роадмап»') };
    return { live };
  }
  // "Context window…" in the Claude tab menu (t2081): value is the number of tokens as a string (100 thousand to 1 million) or '' meaning "as for everyone".
  // The daemon keeps meta.ctxWin and the tabs file keeps ctxWin; claude gets the key at the tab's next launch (revive, "Restart now").
  serveTerminals('term:ctxWin', async (e, { sid, value }) => {
    if (!sender.allowed(e, 'term:ctxWin')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const id = String(sid || '');
    const v = value === '' ? '' : String(value);
    if (v && !ctxWinOk(v))
      return {
        error: i18n.t('term.ctxBad', 'окно контекста — целое число от {min} до {max} токенов', {
          min: CTX_MIN,
          max: CTX_MAX,
        }),
      };
    const r = await daemon();
    const tab = await ctxTab(r, p, id);
    if ('error' in tab) return tab;
    try {
      await (r.c as any).request('update', { sid: id, meta: { ctxWin: v || null } });
    } catch (err) {
      return { error: String((err as any).message || err) };
    }
    const t = tabs.load(c.dataDir, p.id, log).tabs.find((x) => x.sid === id);
    if (t) tabs.replace(c.dataDir, p.id, id, { ...t, ctxWin: v || undefined }, log);
    const run = tab.live.meta && ctxWinOk(tab.live.meta.ctxRun) ? String(tab.live.meta.ctxRun) : '';
    log(
      `вкладка ${id} в ${p.path}: окно контекста ${v || 'как у всех'}${v === run ? '' : ', подействует после перезапуска вкладки'}`,
    );
    return { ok: true, ctxWin: v, ctxRun: run };
  });
  // The shared window from the Claude settings (t2081, "As for everyone (now N)"): autoCompactWindow in settings.json of the settings folder. Read only.
  serveTerminals('term:ctxDefault', (e) => {
    if (!sender.allowed(e, 'term:ctxDefault')) return sender.refused();
    try {
      const v = JSON.parse(fs.readFileSync(path.join(claudeHome(), 'settings.json'), 'utf8')).autoCompactWindow;
      return { value: typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' ? v : '' };
    } catch {
      return { value: '' };
    }
  });
  // "Restart now" (t2081): the Claude tab is closed and started again by the same path as at window opening (revive),
  // with the same conversation, name, place in the strip and the new context window. The terminal number changes, as for any restarted tab.
  serveTerminals('term:restart', async (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:restart')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const id = String(sid || '');
    const r = await daemon();
    const tab = await ctxTab(r, p, id);
    if ('error' in tab) return tab;
    if (reviving.get(p.id))
      return { error: i18n.t('term.restartBusy', 'вкладки окна ещё запускаются — повторите через минуту') };
    if (!tabs.load(c.dataDir, p.id, log).tabs.some((x) => x.sid === id))
      return { error: `вкладки ${id} нет в файле вкладок` };
    const cl = r.c as any;
    // The queue goes before the terminal stops: the window's list at once gives the tab as "connecting" (pickConnecting) and not "finished",
    // and the window will replace it with the new tab in the same place (project-page.js, t192). reviving holds a second restart and the window opening.
    let release: (v?: any) => void = (): void => {};
    const job = new Promise<void>((res) => {
      release = res;
    });
    reviving.set(p.id, job);
    reviveLeft.set(p.id, new Set([id]));
    try {
      try {
        await cl.request('kill', { sid: id });
      } catch (err) {
        return { error: String((err as any).message || err) };
      }
      // The daemon keeps only live terminals in list: we wait until the terminal exits, otherwise revive would see the conversation as busy.
      for (let i = 0; i < 75 && (await projectSessions(cl, p.id)).some((x: any) => x.sid === id); i++)
        await new Promise((res) => setTimeout(res, 200));
      if ((await projectSessions(cl, p.id)).some((x: any) => x.sid === id))
        return { error: `терминал ${id} не вышел за 15 с` };
      log(`вкладка ${id} в ${p.path}: перезапуск по просьбе человека (окно контекста)`);
      await revive(c, cl, p, Number(cols) || 80, Number(rows) || 24).catch((err) => {
        log(`перезапуск вкладки ${id} в ${p.path}: ${err}`);
      });
      return notices.has(id) ? { error: notices.get(id) } : { ok: true };
    } finally {
      if (reviving.get(p.id) === job) reviving.delete(p.id);
      reviveLeft.delete(p.id);
      release();
      const w = projectWindow.windowFor(p.id);
      if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:changed');
    }
  });

  // Tab order by mouse (t211): the window sends the terminal numbers in the new order, and the tabs file rearranges them.
  // The "Codex hook" line in Settings (t797): the Projects window too, and the window may have no project.
  serveTerminals('codexHook:status', (e) =>
    sender.allowed(e, 'codexHook:status') ? state.codexCheck : sender.refused(),
  );
  serveTerminals('codexHook:recheck', async (e) => {
    if (!sender.allowed(e, 'codexHook:recheck')) return sender.refused();
    const r = await daemon();
    if (!r.c) return { error: r.error || 'нет связи с демоном' };
    if (!r.c.codexHookArgs.length) return { error: i18n.t('term.codexHookNone', 'демон запущен без хука Codex') };
    const found = findProgram('codex');
    if (!found || !codexDirect(found))
      return {
        error: i18n.t(
          'term.codexHookNoProgram',
          'Codex не найден или запускается своей обёрткой .cmd — хук не передаётся',
        ),
      };
    await codexHookArgs(r.c, os.homedir(), true);
    log(
      `хук Codex проверен снова из «Настроек»: ${state.codexCheck ? `${state.codexCheck.state}${state.codexCheck.why ? ` (${state.codexCheck.why})` : ''}` : 'итога нет'}`,
    );
    return state.codexCheck;
  });
  serveTerminals('term:reorder', (e, { sids }) => {
    if (!sender.allowed(e, 'term:reorder')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    if (!Array.isArray(sids) || sids.length > 500 || sids.some((x) => typeof x !== 'string'))
      return { error: 'порядок вкладок: ждал список номеров' };
    const changed = tabs.reorder(c.dataDir, p.id, sids, log);
    if (changed) log(`порядок вкладок в ${p.path}: ${sids.length}`);
    return { ok: true, changed };
  });

  // "Close terminal": a live one is stopped first and then removed from the tabs file.
  // The answer comes only after the exit: otherwise the tab list could see the terminal alive and append it to the file again.
  // The daemon removes a terminal from its list before it broadcasts the exit (daemon/next/Daemon.ts, the exit handler).
  serveTerminals('term:close', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:close')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    // The tab is still "connecting" (t192): we remove it from the launch queue before anything else.
    const waiting = reviveLeft.get(p.id);
    if (waiting) waiting.delete(sid);
    const r = await daemon();
    const live = await liveOf(r, p.id, sid);
    if (live) {
      const d = r.c as DaemonClient;
      let on: (m: any) => void = (): void => {};
      let timer: NodeJS.Timeout | undefined;
      const gone = new Promise((resolve) => {
        on = (m) => {
          if (m.sid === sid) resolve(true);
        };
        timer = setTimeout(() => resolve(false), 5000);
        d.on('exit', on);
      });
      try {
        await d.request('kill', { sid });
        if (!(await gone)) return { error: i18n.t('term.stopSlow', 'терминал не остановился за 5 секунд') };
      } catch (err) {
        return { error: String((err as any).message || err) };
      } finally {
        clearTimeout(timer);
        d.off('exit', on);
      }
    }
    tabs.remove(c.dataDir, p.id, sid, log);
    exits.delete(sid);
    notices.delete(sid);
    fresh.delete(sid);
    log(
      `закрыл вкладку ${sid} в ${p.path}${live ? `: остановил ${lookOf(kindOf(live)).title}, pid ${live.pid}${live.meta && live.meta.claudeSessionId ? `, разговор ${live.meta.claudeSessionId}` : ''}` : ' (завершённая)'}`,
    );
    return { ok: true };
  });

  // Keys and size go only to the terminals the window is connected to.
  // The window is still connecting to this terminal or giving out what accumulated (t446): the keystroke stands in the queue behind the previous ones.
  ipc.serveRaw('term:write', (e, { sid, data }) => {
    if (!sender.allowed(e, 'term:write')) return;
    const h = queueOf(e.sender.id, sid);
    if (h) {
      if (typeof data === 'string') pushEarly(h, sid, data, data.length);
      return;
    }
    if (state.client && subs.get(e.sender.id)?.has(sid)) writeIn(state.client, sid, data);
  });
  // A snapshot (t38) and an element description (t39) from a page go into the terminal of an agent that understands a picture by its path (pics in the catalogue, t416),
  // inside the paste brackets, and Enter is not pressed. During a connection (t446) they go into the same queue as keystrokes: the agent check and the write each in their turn.
  serveTerminals('term:paste', async (e, { sid, text, mode }) => {
    if (!sender.allowed(e, 'term:paste')) return false;
    const h = queueOf(e.sender.id, sid);
    if (h)
      return new Promise((done) => {
        if (!pushEarly(h, sid, { text, mode, done }, String(text).length)) done(false);
      });
    if (!state.client || !subs.get(e.sender.id)?.has(sid)) return false;
    return pasteIn(e.sender, sid, text, mode);
  });
  // The picture "[Image #N]" from a Claude tab's conversation (t1148): the conversation number is at the daemon, and the window knows only the sid.
  // If it is not Claude, there is no daemon, or there is no number, { missing: true }, and the window writes "picture not found".
  serveTerminals('term:image', async (e, { sid, n }) => {
    if (!sender.allowed(e, 'term:image')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p || typeof sid !== 'string') return { missing: true };
    const s = await liveOf(await daemon(), p.id, sid);
    const id = s && s.meta && s.meta.claudeSessionId;
    return id ? claudeImages.imageOf(id, Number(n)) : { missing: true };
  });
  // The size during a connection (t446): only the last one accumulates, and it goes after the typing queue.
  ipc.serveRaw('term:resize', (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:resize')) return;
    const h = queueOf(e.sender.id, sid);
    if (h) {
      h.size = { cols, rows };
      return;
    }
    if (state.client && subs.get(e.sender.id)?.has(sid)) state.client.send('resize', { sid, cols, rows });
  });
}

/** For internal use, for check t89: how many entries are in exits. */
export const exitsSize = () => exits.size;
/** For internal use, for check t117: how many entries are in notices. */
export const noticesSize = () => notices.size;

export {
  KINDS,
  resumeIdOf,
  onState,
  openFromPlugin,
  openAutoContinue,
  openLinkTerminal,
  readTab,
  writeTab,
  projectTabs,
  openAgentTask,
  taskTabsOf,
  showFromPlugin,
  hideFromPlugin,
};
