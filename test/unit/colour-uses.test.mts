// The colours of the three themes are the ones a person sees (D-090): theme-colours.json holds what each colour is
// (test/main-domain/three-themes.test.mts), and this file holds which one each part of a window takes, by the rules of the
// style sheets and of the <style> of the pages. test/fixtures/colour-uses.txt has a line for each rule that says a colour.
// A colour changed on purpose changes its line, in the same commit: by hand, or `vp test run test/unit/colour-uses.test.mts -u`
// and a look at the difference.
// Not held: the colours the code gives (`style` in renderer/next/src/**/*.ts, the styles in the .js of plugins/).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { colourUses } from './colour-uses.mts';
import { ROOT } from './legacy-page.mts';

/** The sheets and the pages of the program: what git has, so that a new one is held too. */
const files = execFileSync('git', ['ls-files', '--', 'renderer', 'plugins'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.(css|html)$/.test(f) && !/(-probe|workbench[\w-]*)\.html$/.test(f))
  .sort();
const cssOf = (file: string): string => {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  return file.endsWith('.css')
    ? text
    : [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
};

describe('the colour of each part of the windows', () => {
  it('is the recorded one, rule by rule', async () => {
    const now = files.flatMap((f) => [`## ${f}`, ...colourUses(cssOf(f)), '']).join('\n');
    await expect(now).toMatchFileSnapshot(path.join(ROOT, 'test', 'fixtures', 'colour-uses.txt'));
  });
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
