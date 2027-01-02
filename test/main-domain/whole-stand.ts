// The stand of projects-window-harness.ts with everything a page can call: the Projects window, an open project window,
// the terminals over a stand-in daemon with one live tab, the Dashboard, the links and the points of a project. The
// handlers and both sender checks are the program's own. `trace` is all that a refused call must leave as it was.
import channel from 'node:diagnostics_channel';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { removeFolder } from '../remove-folder.ts';
import { acts, from, serveProjectsWindow, type StandWindow, windows, written } from './projects-window-harness.ts';

const require = createRequire(import.meta.url);
const PROJECTS = 'kermach-app://app/renderer/dist/projects.html';

/** A call from the main frame of an open window. */
export const fromWindow = (w: StandWindow) => ({ sender: w.webContents, senderFrame: w.webContents.mainFrame });

/** The window of that number in `windows`, once it has its page: waited for by its state, a slow computer takes longer. */
export async function opened(n: number): Promise<StandWindow> {
  const end = Date.now() + 10_000;
  while (!windows[n]?.webContents.mainFrame.url) {
    if (Date.now() > end) throw new Error(windows[n] ? `window ${n} got no page in 10 s` : `no window ${n} in 10 s`);
    await new Promise((done) => setTimeout(done, 5));
  }
  return windows[n];
}

export async function wholeStand() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-whole-stand-')));
  const dataDir = path.join(root, 'data');
  const dir = path.join(root, 'project');
  fs.mkdirSync(dir);
  for (const name of ['a.md', 'a.png']) fs.writeFileSync(path.join(dir, name), 'a\n');
  const { projectId } = require('../../dist/main/projects.js') as typeof import('../../main/projects.ts');
  const project = { id: projectId(dir), name: 'project', path: dir, color: '#737373', icon: 'folder', pinned: true };

  // Programs: the launch thread is a stand-in that writes the program down; any other start is seen on node's own channel.
  const started: string[] = [];
  const born = (m: unknown) =>
    void started.push(String((m as { process: { spawnargs?: string[] } }).process.spawnargs ?? 'a program'));
  channel.subscribe('child_process', born);
  require('../../dist/main/exec-worker.js').execWorker = () => ({
    run: async (file: string, args: string[]) => {
      // The automations read the Scheduler in the background, at a time of their own: that is not the call's doing.
      if (!args.includes('/Query')) started.push(file);
      return { code: 1, err: null, stdout: '', stderr: '', out: '' };
    },
    stop: () => {},
  });

  // The daemon: what it was asked for, but for reading.
  const asked: string[] = [];
  const session = {
    sid: 's1',
    project: dir,
    alive: true,
    createdAt: '2026-01-01',
    meta: { kind: 'claude', title: 't' },
  };
  const ask = (cmd: string, a?: unknown) => {
    if (cmd !== 'list' && cmd !== 'sleep') asked.push(`${cmd} ${JSON.stringify(a)?.slice(0, 200)}`);
    return cmd === 'list' ? { sessions: [session] } : {};
  };
  const daemon = {
    hooksSettings: '',
    codexHookArgs: [],
    ending: new Set(),
    on: () => {},
    off: () => {},
    request: async (cmd: string, a?: unknown) => ask(cmd, a),
    send: (cmd: string, a?: unknown) => void ask(cmd, a),
    attach: async (sid: string) => {
      ask('attach', sid);
      return { detach: () => {} };
    },
  } as never;

  const groups = [{ id: 'g1', name: 'group' }];
  const { call, data, logs, handlers } = await serveProjectsWindow({
    dataDir,
    projects: [project],
    groups,
    daemon,
    senderCheck: true,
  });
  const ctx = { dataDir, log: (m: string) => void logs.push(m), daemon: Promise.resolve(daemon), data };
  require('../../dist/main/terminals.js').register(ctx);
  require('../../dist/main/dashboard-window.js').register(ctx);
  require('../../dist/main/project-history.js').register({ ...ctx, changed: () => {} });
  require('../../dist/main/ipc/links.js').serveLinks({ fs });
  const first = windows.length;
  require('../../dist/main/project-window.js').open(ctx, project);
  // The page of the window is loaded after the snapshot of the old storage.
  const window = await opened(first);
  // The page shows the tab, so a key pressed in it goes to the daemon.
  await call('term:attach', fromWindow(window), { sid: 's1', cols: 80, rows: 24 });

  return {
    call,
    handlers,
    asked,
    started,
    window,
    project,
    dir,
    fromProjects: () => from(PROJECTS),
    /** The files, the list of projects, the windows, the programs, the dialogs and the requests to the daemon so far. */
    trace: () => ({
      files: written(dataDir, dir),
      list: JSON.stringify(data),
      windows: windows.map((w) => `${w.webContents.mainFrame.url} ${w.gone} ${w.minimized}`),
      started: [...started],
      acts: [...acts],
      asked: [...asked],
    }),
    end: () => {
      channel.unsubscribe('child_process', born);
      for (const w of windows) if (!w.gone) w.close();
      removeFolder(root);
    },
  };
}
