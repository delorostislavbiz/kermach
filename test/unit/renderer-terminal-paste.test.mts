// The text of a paste and of dropped files, for the terminal of the new project page (m05 S6, request 4).
// S26 (paste cleanup, renderer/paste-safe.js) and the text of the paths of X7 (renderer/terminal.js, dropText): the old function and the
// new one run on the same inputs, and the answers are equal. The old functions are cut out of the old files as they are.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';
import { dropText } from '../../renderer/next/src/terminal/drop.ts';
import { cleanPasteText } from '../../renderer/next/src/terminal/paste.ts';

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
    for (const paths of lists) expect(dropText(paths), JSON.stringify(paths)).toBe(oldDrop(paths));
  });
  it('X7: a plain path goes as it is, any other in double quotes, a space follows; an image without shell characters goes inside the paste brackets', () => {
    expect(dropText(['/a/b.txt', 'C:\\a b\\c.txt'])).toBe('/a/b.txt "C:\\a b\\c.txt" ');
    expect(dropText(['/i/a.png'])).toBe('\x1b[200~/i/a.png\x1b[201~');
    expect(dropText(['/i/a.png', '/d/b.txt'])).toBe('\x1b[200~/i/a.png\x1b[201~ /d/b.txt ');
    expect(dropText(['/i/a.png', '/i/b.png'])).toBe('\x1b[200~/i/a.png\x1b[201~\x1b[200~/i/b.png\x1b[201~');
  });
});
