// The text of a paste and of dropped files, for the terminal of the new project page (m05 S6, request 4).
// S26 (paste cleanup, renderer/paste-safe.js) and the text of the paths of X7 (renderer/terminal.js, dropText): the old function and the
// new one run on the same inputs, and the answers are equal. The old functions are cut out of the old files as they are.
// X5 (the paste by the person) and the event of X7 (the drop): the same events go to the legacy terminal, run whole, and to
// the new one (terminal-input.mts).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { dropText } from '../../renderer/next/src/terminal/drop.ts';
import { cleanPasteText, makePaste, oneQuestion } from '../../renderer/next/src/terminal/paste.ts';
import { recordedCases } from './legacy-record.mts';
import { both, newSide, type Scene, type Side } from './terminal-input.mts';

afterEach(() => void vi.unstubAllGlobals());

const ROOT = path.join(import.meta.dirname, '..', '..');
const require = createRequire(import.meta.url);

/** `cleanPasteText` of renderer/paste-safe.js, the file itself (it exports the function for the tests). */
const oldClean: (text: unknown) => string = require(path.join(ROOT, 'renderer', 'paste-safe.js')).cleanPasteText;

/** `dropText` of renderer/terminal.js: the text from `const DROP_IMAGE` to the end of the function, run as it is. */
const oldDrop: (paths: string[]) => string = (() => {
  const src = fs.readFileSync(path.join(ROOT, 'renderer', 'terminal.js'), 'utf8').replaceAll('\r\n', '\n');
  const from = src.indexOf('const DROP_IMAGE');
  const start = src.indexOf('function dropText(');
  const to = src.indexOf('\n}\n', start) + 3;
  if (from < 0 || start < from || to < start) throw new Error('dropText is not where it was in renderer/terminal.js');
  return new Function(`${src.slice(from, to)}\nreturn dropText;`)();
})();

// The answers of the legacy files. The lines with `legacy` go with the legacy pages (S10), and the comparisons with them too.
const record = recordedCases('terminal-paste');

describe('the cleanup of a paste (S26)', () => {
  const chars = Array.from({ length: 0xa0 + 3 }, (_, i) => String.fromCharCode(i)); // C0, ASCII, DEL, C1, the first of Latin-1
  const inputs: unknown[] = [
    '',
    'plain text',
    'tab\there',
    'one\ntwo',
    'one\r\ntwo',
    'one\rtwo',
    'one\r\rtwo\r\n\r\n',
    '\n\r',
    '\r\n\r\n\n\r',
    'esc \x1b[201~ and a newline\nafter it',
    '\x1b\x1b',
    'bell \x07 backspace \x08 vertical tab \x0b form feed \x0c shift out \x0e us \x1f del \x7f',
    'c1 \x80 \x9b \x9f and latin-1 \xa0 \xe9',
    'кириллица, 日本語, 😀 and a lone high surrogate \ud83d',
    '␛ already visible',
    ...chars,
    chars.join(''),
    // Values that are not strings: the old function made a string of them.
    null,
    undefined,
    42,
    { toString: () => 'an object\r\nwith a text' },
  ];
  it('S26: the answer equals paste-safe.js on every character of C0, DEL and C1, on line breaks and on values that are no strings', () => {
    const all = (clean: (text: unknown) => string) => ({
      'each character from 0 to 0xa2': chars.map(clean),
      'the rest': inputs.filter((v) => !chars.includes(v as string)).map((v) => [String(v), clean(v)]),
    });
    record.legacy('the cleanup', all(oldClean));
    record.now('the cleanup', all(cleanPasteText));
    for (const text of inputs) expect(cleanPasteText(text), JSON.stringify(String(text))).toBe(oldClean(text));
  });
  it('S26: ESC becomes a visible mark, other control characters go, every line break is LF, tab and LF stay', () => {
    expect(cleanPasteText('a\x1b[201~\r\nb\rc\x07\td\x9b')).toBe('a␛[201~\nb\nc\td');
  });
});

