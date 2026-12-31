// The program has three themes: Termius Dark, Light and Dark (D-090). What a person had before opens in one of them: a
// settings.json of an older version goes through main's own load, and the page asks for the look as it does at a start.
// Held here: every older theme and every scheme of the plugin "Themes", the rest of the settings, the second start, the
// person's own folder of schemes, the parts the system draws, and every colour of the three themes. The built modules (dist/main) are run in Node.
// Run `vp pack -F main` first.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { plainCss } from '../unit/css-rules.mts';
import { fromProjectsWindow, serveProjectsWindow } from './projects-window-harness.ts';
import { removeFolder } from '../remove-folder.ts';

const req = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-three-themes-'));
const settings = req('../../dist/main/settings.js') as typeof import('../../main/settings.ts');
const plugins = req('../../dist/main/plugins.js') as typeof import('../../main/plugins.ts');

let stand: Awaited<ReturnType<typeof serveProjectsWindow>>;
beforeAll(async () => {
  stand = await serveProjectsWindow({ dataDir: path.join(root, 'data'), projects: [] });
});
afterAll(() => {
  try {
    removeFolder(root);
  } catch {
    // a file still held on Windows: the system cleans its temporary folder
  }
});

/** What a window shows: the theme and its light or dark look. `null` is Termius Dark, whose colours are in the sheets. */
type Look = {
  ui: string;
  kind: string;
  window: Record<string, string>;
  terminal: Record<string, string>;
  vars: object;
};
const lookNow = async (): Promise<Look | null> =>
  ((await stand.call('settings:first', fromProjectsWindow(), { parts: ['look'] })) as { look: Look | null }).look;
const shown = (look: (Look & { id?: string }) | null): string =>
  !look ? 'termius dark' : look.ui === 'termius' ? `the scheme ${look.id}` : `${look.ui} ${look.kind}`;

let n = 0;
/** One start of the program on this settings.json, as an editor or an older version left it; `before` puts the rest into the folder. */
const started = async (text: string, before: (dir: string) => void = () => {}) => {
  const dir = path.join(root, `d${++n}`);
  fs.mkdirSync(dir);
  before(dir);
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, text);
  return { dir, file, ...(await again(dir)) };
};
/** The next start on the same folder: what the window shows, the settings, the lines of the journal about the theme. */
const again = async (dir: string) => {
  const from = stand.logs.length;
  settings.load(dir);
  const look = await lookNow();
  const { ui, appearance, theme } = settings.get();
  return {
    look,
    now: { shown: shown(look), ui, appearance, theme },
    background: settings.background(),
    lines: stand.logs.slice(from),
    text: fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'),
  };
};

/** The rest of a person's settings: a move of the theme leaves it as it is. */
const REST = {
  v: 1,
  uiZoom: 110,
  termFont: 15,
  mdShift: -2,
  sound: false,
  notify: false,
  copySelect: true,
  sleepMin: 45,
  lang: 'uk',
  projectsBase: '',
  inboxDir: '',
  plugins: { themes: true, stream: true, git: false },
  pluginMain: { mine: true },
  agents: { gemini: true },
  pluginSettings: { frame: { width: 8 }, mine: { list: [1, { two: 'три' }] } },
  layoutPresets: [
    { name: 'mine', kind: 'cols2', fr: [0.5], parts: ['claude', 'terminal'], files: { open: true, width: 420 } },
  ],
  pages: { project: 'next' },
};
const file = (more: object) => JSON.stringify({ ...REST, ...more }, null, 2);

