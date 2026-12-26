// The window "Settings" of the new pages (docs/renderer-inventory.md S15–S18; renderer/next/src/shared/settings/) on
// Effect's TestHost, over the fake bridge. The whole runs beside the legacy window, with real presses, in a hidden
// window (test/smoke/settings-next.cjs).
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer, Scope } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { settingsAtom, type SettingsValue } from '../../renderer/next/src/shared/settings.ts';
import { AgentsDialog, INSTALL } from '../../renderer/next/src/shared/agents-dialog.ts';
import { SettingsWindow } from '../../renderer/next/src/shared/settings/dialog.ts';
import {
  AGENTS,
  HOOK,
  PLUGINS,
  SCHEMES,
  SETTINGS,
  VIEWS as OWN_VIEWS,
  mainOf,
  type Serves,
} from '../../renderer/next/src/shared/settings/fixtures.ts';
import { isOn, pluginsOf } from '../../renderer/next/src/shared/settings/section.ts';
import * as cases from '../../renderer/next/src/shared/settings/settings.cases.ts';
import { themeItem, themePatch } from '../../renderer/next/src/shared/settings/theme.ts';
import { Surface } from '../../renderer/next/src/shared/surface.ts';
import { TESTID } from '../../renderer/next/src/shared/testids.ts';
import { LEGACY_SIDE, recorded } from './legacy-record.mts';

type Play = HtmlPlay.HtmlPlay<any, any, any, any>;
type Services = Layer.Success<ReturnType<typeof pageLayer>> | TestHost.TestHost | Scope.Scope;
/** The messages of the window settle: the fake bridge answers in promises. */
const settled = Effect.promise(() => new Promise((r) => setTimeout(r, 30)));
const at = (id: string, name: string, value: string) => Locator.and(Locator.testId(id), Locator.attr(name, value));
/** The settings as main would have them after a patch: the maps of the plugins are merged, the rest is replaced. */
const merged = (was: SettingsValue, patch: Partial<SettingsValue>): SettingsValue => ({
  ...was,
  ...patch,
  plugins: { ...was.plugins, ...patch.plugins },
  pluginMain: { ...was.pluginMain, ...patch.pluginMain },
});

/** The views of the browser as its main part has them: what `browser:views` answers. */
const VIEWS_NOW = { mobile: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, custom: [] };
/** What main answers to the three reads of the sections "Browser" and "Agents" when a test says nothing of them. */
const READS = {
  'plugin:call': () => VIEWS_NOW,
  'agents:list': () => [],
  'codexHook:status': () => null,
};

/** Opens "Settings" over the fake bridge, with the settings read, and waits until it is drawn. */
const settings = async (
  use: (play: Play, fake: Fake, put: (more: Partial<SettingsValue>) => void) => Effect.Effect<void, unknown, Services>,
  more: Partial<SettingsValue> = {},
  handlers: Record<string, FakeHandler> = {},
  serves: Partial<Serves> = {},
) => {
  let now: SettingsValue = { ...SETTINGS, ...more };
  const own = mainOf(
    serves,
    () => VIEWS_NOW,
    (patch: Partial<SettingsValue>) => (now = merged(now, patch)),
  );
  const asked = { ...READS, ...handlers };
  const fake = makeFake({
    'plugins:list': () => PLUGINS,
    'term:sleepState': () => ({ refused: false }),
    ...own,
    ...asked,
    // The plugin credits answers its own; the views of the browser are what the test says.
    'plugin:call': (id: string, ...rest: never[]) =>
      id === 'credits'
        ? ((handlers['plugin:credits'] ?? own['plugin:call']) as (...a: unknown[]) => unknown)(id, ...rest)
        : (asked['plugin:call'] as (...a: unknown[]) => unknown)(id, ...rest),
  });
  const layer = pageLayer(fake.layer).pipe(Layer.provideMerge(TestHost.layer()));
  const emitted = await Effect.gen(function* () {
    const registry = yield* AtomRegistry.AtomRegistry;
    registry.set(settingsAtom, now);
    const play = yield* HtmlPlay.make(SettingsWindow, {});
    yield* settled;
    /** Another window changed the settings. */
    const put = (patch: Partial<SettingsValue>) => registry.set(settingsAtom, (now = merged(now, patch)));
    yield* use(play as never, fake, put);
    yield* settled;
    return play.root.emitted;
  }).pipe(Effect.scoped, Effect.orDie, Effect.provide(layer), Effect.runPromise);
  /** The calls of a channel; the plugin credits and the Telegram operations are the calls of their sections, asked for by `credits` and `telegram`. */
  const only = (ch: string, keep: (args: readonly unknown[]) => boolean) =>
    fake.calls.filter((c) => c.ch === ch && keep(c.args)).map((c) => c.args);
  const isTelegram = (args: readonly unknown[]) => !!(args[0] as { telegramOp?: unknown } | undefined)?.telegramOp;
  return {
    emitted,
    fake,
    sent: (ch: string) =>
      only(ch, (args) =>
        ch === 'settings:set' ? !isTelegram(args) : ch === 'plugin:call' ? args[0] !== 'credits' : true,
      ),
    credits: () => only('plugin:call', (args) => args[0] === 'credits'),
    telegram: () => only('settings:set', isTelegram).map(([patch]) => (patch as { telegramOp: unknown }).telegramOp),
  };
};
/** What a run of presses sends in settings:set. */
const patches = async (
  use: (play: Play, fake: Fake, put: (more: Partial<SettingsValue>) => void) => Effect.Effect<void, unknown, Services>,
  more: Partial<SettingsValue> = {},
  handlers: Record<string, FakeHandler> = {},
) => (await settings(use, more, handlers)).sent('settings:set').map(([patch]) => patch);

const pane = (id: string) => Locator.and(Locator.className('set-pane'), Locator.attr('data-p', id));
const inPane = (id: string, what: Locator.Locator) => Locator.inside(pane(id), what);

beforeEach(() => {
  const query = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia: () => query }));
});
afterEach(() => void vi.unstubAllGlobals());

