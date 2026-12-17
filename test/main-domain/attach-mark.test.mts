// The attach mark (Migration 05 S6, D-047, docs/renderer-design.md §5.3): main/terminals/dispatch.ts attachTo tells a
// window on a new page `term:attached { sid }` right after it drops the window's old subscription, before the line
// "a new conversation started" and the screen snapshot. Whatever of this tab came to the page before the mark is old,
// and the snapshot that follows holds it. A window on a legacy page gets the same events as before.
// The built module is run with a fake window and a fake daemon, as in window-scope.test.mts. Run `vp pack -F main` first.
import '../unit/test-names.ts';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const AGENTS = req.resolve('../../dist/main/agents.js');
const hadAgents = req.cache[AGENTS];
req.cache[AGENTS] = { exports: { pokeShell: () => {} } } as unknown as NodeJS.Module;
const dispatch = req('../../dist/main/terminals/dispatch.js') as typeof import('../../main/terminals/dispatch.ts');
if (hadAgents) req.cache[AGENTS] = hadAgents;
else delete req.cache[AGENTS];
const state = req('../../dist/main/terminals/state.js') as typeof import('../../main/terminals/state.ts');
const renderer = (req('../../dist/main/paths.js') as typeof import('../../main/paths.ts')).TARGETS.renderer;

const NEW = 'kermach-app://app/renderer/dist/project.html?id=p1';
/** A legacy project page, from the scheme and from the disk, and a page that is not the program's. */
const OLD = [
  'kermach-app://app/renderer/index.html?id=p1',
  pathToFileURL(path.join(renderer, 'index.html')).href,
  pathToFileURL(path.join(renderer, 'dist', 'project.html')).href,
  'https://example.com/renderer/dist/project.html',
  '',
];

/** One log for what the window gets and what the daemon's link does, so that their order is seen. */
const setup = (url: string, id: number) => {
  const log: string[] = [];
  let n = 0;
  class Wc extends EventEmitter {
    readonly id = id;
    destroyed = false;
    isDestroyed() {
      return this.destroyed;
    }
    getURL() {
      // Electron throws on a window that is gone.
      if (this.destroyed) throw new Error('Object has been destroyed');
      return url;
    }
    send(ch: string, m: { sid: string; data?: string }) {
      log.push([ch, m.sid, ...(m.data === undefined ? [] : [m.data])].join(' '));
    }
    close() {
      this.destroyed = true;
      this.emit('destroyed');
    }
  }
  const wc = new Wc();
  const client = {
    attach: async (sid: string, _size: unknown, onData: (d: string) => void) => {
      const k = ++n;
      log.push(`attach ${k}`);
      onData(`snapshot ${k}`);
      return { cols: 80, rows: 24, detach: () => log.push(`detach ${k}`) };
    },
    send: () => {},
  } as unknown as import('../../main/daemon-wire.ts').DaemonClient;
  return { wc, client, log };
};

afterEach(() => state.fresh.clear());

// divergence: D-047
describe('the attach mark term:attached of main/terminals/dispatch.ts (D-047)', () => {
  it('a new page: the old subscription is dropped, then the mark, the line "a new conversation", the snapshot', async () => {
    const { wc, client, log } = setup(NEW, 3001);
    await dispatch.attachTo(client, wc, 's1', 80, 24);
    // The first attach has no old subscription; the mark still comes: the page may hold output of a page before it.
    expect(log).toEqual(['term:attached s1', 'attach 1', 'term:data s1 snapshot 1']);
    log.length = 0;
    state.fresh.set('s1', 'новый разговор');
    await dispatch.attachTo(client, wc, 's1', 80, 24);
    expect(log).toEqual([
      'detach 1',
      'term:attached s1',
      'term:data s1 \x1b[38;2;141;145;165m[новый разговор]\x1b[0m\r\n',
      'attach 2',
      'term:data s1 snapshot 2',
    ]);
    wc.close();
  });

  it('a new page whose attach the daemon refuses: the mark has come already, once', async () => {
    const { wc, log } = setup(NEW, 3002);
    const client = {
      attach: async () => {
        throw new Error('нет такого терминала');
      },
      send: () => {},
    } as unknown as import('../../main/daemon-wire.ts').DaemonClient;
    await expect(dispatch.attachTo(client, wc, 's1', 80, 24)).rejects.toThrow('нет такого терминала');
    expect(log).toEqual(['term:attached s1']);
    wc.close();
  });

  it('a window that is gone is not asked for its address', async () => {
    const { wc, client, log } = setup(NEW, 3003);
    wc.destroyed = true;
    await expect(dispatch.attachTo(client, wc, 's1', 80, 24)).rejects.toThrow('окно закрыто');
    expect(log).toEqual(['attach 1', 'detach 1']);
    state.subs.delete(wc.id);
  });

  it('a legacy page, and any page that is not a new one, gets the events of before and no mark', async () => {
    let id = 3100;
    for (const url of OLD) {
      const { wc, client, log } = setup(url, ++id);
      await dispatch.attachTo(client, wc, 's1', 80, 24);
      state.fresh.set('s1', 'новый разговор');
      await dispatch.attachTo(client, wc, 's1', 80, 24);
      expect(log, url).toEqual([
        'attach 1',
        'term:data s1 snapshot 1',
        'detach 1',
        'term:data s1 \x1b[38;2;141;145;165m[новый разговор]\x1b[0m\r\n',
        'attach 2',
        'term:data s1 snapshot 2',
      ]);
      wc.close();
      state.fresh.clear();
    }
  });
});
