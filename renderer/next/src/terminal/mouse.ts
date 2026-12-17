// The mouse in a terminal (docs/renderer-inventory.md X5, X6), ported from renderer/terminal.js: the right button, and a
// selection that goes to the clipboard at once. All in the capture phase on the pane, before xterm inside it.
import type { Terminal } from '@xterm/xterm';

export type MouseDeps = {
  /** The setting `copySelect`, asked on each press. */
  readonly copySelect: () => boolean;
  readonly copySelection: () => boolean;
  /** The clipboard goes to the program. */
  readonly paste: () => void;
};

export const watchMouse = (
  pane: HTMLElement,
  term: Pick<Terminal, 'hasSelection' | 'clearSelection' | 'focus' | 'modes'>,
  { copySelect, copySelection, paste }: MouseDeps,
  signal: AbortSignal,
): void => {
  const early = { capture: true, signal };
  // xterm does not get the press of the right button. In mouse mode (Claude Code) it would pass it to the program: that
  // clears the selection, and Claude Code pastes the text a second time.
  for (const type of ['mousedown', 'mouseup'] as const)
    pane.addEventListener(
      type,
      (ev) => {
        if (ev.button === 2) ev.stopPropagation();
      },
      early,
    );
  // Nor the moves without a button while there is a selection: Claude Code would clear it, and the next Ctrl+C would
  // interrupt Claude instead of copying.
  pane.addEventListener(
    'mousemove',
    (ev) => {
      if (ev.buttons === 0 && term.hasSelection()) ev.stopPropagation();
    },
    early,
  );
  // A drag, a double or a triple click selects; in mouse mode with Shift (t1097). The copy is on the release and only after
  // such a gesture, so a selection made by the program, or cleared by a click, leaves the clipboard alone. xterm's
  // `onSelectionChange` does not tell of a Shift selection in mouse mode.
  pane.addEventListener(
    'mousedown',
    (down) => {
      if (down.button !== 0 || !copySelect()) return;
      if (term.modes.mouseTrackingMode !== 'none' && !down.shiftKey) return;
      // The button may be released outside the terminal.
      window.addEventListener(
        'mouseup',
        (up) => {
          const dragged = Math.abs(up.clientX - down.clientX) + Math.abs(up.clientY - down.clientY) > 3;
          // Shift+click makes the selection longer (t1239). xterm ends the selection in its own `mouseup`, so the copy is after it.
          if (up.button === 0 && (dragged || down.detail >= 2 || down.shiftKey)) setTimeout(copySelection);
        },
        { once: true, ...early },
      );
    },
    early,
  );
  // As in Orca on Windows: with a selection the right button copies it and clears it, without one it pastes.
  pane.addEventListener(
    'contextmenu',
    (ev) => {
      ev.preventDefault();
      if (copySelection()) term.clearSelection();
      else paste();
      term.focus();
    },
    early,
  );
};