const DARK_SCHEMES = ['termius-dark', 'github-dark-default', 'one-dark-pro', 'dracula', 'atom-one-dark', 'ayu-dark'];
const SCHEME_ON = { ui: 'termius', plugins: { ...REST.plugins, themes: true } };
type Case = [name: string, was: object, now: { shown: string; ui: string; appearance: string }];
/** The themes that went: what the window showed is not among the three. */
const GONE: readonly Case[] = [
  ...['studio', 'deck', 'glass'].flatMap((ui): Case[] => [
    [`${ui} light`, { ui, appearance: 'light' }, { shown: 'kermach light', ui: 'kermach', appearance: 'light' }],
    [`${ui} dark`, { ui, appearance: 'dark' }, { shown: 'kermach dark', ui: 'kermach', appearance: 'dark' }],
    // The system of the stand is light.
    [`${ui} system`, { ui, appearance: 'system' }, { shown: 'kermach light', ui: 'kermach', appearance: 'system' }],
    [`${ui} alone`, { ui }, { shown: 'kermach light', ui: 'kermach', appearance: 'system' }],
  ]),
  // A scheme of the plugin that was chosen before is no scheme over another theme.
  [
    'studio dark, a light scheme beside it',
    { ui: 'studio', appearance: 'dark', theme: 'github-light-default' },
    { shown: 'kermach dark', ui: 'kermach', appearance: 'dark' },
  ],
  ...DARK_SCHEMES.slice(1).map((theme): Case => [
    `scheme ${theme}`,
    { ...SCHEME_ON, theme },
    { shown: 'termius dark', ui: 'termius', appearance: 'system' },
  ]),
  [
    'scheme github-light-default',
    { ...SCHEME_ON, theme: 'github-light-default' },
    { shown: 'kermach light', ui: 'kermach', appearance: 'light' },
  ],
  [
    'an unknown scheme',
    { ...SCHEME_ON, theme: 'of-the-person' },
    { shown: 'termius dark', ui: 'termius', appearance: 'system' },
  ],
];
/** What a person had and still has: nothing is written, nothing is said. */
const KEPT: readonly Case[] = [
  ['termius', { ui: 'termius' }, { shown: 'termius dark', ui: 'termius', appearance: 'system' }],
  [
    'termius, no scheme, the record plugins.themes stays on',
    { ui: 'termius', appearance: 'system', theme: '', plugins: { themes: true } },
    { shown: 'termius dark', ui: 'termius', appearance: 'system' },
  ],
  [
    'the scheme termius-dark, which was Termius Dark itself',
    { ...SCHEME_ON, theme: 'termius-dark' },
    { shown: 'termius dark', ui: 'termius', appearance: 'system' },
  ],
  [
    'a light scheme whose plugin was off',
    { ui: 'termius', theme: 'github-light-default', plugins: { themes: false } },
    { shown: 'termius dark', ui: 'termius', appearance: 'system' },
  ],
  [
    'a light scheme with no record of the plugin, which was off by itself',
    { ui: 'termius', theme: 'github-light-default', plugins: {} },
    { shown: 'termius dark', ui: 'termius', appearance: 'system' },
  ],
  [
    'Dark, and a light scheme left from before',
    { ui: 'kermach', appearance: 'dark', theme: 'github-light-default', plugins: { themes: true } },
    { shown: 'kermach dark', ui: 'kermach', appearance: 'dark' },
  ],
  ['Light', { ui: 'kermach', appearance: 'light' }, { shown: 'kermach light', ui: 'kermach', appearance: 'light' }],
  [
    'Match system',
    { ui: 'kermach', appearance: 'system' },
    { shown: 'kermach light', ui: 'kermach', appearance: 'system' },
  ],
];

// divergence: D-090
describe('an older theme opens as one of the three', () => {
  it.each(GONE)('%s', async (_name, was, want) => {
    const first = await started(file(was));
    expect(first.now).toEqual({ ...want, theme: '' });
    // The window has the colours of the theme it opens in, and its own background before the page.
    expect(first.background).toBe(first.look ? first.look.window['bg'] : '#141729');
    const { theme: _t, ...had } = { ...REST, ...was } as Record<string, unknown>;
    expect(JSON.parse(first.text)).toEqual({ ...had, ui: want.ui, appearance: want.appearance, theme: '' });
    // One line says what it was: the old value is nowhere else from now on.
    expect(first.lines).toHaveLength(1);
    const { ui, theme } = was as { ui: string; theme?: string };
    expect(first.lines[0]).toContain(ui === 'termius' ? `«${theme}»` : `«${ui}»`);
  });

  it.each(GONE)('%s: the second start changes nothing and says nothing', async (_name, was) => {
    const first = await started(file(was));
    const second = await again(first.dir);
    expect(second.text).toBe(first.text);
    expect(second.now).toEqual(first.now);
    expect(second.lines).toEqual([]);
  });

  it.each(KEPT)('%s: nothing to move, the file is not written and the journal is silent', async (_name, was, want) => {
    // As it is written by hand: a rewrite would be seen in the text.
    const text = JSON.stringify({ ...REST, ...was });
    const first = await started(text);
    expect(first.now).toEqual({ ...want, theme: '' });
    expect(first.text).toBe(text);
    expect(first.lines).toEqual([]);
  });

  it('a page cannot choose a theme or a scheme that is gone', async () => {
    await started(file({ ui: 'kermach', appearance: 'dark' }));
    for (const patch of [
      { ui: 'studio' },
      { ui: 'deck' },
      { ui: 'glass' },
      { theme: 'github-light-default', plugins: { themes: true } },
    ]) {
      const s = await stand.call('settings:set', fromProjectsWindow(), patch);
      expect(s, JSON.stringify(patch)).toMatchObject({ ui: 'kermach', appearance: 'dark', theme: '' });
      expect(shown(await lookNow())).toBe('kermach dark');
    }
    await stand.call('settings:set', fromProjectsWindow(), { ui: 'termius', theme: 'github-light-default' });
    expect(await lookNow()).toBeNull();
  });
});

