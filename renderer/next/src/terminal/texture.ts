// The letter texture of WebGL (docs/renderer-inventory.md X3: t1225, t1687), ported from renderer/terminal.js
// (`glClears`, `glClearAll`, `glClearAfterShow`, `watchDpr`). The addon has one texture for all the terminals of the same
// options, and `clearTextureAtlas` empties the model of the screen only in the terminal that called it: a reset in one
// would leave the others with the places of letters in a texture that is gone. So a reset is always for all.
// - After sleep or a change of the DPI the texture may be broken with no lost context: a space drew a line of a frame in
//   every window. So it is reset when the window comes back (focus, visible) and on a change of the DPI.
// - After a tab is shown: not more often than once a minute, and after its frame. A reset throws away the letters of all
//   the tabs, and on a large screen the next switch draws them again for 130-270 ms.
import type { Terminal } from '@xterm/xterm';
import { forgetWidths } from './widths.ts';
import type { SwitchTime } from './switch-time.ts';

/** Not more often than this after a tab is shown. */
export const SHOW_CLEAR_MS = 60000;
/** After a tab is shown: when the tab that left has given its context back (webgl.ts `GL_RELEASE_MS`). */
export const SHOW_WAIT_MS = 350;

export const makeTexture = (step: SwitchTime['step']) => {
  const clears = new Map<Terminal, () => void>();
  let queued = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let clearedAt = -Infinity;
  let watched = false;

  /** One reset in a tick: all the tabs get a new theme in turn, and each asks for it. */
  const clearAll = (): void => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      step('текстура', () => {
        for (const clear of clears.values())
          try {
            clear();
          } catch {
            // Its context is lost: the DOM renderer comes.
          }
      });
    });
  };
  const watchDpr = (): void => {
    window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
      'change',
      () => {
        forgetWidths();
        clearAll();
        watchDpr();
      },
      { once: true },
    );
  };
  return {
    clearAll,
    /** The terminal draws with WebGL from now on. */
    add: (term: Terminal, clear: () => void): void => void clears.set(term, clear),
    drop: (term: Terminal): void => void clears.delete(term),
    /** A tab with WebGL is shown. */
    shown: (): void => {
      if (timer !== undefined || performance.now() - clearedAt < SHOW_CLEAR_MS) return;
      timer = setTimeout(() => {
        timer = undefined;
        clearedAt = performance.now();
        clearAll();
      }, SHOW_WAIT_MS);
    },
    /** Listens to the window, for the life of the page; the second call does nothing. */
    watch: (): void => {
      if (watched) return;
      watched = true;
      window.addEventListener('focus', clearAll);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') clearAll();
      });
      document.fonts.addEventListener('loadingdone', forgetWidths);
      watchDpr();
    },
  };
};
export type Texture = ReturnType<typeof makeTexture>;