describe('renderer/next: "Settings", the frame (S15)', () => {
  it('a change goes at once in one settings:set; there is no button "Apply"', async () => {
    const { emitted, sent } = await settings((p) =>
      Effect.gen(function* () {
        yield* p.click(at(TESTID.settingsZoom, 'data-id', '110'));
        yield* settled;
        yield* p.expect(at(TESTID.settingsZoom, 'data-id', '110')).toHaveAttribute('class', 'on');
        // The buttons of the window: "Check for updates", "Reset", "Close". The "Add" of the section "Browser" and the five of the
        // line of the update (all hidden until a check) stand in a `btns` of their own.
        const own = Locator.and(
          Locator.className('btns'),
          Locator.not(Locator.className('bvaddw')),
          Locator.not(Locator.className('upb')),
        );
        const buttons = Locator.inside(own, Locator.tag('button'));
        yield* p.expect(buttons).toHaveCount(3);
        yield* p.expect(Locator.testId(TESTID.settingsReset)).toHaveText('Reset');
        yield* p.expect(Locator.testId(TESTID.dialogCancel)).toHaveText('Close');
      }),
    );
    expect(sent('settings:set')).toEqual([[{ uiZoom: 110 }]]);
    expect(emitted).toEqual([]);
  });
  it('the sections: "Appearance" first; a typed text stays while another one is shown', async () => {
    const section = (id: string) => at(TESTID.settingsSection, 'data-id', id);
    const { sent } = await settings((p) =>
      Effect.gen(function* () {
        yield* p.expect(Locator.testId(TESTID.settingsSection)).toHaveCount(7);
        yield* p.expect(section('look')).toHaveAttribute('class', 'on');
        yield* p.expect(Locator.className('set-h')).toHaveText('Appearance');
        yield* p.expect(Locator.className('dlg')).toHaveAttributes({ class: 'dlg set', style: '--w:780px' });
        yield* p.type(Locator.testId(TESTID.settingsFont), '2');
        for (const [id, title] of [
          ['gen', 'General'],
          ['plg', 'Plugins'],
        ] as const) {
          yield* p.click(section(id));
          yield* p.expect(section(id)).toHaveAttribute('class', 'on');
          yield* p.expect(Locator.className('set-h')).toHaveText(title);
          yield* p.expect(pane('look')).toHaveAttribute('hidden', '');
          yield* p.expect(Locator.and(pane(id), Locator.attr('hidden', ''))).toBeAbsent();
        }
        yield* p.click(section('look'));
        yield* p.expect(Locator.testId(TESTID.settingsFont)).toHaveValue('2');
      }),
    );
    // Once each: what the legacy window asks when it opens.
    expect(sent('settings:first')).toEqual([[{ parts: ['schemes', 'version'] }]]);
    expect(sent('plugins:list')).toEqual([[]]);
    expect(sent('settings:set')).toEqual([]);
  });
  it('"Close", the cross and Esc close it; Enter does not, it sends the font of the terminal', async () => {
    const closed = (how: (p: Play) => Effect.Effect<void, unknown>) => settings(how);
    for (const how of [
      (p: Play) => p.click(Locator.testId(TESTID.dialogCancel)),
      (p: Play) => p.click(Locator.className('x')),
      (p: Play) => p.mounted(Surface, 'close'),
    ])
      expect((await closed(how)).emitted).toHaveLength(1);
    const { emitted, sent } = await closed((p) =>
      Effect.gen(function* () {
        yield* p.type(Locator.testId(TESTID.settingsFont), '12');
        yield* p.mounted(Surface, 'enter');
        yield* settled;
        yield* p.mounted(Surface, 'enter');
      }),
    );
    expect(emitted).toEqual([]);
    expect(sent('settings:set')).toEqual([[{ termFont: 12 }], [{ termFont: 12 }]]);
  });
  it('"Reset" puts six keys back and no others', async () => {
    expect(await patches((p) => p.click(Locator.testId(TESTID.settingsReset)), { termFont: 12 })).toEqual([
      { uiZoom: 100, termFont: 17, mdShift: 0, sound: true, notify: true, copySelect: true },
    ]);
  });
  it('opens when the schemes or the plugins cannot be read', async () => {
    const no = () => Promise.reject(new Error('no'));
    await settings(
      (p) =>
        Effect.gen(function* () {
          // A rejected read is tried twice more, 100 ms apart (adapter/call.ts).
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, 600)));
          yield* p.expect(Locator.testId(TESTID.settingsTheme)).toHaveValue('kermach:system');
          yield* p.expect(Locator.testId(TESTID.settingsPluginSwitch)).toHaveCount(1);
        }),
      {},
      { 'settings:first': no, 'plugins:list': no },
    );
  });
});

describe('renderer/next: "Settings", "Appearance" (S16)', () => {
  const theme = Locator.testId(TESTID.settingsTheme);
  const font = Locator.testId(TESTID.settingsFont);

  it('an item of the list "Theme" and the settings, there and back', () => {
    const ids = SCHEMES.map((x) => x.id);
    const items = [
      'kermach:system',
      'kermach:light',
      'kermach:dark',
      'termius',
      'scheme:night',
      'studio:light',
      'studio:dark',
      'deck:light',
      'deck:dark',
      'glass:light',
      'glass:dark',
    ];
    for (const item of items) {
      const next = { ...SETTINGS, theme: 'paper', ...themePatch(item) } as SettingsValue;
      expect(themeItem(next, ids, true, false), item).toBe(item);
    }
    expect(themePatch('scheme:night')).toEqual({ ui: 'termius', theme: 'night', plugins: { themes: true } });
    expect(themePatch('termius')).toEqual({ ui: 'termius', theme: '' });
    expect(themePatch('kermach:system')).toEqual({ ui: 'kermach', appearance: 'system' });
    const of = (more: Partial<SettingsValue>, on = true, dark = false) =>
      themeItem({ ...SETTINGS, ...more }, ids, on, dark);
    // "Match system" of an older theme shows the look the system has now.
    expect(of({ ui: 'studio' })).toBe('studio:light');
    expect(of({ ui: 'deck' }, true, true)).toBe('deck:dark');
    // A scheme that is gone, or whose plugin is off, is Termius Dark.
    expect(of({ ui: 'termius', theme: 'gone' })).toBe('termius');
    expect(of({ ui: 'termius', theme: 'night' }, false)).toBe('termius');
    expect(of({ ui: '' })).toBe('termius');
  });
  it('the list: three groups; Glass only while it is chosen; a choice goes in one call', async () => {
    const options = inPane('look', Locator.tag('option'));
    const sent = await patches((p) =>
      Effect.gen(function* () {
        yield* p.expect(inPane('look', Locator.tag('optgroup'))).toHaveCount(3);
        yield* p.expect(options).toHaveCount(4 + SCHEMES.length + 4);
        yield* p.change(theme, 'scheme:night');
        yield* settled;
        yield* p.expect(theme).toHaveValue('scheme:night');
        yield* p.change(theme, 'deck:light');
      }),
    );
    expect(sent).toEqual([
      { ui: 'termius', theme: 'night', plugins: { themes: true } },
      { ui: 'deck', appearance: 'light' },
    ]);
    await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.expect(options).toHaveCount(4 + SCHEMES.length + 5);
          yield* p.expect(theme).toHaveValue('glass:dark');
        }),
      { ui: 'glass', appearance: 'dark' },
    );
  });
  it('the font of the terminal: rounded, 10–28, the buttons step by one, a text that is no number changes nothing', async () => {
    const took = (text: string) => patches((p) => Effect.andThen(p.type(font, text), p.change(font, text)));
    expect(await took('12.6')).toEqual([{ termFont: 13 }]);
    expect(await took('99')).toEqual([{ termFont: 28 }]);
    expect(await took('')).toEqual([{ termFont: 10 }]);
    expect(await took('x')).toEqual([]);
    const steps = await patches(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(Locator.testId(TESTID.settingsFontMore));
          yield* settled;
          yield* p.expect(font).toHaveValue('28');
          yield* p.click(Locator.testId(TESTID.settingsFontMore));
          yield* settled;
          yield* p.click(Locator.testId(TESTID.settingsFontLess));
        }),
      { termFont: 27 },
    );
    expect(steps).toEqual([{ termFont: 28 }, { termFont: 28 }, { termFont: 27 }]);
  });
  it('a change of another window is shown; a typed text is left alone (divergence: D-042)', async () => {
    await settings((p, _fake, put) =>
      Effect.gen(function* () {
        put({ termFont: 20 });
        yield* settled;
        yield* p.expect(font).toHaveValue('20');
        yield* p.type(font, '1');
        put({ termFont: 21, uiZoom: 90 });
        yield* settled;
        yield* p.expect(font).toHaveValue('1');
        yield* p.expect(at(TESTID.settingsZoom, 'data-id', '90')).toHaveAttribute('class', 'on');
      }),
    );
  });
  it('the frame of a project: only with its plugin; the other settings of the plugins stay', async () => {
    const frame = (w: number) => at(TESTID.settingsFrame, 'data-id', String(w));
    const bags = { frame: { width: 3, other: 1 }, git: { a: 1 } };
    const sent = await patches(
      (p) =>
        Effect.gen(function* () {
          // 2 and 3 of the old settings count as 6.
          yield* p.expect(frame(6)).toHaveAttribute('class', 'on');
          yield* p.click(frame(8));
          yield* settled;
          yield* p.expect(frame(8)).toHaveAttribute('class', 'on');
        }),
      { pluginSettings: bags },
    );
    expect(sent).toEqual([{ pluginSettings: { frame: { width: 8, other: 1 }, git: { a: 1 } } }]);
    await settings((p) => p.expect(Locator.className('frm')).toBeAbsent(), { plugins: { frame: false } });
  });
});

