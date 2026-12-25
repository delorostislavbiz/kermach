// Opening a link of the terminal and its hint (docs/renderer-inventory.md X9, X10; m05 S6, request 13), on a screen
// of @xterm/headless (terminal-input.mts), held to what the legacy terminal did with the same events
// (test/fixtures/legacy-pages/terminal-open.json).
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { translator } from '../../renderer/next/src/shared/i18n.ts';
import { linkHint, linkMenu } from '../../renderer/next/src/terminal/open-link.ts';
import { recordedCases } from './legacy-record.mts';
import { journalOf, newSide, type Scene, type Side } from './terminal-input.mts';

afterEach(() => void vi.unstubAllGlobals());

const { Terminal } = createRequire(import.meta.url)('@xterm/headless');
const BACKSLASH = String.fromCharCode(92);
const FOLDER = `C:${BACKSLASH}work${BACKSLASH}site`;
const URL = 'https://example.com/a';
/** A link in each row, from the first column; the last row has none. */
const ROWS = [URL, 'src/a.js:12', 'docs/notes.md:3', FOLDER, 'REPORT.md', 'src/main', 'other.md', 'plain words'];
const [ADDRESS, FILE, DOC, DIR, BARE, MAYBE, UNKNOWN, PLAIN] = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const screenOf = async (text: string) => {
  const term = new Terminal({ cols: 40, rows: 12, allowProposedApi: true });
  await new Promise<void>((done) => term.write(text, done));
  return term;
};
const screen = await screenOf(ROWS.join('\r\n'));

/** The middle of the third cell of a row. */
const at = (row: number) => ({ clientX: 25, clientY: row * 20 - 10 });
type Mods = Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>>;
const click =
  (row: number, mods: Mods = {}, button = 0) =>
  (side: Side) => {
    side.fire('mousedown', { ...at(row), ...mods, button });
    side.fire('mouseup', { ...at(row), ...mods, button });
  };
const CTRL = { ctrlKey: true };
const SHIFT = { ctrlKey: true, shiftKey: true };
// The journals of the legacy terminal.
const record = recordedCases('terminal-open');
/** The words of a menu and of a hint are left out: they may be written better. The tests below have them. */
const wordless = (lines: readonly string[]) =>
  lines.map((l) =>
    l.startsWith('menu ') ? l.replace(/\/[^;]*/g, '') : l.startsWith('hint ') && l !== 'hint off' ? 'hint on' : l,
  );
const same = async (scene: Scene, steps: (side: Side) => unknown) => {
  const now = await journalOf({ screen, ...scene }, steps);
  record.now(record.key(), wordless(now));
  return now;
};
/** What was called, without the events themselves. */
const calls = (lines: readonly string[]) => lines.filter((l) => !/^(?:mouse|hint off)/.test(l));

const WHERE = 'menu 25,10 tab/globe/Открыть во встроенном браузере; sys/link/Открыть в браузере системы';
const FOLDER_MENU =
  'menu 25,70 project/layers/Открыть как проект; terminal/terminal/Открыть в терминале; folder/folder/Открыть папку; copy/clipboard/Скопировать путь';
const isDir = { has: true, dir: true };

