// The window channels of the person's own tab icons (t2117): tabIcons:list (synchronous), tabIcons:add,
// tabIcons:remove, and the event tabIcons:changed to every window after a change. An IPC adapter (docs/main-design.md
// §2.1): the sender check, one call into main/tab-look.ts, the answer. Moved out of tab-look.js in Migration 04 S8, so
// that tab-look.ts does not import Electron; tab-look.ts loads this file in initIcons, where it took Electron before.
import { BrowserWindow } from 'electron';
// The tabIcons channels (group settings, contract/ipc/settings.ts) go through main's IPC adapter (Migration 04 S6).
import { emit, part } from './adapter.ts';
import * as sender from '../sender.ts';
import type { OwnIcon } from '../tab-look.ts';

/** What the channels call in main/tab-look.ts. */
export interface IconsApp {
  readIcons(): OwnIcon[];
  addIcon(text: unknown, name: unknown): { id: string; list: OwnIcon[] } | { error: string };
  removeIcon(id: unknown): { list: OwnIcon[] };
  log(m: string): void;
}

export function serveIcons(app: IconsApp): void {
  const serveSettings = part('settings');
  const tell = (list: unknown) => {
    for (const w of BrowserWindow.getAllWindows())
      if (!w.isDestroyed()) emit(w.webContents, 'tabIcons:changed', list as unknown[]);
  };
  serveSettings('tabIcons:list', () => app.readIcons());
  serveSettings('tabIcons:add', (e, text, name) => {
    if (!sender.allowed(e, 'tabIcons:add')) return sender.refused();
    try {
      const r = app.addIcon(text, name);
      if ('list' in r) tell(r.list);
      return r;
    } catch (err) {
      app.log(`свои иконки: не добавлена: ${err}`);
      return { error: 'bad' };
    }
  });
  serveSettings('tabIcons:remove', (e, id) => {
    if (!sender.allowed(e, 'tabIcons:remove')) return sender.refused();
    try {
      const r = app.removeIcon(id);
      tell(r.list);
      return r;
    } catch (err) {
      app.log(`свои иконки: не удалена: ${err}`);
      return { error: 'bad' };
    }
  });
}
