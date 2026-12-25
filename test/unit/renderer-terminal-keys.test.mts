// The keys inside a terminal of the new project page (docs/renderer-inventory.md X4) and the keys of its font (S14). Every
// press goes to the legacy terminal (renderer/terminal.js, run whole) and to the new one: what the program got, what the
// page was told and what the browser was kept from must be the same, in the same order.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Fiber, Stream } from 'effect';
import { zoomKeys, type ZoomKey } from '../../renderer/next/src/shared/zoom-keys.ts';
import { FONT, termFontPatch, zoomPatch, type SettingsValue } from '../../renderer/next/src/shared/settings.ts';
import { SETTINGS } from '../../renderer/next/src/shared/settings/fixtures.ts';
import { legacyPage, ROOT } from './legacy-page.mts';
import { recordedCases } from './legacy-record.mts';
import { both, newSide, type Press, type Scene } from './terminal-input.mts';

afterEach(() => void vi.unstubAllGlobals());

const ctrl = { ctrlKey: true };
const shift = { shiftKey: true };
const cmd = { metaKey: true };
const C = { key: 'c', code: 'KeyC' };
const V = { key: 'v', code: 'KeyV' };
const W = { key: 'w', code: 'KeyW' };
const R = { key: 'r', code: 'KeyR' };

/** Every set of the four modifiers. */
const MODIFIERS: readonly Press[] = Array.from({ length: 16 }, (_, i) => ({
  ctrlKey: !!(i & 1),
  metaKey: !!(i & 2),
  altKey: !!(i & 4),
  shiftKey: !!(i & 8),
}));
/** The keys the terminal knows, their neighbours, and the letters in the Russian layout: another `key`, the same `code`. */
const KEYS: readonly Press[] = [
  { key: 'Tab', code: 'Tab' },
  { key: 'PageUp', code: 'PageUp' },
  { key: 'PageDown', code: 'PageDown' },
  { key: '[', code: 'BracketLeft' },
  { key: ']', code: 'BracketRight' },
  { key: 'Insert', code: 'Insert' },
  { key: 'Enter', code: 'Enter' },
  { key: 'Enter', code: 'NumpadEnter' },
  { key: 'F2', code: 'F2' },
  C,
  V,
  W,
  R,
  { key: 'x', code: 'KeyX' },
  { key: 'с', code: 'KeyC' },
  { key: 'м', code: 'KeyV' },
  { key: 'ц', code: 'KeyW' },
  { key: 'к', code: 'KeyR' },
  // The Latin letter stands on another physical key (Dvorak): the place decides, not the letter.
  { key: 'c', code: 'KeyI' },
];

// The answers of the legacy page. The lines with `legacy` go with the legacy pages (S10), and the comparisons with `old` too.
const record = recordedCases('terminal-keys');
/** The name of a set of modifiers. */
const nameOf = (m: Press) =>
  [m.ctrlKey && 'Ctrl', m.metaKey && 'Meta', m.altKey && 'Alt', m.shiftKey && 'Shift'].filter(Boolean).join('+') || '-';
/** Things grouped by their answer: the answer, then who gives it. The biggest group is "the rest". */
const byAnswer = (given: readonly (readonly [who: string, answer: string])[]): Record<string, string> => {
  const groups = new Map<string, string[]>();
  for (const [who, answer] of given) groups.set(answer, [...(groups.get(answer) ?? []), who]);
  const most = Math.max(...[...groups.values()].map((who) => who.length));
  const rest = [...groups].find(([, who]) => who.length === most)?.[0];
  return Object.fromEntries([...groups].map(([a, who]) => [a, a === rest ? `the rest, ${most}` : who.join(' ')]));
};
const HOW = [
  ['', {}],
  [' held', { repeat: true }],
  [' up', { type: 'keyup' }],
] as const;
/** The journal of one key with every modifier: what each press did, then what came after them all. */
const pressed = (lines: readonly string[]) => {
  const presses = MODIFIERS.flatMap((mods) => HOW.map(([how]) => `${nameOf(mods)}${how}`));
  const given: [string, string][] = [];
  let did: string[] = [];
  for (const line of lines) {
    did.push(line);
    if (!line.startsWith('key ')) continue;
    given.push([presses[given.length] ?? 'one more', did.join('; ')]);
    did = [];
  }
  const later = byAnswer(did.map((line, i) => [`${i + 1}`, line]));
  return { presses: given.length, ...byAnswer(given), ...(did.length ? { later } : {}) };
};

