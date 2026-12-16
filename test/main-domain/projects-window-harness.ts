// A stand for the answers of main's real handlers (docs/answers-05-s2.md §2): the build of main as the app loads it,
// with Electron and ipcMain stood in. register() of the Projects window (main/projects-window.ts, through openFolder)
// registers its channels and those of Settings (settings.register) through the IPC adapter, and the stand keeps them.
// No window opens: this is node, the app is never ready (whenReady waits), so the parts that wait for it do nothing.
// The data folder is a new temporary one; `answer` decodes a handler's answer with the contract's success schema,
// unknown keys an error, as the baselines are checked (test/transcripts/schemas.mts).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Exit } from 'effect';
import { byTag, decode } from '../transcripts/schemas.mts';

const require = createRequire(import.meta.url);
const noop = () => {};
/** What register() of the Projects window reads of Electron at once. */
const electron = {
  app: {
    whenReady: () => new Promise<never>(noop),
    isReady: () => false,
    on: noop,
    once: noop,
    getLocale: () => 'ru',
    getPreferredSystemLanguages: () => ['ru'],
    getPath: () => os.tmpdir(),
  },
  ipcMain: { handle: noop, on: noop },
  webContents: { getAllWebContents: () => [] },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  nativeTheme: { shouldUseDarkColors: false, themeSource: 'system', on: noop },
  systemPreferences: { getAccentColor: () => '', on: noop },
  dialog: {},
  nativeImage: {},
  net: {},
  session: {},
  protocol: {},
  Menu: {},
  Tray: {},
  clipboard: {},
  powerMonitor: { on: noop },
  shell: {},
  screen: { getAllDisplays: () => [], on: noop },
};
require.cache[require.resolve('electron')] = { exports: electron } as unknown as NodeJS.Module;
// The build, as the app loads it: main's sources require TypeScript siblings that only the build resolves (S8).
const adapter = require('../../dist/main/ipc/adapter.js') as typeof import('../../main/ipc/adapter.ts');
const paths = require('../../dist/main/paths.js') as typeof import('../../main/paths.ts');
const projectsWindow = require('../../dist/main/projects-window.js') as typeof import('../../main/projects-window.ts');

type ProjectsData = NonNullable<Parameters<typeof projectsWindow.openFolder>[0]['data']>;
/** A handler as the adapter registered it. */
export type Handler = (e: unknown, ...args: unknown[]) => unknown;

/** An event from the Projects window: its main frame, a page of the program (main/sender.ts allowed). */
export const fromProjectsWindow = () => from(pathToFileURL(path.join(paths.TARGETS.renderer, 'projects.html')).href);
/** The same from its new page (Migration 05): the channels of access `next` answer it and refuse the legacy page. */
export const fromNewProjectsPage = () => from('kermach-app://app/renderer/dist/projects.html');
const from = (url: string) => {
  const frame = { url };
  return {
    senderFrame: frame,
    sender: { id: 1, mainFrame: frame, getType: () => 'window', isDestroyed: () => false, setZoomFactor: noop },
  };
};

/**
 * Register the Projects window's handlers once, over the given project list and data folder. Returns the handlers by
 * channel and the journal lines main wrote.
 */
export async function serveProjectsWindow(o: { dataDir: string; projects: ReadonlyArray<Record<string, unknown>> }) {
  const handlers = new Map<string, Handler>();
  const logs: string[] = [];
  adapter._use({
    ipcMain: {
      handle: (ch, fn) => void handlers.set(ch, fn),
      on: (ch, fn) => void handlers.set(ch, fn),
    },
    allowed: () => true,
    log: (m) => logs.push(m),
    loadAfterMs: 0,
  });
  fs.mkdirSync(o.dataDir, { recursive: true });
  const list = { version: 2, groups: [], projects: o.projects };
  // openFolder registers the window's handlers once per process (register), without a window; the folder is not one.
  await projectsWindow.openFolder(
    {
      dataDir: o.dataDir,
      log: (m) => logs.push(m),
      daemon: new Promise(() => {}),
      data: list as unknown as ProjectsData,
    },
    path.join(o.dataDir, 'no-such-folder'),
  );
  /**
   * Call a channel as Electron does, through what the adapter registered: an invoke answers the value, a sync read
   * puts it into e.returnValue.
   */
  const call = async (ch: string, e: Record<string, unknown>, ...args: unknown[]): Promise<unknown> => {
    const fn = handlers.get(ch);
    if (!fn) throw new Error(`no handler for ${ch}`);
    const r = await fn(e, ...args);
    return adapter.registered().get(ch) === 'sync' ? e.returnValue : r;
  };
  return { handlers, logs, call };
}

/** The contract's decode of a channel's answer: '' when it fits, else the issue. */
export function misfit(ch: string, answer: unknown): string {
  const op = byTag.get(ch);
  if (!op) return `no channel ${ch} in the contract`;
  const exit = decode(op.success, answer);
  return Exit.isFailure(exit) ? String(exit.cause).slice(0, 600) : '';
}