describe('opening a link of the terminal (X9)', () => {
  const table: Array<[name: string, scene: Scene, row: number, mods: Mods, expected: string[]]> = [
    ['an address without the browser of the program', {}, ADDRESS, {}, [`open ${URL}`]],
    ['the same with Ctrl', {}, ADDRESS, CTRL, [`open ${URL}`]],
    ['an address, the menu is left', { plugins: ['browser'] }, ADDRESS, {}, [WHERE, 'focus']],
    [
      'an address into a tab',
      { plugins: ['browser'], choice: 'tab' },
      ADDRESS,
      CTRL,
      [WHERE, 'focus', `browser ${URL}`],
    ],
    [
      'a tab that refuses the address: the system browser does not get it',
      { plugins: ['browser'], choice: 'tab', tab: { error: 'a bad address' } },
      ADDRESS,
      {},
      [WHERE, 'focus', `browser ${URL}`, 'note a bad address'],
    ],
    [
      'an address into the system browser',
      { plugins: ['browser'], choice: 'sys' },
      ADDRESS,
      {},
      [WHERE, 'focus', `open ${URL}`],
    ],
    [
      'the browser of the program is turned off while the menu is open',
      { plugins: ['browser'], choice: 'tab', turnsOff: true },
      ADDRESS,
      {},
      [WHERE, 'focus', `open ${URL}`],
    ],
    ['Shift takes the system browser at once', { plugins: ['browser'] }, ADDRESS, SHIFT, [`open ${URL}`]],
    [
      'a failure is a line in the terminal',
      { opened: { error: 'no browser' } },
      ADDRESS,
      {},
      [`open ${URL}`, 'note no browser'],
    ],
    ['a document into its tab', { plugins: ['docs'] }, DOC, {}, ['document docs/notes.md:3']],
    [
      'a document the tab has refused',
      { plugins: ['docs'], doc: 'refused' },
      DOC,
      {},
      ['document docs/notes.md:3', 'open docs/notes.md:3'],
    ],
    [
      'a document whose tab has failed',
      { plugins: ['docs'], doc: 'failed' },
      DOC,
      {},
      ['document docs/notes.md:3', 'open docs/notes.md:3'],
    ],
    [
      'a document with the plugin off: its choice',
      { plugins: ['docsOff'] },
      DOC,
      {},
      ['document choice docs/notes.md:3'],
    ],
    ['a document with Shift', { plugins: ['docs'] }, DOC, SHIFT, ['open docs/notes.md:3']],
    ['a document without the plugin', {}, DOC, {}, ['has docs/notes.md:3', 'open docs/notes.md:3']],
    ['a file', { has: { has: true } }, FILE, {}, ['has src/a.js:12', 'open src/a.js:12']],
    ['a file with Shift', { has: isDir }, FILE, SHIFT, ['open src/a.js:12']],
    ['a path main cannot say anything of', { has: new Error('gone') }, DIR, {}, [`has ${FOLDER}`, `open ${FOLDER}`]],
    ['a folder, the menu is left', { has: isDir }, DIR, {}, [`has ${FOLDER}`, FOLDER_MENU, 'focus']],
    [
      'a folder as a project',
      { has: isDir, choice: 'project' },
      DIR,
      CTRL,
      [`has ${FOLDER}`, FOLDER_MENU, 'focus', `project ${FOLDER}`],
    ],
    [
      'a folder as a project, refused',
      { has: isDir, choice: 'project', opened: { error: 'no' } },
      DIR,
      {},
      [`has ${FOLDER}`, FOLDER_MENU, 'focus', `project ${FOLDER}`, 'note no'],
    ],
    [
      'a folder in a terminal, the call fails',
      { has: isDir, choice: 'terminal', opened: new Error('no link') },
      DIR,
      {},
      [`has ${FOLDER}`, FOLDER_MENU, 'focus', `terminal ${FOLDER}`, 'note Error: no link'],
    ],
    [
      'a folder in the file manager',
      { has: isDir, choice: 'folder' },
      DIR,
      {},
      [`has ${FOLDER}`, FOLDER_MENU, 'focus', `open ${FOLDER}`],
    ],
    [
      'the path of a folder',
      { has: isDir, choice: 'copy' },
      DIR,
      {},
      [`has ${FOLDER}`, FOLDER_MENU, 'focus', `clipboard ${JSON.stringify(FOLDER)}`],
    ],
    ['no link under the mouse', { plugins: ['browser'] }, PLAIN, CTRL, []],
    ['a bare name is not decided at once', { plugins: ['docs'] }, BARE, {}, []],
    ['Cmd on Windows', {}, ADDRESS, { metaKey: true }, []],
    ['Alt', {}, ADDRESS, { altKey: true }, []],
    ['Cmd on macOS', { platform: 'MacIntel' }, ADDRESS, { metaKey: true }, [`open ${URL}`]],
    ['Ctrl on macOS is the right button', { platform: 'MacIntel' }, ADDRESS, CTRL, []],
  ];
  for (const [name, scene, row, mods, expected] of table)
    it(`X9: ${name}`, async () => {
      expect(calls(await same(scene, click(row, mods)))).toEqual(expected);
    });

  it('X9: xterm gets a plain press and not one with Ctrl', async () => {
    expect(await same({}, click(ADDRESS, CTRL))).toEqual([
      'mousedown stopped prevented',
      `open ${URL}`,
      'mouseup stopped prevented',
    ]);
    expect(await same({}, click(ADDRESS))).toEqual(['mousedown', `open ${URL}`, 'mouseup']);
  });

  it('X9: a drag, a selection, another button and a release elsewhere are no click on a link', async () => {
    const press = (side: Side) => side.fire('mousedown', at(ADDRESS));
    const up = (props: object) => (side: Side) => side.fire('mouseup', { ...at(ADDRESS), ...props });
    const gestures: Array<[Scene, (side: Side) => void]> = [
      [{}, (side) => (press(side), up({ clientX: 29 })(side))],
      [{}, (side) => (press(side), side.fire('mousemove', { ...at(ADDRESS), clientX: 60, buttons: 1 }), up({})(side))],
      [{ selected: 'ab', copySelect: false }, click(ADDRESS)],
      [{}, click(ADDRESS, {}, 1)],
      [{}, (side) => (press(side), up({ button: 1 })(side))],
      [{}, (side) => (press(side), side.fire('mouseleave'), up({})(side))],
    ];
    for (const [scene, steps] of gestures) expect(calls(await same(scene, steps))).toEqual([]);
    // Three points are still a click.
    expect(calls(await same({}, (side) => (press(side), up({ clientX: 28 })(side))))).toEqual([`open ${URL}`]);
  });
});