describe('renderer/next: "Settings", "General" (S17)', () => {
  const sleep = Locator.testId(TESTID.settingsSleep);
  const never = Locator.testId(TESTID.settingsSleepOff);
  const folder = (id: string) => at(TESTID.settingsFolder, 'data-id', id);
  const error = (id: string) => Locator.and(Locator.className('dire'), Locator.attr('data-k', id));

  it('the sound, the notifications, the copy of a selection', async () => {
    const sent = await patches((p) =>
      Effect.gen(function* () {
        yield* p.click(Locator.testId(TESTID.settingsSound));
        yield* p.click(Locator.testId(TESTID.settingsNotify));
        yield* p.click(Locator.testId(TESTID.settingsCopySelect));
      }),
    );
    expect(sent).toEqual([{ sound: false }, { notify: false }, { copySelect: false }]);
  });
  it('the sleep: "Never" is 0 and gives the last minutes back; a wrong number changes nothing', async () => {
    const sent = await patches(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(never);
          yield* settled;
          yield* p.expect(sleep).toBeDisabled();
          yield* p.expect(sleep).toHaveValue('25');
          yield* p.click(never);
          yield* settled;
          for (const text of ['0', 'x']) {
            yield* p.type(sleep, text);
            yield* p.change(sleep, text);
            yield* settled;
            yield* p.expect(sleep).toHaveValue('25');
          }
          yield* p.change(sleep, '5000');
        }),
      { sleepMin: 25 },
    );
    expect(sent).toEqual([{ sleepMin: 0 }, { sleepMin: 25 }, { sleepMin: 1440 }]);
  });
  it('the sleep was off when the window opened: unchecking "Never" gives 60', async () => {
    expect(await patches((p) => p.click(never), { sleepMin: 0 })).toEqual([{ sleepMin: 60 }]);
  });
  it('an old daemon: the hint says the delay waits for its restart', async () => {
    const hint = Locator.className('slpr');
    const { sent } = await settings(
      (p) => p.expect(Locator.and(hint, Locator.attr('hidden', ''))).toBeAbsent(),
      {},
      { 'term:sleepState': () => ({ refused: true }) },
    );
    // When the window opens, when the plugins come and when the agents come, as the legacy one asks.
    expect(sent('term:sleepState')).toEqual([[], [], []]);
    await settings((p) => p.expect(hint).toHaveAttribute('hidden', ''));
  });
  // divergence: D-058
  it('main itself changes a setting, as when it switches the browser off: the sleep is asked for twice, for the value and for the event', async () => {
    let before = 0;
    const { sent } = await settings((p, fake, put) =>
      Effect.gen(function* () {
        yield* settled;
        before = fake.calls.filter((c) => c.ch === 'term:sleepState').length;
        put({ plugins: { browser: false } });
        fake.fire('settings:changed', { ...SETTINGS, plugins: { browser: false } });
        yield* settled;
      }),
    );
    expect(sent('term:sleepState').length - before).toBe(2);
  });
  it('a folder: written by itself; a wrong one leaves the text and says why; "Choose…" writes too', async () => {
    const wrong = { error: 'No such folder' };
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.type(folder('projectsBase'), 'D:/no');
          yield* p.change(folder('projectsBase'), 'D:/no');
          yield* settled;
          yield* p.expect(error('projectsBase')).toHaveText('No such folder');
          yield* p.expect(folder('projectsBase')).toHaveValue('D:/no');
          yield* p.expect(error('inboxDir')).toHaveAttribute('hidden', '');
          yield* p.change(folder('projectsBase'), 'D:/yes');
          yield* settled;
          yield* p.expect(error('projectsBase')).toHaveAttribute('hidden', '');
          yield* p.expect(folder('projectsBase')).toHaveValue('D:/yes/');
          yield* p.click(at(TESTID.settingsFolderPick, 'data-id', 'inboxDir'));
          yield* settled;
          yield* p.expect(folder('inboxDir')).toHaveValue('D:/picked/');
        }),
      {},
      {
        'settings:dir': (key: string, dir: string) =>
          dir === 'D:/no' ? wrong : { ...SETTINGS, projectsBase: 'D:/yes/', [key]: `${dir}/` },
        'settings:pickDir': () => 'D:/picked',
      },
    );
    expect(sent('settings:dir')).toEqual([
      ['projectsBase', 'D:/no'],
      ['projectsBase', 'D:/yes'],
      ['inboxDir', 'D:/picked'],
    ]);
    expect(sent('settings:pickDir')).toEqual([['inboxDir']]);
    expect(sent('settings:set')).toEqual([]);
  });
  it('"Choose…" that was cancelled changes nothing', async () => {
    const { sent } = await settings(
      (p) => p.click(at(TESTID.settingsFolderPick, 'data-id', 'inboxDir')),
      {},
      { 'settings:pickDir': () => '' },
    );
    expect(sent('settings:pickDir')).toHaveLength(1);
    expect(sent('settings:dir')).toEqual([]);
  });
  it('the language: those of the plugins that are on; without any there is no list', async () => {
    const lang = Locator.testId(TESTID.settingsLang);
    const sent = await patches((p) =>
      Effect.gen(function* () {
        yield* p.expect(inPane('gen', Locator.tag('option'))).toHaveCount(4);
        yield* p.expect(lang).toHaveValue('');
        yield* p.change(lang, 'uk');
        yield* settled;
        yield* p.expect(lang).toHaveValue('uk');
      }),
    );
    expect(sent).toEqual([{ lang: 'uk' }]);
    await settings((p) => p.expect(lang).toBeAbsent(), { plugins: { translate: false } });
    // A language no plugin has: the window is in Russian.
    await settings((p) => p.expect(lang).toHaveValue(''), { lang: 'xx' });
  });
});

