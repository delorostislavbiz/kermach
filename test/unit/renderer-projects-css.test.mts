// The styles of the new projects page (renderer/next/src/projects/page.css) are the rules of the <style> of the legacy page
// (renderer/projects.html), in the same order, between the same two sheets (docs/renderer-design.md §8.2).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { ROOT } from './legacy-page.mts';

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** The text of a sheet as the parser sees it: no comments, no layout, one way to write a string, a number, a list. */
const rules = (css: string) =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replaceAll("'", '"')
    .replace(/\s+/g, ' ')
    .replace(/ ?([{}:;,>()]) ?/g, '$1')
    .replace(/(^|[^\d.])\.(\d)/g, '$10.$2')
    .replace(/([.][0-9]*[1-9])0+(?![0-9])/g, '$1')
    .replace(/;}/g, '}')
    .replace(/#[\da-f]+\b/gi, (c) => c.toLowerCase())
    .trim();
const styleOf = (html: string) => /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';

describe('the styles of the new projects page', () => {
  it('are the rules of the legacy page', () => {
    const now = rules(read('renderer/next/src/projects/page.css'));
    expect(now.length).toBeGreaterThan(5000);
    expect(now.split('}')).toEqual(rules(styleOf(read('renderer/projects.html'))).split('}'));
  });

  it('stand between theme.css and ui.css, as there', () => {
    for (const [file, mark] of [
      ['renderer/projects.html', '<style>'],
      ['renderer/next/projects.html', "@import './src/projects/page.css'"],
    ] as const) {
      const html = read(file);
      const at = ['theme.css"', mark, 'ui.css"'].map((s) => html.indexOf(s));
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

  it('the three rules of ui-studio.css for a child of <body> are repeated for the list, two levels down', () => {
    const found = (css: string, at: string) =>
      rules(css)
        .split('}')
        .filter((r) => r.includes(at) && r.includes('#list{'))
        .map((r) => r.slice(r.indexOf('{') + 1));
    const legacy = found(read('renderer/ui-studio.css'), 'body>#list');
    expect(legacy).toHaveLength(2);
    expect(found(read('renderer/next/projects.html'), 'div>#list')).toEqual(legacy);
    // A new rule of this form in any sheet would not reach the new page either.
    const sheets = fs.readdirSync(path.join(ROOT, 'renderer')).filter((f) => f.endsWith('.css'));
    const asking = sheets.flatMap((f) => rules(read(`renderer/${f}`)).match(/body(?:[.:][\w-]+)*>[^{]*/g) ?? []);
    expect(asking.toSorted()).toEqual(['body>#empty', 'body>#list', 'body>#list']);
  });
});