// divergence: D-090
describe("the person's own folder plugins/themes", () => {
  // The folder is there before the first start, as a person has it: the first start is the one that would look for the scheme.
  // The scheme is light, so a program that read it would open as Light.
  it.each([
    ['a scheme of the person', 'of-the-person'],
    ['a scheme by the name of one that went', 'dracula'],
  ])('stays on the disk, is not read, and is not a plugin of the window: %s', async (_name, theme) => {
    const scheme = { id: theme, name: 'Mine', kind: 'light', window: { bg: '#FEFEFE' }, terminal: {} };
    const own = {
      'plugin.json': '{ "name": "Mine", "window": "window.js", "main": "main.js" }',
      'window.js': 'throw new Error("run");',
      'main.js': 'throw new Error("run");',
      'themes.json': JSON.stringify({ themes: [scheme] }),
    };
    const at = (dir: string, name: string) => path.join(dir, 'plugins', 'themes', name);
    const first = await started(file({ ...SCHEME_ON, theme }), (dir) => {
      fs.mkdirSync(at(dir, ''), { recursive: true });
      for (const [name, text] of Object.entries(own)) fs.writeFileSync(at(dir, name), text);
    });
    expect(first.now).toEqual({ shown: 'termius dark', ui: 'termius', appearance: 'system', theme: '' });
    expect(first.background).toBe('#141729');
    expect(first.lines).toHaveLength(1);
    const said: string[] = [];
    const ids = plugins.list(plugins.dirsOf(first.dir), (m) => said.push(m)).map((p) => p.id);
    expect(ids).toContain('git');
    expect(ids).not.toContain('themes');
    expect(said).toEqual([]);
    const second = await again(first.dir);
    expect(second.now).toEqual(first.now);
    expect(second.lines).toEqual([]);
    for (const [name, text] of Object.entries(own)) expect(fs.readFileSync(at(first.dir, name), 'utf8')).toBe(text);
  });
});

describe('the parts of a window that the system draws', () => {
  // The scroll bars, the dialogs of the system, `prefers-color-scheme` of a site in a tab (nativeTheme.themeSource).
  const { nativeTheme } = req('electron') as { nativeTheme: { themeSource: string } };
  it('follow the theme: Termius Dark is dark, whatever "appearance" is', async () => {
    await started(file({ ui: 'kermach', appearance: 'light' }));
    const after = async (patch: object) => {
      await stand.call('settings:set', fromProjectsWindow(), patch);
      return nativeTheme.themeSource;
    };
    expect(await after({ appearance: 'dark' })).toBe('dark');
    expect(await after({ appearance: 'light' })).toBe('light');
    expect(await after({ ui: 'termius' })).toBe('dark');
    expect(await after({ ui: 'kermach' })).toBe('light');
    expect(await after({ appearance: 'system' })).toBe('system');
    expect(await after({ ui: 'termius' })).toBe('dark');
  });
});

/** Whether a value is a colour, or the three numbers of one. The sizes and the fonts of a theme are not held here. */
const isColour = (v: string): boolean => /^(#[\da-f]{3,8}|rgba?\(.*\)|\d+,\d+,\d+|var\(--term-fg\))$/i.test(v);
const colours = (vars: object): Record<string, string> =>
  Object.fromEntries(Object.entries(vars).filter(([, v]) => isColour(String(v).trim())));
/** The variables that the rules with this selector write. */
const varsOf = (sheet: string, selector: string): Record<string, string> => {
  const rules = plainCss(fs.readFileSync(path.join(ROOT, 'renderer', sheet), 'utf8')).split('}');
  const own = rules.map((r) => r.split('{')).filter(([s]) => s === selector);
  expect(own.length, `${sheet}: ${selector}`).toBe(1);
  return Object.fromEntries(
    (own[0]![1] ?? '').split(';').map((d) => [d.slice(0, d.indexOf(':')), d.slice(d.indexOf(':') + 1)]),
  );
};

describe('the colours of the three themes', () => {
  // The record was written by the program that still had the other themes.
  // Which of the colours each part of a window takes: test/unit/colour-uses.test.mts.
  const record = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'theme-colours.json'), 'utf8'),
  ) as Record<string, unknown>;
  it('are the recorded ones, each of them', async () => {
    const now: Record<string, unknown> = {
      'Termius Dark': {
        look: (await started(file({ ui: 'termius' }))).look,
        background: settings.background(),
        sheet: colours(varsOf('theme.css', ':root')),
        over: colours(varsOf('ui-kermach.css', 'html[data-ui="termius"]:not([data-theme])')),
      },
    };
    for (const appearance of ['light', 'dark']) {
      const { look, background } = await started(file({ ui: 'kermach', appearance }));
      now[appearance === 'light' ? 'Light' : 'Dark'] = {
        window: look!.window,
        terminal: look!.terminal,
        vars: colours(look!.vars),
        background,
      };
    }
    expect(now).toEqual(record);
  });
});
