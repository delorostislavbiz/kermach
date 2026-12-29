// The effort of a card may be written in any language of the board: the agent of the card gets it, and does not start
// without it in silence.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const agents = require('../../plugins/roadmap/agents.js');
const board = require('../../plugins/roadmap/board.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-effort-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

let n = 0;
/** The effort of a card as the program reads it from the file, on a board of the language. */
const effortOf = (written: string, lang = 'uk') => {
  const project = path.join(work, `p${++n}`);
  const root = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'passport.md'), `---\nlang: ${lang}\n---\n# P\n`);
  fs.writeFileSync(
    path.join(root, 't1.md'),
    `---\nid: t1\nstatus: в очереди\nagent: claude\neffort: ${written}\ndepends: []\ncreated: 2026-11-30 10:00\n---\n# Card\n`,
  );
  const cards = board.read(project).cards;
  expect(cards).toHaveLength(1);
  return cards[0].effort;
};

describe('the effort of a card', () => {
  it.each([
    ['low', 'низкое', 'низьке', 'low', 'niedrig'],
    ['medium', 'среднее', 'середнє', 'medium', 'mittel'],
    ['high', 'высокое', 'високе', 'high', 'hoch'],
    ['xhigh', 'очень высокое', 'дуже високе', 'very high', 'sehr hoch'],
    ['max', 'максимальное', 'максимальне', 'maximum', 'maximal'],
  ])('%s: a word of any language reaches the agent', (flag, ...words) => {
    for (const w of [...words, flag, words[1]!.toUpperCase()])
      expect(agents.launchArgs('claude', 'opus', effortOf(w)), w).toEqual({
        args: ['--model', 'opus', '--effort', flag],
        skipped: '',
      });
  });

  it('every effort of the list of agents is known to the board', () => {
    for (const w of Object.keys(agents.EFFORT)) {
      expect(effortOf(w)).toBe(w);
      expect(effortOf(agents.EFFORT[w].flag), w).toBe(w);
    }
  });

  it('an empty effort stays empty, and an unknown word is named in the journal', () => {
    expect(effortOf('')).toBe('');
    expect(effortOf('—')).toBe('');
    expect(effortOf('щосили')).toBe('щосили');
    expect(agents.launchArgs('claude', '', 'щосили').skipped).toContain('щосили');
  });

  // "high" and "hoch" are words of the effort and of the priority too: each key takes its own meaning.
  it.each([
    ['ru', 'высокое', 'высокая', 'сложная'],
    ['uk', 'високе', 'висока', 'складна'],
    ['en', 'high', 'high', 'complex'],
    ['de', 'hoch', 'hoch', 'komplex'],
  ])(
    'stands beside the priority and the complexity on a board in %s',
    (lang, effort, priority, complexity) => {
      const project = path.join(work, `p${++n}`);
      const root = path.join(project, '.kermach', 'roadmap');
      const file = path.join(root, 't1.md');
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(path.join(root, 'passport.md'), `---\nlang: ${lang}\n---\n# P\n`);
      fs.writeFileSync(
        file,
        `---\nid: t1\nstatus: в очереди\neffort: ${effort}\npriority: ${priority}\ncomplexity: ${complexity}\ncomplexity_why: why\ndepends: []\ncreated: 2026-11-30 10:00\n---\n# Card\n`,
      );
      const read = {
        effort: 'высокое',
        priority: 'высокая',
        complexity: 'сложная',
        complexity_why: 'why',
      };
      expect(board.read(project).cards[0]).toMatchObject(read);
      board.update(project, 't1', { priority: 'высокая', complexity: 'сложная' });
      expect(fs.readFileSync(file, 'utf8')).toContain(`\npriority: ${priority}\n`);
      expect(fs.readFileSync(file, 'utf8')).toContain(`\ncomplexity: ${complexity}\n`);
      board.update(project, 't1', { priority: 'низкая' });
      expect(board.read(project).cards[0]).toMatchObject({ ...read, priority: 'низкая' });
    },
  );
});
