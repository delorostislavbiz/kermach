// The styles of the project page (renderer/next/src/project/page.css) stand between the same sheets as in the legacy page
// (docs/renderer-design.md §8.2). The sheets themselves were compared with the legacy ones up to S10; now they are the source.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { ROOT } from './legacy-page.mts';

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FONT = 'fonts/JetBrainsMonoNLNerdFontPropo-ExtraLight.ttf';

describe('the styles of the new project page', () => {
  it('the font is the file of fonts/, seen from the page of the build', () => {
    expect(read('renderer/next/src/project/page.css')).toContain(`url('../../${FONT}')`);
    expect(fs.existsSync(path.join(ROOT, 'renderer', 'dist', '..', '..', FONT))).toBe(true);
  });

  it('stand in the order xterm, theme.css, the rules, ui.css', () => {
    const html = read('renderer/next/project.html');
    const own = ["@import '@xterm/xterm/css/xterm.css'", 'theme.css"', "@import './src/project/page.css'", 'ui.css"'];
    const at = own.map((s) => html.indexOf(s));
    expect(at.every((n) => n > 0)).toBe(true);
    expect(at.toSorted((a, b) => a - b)).toEqual(at);
  });
});
