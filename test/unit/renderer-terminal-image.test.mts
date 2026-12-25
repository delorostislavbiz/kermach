// The card of a picture, "[Image #N]" of Claude Code (docs/renderer-inventory.md X11; m05 S6, request 14): the same events go to
// the legacy terminal, run whole, and to the new module (terminal/image-card.ts), on the same screen of @xterm/headless. The
// card and the picture are made-up elements that write into the journal what is done to them.
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { recordedCases } from './legacy-record.mts';
import { both, newSide, type Scene, type Side } from './terminal-input.mts';

afterEach(() => void vi.unstubAllGlobals());

const { Terminal } = createRequire(import.meta.url)('@xterm/headless');
/** Row 1: a picture at the left; row 6: one at the right edge; row 12: one at the bottom; row 3 has none. */
const ROWS = [
  '[Image #1] first',
  '',
  'plain words',
  '',
  '',
  `${' '.repeat(28)}[Image #22]`,
  '',
  '',
  '',
  '',
  '',
  '[Image #3]',
];
const [TOP, , PLAIN, , , EDGE, , , , , , BOTTOM] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const screen = new Terminal({ cols: 40, rows: 12, allowProposedApi: true });
await new Promise<void>((done) => screen.write(ROWS.join('\r\n'), done));
/** The pane is 250 px high: under the last row there is no room for a card. */
const PANE = { w: 400, h: 250 };

const at = (col: number, row: number) => ({ clientX: col * 10 - 5, clientY: row * 20 - 10 });
// The journals of the legacy terminal. The line with `legacy` goes with the legacy pages (S10), and the comparison with `old` too.
const record = recordedCases('terminal-image');
/** A text of the card is kept as its key: the words are those of ru.json, and may be written better. */
const ru = createRequire(import.meta.url)('../../plugins/translate/ru.json');
const TEXTS = ['term.imageLoading', 'term.imageMissing'];
const keyed = (lines: readonly string[]) =>
  lines.map((l) => TEXTS.reduce((line, k) => (line === `card text ${ru[k]}` ? `card text <${k}>` : line), l));
const same = async (scene: Scene, steps: (side: Side) => unknown) => {
  const { old, now } = await both({ screen, pane: PANE, ...scene }, steps);
  const key = record.key();
  record.legacy(key, keyed(old));
  record.now(key, keyed(now));
  expect(now).toEqual(old);
  return now;
};
const hover = (col: number, row: number) => async (side: Side) => {
  await side.hover(col, row);
  await side.wait(300);
};
const click = (col: number, row: number) => (side: Side) => {
  side.fire('mousedown', at(col, row));
  side.fire('mouseup', at(col, row));
};
const words = (lines: readonly string[]) => lines.filter((line) => /^(card|picture|image)/.test(line));

describe('the card of a picture (X11)', () => {
  it('the hover shows the card after 250 ms, under the row, and the picture comes into it', async () => {
    const lines = await same({}, hover(2, TOP));
    expect(words(lines)).toContain('image s1 1');
    expect(lines).toContain('card picture');
    expect(lines.find((l) => l.startsWith('card top'))).toBeDefined();
  });

  it('a pointer that leaves before 250 ms shows no card', async () => {
    const lines = await same({}, async (side) => {
      await side.hover(2, TOP);
      await side.wait(100);
      side.leave();
      await side.wait(300);
    });
    expect(lines.some((l) => l.startsWith('image'))).toBe(false);
  });

  it('a pointer that leaves the number takes the card off', async () => {
    const lines = await same({}, async (side) => {
      await hover(2, TOP)(side);
      side.leave();
    });
    expect(lines).toContain('card removed');
  });

  it('the place: under the row, above it at the bottom, and not past the right edge', async () => {
    const top = await same({}, hover(2, TOP));
    const bottom = await same({}, hover(2, BOTTOM));
    const edge = await same({}, hover(33, EDGE));
    const where = (lines: readonly string[]) => lines.filter((l) => /^card (top|left)/.test(l));
    expect(where(top)).not.toEqual(where(bottom));
    expect(where(edge).some((l) => l.startsWith('card left'))).toBe(true);
    expect(where(edge)).not.toEqual(where(top));
  });

  it('a click shows the card at once, without the 250 ms', async () => {
    const lines = await same({}, click(2, TOP));
    expect(lines).toContain('image s1 1');
  });

  it('a click away from a number shows none', async () => {
    const lines = await same({}, click(2, PLAIN));
    expect(lines.some((l) => l.startsWith('image'))).toBe(false);
  });

  it('Esc closes the card of a click, and does not reach the program', async () => {
    const lines = await same({}, (side) => {
      click(2, TOP)(side);
      side.fire('keydown', { key: 'Escape' });
    });
    expect(lines).toContain('card removed');
  });

  it('Esc with the card of a hover closes it and goes on', async () => {
    const lines = await same({}, async (side) => {
      await hover(2, TOP)(side);
      side.fire('keydown', { key: 'Escape' });
    });
    expect(lines).toContain('card removed');
  });

  it('a key with no card is not touched', async () => {
    await same({}, (side) => side.fire('keydown', { key: 'Escape' }));
  });

  it('scrolling, a new size, the wheel and the leaving of the pane take the card off', async () => {
    for (const away of [
      (side: Side) => side.scroll(),
      (side: Side) => side.resize(),
      (side: Side) => side.fire('wheel'),
      (side: Side) => side.fire('mouseleave'),
    ]) {
      const lines = await same({}, async (side) => {
        await hover(2, TOP)(side);
        away(side);
      });
      expect(lines).toContain('card removed');
    }
  });

  it('main says there is no picture: the card says so', async () => {
    const lines = await same({ image: { missing: true } }, hover(2, TOP));
    expect(lines.filter((l) => l.startsWith('card text')).length).toBe(2);
    expect(lines).not.toContain('card picture');
  });

  it('the call fails, or answers with an error: the same as no picture', async () => {
    for (const image of [new Error('gone'), { error: 'no' }]) {
      const lines = await same({ image }, hover(2, TOP));
      expect(lines.filter((l) => l.startsWith('card text')).length).toBe(2);
    }
  });

  it('a picture that cannot be shown: the card says there is none', async () => {
    const lines = await same({ broken: true }, hover(2, TOP));
    expect(lines).not.toContain('card picture');
  });

  it('a second hover on the same number does not ask again', async () => {
    const lines = await same({}, async (side) => {
      await hover(2, TOP)(side);
      await hover(3, TOP)(side);
    });
    expect(lines.filter((l) => l.startsWith('image')).length).toBe(1);
  });

  it('close takes the card and the listeners off', async () => {
    const side = newSide({ screen, pane: PANE });
    await side.hover(2, TOP);
    await side.wait(300);
    await side.told();
    side.close();
    expect(await side.told()).toContain('card removed');
  });
});
