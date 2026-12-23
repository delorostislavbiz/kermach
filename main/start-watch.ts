// A window that hangs before its first picture says why (issue #408, divergence D-063). Main shows a window only at
// `ready-to-show`; when the event does not come, the window stays hidden and nothing said so. From the load of the page
// until the event this module waits beside it: after 10 s without it one record goes to main.log, after 50 s more the
// second and last one (main/start-report.ts), and one line says when the event came after a record. Nothing else
// changes: the window is not shown and not loaded again by itself.
// A usual start writes nothing. It costs one timer, the listeners below and a row for each file the scheme serves; the
// code that collects the record is loaded only when a record is due.
// Without Electron and Effect: the window, the app and the journal are given (test/main-domain/start-watch.test.mts).

import type { System } from './start-report.ts';

/** Not constants: the probe with a real window makes them shorter. `againMs`: after the first record. */
export const LIMITS = { firstMs: 10000, againMs: 50000, answerMs: 2000 };

/** A file of a page that the scheme was asked for (main/app-scheme.ts); `how` is empty until it is answered. */
export interface Served {
  readonly file: string;
  readonly at: number;
  done: number;
  how: string;
}

type Listener = (...args: any[]) => void;
interface Emitter {
  on(event: string, listener: Listener): unknown;
  removeListener(event: string, listener: Listener): unknown;
}
/** What is used of the page's WebContents. */
export interface Page extends Emitter {
  readonly mainFrame: { executeJavaScript(code: string): Promise<unknown> };
  isLoadingMainFrame(): boolean;
  isCrashed(): boolean;
  getOSProcessId(): number;
}
/** What is used of the BrowserWindow. */
export interface Window extends Emitter {
  readonly webContents: unknown;
}

/** One start of a page in a window: from the load until `ready-to-show`. */
export interface Start {
  readonly name: string;
  readonly page: 'legacy' | 'next';
  /** The page is loaded from the disk (file://), past the scheme. */
  readonly disk: boolean;
  readonly from: number;
  readonly steps: { readonly what: string; readonly at: number }[];
  committed: boolean;
  loaded: boolean;
  /** Why the process of the page ended; empty while it lives. */
  gone: string;
  state: 'waiting' | 'ready' | 'left';
  readyAt: number;
  /** A record of this window is in the journal, or being collected: the event after it is told too. */
  told: boolean;
  collecting: boolean;
  /** Resolves when the window is ready or left: the questions that are still open are not waited for. */
  readonly over: Promise<void>;
  readonly end: () => void;
}

/** The files asked for while a window waits. A request does not name its window: with two waiting ones they are together. */
const served: Served[] = [];
const MOST_FILES = 500;
let waiting = 0;

/**
 * The scheme is asked for a file. While no window waits: null, and nothing is kept. Otherwise the answer is told to the
 * function returned.
 */
export function asked(url: string): ((how: string) => void) | null {
  if (!waiting || served.length >= MOST_FILES) return null;
  const row: Served = { file: nameOf(url), at: Date.now(), done: 0, how: '' };
  served.push(row);
  return (how) => {
    row.done = Date.now();
    row.how = how;
  };
}

