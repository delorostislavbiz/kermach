// The testids of the new pages (docs/renderer-design.md §7.1): one table, renderer/next/src/shared/testids.ts. Nothing else
// writes a testid, every entry is rendered by some component, and the twins of the second driver (test/transcripts/next/)
// use only testids of the table.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { TESTID } from '../../renderer/next/src/shared/testids.ts';

const req = createRequire(import.meta.url);
const { SHARED_IDS, PROJECTS_IDS, PROJECT_IDS } = req('../transcripts/drive.cjs');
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
const DRIVEN: readonly string[] = [
  ...Object.values<string>(SHARED_IDS),
  ...Object.values<string>(PROJECTS_IDS),
  ...Object.values<string>(PROJECT_IDS ?? {}),
];

/**
 * The testids that the driver's helpers use and no component renders yet (drive.cjs SHARED_IDS, PROJECTS_IDS). They enter the table with
 * the menu and the dialogs of the shared layer (S5), and leave this list then: the test demands it.
 */
const NOT_RENDERED_YET: readonly string[] = [];

/**
 * The entries of the table that no component renders yet, each with the request of S7 that renders it (the S7 breakdown,
 * docs/renderer-design.md §7.1). The rule is that of S6_NOT_DONE in renderer-inventory.test.mts: an entry that is here and
 * rendered fails, and one that is neither here nor rendered fails. A request that renders an entry takes it out of this list.
 */
const AWAITING: Readonly<Record<string, string>> = {
  projectNewTab: 'request 5',
  projectClose: 'request 5',
  projectTab: 'request 6',
  projectRow: 'request 6',
  projectTabClose: 'request 6',
  projectPlus: 'request 9',
  projectPlusClaude: 'request 9',
  projectPlusCodex: 'request 9',
  projectPlusShell: 'request 9',
  projectBg: 'request 12',
  projectBgItem: 'request 12',
};

/**
 * What the steps of the three sessions of S7 (test/transcripts/sessions/project-three-tabs.cjs, agents.cjs, crooked-ipc.cjs)
 * find on the legacy project page, and the testid their twins find it by (§7.2, §7.3).
 */
const STEPS: Readonly<Record<string, string>> = {
  '#newTab': 'project.new-tab',
  '#adds': 'project.plus',
  '#addShell': 'project.plus.shell',
  '#addClaude': 'project.plus.claude',
  '#addCodex': 'project.plus.codex',
  '#tabs .tab[data-sid]': 'project.tab',
  '#list > [data-sid]': 'project.row',
  '[data-close]': 'project.tab-close',
  '#panes > .pane[data-sid]': 'project.pane',
  '#bgBtn': 'project.bg',
  '#bgList button[data-sid]': 'project.bg.item',
  '#close': 'project.close',
  '.dlg-menu .item[data-id]': 'menu.item',
  '.dlg-back .field': 'dialog.field',
  '.dlg-back .btns .ok': 'dialog.ok',
};
const SESSIONS = path.join(import.meta.dirname, '..', 'transcripts', 'sessions');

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
  it('every entry of the table is rendered by some component, but for those that await their request', () => {
    const views = sources.filter((f) => f !== TABLE && !f.endsWith('.cases.ts')).map(textOf);
    const unused = Object.keys(TESTID).filter((k) => !views.some((t) => new RegExp(`\\bTESTID\\.${k}\\b`).test(t)));
    expect(unused.sort()).toEqual(Object.keys(AWAITING).sort());
    for (const [k, why] of Object.entries(AWAITING)) expect(why, k).toMatch(/^request \d+$/);
  });
  it('the testids that the steps of the three sessions of S7 need are in the table and in drive.cjs PROJECT_IDS', () => {
    // The steps, and the legacy helpers of drive.cjs they call (`tabMenu`, `drag`).
    const legacy = [
      ...['project-three-tabs', 'agents', 'crooked-ipc'].map((s) => path.join(SESSIONS, `${s}.cjs`)),
      path.join(SESSIONS, '..', 'drive.cjs'),
    ]
      .map((f) => fs.readFileSync(f, 'utf8'))
      .join('\n');
    for (const [sel, id] of Object.entries(STEPS)) {
      // The step's own element: its id, its class or its attribute is in the text of a session or of a helper.
      const mark = /#(\w+)|\.([a-z][\w-]*)|\[([a-z-]+)/.exec(sel) as RegExpExecArray;
      expect(legacy, sel).toContain(mark[1] ?? mark[2] ?? mark[3]);
      expect(IDS, `${sel} -> ${id}`).toContain(id);
    }
    const project = Object.values<string>(PROJECT_IDS ?? {});
    for (const id of Object.values(STEPS).filter((i) => i.startsWith('project.'))) expect(project, id).toContain(id);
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
