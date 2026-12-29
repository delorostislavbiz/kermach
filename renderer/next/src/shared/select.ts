// A list to choose from in "Settings", on the kit of Effect:
//   Select(h, { props: { value, items, label, testid }, onEmit: { Changed: ({ value }) => Msg.Chose({ value }) } })
// - The kit gives the keys, the roles and the option under the pointer or the key. The open list looks as the menu, with its
//   classes, and stands as the menu does (menu.ts): in a layer over the window, which hears a press outside.
// - It stands in a dialog and is no surface of its own (surface.ts): a surface closes the one before it, which would be that
//   dialog. The keys are heard before the dialog's instead (`Listen`).
// - Esc leaves the value, Enter, the space bar and Tab choose, the chosen option again says nothing. '' is a value like the
//   others, a value that is not there shows nothing. A letter on the closed list chooses, Up and Down open it (D-104).
import { Effect, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Select as KitSelect } from 'effect/ui/kit';
import { OwnIcons, iconView } from './icons.ts';
import { Look } from './look.ts';
import { sign } from './sign.ts';
import { backdrop } from './surface.ts';
import { TESTID } from './testids.ts';
import { tone } from './tone.ts';

const SelectItem = Schema.Struct({ value: Schema.String, label: Schema.String });

/** The widest frame of a project (settings/look.ts): the list does not go under it. */
const EDGE = 8;
/** The look of the closed list: the style sheets have none for it. */
const BUTTON =
  'display:flex;align-items:center;justify-content:space-between;gap:6px;flex:1;min-width:0;height:30px;padding:0 10px;border-radius:var(--corner, 6px);border:1px solid var(--line, rgba(141,145,165,.14));background:var(--hover);color:var(--text);font:inherit;font-size:12px;text-align:left';
const WORDS = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
// `static`: the kit places the box around it. `auto`: the kit lets presses through until its first frames are drawn.
const POPUP =
  'position:static;pointer-events:auto;box-sizing:border-box;min-width:var(--anchor-width);max-width:var(--available-width);max-height:var(--available-height);overflow-y:auto;transform-origin:var(--transform-origin)';
// The menu is a column that would squeeze its options into the height left, instead of scrolling. The ring of the keys is in the
// colour of the theme, as around the buttons of a dialog.
const OPTION = 'flex-shrink:0;outline-color:var(--text);outline-offset:-1px';

/**
 * The work of an open list, which says when it closes with no choice; `button` is the id of its button.
 * - Esc, Enter and Tab are heard by the window, before the document: the dialog hears Esc and Enter there (`Surface`), and
 *   would close, or agree, over the open list. Enter and Tab press the option of the kit, which chooses it.
 * - The kit hears of the pointer when it moves. By itself it also takes for a move that the list opens or scrolls under a
 *   pointer at rest, and Enter would choose what is there instead of the option of the keys.
 * - Then the focus goes to the button, unless something has taken it. The repeats of a key that is still down are for nobody:
 *   they would close the dialog.
 */
const Listen = Mount.makeStream('Listen', { args: { button: Schema.String } }, (node: HTMLElement, { button }) =>
  Stream.callback<null>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const doc = node.ownerDocument;
        const win = doc.defaultView;
        const first = { capture: true };
        let gone = false;
        const key = (ev: KeyboardEvent): void => {
          if (gone && !ev.repeat) return win?.removeEventListener('keydown', key, first);
          const chooses = ev.key === 'Enter' || (ev.key === 'Tab' && !(ev.ctrlKey || ev.altKey || ev.metaKey));
          if (!gone && ev.key !== 'Escape' && !(chooses && node.contains(doc.activeElement))) return;
          ev.preventDefault();
          ev.stopPropagation();
          // Of a key that was down when the list opened, or closed.
          if (ev.repeat) return;
          const option = chooses && node.querySelector<HTMLElement>('[data-highlighted]');
          if (option) option.click();
          else Queue.offerUnsafe(queue, null);
        };
        const optionAt = (at: EventTarget | null): Element | null =>
          at instanceof Element && node.contains(at) ? at.closest('[role=option]') : null;
        const still = (ev: PointerEvent): void => {
          if (ev.isTrusted && ev.target === optionAt(ev.target)) ev.stopPropagation();
        };
        let last: { readonly x: number; readonly y: number } | null = null;
        let under: Element | null = null;
        const move = (ev: PointerEvent): void => {
          const { clientX: x, clientY: y, pointerType } = ev;
          const moved = ev.movementX !== 0 || ev.movementY !== 0 || (last !== null && (last.x !== x || last.y !== y));
          last = { x, y };
          if (!moved) return;
          const option = optionAt(ev.target);
          if (under !== option) under?.dispatchEvent(new PointerEvent('pointerleave', { pointerType }));
          under = option;
          if (option && !option.matches('[data-highlighted]'))
            option.dispatchEvent(new PointerEvent('pointerenter', { pointerType }));
        };
        const pointer = new AbortController();
        const heard = { ...first, signal: pointer.signal };
        win?.addEventListener('keydown', key, first);
        win?.addEventListener('pointerenter', still, heard);
        win?.addEventListener('pointerleave', still, heard);
        win?.addEventListener('pointermove', move, heard);
        return () => {
          gone = true;
          pointer.abort();
          queueMicrotask(() => {
            const at = doc.activeElement;
            if (!at || at === doc.body) doc.getElementById(button)?.focus({ preventScroll: true });
          });
        };
      }),
      (release) => Effect.sync(release),
    ),
  ),
);

