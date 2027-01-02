// A stand for the answers of main's real handlers (docs/answers-05-s2.md §2): the build of main as the app loads it,
// with Electron and ipcMain stood in. register() of the Projects window (main/projects-window.ts, through openFolder)
// registers its channels and those of Settings (settings.register) through the IPC adapter, and the stand keeps them.
// No window opens: this is node, the app is never ready (whenReady waits), so the parts that wait for it do nothing.
// The data folder is a new temporary one; `answer` decodes a handler's answer with the contract's success schema,
// unknown keys an error, as the baselines are checked (test/transcripts/schemas.mts).
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Exit } from 'effect';
import { byTag, decode } from '../transcripts/schemas.mts';

const require = createRequire(import.meta.url);
const noop = () => {};
/** What main asked of Electron that a person would see: a dialog, a program or an address opened, the clipboard. */
export const acts: string[] = [];
const noted = (name: string) =>
  new Proxy(
    {},
    {
      get: (_t, what) => async () => {
        acts.push(`${name}.${String(what)}`);
        return { canceled: true, filePaths: [], response: 1 };
      },
    },
  );
/** The pages of sites, by their number (webContents.fromId). */
export const guests = new Map<number, unknown>();
/** The windows main opened, the newest last. Nothing is on the screen. */
export const windows: StandWindow[] = [];
/** A window of the stand: its page is the file it was told to load. */
export class StandWindow extends EventEmitter {
  static getAllWindows = () => [];
  static fromWebContents = () => null;
  gone = false;
  webContents = Object.assign(new EventEmitter(), {
    id: 100 + windows.length,
    mainFrame: { url: '' },
    getType: () => 'window',
    isDestroyed: () => this.gone,
    setWindowOpenHandler: noop,
    setZoomFactor: noop,
    getURL: () => this.webContents.mainFrame.url,
    // What the hidden window of main/legacy-storage.ts reads from the page of the old origin.
    executeJavaScript: async () => '{"kermach.moved":"1"}',
    send: noop,
  });
  isDestroyed = () => this.gone;
  isMaximized = () => false;
  getBounds = () => ({ x: 0, y: 0, width: 800, height: 600 });
  getNormalBounds = this.getBounds;
  setIcon = noop;
  setAppDetails = noop;
  setMenu = noop;
  show = noop;
  minimized = 0;
  constructor() {
    super();
    windows.push(this);
  }
  minimize() {
    this.minimized++;
  }
  async loadFile(file: string) {
    this.webContents.mainFrame.url = pathToFileURL(file).href;
    this.webContents.emit('did-finish-load');
  }
  async loadURL(url: string) {
    this.webContents.mainFrame.url = url;
  }
  close() {
    this.gone = true;
    this.emit('closed');
  }
  destroy() {
    this.close();
  }
}
const display = {
  scaleFactor: 1,
  workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  workAreaSize: { width: 1920, height: 1040 },
};
/** What register() of the Projects window reads of Electron at once. */
const electron = {
  app: {
    whenReady: () => new Promise<never>(noop),
    isReady: () => false,
    on: noop,
    once: noop,
    removeListener: noop,
    getLocale: () => 'ru',
    getPreferredSystemLanguages: () => ['ru'],
    getPath: () => os.tmpdir(),
  },
  ipcMain: { handle: noop, on: noop },
  webContents: { getAllWebContents: () => [], fromId: (id: number) => guests.get(id) },
  BrowserWindow: StandWindow,
  nativeTheme: { shouldUseDarkColors: false, themeSource: 'system', on: noop },
  systemPreferences: { getAccentColor: () => '', on: noop },
  dialog: noted('dialog'),
  nativeImage: {},
  net: {},
  session: {},
  protocol: {},
  Menu: {},
  Tray: {},
  clipboard: noted('clipboard'),
  powerMonitor: { on: noop },
  shell: noted('shell'),
  screen: { getAllDisplays: () => [], getPrimaryDisplay: () => display, getDisplayMatching: () => display, on: noop },
};
require.cache[require.resolve('electron')] = { exports: electron } as unknown as NodeJS.Module;
// The build, as the app loads it: main's sources require TypeScript siblings that only the build resolves (S8).
const adapter = require('../../dist/main/ipc/adapter.js') as typeof import('../../main/ipc/adapter.ts');
const projectsWindow = require('../../dist/main/projects-window.js') as typeof import('../../main/projects-window.ts');

type ProjectsData = NonNullable<Parameters<typeof projectsWindow.openFolder>[0]['data']>;
type ProjectsDaemon = Awaited<Parameters<typeof projectsWindow.openFolder>[0]['daemon']>;
/** A handler as the adapter registered it. */
export type Handler = (e: unknown, ...args: unknown[]) => unknown;

/** An event from the Projects window: its main frame, a page of the program (main/sender.ts allowed). */
export const fromProjectsWindow = () => from('kermach-app://app/renderer/dist/projects.html');
/** An event from the main frame of a window at `url`. */
export const from = (url: string) => {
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
export async function serveProjectsWindow(o: {
  dataDir: string;
  projects: ReadonlyArray<Record<string, unknown>>;
  groups?: ReadonlyArray<Record<string, unknown>>;
  /** The sender check of the program (main/sender.ts) in the adapter; without it the adapter lets every page through. */
  senderCheck?: boolean;
  /** The client of the daemon; without it there is none, as before it answers. */
  daemon?: ProjectsDaemon;
}) {
  const handlers = new Map<string, Handler>();
  const logs: string[] = [];
  adapter._use({
    ipcMain: {
      handle: (ch, fn) => void handlers.set(ch, fn),
      on: (ch, fn) => void handlers.set(ch, fn),
    },
    ...(o.senderCheck ? {} : { allowed: () => true }),
    log: (m) => void logs.push(m),
    loadAfterMs: 0,
  });
  fs.mkdirSync(o.dataDir, { recursive: true });
  const list = { version: 2, groups: o.groups ?? [], projects: o.projects };
  // openFolder registers the window's handlers once per process (register), without a window; the folder is not one.
  await projectsWindow.openFolder(
    {
      dataDir: o.dataDir,
      log: (m) => void logs.push(m),
      daemon: o.daemon ? Promise.resolve(o.daemon) : new Promise(() => {}),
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
  return { handlers, logs, call, data: list as unknown as ProjectsData };
}

/** Every file under the folders with what is in it: two of them are equal when nothing was written between. */
export function written(...dirs: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const dir of dirs)
    for (const name of fs.readdirSync(dir, { recursive: true }).map(String)) {
      const file = path.join(dir, name);
      out[file] = fs.statSync(file).isDirectory() ? '(folder)' : fs.readFileSync(file, 'base64');
    }
  return out;
}

/** The contract's decode of a channel's answer: '' when it fits, else the issue. */
export function misfit(ch: string, answer: unknown): string {
  const op = byTag.get(ch);
  if (!op) return `no channel ${ch} in the contract`;
  const exit = decode(op.success, answer);
  return Exit.isFailure(exit) ? String(exit.cause).slice(0, 600) : '';
}
