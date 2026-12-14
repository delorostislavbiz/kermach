import { webContents, app } from 'electron';
// The channels of the group terminals (contract/ipc/terminals.ts) go through main's IPC adapter (Migration 04 S6).
// This file is the wire (docs/main-design.md §2.1): it registers each channel, checks the sender, takes the project from
// the sender's window and calls one handler of main/terminals/handlers.ts, which holds the logic and the daemon events.
// The arguments are taken apart here, in the parameters, as the channel's payload came (crooked-ipc.jsonl pins it).
import * as ipc from './adapter.ts';
import { start, type TermWindows } from '../terminals/handlers.ts';
import type { Ctx } from '../terminals/state.ts';
import * as sender from '../sender.ts';
import * as projectWindow from '../project-window.ts';

export const serveTerminals = ipc.part('terminals');

/** What the handlers take from Electron. */
const windows: TermWindows = {
  fromId: (id) => webContents.fromId(id),
  projectWindows: () =>
    webContents.getAllWebContents().filter((wc) => !wc.isDestroyed() && projectWindow.projectOf(wc)),
  windowOf: (projectId) => {
    const w = projectWindow.windowFor(projectId);
    return w && !w.isDestroyed() ? w.webContents : null;
  },
  onQuit: (fn) => app.on('will-quit', fn),
  emit: ipc.emit,
};

/** The handlers, once per process. */
export function register(c: Ctx) {
  const h = start(c, windows);
  if (!h) return;

  serveTerminals('term:sleepState', (e) => {
    if (!sender.allowed(e, 'term:sleepState')) return sender.refused();
    return h.sleepState();
  });
  serveTerminals('term:list', async (e, o) => {
    if (!sender.allowed(e, 'term:list')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.list(e.sender, p, o);
  });
  serveTerminals('term:create', async (e, { kind, cols, rows, opts }) => {
    if (!sender.allowed(e, 'term:create')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.create(e.sender, p, kind, cols, rows, opts);
  });
  serveTerminals('term:attach', async (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:attach')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.attach(e.sender, p, sid, cols, rows);
  });
  serveTerminals('term:update', async (e, { sid, fields }) => {
    if (!sender.allowed(e, 'term:update')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.update(p, sid, fields);
  });
  serveTerminals('term:seen', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:seen') || !projectWindow.projectOf(e.sender)) return;
    return h.seen(sid);
  });
  serveTerminals('term:unhide', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:unhide')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.unhide(p, sid);
  });
  serveTerminals('term:hide', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:hide')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.hide(p, sid);
  });
  serveTerminals('term:warm', async (e, { sid, on }) => {
    if (!sender.allowed(e, 'term:warm')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.warm(p, sid, on);
  });
  serveTerminals('term:ctxWin', async (e, { sid, value }) => {
    if (!sender.allowed(e, 'term:ctxWin')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.ctxWin(p, sid, value);
  });
  serveTerminals('term:ctxDefault', (e) => {
    if (!sender.allowed(e, 'term:ctxDefault')) return sender.refused();
    return h.ctxDefault();
  });
  serveTerminals('term:restart', async (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:restart')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.restart(p, sid, cols, rows);
  });
  serveTerminals('codexHook:status', (e) =>
    sender.allowed(e, 'codexHook:status') ? h.codexHookStatus() : sender.refused(),
  );
  serveTerminals('codexHook:recheck', async (e) => {
    if (!sender.allowed(e, 'codexHook:recheck')) return sender.refused();
    return h.codexHookRecheck();
  });
  serveTerminals('term:reorder', (e, { sids }) => {
    if (!sender.allowed(e, 'term:reorder')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.reorder(p, sids);
  });
  serveTerminals('term:close', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:close')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return h.close(p, sid);
  });
  ipc.serveRaw('term:write', (e, { sid, data }) => {
    if (!sender.allowed(e, 'term:write')) return;
    h.write(e.sender.id, sid, data);
  });
  serveTerminals('term:paste', async (e, { sid, text, mode }) => {
    if (!sender.allowed(e, 'term:paste')) return false;
    return h.paste(e.sender, sid, text, mode);
  });
  serveTerminals('term:image', async (e, { sid, n }) => {
    if (!sender.allowed(e, 'term:image')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { missing: true };
    return h.image(p, sid, n);
  });
  ipc.serveRaw('term:resize', (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:resize')) return;
    h.resize(e.sender.id, sid, cols, rows);
  });
}