/** The file inside the program. A plugin of the person's own is not named: its folder has the name the person gave. */
const nameOf = (url: string): string => {
  const rel = url.replace(/^[\w-]+:\/\/[^/]*\//, '').replace(/[?#].*$/, '');
  return rel.startsWith('own/') ? 'own/…' : rel.slice(0, 200);
};

/**
 * Watches the window until `ready-to-show`. Call it right before the page is loaded. Ends without a line when the window
 * is closed or the app quits. A page loaded again in the same window begins a new count.
 * @returns tells a step of main itself (the page's own steps are heard from its WebContents)
 */
export function watch(
  win: Window,
  o: {
    name: string;
    page: 'legacy' | 'next';
    disk: boolean;
    log: (m: string) => void;
    app: Emitter;
    /** For a test: Electron's own is loaded with the first record. */
    system?: System;
  },
): (what: string) => void {
  const wc = win.webContents as Page;
  let start: Start | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** When the page was last asked for: a new count begins there, not when its document came. */
  let navigatedAt = 0;

  const begin = (from: number, told: boolean): void => {
    let end = () => {};
    const over = new Promise<void>((r) => {
      end = r;
    });
    const s: Start = {
      name: o.name,
      page: o.page,
      disk: o.disk,
      from,
      steps: [],
      committed: false,
      loaded: false,
      gone: '',
      state: 'waiting',
      readyAt: 0,
      told,
      collecting: false,
      over,
      end,
    };
    start = s;
    waiting++;
    timer = setTimeout(() => void record(s, 1), LIMITS.firstMs);
  };
  const stop = (state: 'ready' | 'left'): void => {
    clearTimeout(timer);
    if (!start) return;
    start.state = state;
    start.readyAt = Date.now();
    start.end();
    start = null;
    if (--waiting === 0) served.length = 0;
  };
  const late = (s: Start): void =>
    o.log(`${o.name}: ready-to-show пришёл с опозданием, через ${s.readyAt - s.from} мс`);
  const record = async (s: Start, n: 1 | 2): Promise<void> => {
    s.told = s.collecting = true;
    const text = await collect(wc, s, n, o.system);
    s.collecting = false;
    if (s.state === 'left') return;
    o.log(text);
    if (s.state === 'ready') late(s);
    else if (n === 1) timer = setTimeout(() => void record(s, 2), LIMITS.againMs);
  };
  const step = (what: string): void => {
    start?.steps.push({ what, at: Date.now() });
  };

  const page: Record<string, Listener> = {
    'did-start-navigation': (e: { isMainFrame?: boolean; isSameDocument?: boolean }) => {
      if (!e.isMainFrame || e.isSameDocument) return;
      navigatedAt = Date.now();
      step('переход начат');
    },
    'did-navigate': () => {
      // The second document of the window: the page was loaded again.
      if (!start || start.committed) {
        const told = !!start?.told;
        stop('left');
        begin(navigatedAt || Date.now(), told);
      }
      if (start) {
        start.committed = true;
        // The page lives in the process that took its document, whatever became of the one before.
        start.gone = '';
      }
      step('документ в странице');
    },
    'dom-ready': () => step('документ разобран'),
    'did-finish-load': () => {
      if (start) start.loaded = true;
      step('загрузка закончена');
    },
    'did-fail-load': (_e: unknown, code: number, text: string, _url: string, isMain: boolean) => {
      if (isMain) step(`загрузка не удалась (${code} ${text})`);
    },
    'render-process-gone': (_e: unknown, d: { reason: string; exitCode: number }) => {
      if (!start) return;
      start.gone = `${d.reason}, код ${d.exitCode}`;
      step('процесс страницы завершился');
      o.log(
        `${o.name}: процесс страницы завершился до ready-to-show, через ${Date.now() - start.from} мс: ${start.gone}`,
      );
    },
  };
  const ready = (): void => {
    const s = start;
    if (!s) return;
    stop('ready');
    // A record being collected is written first, and the event after it (record).
    if (s.told && !s.collecting) late(s);
  };
  const leave = (): void => {
    stop('left');
    o.app.removeListener('before-quit', leave);
    win.removeListener('ready-to-show', ready);
    for (const [event, f] of Object.entries(page)) wc.removeListener(event, f);
  };
  for (const [event, f] of Object.entries(page)) wc.on(event, f);
  win.on('ready-to-show', ready);
  win.on('closed', leave);
  o.app.on('before-quit', leave);
  begin(Date.now(), false);
  return step;
}

/** The text of a record. It never throws and never waits longer than the limit of an answer. */
async function collect(wc: Page, s: Start, n: 1 | 2, given?: System): Promise<string> {
  try {
    const { report } = require('./start-report') as typeof import('./start-report.ts');
    const system =
      given ??
      (require('./adapters/electron/start-system') as typeof import('./adapters/electron/start-system.ts')).system;
    return await report(wc, s, [...served], { n, system, answerMs: LIMITS.answerMs });
  } catch (e) {
    return `${s.name}: ready-to-show нет уже ${Date.now() - s.from} мс; запись не собрана: ${String(e).split('\n')[0]!.slice(0, 200)}`;
  }
}
