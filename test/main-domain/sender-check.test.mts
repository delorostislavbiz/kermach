// The sender check of main (main/sender.ts, D-032, D-033): a call is answered only from the main frame of one of the two
// pages of the program, renderer/dist/project.html and projects.html, as kermach-app://app/renderer/dist/. Any other file
// of renderer/ (plugin-worker.js, theme.js, a stylesheet) is not a page and gets the refusal; so do foreign addresses, and
// the addresses the legacy pages had. The built module (dist/main) is run with fake events. Run `vp pack -F main` first.
import '../unit/test-names.ts';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { guests, StandWindow, windows } from './projects-window-harness.ts';
import { fromWindow, wholeStand } from './whole-stand.ts';

const req = createRequire(import.meta.url);
const sender = req('../../dist/main/sender.js') as typeof import('../../main/sender.ts');
const renderer = (req('../../dist/main/paths.js') as typeof import('../../main/paths.ts')).TARGETS.renderer;

const lines: string[] = [];
sender.init((m) => lines.push(m));

/** A fake event: a window whose main frame is at `url` (or a subframe, or no frame). */
const event = (url: string | null, kind: 'main' | 'sub' = 'main') => {
  const mainFrame = { url };
  return {
    sender: { mainFrame, getType: () => 'window', id: 5 },
    senderFrame: url === null ? null : kind === 'main' ? mainFrame : { url },
  } as never;
};
const file = (name: string) => pathToFileURL(path.join(renderer, name)).href;
const scheme = (p: string) => `kermach-app://app/renderer/${p}`;
let n = 0;
/** A channel name unseen before: the journal line is said at most once a second per channel and address. */
const ask = (url: string | null, kind: 'main' | 'sub' = 'main') => sender.allowed(event(url, kind), `t:${++n}`);

describe('main/sender.ts allowed()', () => {
  // divergence: D-032
  it('refuses the main frame of any renderer/ file that is not a page (the plugin worker, a script, the styles)', () => {
    for (const p of ['plugin-worker.js', 'theme.js', 'theme.css', 'dist/sub/project.html']) {
      expect(ask(scheme(p)), `scheme ${p}`).toBe(false);
      expect(ask(file(p)), `file ${p}`).toBe(false);
    }
    expect(lines.some((l) => l.includes('не страница программы') && l.includes('plugin-worker.js'))).toBe(true);
  });

  it('refuses the addresses of the legacy pages, which are gone, from file: and from the scheme', () => {
    const from = lines.length;
    for (const url of [
      file('index.html'),
      file('projects.html'),
      scheme('index.html'),
      scheme('projects.html'),
      `${scheme('index.html')}?project=1#x`,
      `${file('projects.html')}#top`,
    ])
      expect(ask(url), url).toBe(false);
    const said = lines.slice(from);
    expect(said).toHaveLength(6);
    for (const l of said) expect(l).toContain('(не страница программы, window 5)');
  });

  it('refuses foreign addresses and a frame that is not the main one, as before', () => {
    expect(ask('data:text/html,<title>foreign</title>')).toBe(false);
    expect(ask('https://example.com/renderer/dist/project.html')).toBe(false);
    expect(ask('kermach-app://app/plugins/x/index.html')).toBe(false);
    expect(ask('kermach-app://app/renderer/../package.json')).toBe(false);
    expect(ask(file('../package.json'))).toBe(false);
    expect(ask(scheme('dist/projects.html'), 'sub')).toBe(false);
    expect(ask(null)).toBe(false);
  });
});

describe('main/app-scheme.ts fileOf()', () => {
  it('serves the folder of the pages and not xterm: it is in their bundle since the legacy pages went (S10)', () => {
    const { fileOf } = req('../../dist/main/app-scheme.js') as typeof import('../../main/app-scheme.ts');
    expect(fileOf(scheme('theme.css'), '')).toBe(path.join(renderer, 'theme.css'));
    expect(fileOf('kermach-app://app/node_modules/@xterm/xterm/lib/xterm.js', '')).toBe('');
  });
});