describe('the reports of the mouse around a click on a link (X9)', () => {
  const [DOWN, UP] = ['M', 'm'].map((end) => `program ${JSON.stringify(`\x1b[<0;1;1${end}`)}`) as [string, string];
  const mouse: Scene = { mouse: 'vt200', plugins: ['browser'] };

  it('X9: a program in mouse mode hears nothing of a click on a link, and all of one beside it', async () => {
    expect(calls(await same(mouse, click(ADDRESS)))).toEqual([WHERE, 'focus']);
    expect(await same(mouse, click(PLAIN))).toEqual([DOWN, 'mousedown', UP, 'mouseup']);
  });

  it('X9: a press that did not open the link is handed over', async () => {
    for (const steps of [
      (side: Side) => side.fire('mousemove', { ...at(ADDRESS), clientX: 60, buttons: 1 }),
      (side: Side) => side.fire('mouseleave'),
      (side: Side) => side.fire('mousedown', at(PLAIN)),
      (side: Side) => side.fire('mouseup', { ...at(ADDRESS), clientX: 60 }),
    ]) {
      const lines = await same(mouse, (side) => {
        side.fire('mousedown', at(ADDRESS));
        steps(side);
      });
      expect(calls(lines)[0]).toBe(DOWN);
    }
  });

  it('X9: a menu that opens under the pointer does not hand the held reports to the program (t892)', async () => {
    const lines = await same(mouse, (side) => {
      click(ADDRESS)(side);
      side.fire('mouseleave');
    });
    expect(lines.filter((l) => l.startsWith('program'))).toEqual([]);
  });

  it('X9: only reports are held, at most 64, and the next ones go as before', async () => {
    const lines = await same(mouse, async (side) => {
      side.fire('mousedown', at(ADDRESS));
      side.data('a');
      side.data('\x1b[M   ');
      for (let i = 0; i < 70; i++) side.data(`\x1b[<35;${i};1M`);
      side.fire('mouseleave');
      side.data('\x1b[<35;99;1M');
    });
    expect(lines[1]).toBe('program "a"');
    expect(lines.filter((l) => l.startsWith('program'))).toHaveLength(1 + 1 + 1 + 70 + 1);
    const after = await same(mouse, async (side) => {
      click(ADDRESS)(side);
      await new Promise((r) => setTimeout(r, 5));
      side.data('\x1b[<35;1;1M');
    });
    expect(after.at(-1)).toContain('program');
  });
});

describe('the hint of a link (X10)', () => {
  const PATH_HINT = 'hint Ctrl+щелчок — открыть';
  const URL_HINT = 'hint Ctrl+щелчок — открыть, Shift+Ctrl — в обычном браузере';
  const hover = (row: number) => async (side: Side) => {
    await side.hover(3, row);
    side.leave();
  };

  it('X10: an address, a path, a name that exists; nothing on the rest', async () => {
    const docs: Scene = { plugins: ['docs'], has: { has: true } };
    expect(await same(docs, hover(ADDRESS))).toEqual([URL_HINT, 'hint off']);
    expect(await same(docs, hover(FILE))).toEqual([PATH_HINT, 'hint off']);
    expect(await same(docs, hover(BARE))).toEqual([PATH_HINT, 'hint off']);
    expect(await same(docs, hover(UNKNOWN))).toEqual([]);
    expect(await same({}, hover(BARE))).toEqual([]);
    expect(await same(docs, hover(MAYBE))).toEqual(['has src/main', PATH_HINT, 'hint off']);
    expect(await same({ has: { has: false } }, hover(MAYBE))).toEqual(['has src/main']);
    expect(await same({ has: new Error('gone') }, hover(MAYBE))).toEqual(['has src/main']);
    expect(await same(docs, hover(PLAIN))).toEqual([]);
    expect(await same({ platform: 'MacIntel' }, hover(ADDRESS))).toEqual([
      'hint ⌘+щелчок — открыть, Shift+⌘ — в обычном браузере',
      'hint off',
    ]);
  });

  it('X10: a folder named by xterm opens by a click on it, though the mouse alone does not find it', async () => {
    const scene: Scene = { has: isDir, choice: 'folder' };
    const hovered = await same(scene, async (side) => {
      await side.hover(3, MAYBE);
      click(MAYBE)(side);
    });
    expect(calls(hovered).at(-1)).toBe('open src/main');
    expect(calls(await same(scene, click(MAYBE)))).toEqual([]);
  });

  it('X10: an address marked up by the program (OSC 8) has the hint and opens; another scheme has neither', async () => {
    const lines = await same({}, (side) => {
      side.osc('https://example.com/osc');
      click(PLAIN)(side);
      side.osc();
      click(PLAIN)(side);
      side.osc('file:///c/x');
      click(PLAIN)(side);
    });
    expect(calls(lines)).toEqual([URL_HINT, 'open https://example.com/osc']);
  });

  it('X9: without a hover the click finds an address marked up by the program, and the row of a scrolled screen', async () => {
    const osc = '\x1b]8;;https://example.com/osc\x1b\\words\x1b]8;;\x1b\\';
    const scrolled = await screenOf(`${'\r\n'.repeat(20)}${osc}\r\n${URL}`);
    expect(scrolled.buffer.active.viewportY).toBe(10);
    expect(calls(await same({ screen: scrolled }, click(11)))).toEqual(['open https://example.com/osc']);
    expect(calls(await same({ screen: scrolled }, click(12)))).toEqual([`open ${URL}`]);
  });

  it('X10: the hint goes with the mouse', async () => {
    expect(await same({}, async (side) => (await side.hover(3, ADDRESS), side.fire('mouseleave')))).toEqual([
      URL_HINT,
      'hint off',
      'mouseleave',
    ]);
  });

  it('X9, X10: nothing of a closed terminal hears the mouse', async () => {
    const side = newSide({ screen });
    side.close();
    click(ADDRESS)(side);
    await side.hover(3, ADDRESS);
    expect(await side.told()).toEqual(['mousedown', 'mouseup']);
  });

  it('X9, X10: the English texts of the code are those of en.json', () => {
    const en = createRequire(import.meta.url)('../../plugins/translate/en.json');
    const [code, dict] = [translator(null), translator({ lang: 'en', dict: en })];
    expect(linkMenu(code.t)).toEqual(linkMenu(dict.t));
    expect(linkHint(code.t, false)).toEqual(linkHint(dict.t, false));
  });
});
