// What the menu and every dialog have in common (docs/renderer-inventory.md S7, S8; renderer/dialogs.js `closeOpen`,
// `menu`, `modal`): the keys, the first focus, and one of them open at a time.
// - The keys are heard by a listener of the document's own, in the capture phase: Esc and Enter stop there, so neither
//   the field under the cursor nor a shortcut of the page gets them. While one is open, the page's shortcuts
//   (HtmlSubscription) see `modal: true`.
// - Esc closes; Enter agrees, where the dialog asks for it, but not on a button: that one is pressed by itself.
// - The focus goes to the element with `data-focus` (the text of a field is selected), else to the dialog.
// - A new menu or dialog closes the one before it, which answers as if cancelled.
// - What is under them may ask for the focus only by `whenFree`: a key meant for the question must not go elsewhere.
import { Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { HtmlSubscription, type Html } from 'effect/ui/html';
import './css/dialogs.css';
import './top-layer.css';

/** What a surface tells its component: Esc, another surface in its place, Enter. */
export type SurfaceSays = 'esc' | 'close' | 'enter';

type Open = { readonly close: () => void };
/** The surface that is open in a document. */
const opened = new WeakMap<Document, Open>();
/** What waits until no surface is open in a document. */
const waiting = new WeakMap<Document, Set<() => void>>();

/** Whether a menu or a dialog is open in the document. */
export const isOpen = (doc: Document): boolean => opened.has(doc);

/** Runs `work` when no menu and no dialog is open in the document: at once, or when the last one has gone. Returns what calls it off. */
export const whenFree = (doc: Document, work: () => void): (() => void) => {
  if (!isOpen(doc)) {
    work();
    return () => {};
  }
  const works = waiting.get(doc) ?? new Set();
  waiting.set(doc, works.add(work));
  return () => void works.delete(work);
};

const hold = (node: HTMLElement, enter: boolean, say: (what: SurfaceSays) => void): (() => void) => {
  const doc = node.ownerDocument;
  const me: Open = { close: () => say('close') };
  opened.get(doc)?.close();
  opened.set(doc, me);
  const letGo = HtmlSubscription.holdModal(node);
  const key = (ev: KeyboardEvent): void => {
    const what =
      ev.key === 'Escape'
        ? 'esc'
        : ev.key === 'Enter' && enter && (ev.target as HTMLElement | null)?.tagName !== 'BUTTON'
          ? 'enter'
          : null;
    if (!what) return;
    ev.preventDefault();
    ev.stopPropagation();
    say(what);
  };
  doc.addEventListener('keydown', key, { capture: true });
  const first = node.querySelector<HTMLElement>('[data-focus]') ?? node.querySelector<HTMLElement>('.dlg');
  // After this commit: what gets the focus in it, the kit takes for the browser's own, and moves the focus again a frame
  // later, without the ring that shows which button Enter presses.
  queueMicrotask(() => {
    if (opened.get(doc) !== me) return;
    // From nowhere it has its ring by the rules of the browser, but a press on a menu before it may leave it without one.
    const nowhere = !doc.activeElement || doc.activeElement === doc.body;
    first?.focus(nowhere ? { focusVisible: true } : {});
    if (first?.tagName === 'INPUT') (first as HTMLInputElement).select();
  });
  return () => {
    doc.removeEventListener('keydown', key, { capture: true });
    letGo();
    // The next one may already be open: an item of a menu opens a dialog in the same update.
    if (opened.get(doc) !== me) return;
    opened.delete(doc);
    const works = waiting.get(doc);
    waiting.delete(doc);
    for (const work of works ?? []) work();
  };
};

/** The work of the root element of a menu or a dialog, for as long as it is there. */
export const Surface = Mount.makeStream(
  'Surface',
  { args: { enter: Schema.Boolean } },
  (node: HTMLElement, { enter }) =>
    Stream.callback<SurfaceSays>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => hold(node, enter, (what) => void Queue.offerUnsafe(queue, what))),
        (release) => Effect.sync(release),
      ),
    ),
);

/**
 * The root of a menu or a dialog stands inside its parent, and an event goes to the nearest element that listens, so what
 * happens in it is kept from the elements around.
 */
export const keepsEvents = <M>(root: Html.Element<M, never, Html.Events, HTMLDivElement, 'div'>) => {
  const keep = (): undefined => undefined;
  return root
    .on('click', keep)
    .on('dblclick', keep)
    .on('pointerdown', keep)
    .on('mousedown', keep)
    .on('contextmenu', keep)
    .on('keydown', keep);
};

/** The root of a menu over the whole window, as a layer of its own; the layer of a dialog comes of the kit (modal.ts). */
export const backdrop = <M>(h: Html.H<M>, name: 'dlg-menu-back') =>
  keepsEvents(h.div.class(name).popover('manual', true));