const SelectMessage = UiSchema.TaggedEnum({ Opened: {}, Left: {}, Chose: { value: Schema.String } });
export const SelectEvents = UiSchema.TaggedEnum({ Changed: { value: Schema.String } });

/** The kit takes '' for no value, and shows a value that it does not find as it is: it gets others. */
const inner = (value: string): string => `=${value}`;

export const Select = Html.component({
  name: 'Select',
  props: Schema.Struct({
    value: Schema.String,
    items: Schema.Array(SelectItem),
    /** What a screen reader calls it. */
    label: Schema.String,
    /** The class of the button for the CSS: tms, amod. */
    kind: Schema.optionalKey(Schema.String),
    testid: Schema.String,
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: SelectMessage,
  events: SelectEvents,
  reads: { look: Look, own: OwnIcons },
}).make({
  init: () => ({ open: false }),
  update: ($, message) =>
    SelectMessage.match(message, {
      Opened: () => ({ open: true }),
      Left: () => ({ open: false }),
      Chose: ({ value }) => {
        const closed = $.set({ open: false });
        return value === $.props.value ? closed : closed.emit(SelectEvents.Changed({ value }));
      },
    }),
  view: (h, { open }) => {
    const { value, items, label, kind, testid } = h.props;
    const { look, own } = h.reads;
    const id = h.id('button');
    return KitSelect(h, {
      props: {
        id,
        open,
        value: items.some((it) => it.value === value) ? inner(value) : null,
        items: items.map((it) => ({ value: inner(it.value), label: it.label })),
        align: 'start',
        collisionPadding: EDGE,
        // The kit's own top layer takes the focus back from a dialog that comes over the list, and its way to give the focus
        // back does not know of one.
        topLayer: false,
        finalFocus: false,
      },
      onEmit: {
        RequestedOpen: () => SelectMessage.Opened(),
        // A press outside is the layer's: at this one, the press would go on to the page.
        RequestedClose: ({ reason }) => (reason === 'outside-press' ? undefined : SelectMessage.Left()),
        Picked: ({ value: picked }) => SelectMessage.Chose({ value: String(picked).slice(1) }),
        Settled: () => undefined,
      },
      view: (part) => {
        const option = (it: typeof SelectItem.Type) =>
          part
            .item({ value: inner(it.value), element: h.div.class('item') })
            .attrs({ 'data-testid': TESTID.menuItem, 'data-id': it.value, style: OPTION })
            .children(
              // The others keep its place: only the window of the projects has a rule for an item without an icon.
              iconView(h, own, 'check', { color: tone(look, 'muted', '#8D91A5'), size: 14 }).attr(
                'visibility',
                it.value === value ? undefined : 'hidden',
              ),
              h.span(it.label),
            );
        const layer = () =>
          backdrop(h, 'dlg-menu-back')
            .on('mousedown', SelectMessage.Left(), { preventDefault: true })
            .on('contextmenu', SelectMessage.Left(), { preventDefault: true })
            .onMount(Listen({ button: id }).pipe(Mount.map(() => SelectMessage.Left())))
            .children(
              part.positioner(h.div).children(
                part
                  .popup(h.div.class('dlg-menu', 'pop').attrs({ style: POPUP, 'aria-label': label }))
                  .on('mousedown', () => undefined, { preventDefault: true })
                  .on('contextmenu', () => undefined, { preventDefault: 'always' })
                  .on('click', () => undefined)
                  .children(...items.map(option)),
              ),
            );
        return h.div.attr('style', 'display:contents').children(
          part
            .trigger(h.button.class(kind))
            .attrs({ 'data-testid': testid, style: BUTTON, 'aria-label': label })
            .children(part.value(h.span.attr('style', WORDS)), part.icon(h.span).children(sign(h, 'chevD', 10))),
          open && layer(),
        );
      },
    });
  },
});