describe('the keys inside a terminal (X4)', () => {
  for (const platform of ['Win32', 'MacIntel'] as const)
    for (const selected of ['', 'picked'])
      it(`X4: every key with every modifier does what it did on the legacy page, on ${platform}, selection «${selected}»`, async () => {
        for (const key of KEYS) {
          const scene: Scene = { platform, selected, clip: { text: 'from the clipboard' } };
          const { old, now } = await both(scene, ({ key: press }) => {
            for (const mods of MODIFIERS) for (const [, more] of HOW) press({ ...key, ...mods, ...more });
          });
          const name = `${platform}, ${key.key} (${key.code}), selection «${selected}»`;
          record.legacy(name, pressed(old));
          record.now(name, pressed(now));
          expect(now, `${platform} ${JSON.stringify(key)} «${selected}»`).toEqual(old);
          expect(now.length).toBeGreaterThanOrEqual(48);
        }
      });

  const table: readonly (readonly [string, Scene, Press, readonly string[]])[] = [
    ['Ctrl+Tab', {}, { key: 'Tab', ...ctrl }, ['tab recent false', 'key prevented kept']],
    ['Ctrl+Shift+Tab', {}, { key: 'Tab', ...ctrl, ...shift }, ['tab recent true', 'key prevented kept']],
    ['Ctrl+PgUp', {}, { key: 'PageUp', ...ctrl }, ['tab prev false', 'key prevented kept']],
    ['Ctrl+PgDn', {}, { key: 'PageDown', ...ctrl }, ['tab next false', 'key prevented kept']],
    ['Ctrl+Tab held', {}, { key: 'Tab', ...ctrl, repeat: true }, ['key prevented kept']],
    ['Ctrl+Shift+W', {}, { ...W, ...ctrl, ...shift }, ['tab close false', 'key prevented kept']],
    ['Ctrl+Shift+W held', {}, { ...W, ...ctrl, ...shift, repeat: true }, ['key prevented kept']],
    ['Ctrl+W', {}, { ...W, ...ctrl }, ['key to the program']],
    ['F2', {}, { key: 'F2', code: 'F2' }, ['key to the program']],
    ['Tab', {}, { key: 'Tab', code: 'Tab' }, ['key to the program']],
    ['Ctrl+C', {}, { ...C, ...ctrl }, ['key to the program']],
    ['Ctrl+C, a selection', { selected: 'ab' }, { ...C, ...ctrl }, ['clipboard "ab"', 'key prevented kept']],
    ['Ctrl+Shift+C', {}, { ...C, ...ctrl, ...shift }, ['key prevented kept']],
    ['Ctrl+V', { clip: { text: 'x' } }, { ...V, ...ctrl }, ['key prevented kept', 'paste "x"']],
    [
      'Shift+Insert',
      { clip: { text: 'x' } },
      { key: 'Insert', code: 'Insert', ...shift },
      ['key prevented kept', 'paste "x"'],
    ],
    ['Ctrl+Shift+R', {}, { ...R, ...ctrl, ...shift }, ['redraw', 'key prevented kept']],
    ['Ctrl+Shift+R held', {}, { ...R, ...ctrl, ...shift, repeat: true }, ['key prevented kept']],
    ['Shift+Enter', {}, { key: 'Enter', ...shift }, ['program "\\u001b\\r"', 'key prevented kept']],
    ['Enter', {}, { key: 'Enter' }, ['key to the program']],
    [
      'macOS Cmd+C',
      { platform: 'MacIntel', selected: 'ab' },
      { ...C, ...cmd },
      ['clipboard "ab"', 'key prevented kept'],
    ],
    ['macOS Ctrl+C', { platform: 'MacIntel', selected: 'ab' }, { ...C, ...ctrl }, ['key to the program']],
    [
      'macOS Cmd+Shift+W',
      { platform: 'MacIntel' },
      { ...W, ...cmd, ...shift },
      ['tab close false', 'key prevented kept'],
    ],
  ];
  it('X4: the keys of the tabs never reach the program, F2 and Ctrl+W do', async () => {
    for (const [name, scene, press, expected] of table) {
      const { old, now } = await both(scene, ({ key }) => key(press));
      expect(now, name).toEqual(expected);
      expect(old, name).toEqual(expected);
    }
  });

  it('X4: the copy leaves the selection, so the next Ctrl+C copies again', async () => {
    const { old, now } = await both({ selected: 'ab' }, ({ key }) => {
      key({ ...C, ...ctrl });
      key({ ...C, ...ctrl });
    });
    expect(now).toEqual(old);
    expect(now.filter((l) => l === 'clipboard "ab"')).toHaveLength(2);
  });

  it('X4: nothing of a closed terminal hears the mouse', async () => {
    const side = newSide({ selected: 'ab' });
    side.close();
    side.fire('contextmenu');
    side.drop('drop', { files: ['C:\\a.txt'] });
    expect(await side.told()).toEqual(['contextmenu', 'drop none']);
  });
});

