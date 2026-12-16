// The CSS that the legacy pages kept inside their JavaScript and HTML (docs/renderer-design.md §8.2), copied into
// renderer/next/src/shared/css/: each copy is the legacy text, character by character. A change of one file without the
// other is red here. The copies go when the legacy pages go (S10).
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './legacy-page.mts';

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const copy = (f: string) => read(`renderer/next/src/shared/css/${f}`);
/** What stands between two texts of a legacy file; both have to be there, the first one once. */
const between = (file: string, from: string, to: string): string => {
  const parts = read(file).split(from);
  expect(parts, `${file}: ${from}`).toHaveLength(2);
  const text = parts[1] as string;
  const end = text.indexOf(to);
  expect(end, `${file}: ${to}`).toBeGreaterThan(0);
  return text.slice(0, end);
};

describe('renderer/next: the CSS taken out of the legacy pages', () => {
  it('dialogs.css is the style of dialogs.js, with its ${K} written out', () => {
    const K = between('renderer/dialogs.js', "const K = '", "';");
    const legacy = between('renderer/dialogs.js', 'style.textContent = `', '`;').replaceAll('${K}', K);
    expect(legacy).not.toContain('${');
    expect(copy('dialogs.css')).toBe(legacy);
  });
  it('new-project.css is the style of the "New project" dialog in projects-page.js', () => {
    expect(copy('new-project.css')).toBe(between('renderer/projects-page.js', 'npStyle.textContent = `', '`;'));
  });
  it('projects.css is the inline <style> of projects.html', () => {
    expect(copy('projects.css')).toBe(between('renderer/projects.html', '<style>', '</style>'));
  });
});