describe('the text of dropped files (X7, the text of the paths)', () => {
  const lists: string[][] = [
    [],
    ['C:\\Users\\a\\file.txt'],
    ['C:\\Users\\a b\\file name.txt'],
    ['/Users/a/file.txt'],
    ['/Users/a b/file.txt'],
    ['src/a.js', 'src/b.js'],
    ['plain'],
    ['name@host:1.2'],
    ['a-b_c.d/e'],
    ['back\\slash\\and-dash'],
    ["it's.txt"],
    ['a"b.txt'],
    ['a`b$c;d&e|f<g>h(i){j}[k]*l?m!n#o^p%q.txt'],
    ['tab\there.txt', 'line\nbreak.txt', 'del\x7f.txt'],
    ['C:\\img\\shot.png'],
    ['/img/shot.PNG'],
    ['/img/a b.png'],
    [
      '/img/photo.jpeg',
      '/img/photo.jpg',
      '/img/anim.gif',
      '/img/vector.svg',
      '/img/pic.webp',
      '/img/old.bmp',
      '/img/icon.ico',
    ],
    ['C:\\img\\a$b.png'],
    ['/img/a\x00b.png', '/img/a\x1fb.png', '/img/a\x7fb.png', '/img/a\x20b.png'],
    ['C:\\img\\a"b.png'],
    ['C:\\img\\a.png', 'C:\\img\\b.png'],
    ['C:\\img\\a.png', 'C:\\docs\\b.txt'],
    ['C:\\docs\\a.txt', 'C:\\img\\b.png'],
    ['C:\\docs\\a.txt', 'C:\\img\\b.png', 'C:\\img\\c.png', 'C:\\docs\\d b.txt', 'C:\\img\\e.png'],
    ['/img/a.png', '/img/b b.png', '/img/c;d.png', '/img/e.png'],
    ['/img/noext', '/img/.png', '/img/a.png.txt', '/img/a.pngx'],
    ['', 'x'],
  ];
  it('X7: the text equals the one of terminal.js on the same lists of paths (plain, with a space, with shell characters, images)', () => {
    const all = (text: (paths: string[]) => string) => lists.map((paths) => [paths, text(paths)]);
    record.legacy('the text of dropped files', all(oldDrop));
    record.now('the text of dropped files', all(dropText));
    for (const paths of lists) expect(dropText(paths), JSON.stringify(paths)).toBe(oldDrop(paths));
  });
  it('X7: a plain path goes as it is, any other in double quotes, a space follows; an image without shell characters goes inside the paste brackets', () => {
    expect(dropText(['/a/b.txt', 'C:\\a b\\c.txt'])).toBe('/a/b.txt "C:\\a b\\c.txt" ');
    expect(dropText(['/i/a.png'])).toBe('\x1b[200~/i/a.png\x1b[201~');
    expect(dropText(['/i/a.png', '/d/b.txt'])).toBe('\x1b[200~/i/a.png\x1b[201~ /d/b.txt ');
    expect(dropText(['/i/a.png', '/i/b.png'])).toBe('\x1b[200~/i/a.png\x1b[201~\x1b[200~/i/b.png\x1b[201~');
  });
});

/** The ways a person pastes; each ends with the text of the clipboard of the scene. */
const WAYS: readonly (readonly [string, (side: Side, text: string) => void])[] = [
  ['Ctrl+V', ({ key }) => key({ key: 'v', code: 'KeyV', ctrlKey: true })],
  ['the right button', ({ fire }) => fire('contextmenu', { button: 2 })],
  ['the event of the page', ({ fire }, text) => fire('paste', { clipboardData: { getData: () => text } })],
];

