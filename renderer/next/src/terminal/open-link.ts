// Opening a link of the terminal (docs/renderer-inventory.md X9) and its hint (X10), ported from renderer/terminal.js. Which
// text is a link: links.ts. main opens all of it (`link:open`): a window never navigates anywhere itself (t61).
import { Schema } from 'effect';
import type { ILinkProvider, Terminal } from '@xterm/xterm';
import type { SystemShape } from '../adapter/system.ts';
import type { Translator } from '../shared/i18n.ts';
import type { MenuEntry } from '../shared/menu.ts';
import type { ImageCard } from './image-card.ts';
import { docExists, linkFinder, oscAt, pathExists, type Cell, type Link, type Picture } from './links.ts';

/** A question of the menu at the pointer: where to open an address, what to do with a folder (t2167). */
export const LinkMenu = Schema.Literals(['address', 'folder']);
export type LinkMenu = typeof LinkMenu.Type;
/** The answer to the question `id`: the id of the item, or null when the menu was left. */
export const Chosen = Schema.Struct({ id: Schema.Finite, pick: Schema.NullOr(Schema.String) });
export type Chosen = typeof Chosen.Type;
/** The items of the menus, in the language of the page. */
export const linkMenu = (t: Translator['t']): Readonly<Record<LinkMenu, readonly MenuEntry[]>> => ({
  address: [
    { id: 'tab', label: t('link.openInApp', 'Open in built-in browser'), icon: 'globe' },
    { id: 'sys', label: t('link.openInSystem', 'Open in system browser'), icon: 'link' },
  ],
  folder: [
    { id: 'project', label: t('link.openAsProject', 'Open as project'), icon: 'layers' },
    // A new tab "Terminal" in this window, in that folder (t2188).
    { id: 'terminal', label: t('link.openInTerminal', 'Open in terminal'), icon: 'terminal' },
    { id: 'folder', label: t('link.openFolder', 'Open folder'), icon: 'folder' },
    { id: 'copy', label: t('link.copyPath', 'Copy path'), icon: 'clipboard' },
  ],
});

export const Hints = Schema.Struct({
  address: Schema.String,
  path: Schema.String,
  imageLoading: Schema.String,
  imageMissing: Schema.String,
});
export type Hints = typeof Hints.Type;
export type HintOf = 'address' | 'path';
/** The hints under the mouse: an address may also go to the system browser, with Shift. */
export const linkHint = (t: Translator['t'], mac: boolean): Hints => {
  const key = mac ? '⌘' : 'Ctrl';
  return {
    address: t('term.linkHintUrl', '{key}+click — open, Shift+{key} — in the regular browser', { key }),
    path: t('term.linkHint', '{key}+click — open', { key }),
    imageLoading: t('term.imageLoading', 'image…'),
    imageMissing: t('term.imageMissing', 'image not found'),
  };
};

/** What the plugins of the page take a link with; none: the plugin is off. */
export type Openers = {
  /** "Browser": an address into a tab. Its `error` means a wrong address, which the system browser does not get either. */
  readonly tab?: ((url: string) => unknown) | undefined;
  /** "Markdown": a document into a tab, or, with the plugin off, its choice. Not `ok`: the file opens in its program. */
  readonly doc?: ((file: string) => Promise<unknown>) | undefined;
  /** "Markdown" again: whether a document of this bare name is in the project. Without it a bare name is no link. */
  readonly hasDoc?: ((name: string) => unknown) | undefined;
};

export type LinkDeps = Pick<SystemShape, 'openLink' | 'linkHas' | 'linkProject' | 'linkTerminal' | 'clipWrite'> & {
  readonly mac: boolean;
  /** To the program. */
  readonly write: (data: string) => void;
  /** A line of the page in the terminal. */
  readonly say: (text: string) => void;
  /** Asked at each use: a plugin may be turned on and off. */
  readonly openers: () => Openers;
  /** Shows a menu at a point of the window; the answer is the id of the item, or null. */
  readonly menu: (what: LinkMenu, x: number, y: number) => Promise<string | null>;
  readonly hint: (of: HintOf) => string;
  /** The card of a picture "[Image #N]": a plain click on its number shows it, as a click on a link opens it. */
  readonly images?: Pick<ImageCard, 'at' | 'show'>;
  /** Gives the focus back to the terminal after a menu. */
  readonly focus: () => void;
};
export type LinkTerm = Pick<
  Terminal,
  'cols' | 'rows' | 'buffer' | 'modes' | 'options' | 'hasSelection' | 'registerLinkProvider'
