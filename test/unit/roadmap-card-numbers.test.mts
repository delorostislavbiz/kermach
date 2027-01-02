// Two programs make a card at the same moment (plugins/roadmap/board.js): each card gets a number of its own, none is lost,
// and a number that was given once is not given again, also when its card has been deleted. The other program does its work
// while ours finds the file of the counter busy, as with a virus scanner.
import './test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';

const board = createRequire(import.meta.url)('../../plugins/roadmap/board.js');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-card-numbers-')));
let count = 0;
let project = '';
let cards = '';
beforeEach(() => {
  project = path.join(work, `p${++count}`);
  cards = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(cards, { recursive: true });
  fs.writeFileSync(path.join(cards, 'counter.json'), '{ "t": 10, "d": 5 }\n');
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** The counter is busy once, and the other program does `what` meanwhile. */
const meanwhile = (what: () => void) => {
  const rename = fs.renameSync;
  let busy = true;
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (busy && path.basename(String(to)) === 'counter.json') {
      busy = false;
      what();
      throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    }
    rename(from, to);
  });
  return () => expect(busy, 'the other program has had its turn').toBe(false);
};
const titles = () =>
  Object.fromEntries(
    board
      .read(project)
      .cards.map((c: any) => [c.id, c.title])
      .sort(),
  );

it('two cards made at once are two cards with two numbers', () => {
  let other = '';
  const happened = meanwhile(() => (other = board.create(project, 'card', { title: 'theirs' })));
  const ours = board.create(project, 'card', { title: 'ours' });
  happened();
  const next = board.create(project, 'card', { title: 'next' });
  expect(new Set([ours, other, next]).size).toBe(3);
  expect(titles()).toEqual({ [ours]: 'ours', [other]: 'theirs', [next]: 'next' });
});

it('the number of a card that was made and deleted meanwhile is not given again', () => {
  let other = '';
  const happened = meanwhile(() => {
    other = board.create(project, 'card', { title: 'theirs' });
    fs.rmSync(path.join(cards, `${other}.md`));
  });
  const ours = board.create(project, 'card', { title: 'ours' });
  happened();
  expect(other).toBe('t11');
  expect(ours).not.toBe(other);
  expect(titles()).toEqual({ [ours]: 'ours' });
});
