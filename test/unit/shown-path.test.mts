// How the path of a folder is shown to the person who decides about it (main/shown-path.ts): nothing in it is hidden and
// nothing changes the order of the letters.
import { describe, expect, it } from 'vite-plus/test';
import { shownPath } from '../../main/shown-path.ts';

const of = (code: number) => String.fromCodePoint(code);

describe('the path as it is shown', () => {
  it('a sign that is not seen or that turns the letters around is shown by its code', () => {
    for (const [code, shown] of [
      [0x202e, '<U+202E>'],
      [0x2067, '<U+2067>'],
      [0x200f, '<U+200F>'],
      [0x061c, '<U+061C>'],
      [0x200b, '<U+200B>'],
      [0xfeff, '<U+FEFF>'],
      [0x00ad, '<U+00AD>'],
      [0x0007, '<U+0007>'],
      [0x000a, '<U+000A>'],
      [0x0085, '<U+0085>'],
      [0x034f, '<U+034F>'],
      [0x115f, '<U+115F>'],
      [0x3164, '<U+3164>'],
      [0xffa0, '<U+FFA0>'],
      [0xfe0f, '<U+FE0F>'],
      [0xe000, '<U+E000>'],
      [0xe0041, '<U+E0041>'],
      [0xd800, '<U+D800>'],
    ] as const)
      expect(shownPath(`C:\\work\\a${of(code)}b`)).toBe(`C:\\work\\a${shown}b`);
  });

  it('every space but the plain one is shown by its code, and none is lost', () => {
    for (const code of [0x09, 0xa0, 0x1680, 0x2000, 0x2003, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x2800, 0x3000])
      expect(shownPath(`C:\\a${of(code)}b`)).toBe(`C:\\a<U+${code.toString(16).toUpperCase().padStart(4, '0')}>b`);
    expect(shownPath(`C:\\good${of(0xa0).repeat(60)}\\bad`)).toBe(`C:\\good${'<U+00A0>'.repeat(60)}\\bad`);
    expect(shownPath('C:\\two  spaces \\x')).toBe('C:\\two  spaces \\x');
  });

  it('a name that looks like such a code is not taken for one', () => {
    expect(shownPath('/a<U+202E>b')).toBe('/a<U+003C>U+202E>b');
    expect(shownPath('/a<b>/<u+1>/U+202E')).toBe('/a<b>/<u+1>/U+202E');
  });

  it('a part with letters that go from right to left stands by itself, so the folders keep their order', () => {
    const own = (part: string) => `${of(0x2066)}${part}${of(0x2069)}`;
    const [one, two, arabic, digits] = ['\u05d0\u05d1', '\u05d2 1', '\u0645\u0644', '\u0663'];
    expect(shownPath(`C:\\${one}\\${two}\\x\\${arabic}`)).toBe(`C:\\${own(one)}\\${own(two)}\\x\\${own(arabic)}`);
    expect(shownPath(`/${digits}/${one}/${digits}`)).toBe(`/${own(digits)}/${own(one)}/${own(digits)}`);
    // Such a sign in a name itself opens and closes nothing.
    expect(shownPath(`/${of(0x2069)}${one}`)).toBe(`/${own(`<U+2069>${one}`)}`);
  });

  it('a usual path is as it was', () => {
    for (const dir of [
      'C:\\Проекты\\Їжак\\Straße (2)',
      '/home/ann/été/日本語',
      '\\\\server\\share\\a & b',
      'C:\\x\\😀',
    ])
      expect(shownPath(dir)).toBe(dir);
  });
});