/** `zoomKeys` of renderer/dialogs.js, run as it is: the keys are heard on `window`, a change goes to `change`. */
const oldZoom = (window: EventTarget, platform: string, cur: SettingsValue | null, inTerm: () => boolean) => {
  const src = fs.readFileSync(path.join(ROOT, 'renderer', 'dialogs.js'), 'utf8').replaceAll('\r\n', '\n');
  const start = src.indexOf('  function zoomKeys(');
  const names = [...src.matchAll(/^ {2}const (?:TERM_MIN|TERM_MAX|TERM_DEF|ZOOMS) = .*$/gm)].map(([line]) => line);
  const body = src.slice(start, src.indexOf('\n  }\n', start) + 4);
  if (start < 0 || names.length !== 4) throw new Error('zoomKeys is not where it was in renderer/dialogs.js');
  const patches: unknown[] = [];
  const page = vm.createContext({
    window: Object.assign(window, { Keys: legacyPage(platform).Keys }),
    cur,
    change: (_t: unknown, patch: unknown) => patches.push(patch),
    inTerm,
  });
  vm.runInContext(`${names.join('\n')}\n${body}\nzoomKeys(null, inTerm);`, page);
  return patches;
};

describe('Ctrl with plus, minus and 0 in the project window (S14)', () => {
  const CODES = ['Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract', 'Digit0', 'Numpad0', 'Digit1', 'KeyA'];
  const eventOf = (code: string, mods: Press) => {
    const calls: string[] = [];
    const ev = Object.assign(new Event('keydown', { cancelable: true }), { code, ...mods });
    ev.preventDefault = () => void calls.push('prevented');
    ev.stopPropagation = () => void calls.push('stopped');
    return { ev, calls };
  };

  it('S14: in a terminal they change its font, elsewhere the zoom of the window; no other listener gets the key', async () => {
    for (const platform of ['Win32', 'MacIntel'])
      for (const inTerm of [true, false])
        for (const [termFont, uiZoom] of [
          [17, 100],
          [FONT.min, 90],
          [FONT.max, 125],
          [12, 110],
        ] as const) {
          const cur = { ...SETTINGS, termFont, uiZoom } as unknown as SettingsValue;
          const oldWindow = new EventTarget();
          const oldPatches = oldZoom(oldWindow, platform, cur, () => inTerm);

          const window = new EventTarget();
          const pane = inTerm ? {} : null;
          const asked: string[] = [];
          const activeElement = { closest: (selector: string) => (asked.push(selector), pane) };
          vi.stubGlobal('window', window);
          vi.stubGlobal('document', { activeElement });
          const said: ZoomKey[] = [];
          const fiber = Effect.runFork(
            zoomKeys(platform === 'MacIntel').pipe(Stream.runForEach((key) => Effect.sync(() => said.push(key)))),
          );
          await new Promise((r) => setTimeout(r, 0));
          const heardOld: [string, string][] = [];
          const heardNow: [string, string][] = [];
          for (const code of CODES)
            for (const mods of MODIFIERS) {
              const was = eventOf(code, mods);
              oldWindow.dispatchEvent(was.ev);
              const is = eventOf(code, mods);
              window.dispatchEvent(is.ev);
              heardOld.push([`${nameOf(mods)}+${code}`, was.calls.join(' ')]);
              heardNow.push([`${nameOf(mods)}+${code}`, is.calls.join(' ')]);
              expect(is.calls, `${platform} ${code} ${JSON.stringify(mods)}`).toEqual(was.calls);
            }
          await new Promise((r) => setTimeout(r, 0));
          const patches = said.map(({ dir, terminal }) => (terminal ? termFontPatch(cur, dir) : zoomPatch(cur, dir)));
          const name = `zoom: ${platform}, ${inTerm ? 'in a terminal' : 'elsewhere'}, font ${termFont}, zoom ${uiZoom}`;
          record.legacy(name, { keys: byAnswer(heardOld), patches: oldPatches });
          record.now(name, { keys: byAnswer(heardNow), patches });
          expect(patches).toEqual(oldPatches);
          expect(patches.length).toBe(12);
          // A page of a plugin in the area of the tabs is not a terminal.
          expect(new Set(asked)).toEqual(new Set(['.pane:not(.page)']));
          await Effect.runPromise(Fiber.interrupt(fiber));
          const after = eventOf('Equal', ctrl);
          window.dispatchEvent(after.ev);
          expect(after.calls).toEqual([]);
        }
  });

  it('S14: the font goes by one from 10 to 28, and 0 gives 17', () => {
    const at = (termFont: number, dir: 1 | -1 | 0) =>
      termFontPatch({ ...SETTINGS, termFont } as unknown as SettingsValue, dir).termFont;
    expect([at(17, 1), at(17, -1), at(28, 1), at(10, -1), at(25, 0)]).toEqual([18, 16, 28, 10, 17]);
  });
});
