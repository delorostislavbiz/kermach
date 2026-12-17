// What a person does in a terminal besides typing (docs/renderer-inventory.md X4–X7): the keys, the mouse, the paste and the
// drop of files, put together on one pane. The island calls it once, after the terminal is open.
import type { Terminal } from '@xterm/xterm';
import type { SystemShape } from '../adapter/system.ts';
import { watchDrop } from './drop.ts';
import { terminalKeys, type KeyDeps } from './keys.ts';
import { watchMouse, type MouseDeps } from './mouse.ts';
import { makePaste, watchPaste, type PasteDeps } from './paste.ts';

export type InputTerm = Pick<
  Terminal,
  'attachCustomKeyEventHandler' | 'hasSelection' | 'getSelection' | 'clearSelection' | 'paste' | 'focus' | 'modes'
>;
export type InputDeps = Pick<SystemShape, 'clipRead' | 'clipWrite' | 'filePath'> &
  Pick<KeyDeps, 'mac' | 'write' | 'tabKey' | 'redraw'> &
  Pick<PasteDeps, 'ask' | 'say' | 'focus'> &
  Pick<MouseDeps, 'copySelect'>;

/** Sets it all on the pane; returns its end. */
export const openInput = (pane: HTMLElement, term: InputTerm, deps: InputDeps): (() => void) => {
  const listeners = new AbortController();
  const { signal } = listeners;
  const pasting = makePaste(term, deps);
  const paste = (): void => void pasting.clipboard();
  /** Puts the selection on the clipboard; false: nothing is selected. */
  const copySelection = (): boolean => {
    const text = term.getSelection();
    if (text) deps.clipWrite(text);
    return text !== '';
  };
  term.attachCustomKeyEventHandler(
    terminalKeys({ ...deps, hasSelection: () => term.hasSelection(), copySelection, paste }),
  );
  watchMouse(pane, term, { copySelect: deps.copySelect, copySelection, paste }, signal);
  watchPaste(pane, (text) => void pasting.text(text), signal);
  watchDrop(pane, term, deps, signal);
  return () => listeners.abort();
};