describe('renderer/next: "Settings", "Plugins" (S18)', () => {
  const plugin = (id: string) => at(TESTID.settingsPluginSwitch, 'data-plugin', id);
  const main = (id: string) => at(TESTID.settingsPluginMain, 'data-plugin', id);

  it('a switch for each but "Themes", "Browser" last; its own default without a word of the settings', async () => {
    const sent = await patches((p) =>
      Effect.gen(function* () {
        yield* p.expect(Locator.testId(TESTID.settingsPluginSwitch)).toHaveCount(PLUGINS.length);
        yield* p.expect(plugin('themes')).toBeAbsent();
        yield* p.expect(plugin('browser')).toBeChecked();
        yield* p.expect(plugin('git')).toBeChecked();
        yield* p.expect(plugin('stream')).toBeChecked(false);
        yield* p.click(plugin('git'));
        yield* p.click(plugin('stream'));
        yield* settled;
        yield* p.expect(plugin('stream')).toBeChecked();
      }),
    );
    expect(sent).toEqual([{ plugins: { git: false } }, { plugins: { stream: true } }]);
    const list = pluginsOf(PLUGINS);
    expect(isOn({ ...SETTINGS, plugins: { git: false } }, list, 'git')).toBe(false);
    expect(isOn(SETTINGS, null, 'frame')).toBe(true);
  });
  it('the chosen language goes with its plugin, in one call', async () => {
    expect(await patches((p) => p.click(plugin('translate')), { lang: 'uk' })).toEqual([
      { plugins: { translate: false }, lang: '' },
    ]);
    expect(await patches((p) => p.click(plugin('translate')))).toEqual([{ plugins: { translate: false } }]);
  });
  it("a person's own plugin: the warning, and a box for its main part", async () => {
    const sent = await patches((p) =>
      Effect.gen(function* () {
        yield* p.expect(Locator.className('pown')).toHaveCount(2);
        yield* p.expect(main('notes')).toBeAbsent();
        yield* p.expect(main('build')).toBeChecked(false);
        yield* p.click(main('build'));
        yield* settled;
        yield* p.expect(main('build')).toBeChecked();
      }),
    );
    expect(sent).toEqual([{ pluginMain: { build: true } }]);
  });
  it('"Browser": main turns it off itself and may refuse; turning it on is a change as any other', async () => {
    let answer: (v: unknown) => void = () => {};
    // The rows of "Browser" ask for the views at the same time: only the turning off waits.
    const asks = {
      'plugin:call': (_id: string, cmd: string) =>
        cmd === 'browser:disable' ? new Promise((r) => (answer = r)) : VIEWS_NOW,
    };
    const { sent } = await settings(
      (p, _fake, put) =>
        Effect.gen(function* () {
          yield* p.click(plugin('browser'));
          yield* settled;
          yield* p.expect(plugin('browser')).toBeChecked(false);
          answer({ ok: false });
          yield* settled;
          yield* p.expect(plugin('browser')).toBeChecked();
          yield* p.click(plugin('browser'));
          yield* settled;
          answer({ ok: true });
          yield* settled;
          yield* p.expect(plugin('browser')).toBeChecked(false);
          put({ plugins: { browser: false } });
          yield* settled;
          yield* p.click(plugin('browser'));
          yield* settled;
          yield* p.expect(plugin('browser')).toBeChecked();
        }),
      {},
      asks,
    );
    const disables = sent('plugin:call').filter(([, cmd]) => cmd === 'browser:disable');
    expect(disables).toHaveLength(2);
    expect(disables[0]?.slice(0, 2)).toEqual(['browser', 'browser:disable']);
    expect(sent('settings:set')).toEqual([[{ plugins: { browser: true } }]]);
  });
});

describe('renderer/next: the cases of "Settings"', () => {
  it('each of them mounts', async () => {
    const { GeneralCases, LookCases, PluginsCases, SettingsWindowCases } = cases;
    const mounts = [
      ...Object.values(SettingsWindowCases).map((c) => HtmlPlay.fromCase(c)),
      ...Object.values(LookCases).map((c) => HtmlPlay.fromCase(c)),
      ...Object.values(GeneralCases).map((c) => HtmlPlay.fromCase(c)),
      ...Object.values(PluginsCases).map((c) => HtmlPlay.fromCase(c)),
    ];
    expect(mounts).toHaveLength(9);
    for (const mount of mounts)
      await Effect.gen(function* () {
        const play = yield* mount;
        yield* settled;
        yield* play.expect(Locator.className('sec')).toExist();
      }).pipe(Effect.scoped, Effect.orDie, Effect.provide(TestHost.layer()), Effect.runPromise);
  });
  it('the cases of "Browser", "Agents" and of the window of the agents (S19, S20, S21) mount', async () => {
    const { AgentsCases, AgentsDialogCases, BrowserCases } = cases;
    const panes = [...Object.values(BrowserCases), ...Object.values(AgentsCases)].map((c) => HtmlPlay.fromCase(c));
    const dialogs = Object.values(AgentsDialogCases).map((c) => HtmlPlay.fromCase(c));
    expect([panes.length, dialogs.length]).toEqual([12, 4]);
    for (const [mount, root] of [
      ...panes.map((m) => [m, 'set-pane'] as const),
      ...dialogs.map((m) => [m, 'dlg'] as const),
    ])
      await Effect.gen(function* () {
        const play = yield* mount;
        yield* settled;
        yield* play.expect(Locator.className(root)).toExist();
      }).pipe(Effect.scoped, Effect.orDie, Effect.provide(TestHost.layer()), Effect.runPromise);
  });
});

describe('renderer/next: "Settings", "Browser" (S19), the red test', () => {
  // The views as main/plugins/browser has them. Main takes a size from 200 to 4000 and gives back the views it has: a size
  // it does not take comes back as the old one.
  const VIEWS = { mobile: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, custom: [] };
  it('main refuses a number: the field has the old one again', async () => {
    const field = Locator.inside(
      Locator.and(Locator.className('bvw'), Locator.attr('data-k', 'mobile')),
      Locator.and(Locator.tag('input'), Locator.attr('data-d', 'width')),
    );
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(at(TESTID.settingsSection, 'data-id', 'brw'));
          yield* settled;
          yield* p.expect(field).toHaveValue('390');
          yield* p.change(field, '5000');
          yield* settled;
          yield* p.expect(field).toHaveValue('390');
        }),
      {},
      { 'plugin:call': () => VIEWS },
    );
    expect(sent('plugin:call').map(([, cmd, ...rest]) => [cmd, ...rest])).toEqual([
      ['browser:views'],
      ['browser:views-set', { mobile: { width: 5000 } }],
    ]);
  });
});

const viewsCalls = (sent: (ch: string) => unknown[][]) => sent('plugin:call').map(([, cmd, ...rest]) => [cmd, ...rest]);
const section = (id: string) => at(TESTID.settingsSection, 'data-id', id);
const dim = (id: string, d: string) =>
  Locator.and(at(TESTID.settingsViewDim, 'data-id', id), Locator.attr('data-d', d));
const sizeName = (id: string) => Locator.and(Locator.testId(TESTID.settingsViewName), Locator.attr('data-id', id));
const own = { 'plugin:call': () => OWN_VIEWS };

