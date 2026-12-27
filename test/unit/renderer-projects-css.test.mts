// The styles of the projects page (renderer/next/src/projects/page.css) stand between the same two sheets as in the legacy
// page (docs/renderer-design.md §8.2). The sheet itself was compared with the legacy one up to S10; now it is the source.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { plainCss as rules } from './css-rules.mts';
import { ROOT } from './legacy-page.mts';

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

describe('the styles of the new projects page', () => {
  it('stand between theme.css and ui.css', () => {
    const html = read('renderer/next/projects.html');
    const at = ['theme.css"', "@import './src/projects/page.css'", 'ui.css"'].map((s) => html.indexOf(s));
    expect(at.every((n) => n > 0)).toBe(true);
    expect(at.toSorted((a, b) => a - b)).toEqual(at);
  });

  it('no sheet asks for the list as a child of <body>: on the new page it stands two levels down', () => {
    // A rule of this form in any sheet would not reach the page.
    const sheets = fs.readdirSync(path.join(ROOT, 'renderer')).filter((f) => f.endsWith('.css'));
    const asking = sheets.flatMap((f) => rules(read(`renderer/${f}`)).match(/body(?:[.:][\w-]+)*>[^{]*/g) ?? []);
    expect(asking.toSorted()).toEqual([]);
  });
});