describe('main/sender.ts allowed(): the two pages', () => {
  // divergence: D-033
  it('answers dist/project.html and dist/projects.html from the scheme (with a query or hash)', () => {
    expect(ask(scheme('dist/project.html'))).toBe(true);
    expect(ask(scheme('dist/projects.html'))).toBe(true);
    expect(ask(`${scheme('dist/project.html')}?x=1#y`)).toBe(true);
  });

  // divergence: D-033
  it('refuses every other address of docs/migration-05-spikes.md §1.3, each with a journal line', () => {
    const from = lines.length;
    const refused = [
      // the pages from file://: their module scripts do not run there
      file('dist/project.html'),
      file('dist/projects.html'),
      // another .html of dist/, a chunk, the sources in renderer/next/
      scheme('dist/workbench.html'),
      scheme('dist/other.html'),
      scheme('dist/assets/project-AbC123.js'),
      scheme('next/project.html'),
      scheme('next/src/project.ts'),
      file('next/projects.html'),
      // files of renderer/ that are not pages
      scheme('plugin-worker.js'),
      scheme('icons.js'),
      // an own plugin's file, another host of the scheme, https:
      'kermach-app://app/own/my-plugin/window.js',
      'kermach-app://other/renderer/dist/project.html',
      'https://example.com/renderer/dist/project.html',
    ];
    for (const url of refused) expect(ask(url), url).toBe(false);
    // a subframe of a new page
    expect(ask(scheme('dist/project.html'), 'sub')).toBe(false);
    expect(lines.length - from).toBe(refused.length + 1);
  });

  // divergence: D-036
  it('nextPage(): only the two pages from the scheme, the windows prefs:changed goes to', () => {
    expect(sender.nextPage(scheme('dist/project.html'))).toBe(true);
    expect(sender.nextPage(`${scheme('dist/projects.html')}?x=1#y`)).toBe(true);
    for (const url of [
      // the addresses the legacy pages had, as the scheme and as file:
      scheme('index.html'),
      scheme('projects.html'),
      file('index.html'),
      file('projects.html'),
      // the pages from file://, another .html of dist/, a plugin's own window, a foreign page
      file('dist/project.html'),
      scheme('dist/workbench.html'),
      'kermach-app://app/plugins/automations/window.html',
      'kermach-app://other/renderer/dist/project.html',
      'data:text/html,<p>x</p>',
      '',
    ])
      expect(sender.nextPage(url), url).toBe(false);
  });
});