describe('renderer/next: "Settings", "Browser" (S19)', () => {
  it('S19: an own size: the whole list goes to main, with the name, the size, and without the one deleted', async () => {
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('brw'));
          yield* settled;
          yield* p.change(sizeName('a1'), ' Desk ');
          yield* settled;
          yield* p.change(dim('b2', 'height'), '900');
          yield* settled;
          yield* p.click(at(TESTID.settingsViewDelete, 'data-id', 'a1'));
          yield* settled;
        }),
      {},
      own,
    );
    const custom = (n: number) => (viewsCalls(sent)[n]?.[1] as { custom: unknown[] }).custom;
    expect(viewsCalls(sent)[0]).toEqual(['browser:views']);
    expect(custom(1)[0]).toEqual({ id: 'a1', name: 'Desk', width: 1280, height: 720 });
    expect(custom(2)).toHaveLength(2);
    expect(custom(3)).toEqual([{ id: 'b2', name: 'Wide', width: 1920, height: 1080 }]);
    expect(viewsCalls(sent).every(([cmd]) => cmd === 'browser:views' || cmd === 'browser:views-set')).toBe(true);
  });

  it('S19: a wrong number or an empty name is not sent: the field has the old text again', async () => {
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('brw'));
          yield* settled;
          yield* p.change(dim('a1', 'width'), '199');
          yield* p.expect(dim('a1', 'width')).toHaveValue('1280');
          yield* p.change(sizeName('a1'), '  ');
          yield* p.expect(sizeName('a1')).toHaveValue('Laptop');
        }),
      {},
      own,
    );
    expect(viewsCalls(sent)).toEqual([['browser:views']]);
  });

  it('S19: with six own sizes the button "Add" is off, with five it adds the sixth one', async () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, name: `Size ${i}`, width: 1000, height: 700 }));
    const add = Locator.testId(TESTID.settingsViewAdd);
    await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('brw'));
          yield* settled;
          yield* p.expect(add).toBeDisabled();
        }),
      {},
      { 'plugin:call': () => ({ ...OWN_VIEWS, custom: six }) },
    );
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('brw'));
          yield* settled;
          yield* p.click(add);
        }),
      {},
      { 'plugin:call': () => ({ ...OWN_VIEWS, custom: six.slice(0, 5) }) },
    );
    expect((viewsCalls(sent)[1]?.[1] as { custom: unknown[] }).custom).toHaveLength(6);
  });

  it('S19: while the plugin Browser is off the section says so; main is asked as the legacy window does', async () => {
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('brw'));
          yield* p.expect(Locator.className('set-off')).toExist();
        }),
      { plugins: { browser: false } },
      own,
    );
    expect(viewsCalls(sent)).toEqual([['browser:views']]);
  });

  it('S19: main gives the old views back: the old number is in the field again', async () => {
    const field = dim('a1', 'height');
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('brw'));
          yield* settled;
          yield* p.change(field, '300');
          yield* settled;
          yield* p.expect(field).toHaveValue('720');
        }),
      {},
      own,
    );
    expect(viewsCalls(sent)[1]?.[0]).toBe('browser:views-set');
  });
});

describe('renderer/next: "Settings", "Agents" (S20)', () => {
  const list = { 'agents:list': () => AGENTS, 'codexHook:status': () => HOOK };
  it('S20: the found agents are rows; the built-in ones are fixed, the others have a switch that writes settings.agents', async () => {
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('agt'));
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.settingsAgentSwitch)).toHaveCount(2);
          yield* p.expect(Locator.className('fixed')).toHaveCount(2);
          yield* p.click(at(TESTID.settingsAgentSwitch, 'data-id', 'gemini'));
        }),
      {},
      list,
    );
    expect(sent('settings:set')).toEqual([[{ agents: { gemini: true } }]]);
  });

  it('S20: "Manage..." and "Connect an agent..." open the window of the agents with the row to show', async () => {
    const manage = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('agt'));
          yield* settled;
          yield* p.click(at(TESTID.settingsAgentManage, 'data-id', 'cursor'));
        }),
      {},
      list,
    );
    expect(manage.emitted.map((e) => JSON.stringify(e))).toEqual([expect.stringContaining('"cursor"')]);
    const connect = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('agt'));
          yield* settled;
          yield* p.click(Locator.testId(TESTID.settingsAgentConnect));
        }),
      {},
      list,
    );
    expect(connect.emitted.map((e) => JSON.stringify(e))).toEqual([expect.stringContaining('"new"')]);
  });

  it('S20: "Check again" asks main once, is off while it asks, and shows the new state', async () => {
    let answer: (v: unknown) => void = () => {};
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('agt'));
          yield* settled;
          yield* p.click(Locator.testId(TESTID.settingsCodexRecheck));
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.settingsCodexRecheck)).toBeDisabled();
          answer({ ...HOOK, state: 'off', why: 'old codex' });
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.settingsCodexLine)).toHaveAttribute('title', 'old codex');
          yield* p.expect(Locator.testId(TESTID.settingsCodexRecheck)).toBeDisabled(false);
        }),
      {},
      { ...list, 'codexHook:recheck': () => new Promise((r) => (answer = r)) },
    );
    expect(sent('codexHook:recheck')).toHaveLength(1);
  });

  it('S20: a refused check of the hook turns "Check again" on again', async () => {
    await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(section('agt'));
          yield* settled;
          yield* p.click(Locator.testId(TESTID.settingsCodexRecheck));
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.settingsCodexRecheck)).toBeDisabled(false);
        }),
      {},
      { ...list, 'codexHook:recheck': () => Promise.reject(new Error('no codex')) },
    );
  });
});

describe('renderer/next: the window of the agents (S21)', () => {
  const dialog = async (
    use: (play: Play) => Effect.Effect<void, unknown, Services>,
    handlers: Record<string, FakeHandler> = {},
    focus = '',
  ) => {
    const fake = makeFake({
      'agents:list': () => AGENTS,
      'clip:write': () => undefined,
      'link:open': () => ({}),
      ...handlers,
    });
    const layer = pageLayer(fake.layer).pipe(Layer.provideMerge(TestHost.layer()));
    const run = Effect.gen(function* () {
      const registry = yield* AtomRegistry.AtomRegistry;
      registry.set(settingsAtom, { ...SETTINGS });
      const play = yield* HtmlPlay.make(AgentsDialog, { props: { focus } });
      yield* settled;
      yield* use(play as never);
      yield* settled;
    }).pipe(Effect.scoped, Effect.orDie, Effect.provide(layer));
    await Effect.runPromise(run);
    return (ch: string) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args);
  };

  /** The table is a literal of the legacy file: it is read as JavaScript, as the legacy window has it. */
  const legacyInstall = () => {
    const old = readFileSync(new URL('../../renderer/dialogs.js', import.meta.url), 'utf8');
    const from = old.indexOf('const INSTALL = {');
    const text = old.slice(old.indexOf('{', from), old.indexOf('};', from) + 1);
    return new Function(`return ${text}`)() as Record<string, unknown>;
  };
  it('S21: the table of the commands and the pages is the one of the legacy window, line for line', () => {
    const rows = Object.entries(legacyInstall());
    expect(rows.length).toBeGreaterThan(15);
    expect(INSTALL).toEqual(Object.fromEntries(rows));
  });
  // The program offers these commands to be run and opens these pages: a change here is a change of the record too.
  it(`${LEGACY_SIDE}: the recorded commands and pages are those of renderer/dialogs.js`, () => {
    recorded('agents-install').legacy(legacyInstall());
  });
  it('S21: the recorded command and page of every agent', () => {
    recorded('agents-install').sameAll(INSTALL);
  });

  it('S21: the whole catalogue, the installed first, and a page of the agent for each one not installed', async () => {
    await dialog((p) =>
      Effect.gen(function* () {
        yield* p.expect(Locator.testId(TESTID.agentsRow)).toHaveCount(AGENTS.length);
        yield* p.expect(Locator.testId(TESTID.agentsPage)).toExist();
      }),
    );
  });

  it('S21: "Copy" puts the command into the clipboard, the page opens only from the table', async () => {
    const sent = await dialog((p) =>
      Effect.gen(function* () {
        yield* p.click(at(TESTID.agentsCopy, 'data-id', 'antigravity'));
        yield* p.click(at(TESTID.agentsPage, 'data-id', 'antigravity'));
      }),
    );
    const mac = /Mac/.test(globalThis.navigator?.platform ?? '');
    expect(sent('clip:write')).toEqual([[mac ? INSTALL['antigravity']!.m : INSTALL['antigravity']!.w]]);
    expect(sent('link:open')).toEqual([[INSTALL['antigravity']!.url, 'agents']]);
  });

  it('S21: a refused link does not break the window (the copy is a send: nothing comes back)', async () => {
    await dialog(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(at(TESTID.agentsCopy, 'data-id', 'antigravity'));
          yield* p.click(at(TESTID.agentsPage, 'data-id', 'antigravity'));
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.agentsRow)).toHaveCount(AGENTS.length);
        }),
      { 'link:open': () => Promise.reject(new Error('no')) },
    );
  });

  it('S21: a list that cannot be read is an empty catalogue, not an error', async () => {
    await dialog((p) => p.expect(Locator.testId(TESTID.agentsRow)).toHaveCount(0), {
      'agents:list': () => Promise.reject(new Error('no')),
    });
  });
});

