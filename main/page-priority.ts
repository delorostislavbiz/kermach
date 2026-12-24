// A window that opens does not wait for a page process of the lowest priority (issue #408, divergence D-064).
// Chromium starts a page process with the idle priority class and raises it when the document has come to the page. For
// http(s) it raises it for the loading too; the app's pages come by a scheme of its own or from the disk, and get nothing.
// So on a busy computer a window came up to a minute late.
// Chromium reads the switch each time it counts a priority (RenderProcessHostImpl::UpdateProcessPriority), so it is set
// only while a window opens: from its creation until its document. From then on the window counts as visible by itself.
// Set for longer, it would also keep the pages that nobody sees at the normal priority: enough busy ones stop the window
// on the screen for seconds, and a page that was hidden meanwhile keeps that priority (both measured, #408).
// Without Electron: the app is given (test/main-domain/page-priority.test.mts).

export const SWITCH = 'disable-renderer-backgrounding';
/** A window whose document never comes does not hold the switch for good. */
export const LIMIT_MS = 60000;

/** What is used of the BrowserWindow. */
interface Window {
  once(event: 'closed', listener: () => void): unknown;
  readonly webContents: { once(event: 'did-navigate', listener: () => void): unknown };
}
/** What is used of Electron's app. */
export interface App {
  readonly commandLine: { appendSwitch(name: string): void; removeSwitch(name: string): void };
  on(event: 'browser-window-created', listener: (e: unknown, w: Window) => void): unknown;
}

/** Call it once, before the first window. */
export function whileOpening(app: App): void {
  const opening = new Set<Window>();
  app.on('browser-window-created', (_e, w) => {
    if (!opening.size) app.commandLine.appendSwitch(SWITCH);
    opening.add(w);
    const over = (): void => {
      clearTimeout(timer);
      if (opening.delete(w) && !opening.size) app.commandLine.removeSwitch(SWITCH);
    };
    const timer = setTimeout(over, LIMIT_MS);
    w.webContents.once('did-navigate', over);
    w.once('closed', over);
  });
}
