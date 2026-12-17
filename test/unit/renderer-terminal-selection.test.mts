// A mouse selection in a terminal of the new project page goes to the clipboard (docs/renderer-inventory.md X6), and the
// right button. The same events go to the legacy terminal (renderer/terminal.js, run whole) and to the new one.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { both, type Scene, type Side } from './terminal-input.mts';

afterEach(() => void vi.unstubAllGlobals());

const AB = 'clipboard "ab"';
const copies = (lines: readonly string[]) => lines.filter((l) => l.startsWith('clipboard'));
/** A press at 10,10 and a release `by` px to the right, on the pane or outside it. */
const gesture =
  (down: object, by = 0, up: object = {}, on: 'pane' | 'window' = 'pane') =>
  ({ fire }: Side) => {
    fire('mousedown', { clientX: 10, clientY: 10, ...down });
    fire('mousemove', { clientX: 10 + by, clientY: 10, buttons: 1 });
    fire('mouseup', { clientX: 10 + by, clientY: 10, ...up }, on);
  };

describe('a mouse selection goes to the clipboard (X6)', () => {
  const ab: Scene = { selected: 'ab' };
  const table: readonly (readonly [name: string, Scene, (side: Side) => void, copied: number])[] = [
    ['a drag', ab, gesture({}, 40), 1],
    ['a drag released outside the terminal', ab, gesture({}, 400, {}, 'window'), 1],
    ['a drag of 3 px is a click', ab, gesture({}, 3), 0],
    ['a drag of 4 px', ab, gesture({}, 4), 1],
    ['a click', ab, gesture({}), 0],
    ['a double click', ab, gesture({ detail: 2 }), 1],
    ['a triple click', ab, gesture({ detail: 3 }), 1],
    ['Shift+click makes the selection longer (t1239)', ab, gesture({ shiftKey: true }), 1],
    ['a drag that selected nothing', {}, gesture({}, 40), 0],
    ['the setting is off', { ...ab, copySelect: false }, gesture({}, 40), 0],
    ['the middle button', ab, gesture({ button: 1 }, 40, { button: 1 }), 0],
    ['the release of another button', ab, gesture({}, 40, { button: 2 }), 0],
    ['mouse mode: the drag is the program’s', { ...ab, mouse: 'any' }, gesture({}, 40), 0],
    ['mouse mode with Shift', { ...ab, mouse: 'any' }, gesture({ shiftKey: true }, 40), 1],
    ['mouse mode, a double click', { ...ab, mouse: 'vt200' }, gesture({ detail: 2 }), 0],
  ];
  it('X6: on the release of the left button, once, and only after a gesture that selects', async () => {
    for (const [name, scene, steps, copied] of table) {
      const { old, now } = await both(scene, steps);
      expect(now, name).toEqual(old);
      expect(copies(now), name).toEqual(Array.from({ length: copied }, () => AB));
    }
  });

  it('X6: the copy comes after the release, when xterm has ended the selection, and the selection stays', async () => {
    const { old, now } = await both(ab, gesture({}, 40));
    expect(now).toEqual(old);
    expect(now).toEqual(['mousedown', 'mousemove', 'mouseup', AB]);
  });

  it('X6: one release is heard for one press, also after a press that was not for it', async () => {
    const { old, now } = await both(ab, (side) => {
      gesture({}, 40)(side);
      side.fire('mouseup', { clientX: 90, clientY: 90 });
      gesture({ button: 1 }, 40)(side);
      gesture({}, 40)(side);
    });
    expect(now).toEqual(old);
    expect(copies(now)).toEqual([AB, AB]);
  });

  it('X6: xterm gets no move without a button while there is a selection, so the program does not clear it', async () => {
    const move =
      (props: object) =>
      ({ fire }: Side) =>
        fire('mousemove', props);
    for (const [scene, props, line] of [
      [ab, {}, 'mousemove stopped'],
      [ab, { buttons: 1 }, 'mousemove'],
      [{}, {}, 'mousemove'],
    ] as const) {
      const { old, now } = await both(scene, move(props));
      expect(now).toEqual(old);
      expect(now).toEqual([line]);
    }
  });
});
