// The signs U+22EF, U+25BE and U+25B8 are drawings in the new pages and in the panels of the plugins, never characters
// (D-066): Segoe UI does not have them, and each made the start ask Windows for another font. What a start really asks
// for is checked by test/smoke/fallback-font.cjs; this test also sees what a start does not draw.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { SVC } from '../../renderer/next/src/shared/icons-data.ts';
import { CHEVRON_BOX } from '../../renderer/next/src/shared/sign.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** The lines of a file with one of the signs, without the comments. */
const linesOf = (f: string): string[] =>
  read(f)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/(^|\s)\/\/.*$/, '').trim())
    .filter((l) => /[\u22EF\u25BE\u25B8]/.test(l))
    .map((l) => `${f}: ${l}`);

describe('the signs "more", "open" and "folded"', () => {
  it('are characters nowhere in the new pages but in the text that the legacy page reads too', () => {
    const files = fs
      .readdirSync(path.join(ROOT, 'renderer/next'), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(ts|css|html)$/.test(f))
      .map((f) => `renderer/next/${f.split(path.sep).join('/')}`);
    expect(files.length).toBeGreaterThan(80);
    const found = files.flatMap(linesOf);
    expect(found.length, found.join('\n')).toBe(1);
    expect(found[0]).toMatch(/project-menu\.ts: .*'projects\.vGruppu'/);
  });

  it('are characters nowhere in the panels of the plugins', () => {
    const files = fs
      .readdirSync(path.join(ROOT, 'plugins'))
      .map((p) => `plugins/${p}/window.js`)
      .filter((f) => fs.existsSync(path.join(ROOT, f)));
    expect(files.length).toBeGreaterThan(10);
    expect(files.flatMap(linesOf)).toEqual([]);
  });

  it('a drawing made by a mask is seen in high contrast of Windows', () => {
    // Chromium takes a background away there: each selector with a mask is named once more, in a rule for high contrast.
    const sheets = ['renderer', 'plugins'].flatMap((dir) =>
      fs
        .readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
        .map((f) => `${dir}/${f.split(path.sep).join('/')}`)
        .filter((f) => /\.css$|\/window\.(js|html)$/.test(f)),
    );
    const selectors = (css: string, rule: RegExp): string[] =>
      [...css.matchAll(rule)].flatMap((m) =>
        ((m[1] ?? '').trim().split('\n').at(-1) ?? '').split(/,(?![^(]*\))/).map((s) => s.trim()),
      );
    const masks: string[] = [];
    const lost: string[] = [];
    for (const f of sheets) {
      const css = read(f)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\$\{(\w+)\}/g, '$1');
      const seen = selectors(css, /([^{}]+)\{[^{}]*forced-color-adjust: ?none[^{}]*\}/g);
      for (const s of selectors(css, /([^{}]+)\{[^{}]*[\s;]mask: ?var\([^{}]*\}/g)) {
        masks.push(s);
        if (!seen.includes(s)) lost.push(`${f}: ${s}`);
      }
    }
    expect(masks.length).toBeGreaterThan(5);
    expect(lost).toEqual([]);
  });

  it('the chevrons of ui.css are the drawings of the icons', () => {
    const css = read('renderer/ui.css');
    for (const [name, icon] of [
      ['--sign-r', 'chevR'],
      ['--sign-d', 'chevD'],
    ] as const) {
      const line = css.split('\n').find((l) => l.trim().startsWith(`${name}:`)) ?? '';
      const value = decodeURIComponent(line);
      expect(value).toContain(String(SVC[icon]).replaceAll('"', "'"));
      expect(value).toContain(`viewBox='${CHEVRON_BOX}'`);
    }
  });
});