>;

const isAddress = (text: string): boolean => /^https?:\/\//i.test(text);
/** The `:line[:column]` of a path. */
const noTail = (text: string): string => text.replace(/(?::\d+){1,2}$/, '');
const field = (answer: unknown, name: string): unknown =>
  typeof answer === 'object' && answer !== null ? Reflect.get(answer, name) : undefined;
// A report of the mouse: X10 (ESC [ M and three characters) or SGR (ESC [ < button;x;y M or m).
// eslint-disable-next-line no-control-regex
const MOUSE_REPORT = /^\x1b\[M[\s\S]{3}$|^\x1b\[<\d+;\d+;\d+[Mm]$/;

/** Opens a link clicked at the point (x, y) of the window. */
const makeOpen = (deps: LinkDeps) => {
  const { openLink, linkHas, linkProject, linkTerminal, clipWrite, openers, menu, say, focus } = deps;
  const told = (answer: unknown): void => {
    const error = field(answer, 'error');
    if (typeof error === 'string' && error) say(error);
  };
  const failed = (cause: unknown): void => say(String(cause));
  const plain = async (target: string): Promise<void> => told(await openLink(target));

  return async (target: string, shift: boolean, x: number, y: number): Promise<void> => {
    const { tab, doc } = openers();
    if (shift) return plain(target);
    if (isAddress(target)) {
      if (!tab) return plain(target);
      const where = await menu('address', x, y);
      focus();
      // The plugin may have been turned off while the menu was open.
      const still = openers().tab;
      if (where === 'tab' && still) told(still(target));
      else if (where) await plain(target);
      return;
    }
    if (doc && /\.(?:md|markdown|txt)(?::\d+){0,2}$/i.test(target)) {
      const opened = await doc(target).catch(() => null);
      if (!field(opened, 'ok')) await plain(target);
      return;
    }
    // Whether it is a folder is asked on the click, not for each row of the output.
    const there = await linkHas(target).catch(() => null);
    if (!field(there, 'has') || !field(there, 'dir')) return plain(target);
    const what = await menu('folder', x, y);
    focus();
    if (what === 'project') await linkProject(target).then(told, failed);
    else if (what === 'terminal') await linkTerminal(target).then(told, failed);
    else if (what === 'folder') await plain(target);
    else if (what === 'copy') clipWrite(noTail(target));
  };
};

/**
 * Sets the links on the pane. The island calls it after `openInput`, whose mouse listeners come first, and gives `data` all
 * that xterm has for the program: the reports of a click on a link are held there.
 */
export const openLinks = (
  pane: HTMLElement,
  term: LinkTerm,
  deps: LinkDeps,
): { readonly data: (text: string) => void; readonly close: () => void } => {
  const { mac, write, openers, hint, images } = deps;
  const open = makeOpen(deps);
  const listeners = new AbortController();
  const { signal } = listeners;
  const early = { capture: true, signal };
  const findLinks = linkFinder(mac);

  /** The link xterm has told of. */
  let hovered = '';
  const point = (text: string): void => {
    hovered = text;
    const screen = pane.querySelector<HTMLElement>('.xterm-screen');
    if (!screen) return;
    if (text) screen.title = hint(isAddress(text) ? 'address' : 'path');
    else screen.removeAttribute('title');
  };
  // An address the program has marked up itself (OSC 8): xterm's own way is a confirm() and a new window, which is
  // forbidden (t61, t1203). `activate` is empty here and below: in mouse mode xterm would pass the click to the program too.
  term.options.linkHandler = {
    activate: () => {},
    hover: (_ev, text) => {
      if (isAddress(text)) point(text);
    },
    leave: () => point(''),
  };
  // Asked at each move of the mouse, so the answers of main are kept for 3 s.
  const hasDoc = docExists(() => openers().hasDoc);
  const hasPath = pathExists(() => deps.linkHas);
  const provider: ILinkProvider = {
    provideLinks: (y, done) => {
      const exists = async (l: Link): Promise<boolean> =>
        l.bare ? hasDoc(noTail(l.text)) : l.maybe ? hasPath(l.text) : true;
      const found = findLinks(term, y, !!openers().hasDoc, true);
      const give = (links: readonly Link[]): void =>
        done(
          links.length
            ? links.map(({ text, range }) => ({
                text,
                range,
                hover: () => point(text),
                leave: () => point(''),
                activate: () => {},
              }))
            : undefined,
        );
      if (!found.some((l) => l.bare || l.maybe)) return give(found);
      void Promise.all(found.map(exists)).then((oks) => give(found.filter((_, i) => oks[i])));
    },
  };
  const provided = term.registerLinkProvider(provider);

  /** The cell of the buffer under the mouse, 1-based. */
  const cellAt = (ev: MouseEvent): Cell | null => {
    const box = pane.querySelector('.xterm-screen')?.getBoundingClientRect();
    if (!box?.width || !box.height) return null;
    return {
      x: Math.floor(((ev.clientX - box.left) / box.width) * term.cols) + 1,
      y: Math.floor(((ev.clientY - box.top) / box.height) * term.rows) + 1 + term.buffer.active.viewportY,
    };
  };
  /**
   * The link under the mouse. xterm does not tell of the same cell twice, though a menu over the terminal has ended the hover
   * (t326), so without its word the row is read here. A name that main must be asked of is not found this way: a click is
   * decided at once.
   */
  const linkAt = (ev: MouseEvent): string => {
    if (hovered) return hovered;
    const c = cellAt(ev);
    if (!c) return '';
    const under = ({ range: { start: s, end: e } }: Link): boolean =>
      (c.y > s.y || (c.y === s.y && c.x >= s.x)) && (c.y < e.y || (c.y === e.y && c.x <= e.x));
    return findLinks(term, c.y).find(under)?.text ?? oscAt(term, c);
  };

  // Ctrl+click (Cmd on macOS): neither xterm nor the program gets it.
  for (const type of ['mousedown', 'mouseup'] as const)
    pane.addEventListener(
      type,
      (ev) => {
        if (ev.button !== 0 || !(mac ? ev.metaKey : ev.ctrlKey)) return;
        const target = linkAt(ev);
        if (!target) return;
        ev.stopPropagation();
        ev.preventDefault();
        if (type === 'mouseup') void open(target, ev.shiftKey, ev.clientX, ev.clientY);
      },
      early,
    );

  // A plain click opens a link too (t326). xterm gets the press as usual: a drag selects. In mouse mode the reports of the
  // press are held; a click that opened a link drops them, anything else hands them to the program.
  let press: { readonly x: number; readonly y: number; readonly target: string; readonly img?: Picture } | null = null;
  /** null: nothing is held. */
  let held: string[] | null = null;
  const release = (): void => {
    const reports = held ?? [];
    held = null;
    for (const report of reports) write(report);
  };
  const far = (ev: MouseEvent, from: { readonly x: number; readonly y: number }): boolean =>
    Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > 3;
  pane.addEventListener(
    'mousedown',
    (ev) => {
      press = null;
      release();
      if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
      const target = linkAt(ev);
      // "[Image #N]" (t1148): a click shows the card of the picture; in mouse mode the press is held back, as for a link.
      const img = target ? undefined : images?.at(ev);
      if (!target && !img) return;
      press = img ? { x: ev.clientX, y: ev.clientY, target: '', img } : { x: ev.clientX, y: ev.clientY, target };

      if (term.modes.mouseTrackingMode !== 'none') held = [];
    },
    early,
  );
  pane.addEventListener(
    'mousemove',
    (ev) => {
      if (!press || !far(ev, press)) return;
      press = null;
      release();
    },
    early,
  );
  pane.addEventListener(
    'mouseleave',
    () => {
      pane.querySelector('.xterm-screen')?.removeAttribute('title');
      // Without a press the click has opened a link, and its menu under the pointer has made this event: what is held is not
      // for the program (t892).
      if (press) release();
      press = null;
    },
    { signal },
  );
  pane.addEventListener(
    'mouseup',
    (ev) => {
      const from = press;
      press = null;
      if (!from || ev.button !== 0 || far(ev, from) || term.hasSelection()) return release();
      // xterm gets the release, else its drag would go on; the report of it comes after this and is dropped with the others.
      setTimeout(() => {
        held = null;
      });
      if (from.img) images?.show(from.img, 'click');
      else void open(from.target, false, ev.clientX, ev.clientY);
    },
    early,
  );

  return {
    data: (text) => {
      if (held && held.length < 64 && MOUSE_REPORT.test(text)) held.push(text);
      else write(text);
    },
    close: () => {
      listeners.abort();
      provided.dispose();
    },
  };
};
