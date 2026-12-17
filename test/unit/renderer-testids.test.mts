// The testids of the new pages (docs/renderer-design.md §7.1): one table, renderer/next/src/shared/testids.ts. Nothing else
// writes a testid, every entry is rendered by some component, and the twins of the second driver (test/transcripts/next/)
// use only testids of the table.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { TESTID } from '../../renderer/next/src/shared/testids.ts';

const req = createRequire(import.meta.url);
const { SHARED_IDS, PROJECTS_IDS } = req('../transcripts/drive.cjs');
const { twinNames, TWINS } = req('../transcripts/next-pages.cjs');

const SRC = path.join(import.meta.dirname, '..', '..', 'renderer', 'next', 'src');
const TABLE = 'shared/testids.ts';
const sources = fs
  .readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((f) => f.split(path.sep).join('/'))
  .filter((f) => f.endsWith('.ts'));
const textOf = (f: string) => fs.readFileSync(path.join(SRC, f), 'utf8');
const IDS: readonly string[] = Object.values(TESTID);
/** What the driver's helpers find by testid. */
const DRIVEN: readonly string[] = [...Object.values<string>(SHARED_IDS), ...Object.values<string>(PROJECTS_IDS)];

/**
 * The testids that the driver's helpers use and no component renders yet (drive.cjs SHARED_IDS, PROJECTS_IDS). They enter the table with
 * the menu and the dialogs of the shared layer (S5), and leave this list then: the test demands it.
 */
const NOT_RENDERED_YET: readonly string[] = [];

/** A `data-testid` given a text instead of an entry of the table. */
const LITERAL = /data-testid['"]?\s*[,:=\]]\s*['"`]/;
/** The testids a twin names: the second argument of `h.next.click`, `wait`, `gone`, `menuOf`, the first of `sel`, and a selector. */
const namedIn = (text: string) =>
  [
    ...text.matchAll(/\.next\s*\.\s*(?:click|wait|gone|menuOf)\(\s*[^,()]+,\s*(['"`])(.*?)\1/g),
    ...text.matchAll(/\.next\s*\.\s*sel\(\s*(['"`])(.*?)\1/g),
    ...text.matchAll(/data-testid=\\?(['"])(.*?)\\?\1/g),
  ].map((m) => m[2] as string);

describe('renderer/next: the testids (§7.1)', () => {
  it('the form is <area>.<thing>, and no testid is there twice', () => {
    for (const id of [...IDS, ...DRIVEN]) expect(id).toMatch(/^[a-z]+(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)+$/);
    expect(new Set(IDS).size).toBe(IDS.length);
  });
  it('a testid is written only in the table', () => {
    const bad = sources.filter((f) => f !== TABLE && LITERAL.test(textOf(f)));
    expect(bad).toEqual([]);
    for (const line of [`h.div.attr('data-testid', 'a.b')`, '{ "data-testid": `a.${x}` }', `[data-testid="a.b"]`])
      expect(LITERAL.test(line), line).toBe(true);
    expect(LITERAL.test(`h.div.attr('data-testid', TESTID.projectsRoot)`)).toBe(false);
  });
  it('every entry of the table is rendered by some component', () => {
    const views = sources.filter((f) => f !== TABLE && !f.endsWith('.cases.ts')).map(textOf);
    const unused = Object.keys(TESTID).filter((k) => !views.some((t) => new RegExp(`\\bTESTID\\.${k}\\b`).test(t)));
    expect(unused).toEqual([]);
  });
  it('every testid of the twins and of the driver is in the table, but for the named ones', () => {
    const missing = DRIVEN.filter((id) => !IDS.includes(id));
    expect(missing.sort()).toEqual(NOT_RENDERED_YET);
    for (const t of twinNames() as string[])
      for (const id of namedIn(fs.readFileSync(path.join(TWINS, `${t}.cjs`), 'utf8')))
        expect(IDS, `${t}: ${id}`).toContain(id);
  });
  it('the test finds the testids of a twin', () => {
    const twin = `await h.next.click(w, 'a.b'); await h.next.menuOf(w, "a.c", more, 'copy');
      await h.next.wait(
        w,
        'a.d',
      ); h.next.sel('a.e') + x; h.js(w, \`q('[data-testid="a.f"]')\`);`;
    expect(namedIn(twin).sort()).toEqual(['a.b', 'a.c', 'a.d', 'a.e', 'a.f']);
  });
});
