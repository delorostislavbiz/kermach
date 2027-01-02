// The look of 1.5.2 in the windows of the plugins (docs/design/1.5.2/README.md, rules 3 and 4): a heading has ordinary letters, and
// a mark or a button is a drawing (`k-sign` in renderer/ui-kermach.css), never a character. LEFT is what is not done yet: a request
// that changes a window takes its lines out of here, and nobody adds one.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { SVC } from '../../renderer/next/src/shared/icons-data.ts';
import { STATES } from '../../renderer/next/src/shared/states.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

/** How many lines of a file still have capitals of a style sheet, and how many a character for a mark. */
const LEFT: Readonly<Record<string, readonly [capitals: number, marks: number]>> = {
  'plugins/automations/page.js': [0, 8],
  'plugins/automations/window.html': [4, 0],
  'plugins/browser/window.js': [0, 1],
  'plugins/credits/window.js': [0, 8],
  'plugins/dashboard/window.html': [1, 2],
  'plugins/git/window.js': [1, 1],
  'plugins/history/window.js': [1, 3],
  'plugins/markdown/window.js': [0, 1],
  'plugins/prompts/window.js': [1, 0],
  'plugins/tasks/page.js': [0, 4],
  'plugins/tasks/window.html': [3, 1],
};

/** The files that a window of a plugin loads or that write its markup. */
const FILES = fs
  .readdirSync(path.join(ROOT, 'plugins'))
  .flatMap((p) =>
    ['window.js', 'page.js', 'window.html', 'board-view.js', 'check-form.js'].map((f) => `plugins/${p}/${f}`),
  )
  .filter((f) => fs.existsSync(path.join(ROOT, f)));

const CAPITALS = /text-transform:\s*uppercase|small-caps/;
/** The cross of a size ("390 × 844", "×2") is text; the others are always a mark. */
const MARK = /[▾▸⋯▶●○◉◐⤢‹✓✕↻‖]|(?<![\d}] ?)×(?! ?[\d$])/u;
const blank = (c: string) => c.replace(/[^\n]/g, '');
const linesOf = (f: string): string[] =>
  read(f)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .split('\n')
    .map((l) => l.replace(/(^|\s)\/\/.*$/, ''));

describe('the look of 1.5.2 in the windows of the plugins', () => {
  it('capitals and characters for marks are only where LEFT says', () => {
    expect(FILES.length).toBeGreaterThan(12);
    const found = Object.fromEntries(
      FILES.map((f) => {
        const lines = linesOf(f);
        return [f, [lines.filter((l) => CAPITALS.test(l)).length, lines.filter((l) => MARK.test(l)).length]] as const;
      }).filter(([, [capitals, marks]]) => capitals + marks > 0),
    );
    expect(found).toEqual(LEFT);
  });

  it('the words of a red note of Roadmap have the colour of the text, and the sign before them is red', () => {
    const code = ['plugins/roadmap/window.js', 'plugins/roadmap/board-view.js'].map(read).join('\n');
    // Red on its own ground is 4.35 in Termius Dark and 3.88 in Dark, and a text needs 4.5.
    const rules = [...code.matchAll(/(?:\.note|\.ncnote\))\.bad \{ color: ([^;]+);/g)].map((m) => m[1]);
    expect(rules).toEqual(['var(--text)', 'var(--text)']);
    const notes = code.split('\n').filter((l) => /class="(?:note|cnote|ncnote)\b[^"]*(?:\bbad\b|\.kind\})/.test(l));
    expect(notes.length).toBeGreaterThan(14);
    expect(notes.filter((l) => !l.includes("sign('stopped')")).map((l) => l.trim())).toEqual([]);
  });

  it('no words of Roadmap are red, only the signs', () => {
    const code = ['window.js', 'board-view.js', 'check-form.js'].map((f) => read(`plugins/roadmap/${f}`)).join('\n');
    // Red words on the side panel are 4.26 in Dark, and a text needs 4.5. The one rule left is the sign of the button "stop".
    const red = code.split('\n').filter((l) => /[{;\s]color: var\(--(?:rm-bad|rm-say-bad|danger)\b/.test(l));
    expect(red.map((l) => l.trim())).toEqual(['#plugin-roadmap-panel .wave [data-k="stop"] { color: var(--rm-bad); }']);
  });

  it('the shared signs are the drawings of the new pages', () => {
    const css = read('renderer/ui-kermach.css').split('\n');
    const pathsOf = (svg: string): string[] => [...svg.matchAll(/ d=["']([^"']+)["']/g)].map((m) => String(m[1]));
    const sign = (name: string): string[] =>
      pathsOf(decodeURIComponent(css.find((l) => l.trim().startsWith(`--k-${name}:`)) ?? ''));
    for (const [name, drawing] of [
      ['down', SVC['chevD']],
      ['right', SVC['chevR']],
      ['x', SVC['x']],
      ['plus', SVC['plus']],
      ['needs', STATES.waiting.svg],
      ['working', STATES.working.svg],
      ['ready', STATES.done.svg],
      ['stopped', STATES.error.svg],
    ] as const) {
      expect(sign(name), name).toEqual(pathsOf(String(drawing)));
      expect(sign(name).length, name).toBeGreaterThan(0);
    }
  });
});