describe('renderer/next: "Settings", the bottom of the window (S24), the red test', () => {
  // dialogs.js:1569-1573: whichever way the window goes, the program asks main to cancel a download of an update that this
  // window started. Main knows whether another window asks about the install or the install runs (t1648), so the page
  // asks every time, once, and never while the window is open.
  it('S24: closing "Settings" cancels the download of the update, once, however it is closed', async () => {
    const cancel = (ch: string) => ch === 'update:cancel';
    for (const how of [
      (p: Play) => p.click(Locator.testId(TESTID.dialogCancel)),
      (p: Play) => p.mounted(Surface, 'close'),
    ]) {
      let open = -1;
      const { sent } = await settings(
        (p, fake) =>
          Effect.gen(function* () {
            yield* how(p);
            yield* settled;
            open = fake.calls.filter((c) => cancel(c.ch)).length;
          }),
        {},
        { 'update:cancel': () => ({}) },
      );
      expect(open).toBe(0);
      expect(sent('update:cancel')).toEqual([[]]);
    }
  });
});

/** Everything the page shows of an element tree: tags, attributes, properties, texts (the markup of the test host). */
const markup = (node: unknown): string => {
  const n = node as { _tag: string; tag?: string; attrs?: object; props?: object; children?: unknown[]; text?: string };
  return n._tag === 'Text'
    ? (n.text ?? '')
    : `<${n.tag} ${JSON.stringify(n.attrs)} ${JSON.stringify(n.props)}>${(n.children ?? []).map(markup).join('')}</${n.tag}>`;
};
const SECRET_KEY = 'sk-test-0000-secret-wxyz';
const SECRET_TOKEN = '111111:fake-telegram-token-9876';
const key = Locator.testId(TESTID.settingsApiKey);
const token = Locator.testId(TESTID.settingsTgToken);
const goTo = (id: string) => (p: Play) => p.click(at(TESTID.settingsSection, 'data-id', id));

describe('renderer/next: "Settings", "API credits" (S22) and "Telegram" (S23)', () => {
  it('S22: the key goes to main once; afterwards it is only masked, in no markup, no model, no event, no other call', async () => {
    let page = '';
    let state = '';
    const { sent, fake, credits } = await settings(
      (p, fake) =>
        Effect.gen(function* () {
          yield* goTo('api')(p);
          yield* p.expect(Locator.testId(TESTID.settingsApiDelete)).toHaveAttribute('hidden', '');
          yield* p
            .expect(Locator.testId(TESTID.settingsApiStatus))
            .toHaveText('No key. The key is stored encrypted: only your Windows user can decrypt it.');
          yield* p.type(key, SECRET_KEY);
          yield* p.click(Locator.testId(TESTID.settingsApiSave));
          yield* settled;
          yield* p.expect(key).toHaveValue('');
          yield* p.expect(Locator.testId(TESTID.settingsApiStatus)).toHaveText('Key saved encrypted: ••••wxyz');
          yield* p.expect(Locator.testId(TESTID.settingsApiDelete)).toHaveAttribute('hidden', false);
          page = markup(p.root.container);
          // The Model of the window and what it emitted. (The page keeps no log of its messages; the test host's is not the program's.)
          state = JSON.stringify([p.root.model(), p.root.emitted]);
          fake;
        }),
      {},
      {},
    );
    expect(sent('settings:set')).toEqual([]);
    expect(page).not.toContain(SECRET_KEY);
    expect(page).not.toContain('secret');
    expect(state).not.toContain(SECRET_KEY);
    const calls = fake.calls.filter((c) => c.ch !== 'apikey:save');
    expect(JSON.stringify(calls)).not.toContain(SECRET_KEY);
    expect(fake.calls.filter((c) => c.ch === 'apikey:save').map((c) => c.args)).toEqual([[{ key: SECRET_KEY }]]);
    expect(credits().length).toBeGreaterThan(0);
  });
  it('S22: a refused key leaves the text and says why; Enter in the fields saves nothing (the frame of the window takes it)', async () => {
    const { fake, sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* goTo('api')(p);
          yield* p.type(key, 'bad');
          yield* p.click(Locator.testId(TESTID.settingsApiSave));
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.settingsApiError)).toHaveText('the key is too short');
          yield* p.expect(Locator.testId(TESTID.settingsApiError)).toHaveAttribute('hidden', false);
          yield* p.expect(key).toHaveValue('bad');
          // The field has no handler of Enter: the press goes to the frame of the window, which does not save a key.
          for (const field of [key, Locator.testId(TESTID.settingsApiCmd)]) {
            yield* p.keydown(field, 'Enter');
            yield* p.expectIgnored();
          }
          yield* settled;
        }),
      {},
      { 'apikey:save': () => ({ error: 'the key is too short' }) },
    );
    expect(fake.calls.filter((c) => c.ch === 'apikey:save').map((c) => c.args)).toEqual([[{ key: 'bad' }]]);
    expect(sent('settings:set')).toEqual([]);
  });
  it('S22: the command, the limit and the model go in one apikey:save each; "Check" says and keeps the mark of the last answer', async () => {
    const { fake } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* goTo('api')(p);
          const result = Locator.testId(TESTID.settingsApiResult);
          yield* p.type(Locator.testId(TESTID.settingsApiCmd), 'pass show key');
          yield* p.click(Locator.testId(TESTID.settingsApiCmdSave));
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.settingsApiStatus)).toHaveText('The key comes from the command below');
          yield* p.expect(Locator.testId(TESTID.settingsApiCmd)).toHaveValue('pass show key');
          const budget = Locator.testId(TESTID.settingsApiBudget);
          yield* p.type(budget, '7');
          yield* p.change(budget, '7');
          yield* p.change(Locator.testId(TESTID.settingsApiModel), 'opus');
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.settingsApiModel)).toHaveValue('opus');
          yield* p.click(Locator.testId(TESTID.settingsApiCheck));
          yield* settled;
          yield* p.expect(result).toHaveText('The key does not work: 401');
          yield* p.expect(result).toHaveAttribute('data-ok', '0');
        }),
      {},
      { 'apikey:check': () => ({ ok: false, error: '401' }) },
    );
    expect(fake.calls.filter((c) => c.ch === 'apikey:save').map((c) => c.args)).toEqual([
      [{ cmd: 'pass show key' }],
      [{ budget: 7 }],
      [{ model: 'opus' }],
    ]);
  });
  it('S22: the credit grants are asked of the plugin credits; "Add" and "Delete" go as the legacy window sent them', async () => {
    const { credits } = await settings((p) =>
      Effect.gen(function* () {
        yield* goTo('api')(p);
        yield* p.expect(Locator.testId(TESTID.settingsGrantRow)).toHaveCount(2);
        yield* p.expect(Locator.testId(TESTID.settingsGrantAmount)).toHaveValue('20');
        yield* p.expect(Locator.testId(TESTID.settingsGrantFrom)).toHaveValue('2027-01-01');
        yield* p.expect(Locator.testId(TESTID.settingsGrantExpires)).toHaveValue('2027-02-01');
        yield* p
          .expect(at(TESTID.settingsGrantRow, 'data-id', '2027-01-01'))
          .toHaveText('$20 · 2026-12-01 → 2027-01-01 · $12.35 leftDelete');
        yield* p.click(Locator.testId(TESTID.settingsGrantAdd));
        yield* p.click(at(TESTID.settingsGrantDelete, 'data-id', '2027-01-01'));
        yield* settled;
      }),
    );
    expect(credits()).toEqual([
      ['credits', 'credits:grants', 'list', undefined],
      ['credits', 'credits:grants', 'add', { amount: '20', from: '2027-01-01', expires: '2027-02-01' }],
      ['credits', 'credits:grants', 'remove', '2027-01-01'],
    ]);
  });
  it('S22: without the plugin credits the list stays empty and says nothing', async () => {
    await settings(
      (p) =>
        Effect.gen(function* () {
          yield* goTo('api')(p);
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.settingsGrantRow)).toHaveCount(0);
          yield* p.expect(Locator.testId(TESTID.settingsGrantError)).toHaveAttribute('hidden', '');
          yield* p.expect(Locator.className('glist')).toHaveText('');
        }),
      {},
      { 'plugin:credits': () => Promise.reject(new Error('no plugin')) },
    );
  });
  it('S23: the token goes to main once and is only masked afterwards; the code, the group, the minutes, "Check"', async () => {
    let page = '';
    let state = '';
    const { fake, telegram } = await settings((p) =>
      Effect.gen(function* () {
        yield* goTo('tg')(p);
        yield* p.expect(Locator.testId(TESTID.settingsTgDelete)).toHaveAttribute('hidden', '');
        yield* p.expect(Locator.testId(TESTID.settingsTgChat)).toHaveText('not found');
        yield* p.type(token, SECRET_TOKEN);
        yield* p.click(Locator.testId(TESTID.settingsTgSave));
        yield* settled;
        yield* p.expect(token).toHaveValue('');
        yield* p.expect(Locator.testId(TESTID.settingsTgStatus)).toHaveText('Token saved encrypted: ••••9876');
        page = markup(p.root.container);
        state = JSON.stringify([p.root.model(), p.root.emitted]);
        yield* p.click(Locator.testId(TESTID.settingsTgNewCode));
        yield* settled;
        yield* p.expect(Locator.testId(TESTID.settingsTgCode)).toHaveText('Code for the group: 8765');
        yield* p.expect(Locator.testId(TESTID.settingsTgCodeChanged)).toHaveAttribute('hidden', false);
        const minutes = Locator.testId(TESTID.settingsTgMinutes);
        yield* p.type(minutes, '30');
        yield* p.change(minutes, '30');
        yield* p.click(Locator.testId(TESTID.settingsTgCheck));
        yield* settled;
        yield* p.expect(Locator.testId(TESTID.settingsTgResult)).toHaveText('Test message sent to the group');
        yield* p.expect(Locator.testId(TESTID.settingsTgResult)).toHaveAttribute('data-ok', '1');
        yield* p.click(Locator.testId(TESTID.settingsTgDelete));
        yield* settled;
        yield* p
          .expect(Locator.testId(TESTID.settingsTgStatus))
          .toHaveText('No token. It is stored encrypted: only your Windows user can decrypt it.');
      }),
    );
    expect(page).not.toContain(SECRET_TOKEN);
    expect(state).not.toContain(SECRET_TOKEN);
    expect(JSON.stringify(fake.calls.filter((c) => !JSON.stringify(c.args).includes('"save"')))).not.toContain(
      SECRET_TOKEN,
    );
    expect(telegram()).toEqual([
      { op: 'get' },
      { op: 'save', token: SECRET_TOKEN },
      { op: 'code' },
      { op: 'save', dupMin: 30 },
      { op: 'check' },
      { op: 'clear' },
    ]);
  });
  it('S23: a group is shown with its owner; a failed check says why, and "Check" is on again', async () => {
    await settings(
      (p) =>
        Effect.gen(function* () {
          yield* goTo('tg')(p);
          yield* p.expect(Locator.testId(TESTID.settingsTgChat)).toHaveText('«Team», owner owner1');
          yield* p.expect(Locator.testId(TESTID.settingsTgCode)).toHaveText('');
          yield* p.click(Locator.testId(TESTID.settingsTgCheck));
          yield* settled;
          yield* p.expect(Locator.testId(TESTID.settingsTgResult)).toHaveText('Failed: no group');
          yield* p.expect(Locator.testId(TESTID.settingsTgResult)).toHaveAttribute('data-ok', '0');
          yield* p.expect(Locator.testId(TESTID.settingsTgCheck)).toHaveAttribute('disabled', false);
        }),
      {},
      {},
      {
        tg: { has: true, masked: '••••9876', chat: 'Team', owner: 'owner1', code: '', codeChanged: false, dupMin: 20 },
        tgCheck: { error: 'no group' },
      },
    );
  });
});

