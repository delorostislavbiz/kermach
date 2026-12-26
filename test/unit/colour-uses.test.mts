// The colours of the three themes are the ones a person sees (D-090): theme-colours.json holds what each colour is
// (test/main-domain/three-themes.test.mts), and this file holds which one each part of a window takes.
// - test/fixtures/colour-uses.txt: a line for each rule that says a colour, in the style sheets and the <style> of the pages.
// - test/fixtures/colour-uses-code.txt: a line for each colour the code gives (a `style`, an icon, the sheet a plugin writes),
//   in the scripts of renderer/, plugins/ and main/ and in the scripts and the markup of the pages.
// A colour changed on purpose changes its line, in the same commit: by hand, or `vp test run test/unit/colour-uses.test.mts -u`
// and a look at the difference.
// Not held: which of its colours the code takes at run time (the body of `stateColor`, a condition that is not beside the
// colour), and the files of NOT_HELD.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { codeColours } from './colour-uses-code.mts';
import { colourUses } from './colour-uses.mts';
import { ROOT } from './legacy-page.mts';

/** What git has, so that a new file is held too. */
const ours = execFileSync('git', ['ls-files', '--', 'renderer', 'plugins', 'main'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
  .sort();
const textOf = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** The sheets and the pages of the program. */
const files = ours.filter(
  (f) => !f.startsWith('main/') && /\.(css|html)$/.test(f) && !/(-probe|workbench[\w-]*)\.html$/.test(f),
);
const cssOf = (file: string): string => {
  const text = textOf(file);
  return file.endsWith('.css')
    ? text
    : [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
};

/**
 * Vendored code; the workbench, its stand-ins and the settings of the builds, which are not shipped; the table of the themes,
 * which three-themes.test.mts holds by what a window shows.
 */
const NOT_HELD =
  /^plugins\/markdown\/marked\.umd\.js$|\/vendor\/|\.d\.ts$|\.(?:cases|probe|typecheck)\.ts$|\/adapter\/fake\.ts$|\/vite\.[\w.]+\.ts$|^main\/ui-themes\.ts$/;
const scripts = ours.filter(
  (f) => (/\.(?:[cm]?js|ts)$/.test(f) && !NOT_HELD.test(f)) || (f.endsWith('.html') && files.includes(f)),
);
/** The scripts of a page, and its markup as the text of one. */
const codeOf = (file: string): string => {
  const text = textOf(file);
  if (!file.endsWith('.html')) return text;
  const bodies = [...text.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const markup = text.replace(/<!--[\s\S]*?-->|<(style|script)\b[\s\S]*?<\/\1>/g, '');
  return `const markup = ${JSON.stringify(markup)};\n${bodies.join('\n')}`;
};
const themes = JSON.parse(textOf('test/fixtures/theme-colours.json')) as Record<
  string,
  { window?: Record<string, string> }
>;
const theme = {
  names: new Set(Object.values(themes).flatMap((t) => Object.keys(t.window ?? {}))),
  variables: new Set(files.flatMap((f) => cssOf(f).match(/--[a-z][\w-]*/g) ?? [])),
};

describe('the colour of each part of the windows', () => {
  it('is the recorded one, rule by rule', async () => {
    const now = files.flatMap((f) => [`## ${f}`, ...colourUses(cssOf(f)), '']).join('\n');
    await expect(now).toMatchFileSnapshot(path.join(ROOT, 'test', 'fixtures', 'colour-uses.txt'));
  });

  it('is the recorded one, wherever the code gives it', async () => {
    const now = scripts.flatMap((f) => {
      const lines = codeColours(f.replace(/\.html$/, '.js'), codeOf(f), theme);
      return lines.length ? [`## ${f}`, ...lines, ''] : [];
    });
    await expect(now.join('\n')).toMatchFileSnapshot(path.join(ROOT, 'test', 'fixtures', 'colour-uses-code.txt'));
    // Some 400 files are parsed: two seconds here, more on a busy machine.
  }, 30_000);
});

describe('what counts as a colour of a rule', () => {
  it.each([
    ['another variable', '.a{color:var(--text)}', ['.a { color: var(--text) }']],
    ['a size beside it is not told', '.a{border:1px solid var(--line);height:4px}', ['.a { border: var(--line) }']],
    ['a paint taken away', '.a{background:none;border:0;margin:0}', ['.a { background: none; border: 0 }']],
    [
      'a variable inside a colour',
      '.a{background:rgba(var(--muted-rgb),.2)}',
      ['.a { background: rgba(var(--muted-rgb),0.2) }'],
    ],
    [
      'a variable of the sheet',
      ':root{--x:#FFF;--y:var(--warn);--w:4px;--font-a:var(--font-ui)}',
      [':root { --x: #fff; --y: var(--warn) }'],
    ],
    [
      'a part of a part',
      '.a :hover, .b:hover > i{color:var(--text)}',
      ['.a :hover,.b:hover > i { color: var(--text) }'],
    ],
    ['a fade', '.a:hover{opacity:.5}', ['.a:hover { opacity: 0.5 }']],
    [
      'a rule of a rule',
      '@media (width<1px){.a{color:red !important}}',
      ['@media (width<1px) | .a { color: red !important }'],
    ],
    ['an address is none', '@import url("red.css");.a{background:url("#fff.png")}', []],
    ['the sizes alone', '.a{border-radius:var(--r-sm);font-size:var(--fs-btn)}', []],
  ])('%s', (_name, css, want) => {
    expect(colourUses(css)).toEqual(want);
  });
});

describe('what counts as a colour of the code', () => {
  const words = {
    names: new Set(['accent', 'muted', 'danger', 'input', 'menu']),
    variables: new Set(['--accent']),
  };
  it.each([
    [
      'the style of an element',
      "const v = h.span.attrs({ style: 'margin-left:4px;color:#ECA855' });",
      ['v | style | color: #ECA855'],
    ],
    ['a style by its names', "const s = { color: '#111', height: '16px' };", ['s | color | #111']],
    [
      'whatever gives a paint',
      'const v = h.i.style(p ? { background: p.color, width: p.w } : {});',
      ['v | style | background: p.color'],
    ],
    ['a text put together', "e.style.cssText = 'height:1px;color:' + c;", ['cssText | color: $(c)']],
    ['a text with a hole', "const v = h.i.attr('style', `background:${c}`);", ['v | style | background: $(c)']],
    [
      'a colour written later',
      'function f() { e.style.color = on ? A : B; g.fillStyle = C; e.color = D; }',
      ['f | color = on ? A : B', 'f | fillStyle = C'],
    ],
    [
      'a colour of the theme for an icon',
      "const v = tinted(h, d, 'grid', on ? 'accent' : 'muted', '#21B568', 14);",
      ['v | tinted(grid, accent, muted, #21B568)'],
    ],
    ['a colour of the theme for a state', "const S = { failed: { role: ['danger'] } };", ['S | role | danger']],
    ['a colour that stands for another', "const FALLBACK = { menu: 'input' };", ['FALLBACK | menu | input']],
    ['a variable of the sheets', "st.setProperty('--accent', c); st.setProperty('--print', d);", ['--accent']],
    ['a helper that takes a colour', "const v = item('bot', '#2091F6', name);", ['v | item(#2091F6)']],
    [
      'the sheet of a plugin',
      'const CSS = `${P} .a { color: var(--warn, #E0A040); height: 4px }`;',
      ['CSS | $(P) .a { color: var(--warn,#e0a040) }'],
    ],
    [
      'a markup',
      'const v = `<path fill="#fff"/><b style="background:var(--danger);color:#111">${x}</b>`;',
      ['v | fill: #fff', 'v | background: var(--danger)', 'v | color: #111'],
    ],
    ['a comment, a text and a size are none', "// #262 color: red\nconst t = 'the red one'; st = '--w:4px';", []],
    ['an option of a command is none', "const args = ['--accent', id];", []],
    ['a type is none', "type A = { color: '#fff' };", []],
  ])('%s', (_name, code, want) => {
    expect(codeColours('a.ts', code, words)).toEqual(want);
  });
});