describe("a page that is not the program's, over the real handlers (whole-stand.ts)", () => {
  const adapter = req('../../dist/main/ipc/adapter.js') as typeof import('../../main/ipc/adapter.ts');
  const { CHANNELS } = req('../../dist/main/ipc/channels.js') as typeof import('../../main/ipc/channels.ts');
  const bridge = req('../../dist/main/plugin-bridge.js') as typeof import('../../main/plugin-bridge.ts');
  const FOREIGN = 'data:text/html,<title>foreign</title>';
  const ERROR = { error: expect.stringMatching(/^вызов не из/) };
  /** The one command that answers nothing, to its own window too, is browser:edit-cancel. */
  const no = (cmd: string) => (cmd === 'browser:edit-cancel' ? undefined : ERROR);
  let stand: Awaited<ReturnType<typeof wholeStand>>;
  beforeAll(async () => {
    stand = await wholeStand();
    // With these the look and the words of a plugin's window are not null, which is also the refusal.
    await stand.call('settings:set', stand.fromProjects(), { ui: 'kermach', appearance: 'light', lang: 'en' });
  });
  afterAll(() => stand?.end());
  /** The window's calls with a foreign page in it, then from a frame inside its own page: the window itself is the program's. */
  const notItsPage = async (w: StandWindow, calls: (e: Record<string, unknown>, who: string) => Promise<void>) => {
    const frame = w.webContents.mainFrame;
    const { url } = frame;
    frame.url = FOREIGN;
    try {
      await calls(fromWindow(w), 'a foreign page');
    } finally {
      frame.url = url;
    }
    await calls({ sender: w.webContents, senderFrame: { url } }, 'a frame inside');
  };
  const payload = { sid: 's1', data: 'x\r', kind: 'claude', cols: 80, rows: 24, text: 'x' };

  it('every channel refuses it, and nothing is written, started or sent to a tab', async () => {
    const before = stand.trace();
    const served = [...adapter.registered().keys()].filter((ch) => ch !== 'plugin:call');
    expect(served.length).toBeGreaterThan(60);
    const refusals = CHANNELS as Record<string, { refusal?: unknown }>;
    await notItsPage(stand.window, async (e, who) => {
      for (const ch of served)
        expect(await stand.call(ch, { ...e }, payload), `${who} ${ch}`).toEqual(refusals[ch]!.refusal);
    });
    expect(stand.trace()).toEqual(before);
  });

  it('every command of the plugins behind plugin:call refuses it too', async () => {
    const before = stand.trace();
    const commands = [...bridge.coreCommands(), ['files', 'state']];
    expect(commands.length).toBeGreaterThan(80);
    await notItsPage(stand.window, async (e, who) => {
      for (const [id, cmd] of commands)
        expect(await stand.call('plugin:call', e, id, cmd, [stand.project.id, 'x']), `${who} ${cmd}`).toEqual(no(cmd!));
    });
    expect(stand.trace()).toEqual(before);
  });

  const guest = (id: number, host: unknown) => ({
    id,
    hostWebContents: host,
    getType: () => 'webview',
    isDestroyed: () => false,
    send: () => {},
    on: () => {},
    removeListener: () => {},
    capturePage: async () => ({
      isEmpty: () => false,
      getSize: () => ({ width: 10, height: 10 }),
      toDataURL: () => 'data:,',
    }),
  });
  /** The plugins with a window of their own: what opens it, and the commands only that window may call. */
  const own = (id: string): string[] => req(`../../plugins/${id}`).core.own;
  const WINDOWS: [plugin: string, open: [string, unknown[]], ask: string, commands: () => string[]][] = [
    [
      'dashboard',
      ['dashboard:open', []],
      'dashboard:list',
      () => ['dashboard:list', 'dashboard:project', 'dashboard:tab'],
    ],
    ['tasks', ['tasks:open', []], 'tasks:list', () => own('tasks/app.js')],
    ['automations', ['auto:open', []], 'auto:list', () => own('automations/app.js')],
    ['browser', ['browser:shot', [900]], 'browser:edit-open', () => own('browser/main.js')],
  ];
  for (const [plugin, [open, args], ask, commands] of WINDOWS)
    it(`the own window of ${plugin} is answered; its page replaced, a frame in it or another window is not`, async () => {
      guests.set(900, guest(900, stand.window.webContents));
      const count = windows.length;
      // The picture's answer comes when its window closes, so it is not waited for.
      void stand.call('plugin:call', fromWindow(stand.window), plugin, open, args);
      await new Promise((done) => setTimeout(done, 50));
      const w = windows[count]!;
      expect(await stand.call('plugin:call', fromWindow(w), plugin, ask, [])).not.toHaveProperty('error');
      const chrome = plugin === 'browser' ? ['pluginWin:dict'] : ['pluginWin:look', 'pluginWin:dict'];
      for (const ch of chrome) expect(await stand.call(ch, fromWindow(w)), ch).not.toBeNull();

      const other = new StandWindow();
      other.webContents.mainFrame.url = w.webContents.mainFrame.url;
      const before = stand.trace();
      const refused = async (e: Record<string, unknown>, who: string) => {
        for (const cmd of commands())
          expect(await stand.call('plugin:call', e, plugin, cmd, [stand.project.id, 's1']), `${who} ${cmd}`).toEqual(
            no(cmd),
          );
        for (const ch of ['pluginWin:look', 'pluginWin:dict'])
          expect(await stand.call(ch, { ...e }), `${who} ${ch}`).toBeNull();
        for (const act of ['min', 'close']) await stand.call('pluginWin:win', e, act);
      };
      await notItsPage(w, refused);
      await refused(fromWindow(other), 'another window');
      expect(stand.trace()).toEqual(before);
      other.close();
      w.close();
    });

  it('the element picked on a site is taken only from the page that was asked', async () => {
    guests.set(901, guest(901, stand.window.webContents));
    const picked = stand.call('plugin:call', fromWindow(stand.window), 'browser', 'browser:pick', [901, true]);
    let answer: unknown = 'waiting';
    void picked.then((a) => (answer = a));
    // Another site, and a page that says it is the guest but is not one.
    await stand.call('browser:picked', { sender: guest(902, stand.window.webContents) }, null);
    await stand.call(
      'browser:picked',
      { sender: { ...guest(901, stand.window.webContents), getType: () => 'window' } },
      null,
    );
    await new Promise((done) => setTimeout(done, 20));
    expect(answer).toBe('waiting');
    await stand.call('browser:picked', { sender: guests.get(901) }, null);
    expect(await picked).toEqual({ cancelled: true });
  });

  it('the storage of the old version goes to the page of the program only', async () => {
    expect(await stand.call('storage:legacy', fromWindow(stand.window))).toEqual({ 'kermach.moved': '1' });
    await notItsPage(stand.window, async (e, who) =>
      expect(await stand.call('storage:legacy', { ...e }), who).toBeNull(),
    );
  });
});