const upd = (id: string) => Locator.testId(id);
const visible = (id: string) => Locator.and(Locator.testId(id), Locator.not(Locator.attr('hidden', '')));
const note = Locator.className('updm');

describe('renderer/next: "Settings", the bottom of the window (S24, S25)', () => {
  it('S24: the version comes with the first read; the line of the update is hidden and nothing is checked until a click', async () => {
    let asked: string[] = [];
    await settings((p, fake) =>
      Effect.gen(function* () {
        yield* p.expect(upd(TESTID.settingsVersion)).toHaveText('Kermach 9.9.9');
        yield* p.expect(upd(TESTID.settingsUpdateNote)).toHaveAttribute('hidden', '');
        yield* p.expect(upd(TESTID.settingsUpdateCheck)).toHaveText('Check for updates');
        asked = fake.calls.filter((c) => c.ch.startsWith('update:')).map((c) => c.ch);
      }),
    );
    expect(asked).toEqual([]);
  });
  it('S24: each answer of the check has its words and its buttons', async () => {
    const answers: [unknown, string, string[]][] = [
      [{ state: 'latest' }, 'You have the latest version', []],
      [{ state: 'none' }, 'There is no release for this system on GitHub', []],
      [{ state: 'new', version: '10.0.0', canInstall: true }, 'A new version is available: 10.0.0', ['link', 'get']],
      [{ state: 'new', version: '10.0.0', canInstall: false }, 'A new version is available: 10.0.0', ['link']],
      [
        { state: 'error', kind: 'limit' },
        'GitHub has limited the requests for now. Try later, an hour is usually enough.',
        [],
      ],
      [{ state: 'error', kind: 'http', code: 502 }, 'GitHub answered with the error 502. Try later.', []],
      [{ state: 'error', kind: 'bad' }, 'GitHub sent an answer that cannot be read. Try later.', []],
      [{ state: 'error', kind: 'net' }, 'No connection to GitHub. Check the internet and try again.', []],
    ];
    const ids = { link: TESTID.settingsUpdatePage, get: TESTID.settingsUpdateGet };
    for (const [answer, text, shown] of answers) {
      await settings(
        (p) =>
          Effect.gen(function* () {
            yield* p.click(upd(TESTID.settingsUpdateCheck));
            yield* settled;
            yield* p.expect(note).toHaveText(text);
            yield* p.expect(upd(TESTID.settingsUpdateNote)).toHaveAttribute('hidden', false);
            yield* p.expect(upd(TESTID.settingsUpdateCheck)).toHaveAttribute('disabled', false);
            for (const [name, id] of Object.entries(ids))
              yield* p
                .expect(visible(id))
                [shown.includes(name) ? 'toHaveCount' : 'toHaveCount'](shown.includes(name) ? 1 : 0);
          }),
        {},
        { 'update:check': () => answer },
      );
    }
  });
  it('S24: a refused check says there is no connection', async () => {
    await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(upd(TESTID.settingsUpdateCheck));
          yield* settled;
          yield* p.expect(note).toHaveText('No connection to GitHub. Check the internet and try again.');
        }),
      {},
      { 'update:check': () => Promise.reject(new Error('no')) },
    );
  });
  it('S24: the download has a bar and "Cancel"; the question of the install is in the window; "Cancel" there brings the offer back', async () => {
    let finish: (v: unknown) => void = () => {};
    const { sent } = await settings(
      (p, fake) =>
        Effect.gen(function* () {
          yield* p.click(upd(TESTID.settingsUpdateCheck));
          yield* settled;
          yield* p.expect(upd(TESTID.settingsUpdateGet)).toHaveText('Download and install');
          yield* p.click(upd(TESTID.settingsUpdateGet));
          yield* settled;
          yield* p.expect(note).toHaveText('Downloading: 0 %');
          yield* p.expect(visible(TESTID.settingsUpdateBar)).toHaveCount(1);
          yield* p.expect(visible(TESTID.settingsUpdateStop)).toHaveCount(1);
          yield* p.expect(upd(TESTID.settingsUpdateCheck)).toHaveAttribute('disabled', '');
          fake.fire('update:progress', 40);
          yield* settled;
          yield* p.expect(note).toHaveText('Downloading: 40 %');
          yield* p.expect(upd(TESTID.settingsUpdateBar)).toHaveAttribute('value', '40');
          finish({ ok: true });
          yield* settled;
          yield* p
            .expect(note)
            .toHaveText(
              'Version 10.0.0 is downloaded. To install it the program closes and the agents stop. When the new version starts, the tabs come back. Claude and Codex continue the conversation if it is found on the disk. The other agents start anew, usually with a new conversation. Install now?',
            );
          yield* p.expect(visible(TESTID.settingsUpdateNo)).toHaveCount(1);
          yield* p.expect(visible(TESTID.settingsUpdateYes)).toHaveCount(1);
          yield* p.expect(visible(TESTID.settingsUpdateBar)).toHaveCount(0);
          yield* p.click(upd(TESTID.settingsUpdateNo));
          yield* p.expect(note).toHaveText('A new version is available: 10.0.0');
          yield* p.expect(upd(TESTID.settingsUpdateGet)).toHaveText('Install');
          // "Install" goes straight to the question: the file is there.
          yield* p.click(upd(TESTID.settingsUpdateGet));
          yield* p.click(upd(TESTID.settingsUpdateYes));
          yield* settled;
          yield* p.expect(note).toHaveText('Starting the install. The program closes soon.');
        }),
      {},
      {
        'update:check': () => ({ state: 'new', version: '10.0.0', canInstall: true, fetched: false }),
        'update:download': () => new Promise((r) => (finish = r)),
        'update:install': () => ({ ok: true }),
      },
    );
    expect(sent('update:download')).toEqual([[]]);
    expect(sent('update:install')).toEqual([[]]);
  });
  it('S24: the ways a download ends; "Cancel" asks main to cancel', async () => {
    const ends: [unknown, string, string[]][] = [
      [{ error: 'cancel' }, 'The download is cancelled, the file is deleted', ['link', 'get']],
      [
        { error: 'busy' },
        'The file is already being downloaded in another window. When it is done, press the button again.',
        ['link', 'get'],
      ],
      [
        { error: 'digest' },
        'The checksum of the file did not match, the file is deleted and not run. Download the version from the release page.',
        ['link'],
      ],
      [
        { error: 'url' },
        'The file is offered from a foreign address, the download is stopped. Download the version from the release page.',
        ['link'],
      ],
      [
        { error: 'net' },
        'The file was not downloaded. Try again or download the version from the release page.',
        ['link'],
      ],
    ];
    for (const [answer, text, shown] of ends) {
      await settings(
        (p) =>
          Effect.gen(function* () {
            yield* p.click(upd(TESTID.settingsUpdateCheck));
            yield* settled;
            yield* p.click(upd(TESTID.settingsUpdateGet));
            yield* settled;
            yield* p.expect(note).toHaveText(text);
            yield* p.expect(upd(TESTID.settingsUpdateCheck)).toHaveAttribute('disabled', false);
            yield* p.expect(visible(TESTID.settingsUpdateGet)).toHaveCount(shown.includes('get') ? 1 : 0);
            yield* p.expect(visible(TESTID.settingsUpdatePage)).toHaveCount(1);
          }),
        {},
        {
          'update:check': () => ({ state: 'new', version: '10.0.0', canInstall: true }),
          'update:download': () => answer,
        },
      );
    }
    const { sent } = await settings(
      (p) =>
        Effect.gen(function* () {
          yield* p.click(upd(TESTID.settingsUpdateCheck));
          yield* settled;
          yield* p.click(upd(TESTID.settingsUpdateGet));
          yield* settled;
          yield* p.click(upd(TESTID.settingsUpdateStop));
          yield* settled;
        }),
      {},
      {
        'update:check': () => ({ state: 'new', version: '10.0.0', canInstall: true }),
        'update:download': () => new Promise(() => {}),
      },
    );
    // "Cancel" of the line, and the one of closing the window, which the end of the test is.
    expect(sent('update:cancel')).toEqual([[], []]);
  });
  it('S24: a refused install says so; a stale version says so and the file is not offered again', async () => {
    for (const [answer, text] of [
      [
        { error: 'stale' },
        'Version 10.0.0 is not the latest any more, its file is deleted and not run. Press «Check for updates».',
      ],
      [{ error: 'x' }, 'The install did not start. Download the version from the release page.'],
    ] as const) {
      const { sent } = await settings(
        (p) =>
          Effect.gen(function* () {
            yield* p.click(upd(TESTID.settingsUpdateCheck));
            yield* settled;
            yield* p.click(upd(TESTID.settingsUpdateGet));
            yield* p.click(upd(TESTID.settingsUpdateYes));
            yield* settled;
            yield* p.expect(note).toHaveText(text);
            yield* p.expect(visible(TESTID.settingsUpdatePage)).toHaveCount(1);
            yield* p.expect(visible(TESTID.settingsUpdateYes)).toHaveCount(0);
            yield* p.click(upd(TESTID.settingsUpdatePage));
          }),
        {},
        {
          'update:check': () => ({ state: 'new', version: '10.0.0', canInstall: true, fetched: true }),
          'update:install': () => answer,
        },
      );
      // "Release page": main opens its own address, the page sends none.
      expect(sent('update:open')).toEqual([[]]);
    }
  });
  it('S25: "Stop all" goes to main; true leaves it off, false and an answer of error turn it on, and the error stays on the line', async () => {
    for (const [answer, off, line] of [
      [true, true, 'Closes the program and all tabs. Agents stop; if one is working, you will be asked first.'],
      [false, false, 'Closes the program and all tabs. Agents stop; if one is working, you will be asked first.'],
      [{ error: 'the daemon does not answer' }, false, 'the daemon does not answer'],
    ] as const) {
      const { sent } = await settings(
        (p) =>
          Effect.gen(function* () {
            yield* p.click(upd(TESTID.settingsStopAll));
            yield* settled;
            yield* p.expect(upd(TESTID.settingsStopAll)).toHaveAttribute('disabled', off ? '' : false);
            yield* p.expect(upd(TESTID.settingsStopNote)).toHaveText(line);
          }),
        {},
        { 'app:stop-all': () => answer },
      );
      expect(sent('app:stop-all')).toEqual([[]]);
    }
  });
});
