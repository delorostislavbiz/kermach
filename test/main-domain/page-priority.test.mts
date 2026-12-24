// divergence: D-064. When the switch of the page priority is there (main/page-priority.ts), on a stand-in for the app. What
// Chromium makes of it is checked on the running app by test/smoke/app-smoke.cjs.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { LIMIT_MS, SWITCH, whileOpening, type App } from '../../main/page-priority.ts';

const make = () => {
  const events = new EventEmitter();
  const switches = new Set<string>();
  const app = Object.assign(events, {
    commandLine: {
      appendSwitch: (n: string) => void switches.add(n),
      removeSwitch: (n: string) => void switches.delete(n),
    },
  }) as unknown as App;
  whileOpening(app);
  return {
    held: () => switches.has(SWITCH),
    open: () => {
      const w = Object.assign(new EventEmitter(), { webContents: new EventEmitter() });
      events.emit('browser-window-created', {}, w);
      return w;
    },
  };
};

describe('the priority of the page while a window opens', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('is held from the creation of a window until its document', () => {
    const t = make();
    expect(t.held()).toBe(false);
    const w = t.open();
    expect(t.held()).toBe(true);
    w.webContents.emit('did-navigate');
    expect(t.held()).toBe(false);
  });
  it('is held again for a later window, until the last of the opening ones has its document', () => {
    const t = make();
    t.open().webContents.emit('did-navigate');
    const a = t.open();
    const b = t.open();
    expect(t.held()).toBe(true);
    a.webContents.emit('did-navigate');
    expect(t.held()).toBe(true);
    b.webContents.emit('did-navigate');
    expect(t.held()).toBe(false);
  });
  it('is not held by a window that was closed before its document', () => {
    const t = make();
    t.open().emit('closed');
    expect(t.held()).toBe(false);
  });
  it('is not held for good by a window whose document never comes', () => {
    const t = make();
    t.open();
    vi.advanceTimersByTime(LIMIT_MS - 1);
    expect(t.held()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(t.held()).toBe(false);
  });
  it('an open window that closes later does not take it from one that opens', () => {
    const t = make();
    const old = t.open();
    old.webContents.emit('did-navigate');
    t.open();
    old.emit('closed');
    expect(t.held()).toBe(true);
  });
});
