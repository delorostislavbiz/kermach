// «Redraw terminal», Ctrl+Shift+R (docs/renderer-inventory.md X12: t1225, t1230), ported from renderer/terminal.js
// (`redraw`) and renderer/project-page.js (`reattach`). Its WebGL is made again, the letter texture is reset in all the
// tabs, and the screen is built again from the daemon's snapshot: a window that has drifted from the daemon matches it.
// Nothing is cleared here. The page asks for the attach; main's mark `term:attached` comes before the snapshot, and the
// TermStream writes the reset at its place in xterm's queue (adapter/term-stream.ts, D-047). The legacy page called
// `term.reset()` before it asked, so output on its way came twice.
import type { GlOfTab } from './webgl.ts';
import type { Texture } from './texture.ts';

type Keys = Pick<KeyboardEvent, 'type' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

/** Ctrl+Shift+R, on macOS Cmd+Shift+R; by the physical key, so in any layout. */
export const isRedraw = (ev: Keys, mac: boolean): boolean =>
  ev.type === 'keydown' &&
  !ev.altKey &&
  ev.shiftKey &&
  ev.code === 'KeyR' &&
  (mac ? ev.metaKey : ev.ctrlKey && !ev.metaKey);

/** @param attach the page asks main for the screen again */
export const redraw = (gl: GlOfTab, texture: Pick<Texture, 'clearAll'>, attach: () => void): void => {
  gl.again();
  texture.clearAll();
  attach();
};
