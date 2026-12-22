// The styles of the new project page (renderer/next/src/project/page.css) are rules of the <style> of the legacy page
// (renderer/index.html), in the same order, between the same sheets (docs/renderer-design.md §8.2). In S6 only those the
// terminals need; S7 brings the rest.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { rulesOf, styleOf } from './css-rules.mts';
import { ROOT } from './legacy-page.mts';

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FONT = 'fonts/JetBrainsMonoNLNerdFontPropo-ExtraLight.ttf';

describe('the styles of the new project page', () => {
  it('are rules of the legacy page, in its order; only the address of the font is another', () => {
    const now = rulesOf(read('renderer/next/src/project/page.css'));
    const old = rulesOf(styleOf(read('renderer/index.html')).replace(`../${FONT}`, `../../${FONT}`));
    expect(now.length).toBeGreaterThan(10);
    expect(old.filter((rule) => now.includes(rule))).toEqual(now);
  });

  it('have every rule of the area of the terminals and of a pane', () => {
    const asked = (css: string) => rulesOf(css).filter((rule) => /^(#panes|\.pane)\b/.test(rule));
    const old = asked(styleOf(read('renderer/index.html')));
    expect(old).toHaveLength(6);
    expect(asked(read('renderer/next/src/project/page.css'))).toEqual(old);
  });

  it('have every rule of a row of the list and of a tab of the strip, those of dragging too, but those of a layout (11)', () => {
    const later = /\.vis\b/;
    const asked = (css: string) => rulesOf(css).filter((rule) => /^\.(term|tab)\b/.test(rule) && !later.test(rule));
    const old = asked(styleOf(read('renderer/index.html')));
    expect(old).toHaveLength(26);
    expect(asked(read('renderer/next/src/project/page.css'))).toEqual(old);
  });

  it('have the rules of dragging a tab (P20): the carried one, the line, the mouse over a page of a site', () => {
    const asked = (css: string) =>
      rulesOf(css).filter((rule) => /\bdragging\b|\.drag-src\b|\.ins-(before|after)\b/.test(rule));
    const old = asked(styleOf(read('renderer/index.html')));
    expect(old).toHaveLength(7);
    expect(asked(read('renderer/next/src/project/page.css'))).toEqual(old);
  });

  // answers-05-s7-parts §3.4: every rule of the legacy page is in the sheets of the new one, the order of page.css is the first test's.
  it('have between them every rule of the legacy page', () => {
    const old = rulesOf(styleOf(read('renderer/index.html')).replace(`../${FONT}`, `../../${FONT}`));
    const dir = 'renderer/next/src/project';
    const sheets = fs
      .readdirSync(path.join(ROOT, dir))
      .filter((f) => f.endsWith('.css'))
      .map((f) => rulesOf(read(`${dir}/${f}`)));
    // `.vis`, the mark of the tabs seen in other parts, comes with part 7 (the branch m05/s7-page-look).
    const vis = /^\.tab\.vis,\.term\.vis\{/;
    expect(old.filter((rule) => !vis.test(rule) && !sheets.some((sheet) => sheet.includes(rule)))).toEqual([]);
  });

  it('the font is the file of fonts/, seen from the page of the build', () => {
    expect(read('renderer/next/src/project/page.css')).toContain(`url('../../${FONT}')`);
    expect(fs.existsSync(path.join(ROOT, 'renderer', 'dist', '..', '..', FONT))).toBe(true);
  });

  it('stand in the order of the legacy page: xterm, theme.css, the rules, ui.css', () => {
    for (const [file, xterm, own] of [
      ['renderer/index.html', 'xterm/css/xterm.css"', '<style>'],
      ['renderer/next/project.html', "@import '@xterm/xterm/css/xterm.css'", "@import './src/project/page.css'"],
    ] as const) {
      const html = read(file);
      const at = [xterm, 'theme.css"', own, 'ui.css"'].map((s) => html.indexOf(s));
      expect(
        at.every((n) => n > 0),
        file,
      ).toBe(true);
      expect(
        at.toSorted((a, b) => a - b),
        file,
      ).toEqual(at);
    }
  });
});