describe('the paste by the person (X5)', () => {
  const texts = [
    'one line',
    'one line\n',
    'one line\r\n\r\n',
    'one line\r',
    'one\ntwo',
    'one\r\ntwo\r\n',
    'one\rtwo\rthree\r\r',
    '\n\n',
    '\ntwo',
    'esc \x1b[201~ here',
    'esc \x1b[201~\nhere',
  ];
  // One test for each way: a case takes the pause of the stand twice, and all of them in one came close to the limit of time.
  for (const [name, way] of WAYS)
    it(`X5: every text by ${name} does what it did on the legacy page, with the paste brackets and without`, async () => {
      for (const text of texts)
        for (const brackets of [true, false])
          for (const yes of [true, false]) {
            const { old, now } = await both({ clip: { text }, brackets, yes }, (side) => way(side, text));
            const key = `${name}: ${JSON.stringify(text)}, ${brackets ? 'brackets' : 'no brackets'}, the answer ${yes ? 'yes' : 'no'}`;
            record.legacy(key, old);
            record.now(key, now);
            expect(now, JSON.stringify([name, text, brackets, yes])).toEqual(old);
          }
    });

  const pasted = async (scene: Scene) => {
    const { old, now } = await both(scene, ({ key }) => key({ key: 'v', code: 'KeyV', ctrlKey: true }));
    expect(now).toEqual(old);
    expect(now[0]).toBe('key prevented kept');
    return now.slice(1);
  };
  it('X5: several lines for a program without the paste brackets: the question first, then the focus (t104)', async () => {
    const clip = { text: 'one\r\ntwo\r\n' };
    expect(await pasted({ clip })).toEqual(['ask 2', 'focus', 'paste "one\\ntwo\\n"']);
    expect(await pasted({ clip, yes: false })).toEqual(['ask 2', 'focus']);
    expect(await pasted({ clip, brackets: true })).toEqual(['paste "one\\ntwo\\n"']);
  });
  it('X5: the line break at the end of one line goes, so the person presses Enter; inside the brackets it stays (t2098)', async () => {
    const clip = { text: 'dir\r\n' };
    expect(await pasted({ clip })).toEqual(['paste "dir"']);
    expect(await pasted({ clip, brackets: true })).toEqual(['paste "dir\\n"']);
  });
  it('X5: foreign text is cleaned, so it cannot close the brackets itself (t75)', async () => {
    expect(await pasted({ clip: { text: 'a\x1b[201~\rrm' }, brackets: true })).toEqual(['paste "a␛[201~\\nrm"']);
  });
  it('X5: a picture goes as its path inside the brackets; a refusal is a line in the terminal; nothing is nothing', async () => {
    const imagePath = 'C:\\tmp\\p 1.png';
    expect(await pasted({ clip: { imagePath } })).toEqual([
      `program ${JSON.stringify(`\x1b[200~${imagePath}\x1b[201~`)}`,
    ]);
    expect(await pasted({ clip: { error: 'clipboard not read' } })).toEqual(['note clipboard not read']);
    expect(await pasted({ clip: { error: '' } })).toEqual([]);
    expect(await pasted({ clip: {} })).toEqual([]);
  });

  it('X5: the right button: with a selection it copies and clears it, without one it pastes, once; xterm never gets the press', async () => {
    const click = (side: Side) => {
      side.fire('mousedown', { button: 2, buttons: 2 });
      side.fire('mouseup', { button: 2 });
      side.fire('contextmenu', { button: 2 });
    };
    for (const mouse of ['none', 'any']) {
      const picked = await both({ selected: 'ab', clip: { text: 'x' }, mouse }, click);
      expect(picked.now).toEqual(picked.old);
      expect(picked.now).toEqual([
        'mousedown stopped',
        'mouseup stopped',
        'clipboard "ab"',
        'selection cleared',
        'focus',
        'contextmenu prevented',
      ]);
      const empty = await both({ clip: { text: 'x' }, mouse, brackets: true }, click);
      expect(empty.now).toEqual(empty.old);
      expect(empty.now).toEqual([
        'mousedown stopped',
        'mouseup stopped',
        'focus',
        'contextmenu prevented',
        'paste "x"',
      ]);
    }
  });
  it('X5: the paste event of the page never reaches xterm, also without a text (t222)', async () => {
    for (const props of [{ clipboardData: { getData: () => '' } }, { clipboardData: null }]) {
      const { old, now } = await both({}, ({ fire }) => fire('paste', props));
      expect(now).toEqual(old);
      expect(now).toEqual(['paste prevented stopped']);
    }
  });

  // divergence: D-050
  it('X5: a second question takes the place of the first one, whose paste then takes neither the text nor the focus', async () => {
    const told: string[] = [];
    const asked: { id: number; lines: number }[] = [];
    const { ask, answer } = oneQuestion((q) => void asked.push(q));
    const term: any = {
      modes: { bracketedPasteMode: false },
      paste: (text: string) => told.push(`paste ${text}`),
    };
    const clipRead = () => Promise.resolve({ text: '' }) as any;
    const { text } = makePaste(term, {
      clipRead,
      write: () => {},
      say: () => {},
      ask,
      focus: () => told.push('focus'),
    });
    const first = text('a\nb');
    const second = text('c\nd\ne');
    await first;
    expect([asked.map((q) => q.lines), told]).toEqual([[2, 3], []]);
    answer({ id: asked[1]?.id ?? -1, yes: true });
    await second;
    expect(told).toEqual(['focus', 'paste c\nd\ne']);
  });

  it('X5: an answer to the first question is not one to the second, nor one to a terminal opened later', async () => {
    const asked: { id: number; lines: number }[] = [];
    const { ask, answer } = oneQuestion((q) => void asked.push(q));
    const first = ask(2);
    const second = ask(3);
    expect(await first).toBeNull();
    expect(asked.map((q) => q.lines)).toEqual([2, 3]);
    let got: boolean | null = null;
    void second.then((yes) => (got = yes));
    answer({ id: asked[0]?.id ?? -1, yes: true });
    await Promise.resolve();
    expect(got).toBeNull();
    answer({ id: asked[1]?.id ?? -1, yes: true });
    expect(await second).toBe(true);
    // A late answer has nobody to go to.
    answer({ id: asked[1]?.id ?? -1, yes: false });
    const later: number[] = [];
    void oneQuestion((q) => void later.push(q.id)).ask(2);
    expect(asked.map((q) => q.id)).not.toContain(later[0]);
  });
});

describe('a drop on the terminal (X7, the event)', () => {
  const dropped = async (what: Parameters<Side['drop']>[1]) => {
    const { old, now } = await both({}, ({ drop }) => {
      drop('dragover', what);
      drop('drop', what);
    });
    expect(now, JSON.stringify(what)).toEqual(old);
    return now;
  };
  it('X7: files give their paths to the program, and the terminal takes the focus; the window does not go to the file (t61)', async () => {
    expect(await dropped({ files: ['C:\\a b\\c.txt', 'C:\\i.png'] })).toEqual([
      'dragover prevented copy',
      `program ${JSON.stringify('"C:\\a b\\c.txt" \x1b[200~C:\\i.png\x1b[201~')}`,
      'focus',
      'drop prevented stopped none',
    ]);
  });
  it('X7: a row of the panel "Files" gives the paths of its data (t1147); data that is no list gives nothing', async () => {
    const rows = JSON.stringify(['C:\\a.txt', '', 7, null, 'C:\\b.txt']);
    expect(await dropped({ rows })).toContain(`program ${JSON.stringify('C:\\a.txt C:\\b.txt ')}`);
    for (const bad of ['', '[]', '{', '[1]'])
      expect(await dropped({ rows: bad })).toEqual(['dragover prevented copy', 'focus', 'drop prevented stopped none']);
  });
  it('X7: a line break or ESC in a name cannot end the paste or press Enter', async () => {
    const now = await dropped({ files: ['C:\\a\r\nb\x1b[201~.txt'] });
    expect(now).toContain(`program ${JSON.stringify('"C:\\a b␛[201~.txt" ')}`);
  });
  it('X7: anything else is left to the page', async () => {
    expect(await dropped({ types: ['text/plain'] })).toEqual(['dragover none', 'drop none']);
    const side = newSide();
    side.fire('drop', { dataTransfer: null });
    expect(await side.told()).toEqual(['drop']);
  });
});
