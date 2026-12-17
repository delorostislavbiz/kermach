import * as ipc from '../ipc/adapter.ts';
import type { DaemonClient } from '../daemon-wire.ts';
import * as agents from '../agents.ts';
import * as sender from '../sender.ts';
import { reviveBegun, ENV, subs, fresh, early, stateSubs, state, firstListTimers, type Wc } from './state.ts';

/** Mark a window in reviveBegun; when the window is closed, the number is removed. */
export const beginRevive = (wc: Wc) => {
  if (reviveBegun.has(wc.id)) return;
  const id = wc.id;
  reviveBegun.add(id);
  wc.once('destroyed', () => reviveBegun.delete(id));
};
/**
 * The deadline for the first list (t592): the window's page crashed before term:list, so there will be no revive, and otherwise the tabs from the file "wait" for a plugin while the window is open.
 * The countdown starts from the plugin's first question without a begun revive; when the deadline passes, the window counts as begun, and the onState subscribers get an empty event.
 */
export const FIRST_LIST_MS = Number(ENV('FIRST_LIST_MS')) || 30000;
/** Disconnect a window from all its terminals. */
function detachAll(wcId: number) {
  const m = subs.get(wcId);
  if (!m) return;
  for (const off of m.values()) {
    try {
      off();
    } catch {}
  }
  subs.delete(wcId);
  for (const [k, h] of [...early]) {
    if (!k.startsWith(`${wcId} `)) continue;
    early.delete(k);
    for (const d of h.q) if (typeof d !== 'string') d.done(false);
  }
}
/** The window's keystrokes go to the terminal. */
export function writeIn(c: DaemonClient, sid: string, data: any) {
  c.send('write', { sid, data });
  // Enter, Ctrl+C, Ctrl+D: an agent could have started or exited in the terminal (t406). If it is not a terminal, agents skips it itself.
  if (typeof data === 'string' && /[\r\x03\x04]/.test(data)) agents.pokeShell(sid);
}
/**
 * Connect a window to a terminal; the output goes to the window as the term:data { sid, data } event.
 */
export async function attachTo(c: DaemonClient, wc: Wc, sid: string, cols: number, rows: number) {
  let m = subs.get(wc.id);
  if (!m) {
    m = new Map();
    subs.set(wc.id, m);
    const wcId = wc.id;
    wc.once('destroyed', () => detachAll(wcId));
  }
  // The same window connects to the same terminal again (the page was reloaded): the old disconnection comes first.
  // The daemon keeps one subscription per link: a detach after the new attach would remove the new one too, so the order stays the same.
  // While the daemon answers, a stub stands in place of the subscription (t471): the paste and keystrokes of the previous attach get through instead of "not connected".
  const old = m.get(sid);
  if (old) {
    try {
      old();
    } catch {}
  }
  const wait = () => {};
  m.set(sid, wait);
  // The attach mark (Migration 05, D-047): what came of this terminal before it is old, the snapshot after it holds it all.
  // Only to a window on a new page (as prefs:changed, D-036); a legacy page gets the same events as before.
  if (!wc.isDestroyed() && sender.nextPage(wc.getURL())) ipc.emit(wc, 'term:attached', { sid });
  // The line "a new conversation started" (t165) comes before the screen snapshot, so it is above Claude's output. Its colour is like the window's messages (terminal.js, notice).
  const line = fresh.get(sid);
  if (line) ipc.emit(wc, 'term:data', { sid, data: `\x1b[38;2;141;145;165m[${line}]\x1b[0m\r\n` });
  let sub;
  try {
    sub = await c.attach(sid, { cols, rows }, (data) => {
      if (!wc.isDestroyed()) ipc.emit(wc, 'term:data', { sid, data });
    });
  } catch (err) {
    if (m.get(sid) === wait) m.delete(sid);
    throw err;
  }
  if (wc.isDestroyed()) {
    sub.detach();
    throw new Error('окно закрыто');
  }
  m.set(sid, sub.detach);
}
/** The countdown of the window's first-list deadline (t592), one per window. */
export function armFirstList(wc: Electron.WebContents, projectId: string) {
  const id = wc.id;
  if (firstListTimers.has(id)) return;
  firstListTimers.add(id);
  const t = setTimeout(() => {
    firstListTimers.delete(id);
    if (wc.isDestroyed() || reviveBegun.has(id)) return;
    beginRevive(wc);
    if (state.ctx)
      state.ctx.log(
        `окно проекта ${projectId} не попросило список вкладок за ${FIRST_LIST_MS} мс — вкладки без терминала для плагинов закрыты`,
      );
    // A plugin reconciles statuses by onState: without an event the card would hang "in progress" until the next state change.
    const ev = { sid: '', state: '', by: 'first-list', at: Date.now() };
    for (const sub of [...stateSubs]) {
      if (sub.projectId !== projectId) continue;
      try {
        sub.cb(ev);
      } catch (e) {
        if (state.ctx) state.ctx.log(`срок первого списка: ошибка у подписчика: ${e instanceof Error ? e.stack : e}`);
      }
    }
  }, FIRST_LIST_MS);
  wc.once('destroyed', () => {
    clearTimeout(t);
    firstListTimers.delete(id);
  });
}
/** Subscribe to a state change of a project's tabs; the answer is the unsubscribe. */
export function onState(projectId: string, cb: (m: { sid: string; state: string; by: string; at: number }) => void) {
  const sub = { projectId, cb };
  stateSubs.add(sub);
  return () => {
    stateSubs.delete(sub);
  };
}
