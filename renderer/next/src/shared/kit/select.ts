// A list to choose from on the kit of Effect, for the <select> of "Settings" (shared/settings/look.ts, general.ts,
// credits.ts): the same value and the same message, the style `SELECT` and the class on the button. No page uses it yet.
//   KitSelect(h, { props: { value, items, kind: 'tms', testid }, onEmit: { Changed: ({ value }) => Msg.Chose({ value }) } })
// - The open list looks as the menu, with its classes, and stands as the menu on the kit does (menu.ts): in a layer over the
//   window, which hears a press outside. Not in the kit's own top layer and not `modal`: that one takes the focus back from a
//   question that comes over it.
// - It is no surface of its own (surface.ts) when it stands in a dialog: a surface closes the one before it, which would be
//   that dialog. The keys are heard before the dialog's instead (`Listen`).
// - Kept from the list of the browser: Esc leaves the value, Enter and Tab choose, the chosen option again says nothing,
//   '' is a value like the others, a value that is not there shows nothing. The kit gives the other keys and the roles.
// - Not as in the list of the browser: Tab in the open list chooses and stays on the button, a second one goes on. On the
//   closed list the arrows open it and do not change the value; Home, End, PageUp, PageDown, Right and F4 do nothing.
import { Effect, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Select } from 'effect/ui/kit';
import { OwnIcons, iconView } from '../icons.ts';
import { Look } from '../look.ts';
import { SELECT } from '../settings/section.ts';
import { sign } from '../sign.ts';
import { Surface, backdrop, whenFree } from '../surface.ts';
import { TESTID } from '../testids.ts';
import { tone } from '../tone.ts';
import { dropRepeats } from './give-back.ts';

const SelectOption = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  /** Grey, cannot be chosen. */
  disabled: Schema.optionalKey(Schema.Boolean),
});
type SelectOption = typeof SelectOption.Type;
/** An option, or a group of them under a label. */
export const SelectEntry = Schema.Union([
  SelectOption,
  Schema.Struct({ head: Schema.String, items: Schema.Array(SelectOption) }),
]);
export type SelectEntry = typeof SelectEntry.Type;

/** The widest frame of a project (shared/settings/look.ts): the list does not go under it. */
const EDGE = 8;
/** What the browser gives its list by itself, and the style sheets have for a <select> alone. */
const BUTTON = `${SELECT};display:flex;align-items:center;justify-content:space-between;gap:6px;text-align:left`;
const WORDS = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
// `static`: the kit places the box around it. `auto`: the kit lets presses through until its first frames are drawn.
const POPUP =
  'position:static;pointer-events:auto;box-sizing:border-box;min-width:var(--anchor-width);max-width:var(--available-width);max-height:var(--available-height);overflow-y:auto;transform-origin:var(--transform-origin)';

/** The menu is a column that would squeeze its options into the height left, instead of scrolling. */
const WHOLE = 'flex-shrink:0';

/** `alone`: no dialog is around it. */
type Said = 'close' | 'alone';
/**
 * The work of an open list; `button` is the id of its button.
 * - Esc, Enter and Tab are heard by the window, before the document: a dialog hears Esc and Enter there (`Surface`), and
 *   would close, or agree, over the open list. Enter and Tab press the option of the kit, which chooses it.
 * - The kit hears of the pointer when it moves. By itself it also takes for a move that the list opens or scrolls under a
 *   pointer at rest, and Enter would choose what is there instead of the option of the keys.
 * - Then the focus goes to the button, as in the list of the browser, unless something has taken it. A question that the
 *   choice has opened is waited for (D-050, D-051, D-053), but not the dialog the list stands in. The kit's own way does not
 *   know of either, and is off.
 */
const Listen = Mount.makeStream('Listen', { args: { button: Schema.String } }, (node: HTMLElement, { button }) =>
  Stream.callback<Said>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const doc = node.ownerDocument;
        const win = doc.defaultView;
        const box = doc.getElementById(button);
        const dialog = node.closest('.dlg-back');
        const say = (what: Said): void => void Queue.offerUnsafe(queue, what);
        if (!dialog) say('alone');
        const key = (ev: KeyboardEvent): void => {
          const chooses = ev.key === 'Enter' || (ev.key === 'Tab' && !(ev.ctrlKey || ev.altKey || ev.metaKey));
          if (ev.key !== 'Escape' && !(chooses && node.contains(doc.activeElement))) return;
          ev.preventDefault();
          ev.stopPropagation();
          // Of a key that was down when the list opened.
          if (ev.repeat) return;
          const option = chooses && node.querySelector<HTMLElement>('[data-highlighted]');
          if (option) option.click();
          else say('close');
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
        const heard = new AbortController();
        const first = { capture: true, signal: heard.signal };
        win?.addEventListener('keydown', key, first);
        win?.addEventListener('pointerenter', still, first);
        win?.addEventListener('pointerleave', still, first);
        win?.addEventListener('pointermove', move, first);
        return () => {
          heard.abort();
          dropRepeats(doc);
          const back = (): void => {
            const at = doc.activeElement;
            // Without a dialog of its own it is called when the last question goes: the focus is still in that one.
            const lost = !at || at === doc.body || (!dialog && !!at.closest('.dlg-back, .dlg-menu-back'));
            if (lost && box?.isConnected) box.focus({ preventScroll: true });
          };
          queueMicrotask(() => (dialog ? back() : whenFree(doc, back)));
        };
      }),
      (release) => Effect.sync(release),
    ),
  ),
);

const KitSelectMessage = UiSchema.TaggedEnum({ Opened: {}, Alone: {}, Left: {}, Chose: { value: Schema.String } });
export const KitSelectEvents = UiSchema.TaggedEnum({ Changed: { value: Schema.String } });
const CLOSED = { open: false, alone: false };

export const KitSelect = Html.component({
  name: 'KitSelect',
  props: Schema.Struct({
    value: Schema.String,
    items: Schema.Array(SelectEntry),
    disabled: Schema.optionalKey(Schema.Boolean),
    /** What a screen reader calls it. */
    label: Schema.optionalKey(Schema.String),
    /** The classes of the button for the CSS: tms, amod. */
    kind: Schema.optionalKey(Schema.String),
    testid: Schema.optionalKey(Schema.String),
  }),
  model: Schema.Struct({ open: Schema.Boolean, alone: Schema.Boolean }),
  message: KitSelectMessage,
  events: KitSelectEvents,
  reads: { look: Look, own: OwnIcons },
}).make({
  init: () => CLOSED,
  onPropsChange: ({ disabled }) => (disabled ? KitSelectMessage.Left() : undefined),
  update: ($, message) =>
    KitSelectMessage.match(message, {
      Opened: () => ({ open: true, alone: false }),
      Alone: () => ({ ...$.model, alone: true }),
      Left: () => CLOSED,
      Chose: ({ value }) => {
        const closed = $.set(CLOSED);
        return value === $.props.value ? closed : closed.emit(KitSelectEvents.Changed({ value }));
      },
    }),
  view: (h, { open, alone }) => {
    const { value, items, disabled, label, kind, testid } = h.props;
    const { look, own } = h.reads;
    // The kit takes '' for no value, shows a value that it does not find as it is, and tells the options apart by their
    // values: it gets others.
    const inner = new Map<SelectOption, string>();
    const values = new Map<string, string>();
    for (const it of items.flatMap((one) => ('head' in one ? one.items : [one]))) {
      let name = `=${it.value}`;
      while (values.has(name)) name += "'";
      values.set(name, it.value);
      inner.set(it, name);
    }
    const chosen = `=${value}`;
    const id = h.id('button');
    return Select(h, {
      props: {
        id,
        open,
        disabled,
        value: values.has(chosen) ? chosen : null,
        items: [...inner].map(([it, name]) => ({ value: name, label: it.label, disabled: it.disabled })),
        align: 'start',
        collisionPadding: EDGE,
        topLayer: false,
        finalFocus: false,
      },
      onEmit: {
        RequestedOpen: () => KitSelectMessage.Opened(),
        // A press outside is the layer's: at this one, the press would go on to the page.
        RequestedClose: ({ reason }) => (reason === 'outside-press' ? undefined : KitSelectMessage.Left()),
        Picked: ({ value: picked }) => KitSelectMessage.Chose({ value: values.get(String(picked)) ?? '' }),
        Settled: () => undefined,
      },
      view: (part) => {
        const option = (it: SelectOption) =>
          part
            .item({ value: inner.get(it) ?? '', element: h.div.class('item', it.disabled && 'off') })
            .attrs({ 'data-testid': TESTID.menuItem, 'data-id': it.value, style: WHOLE })
            .children(
              // The others keep its place: only the window of the projects has a rule for an item without an icon.
              iconView(h, own, 'check', { color: tone(look, 'muted', '#8D91A5'), size: 14 }).attr(
                'visibility',
                inner.get(it) === chosen ? undefined : 'hidden',
              ),
              h.span(it.label),
            );
        const layer = () =>
          backdrop(h, 'dlg-menu-back')
            .on('mousedown', KitSelectMessage.Left(), { preventDefault: true })
            .on('contextmenu', KitSelectMessage.Left(), { preventDefault: true })
            .onMount(
              Listen({ button: id }).pipe(
                Mount.map((said) => (said === 'alone' ? KitSelectMessage.Alone() : KitSelectMessage.Left())),
              ),
            )
            .children(
              // What waits for a menu or a dialog waits for a list that stands in none.
              alone &&
                h.div
                  .key('surface')
                  .attr('hidden', '')
                  .onMount(Surface({ enter: false }).pipe(Mount.map(() => KitSelectMessage.Left()))),
              part.positioner(h.div.key('list')).children(
                part
                  .popup(h.div.class('dlg-menu', 'pop').attrs({ style: POPUP, 'aria-label': label }))
                  .on('mousedown', () => undefined, { preventDefault: true })
                  .on('contextmenu', () => undefined, { preventDefault: 'always' })
                  .on('click', () => undefined)
                  .children(
                    ...items.map((it, i) =>
                      'head' in it
                        ? part
                            .group({ group: `${i}`, element: h.div.key(`-${i}`).attr('style', WHOLE) })
                            .children(
                              part.groupLabel({ group: `${i}`, element: h.div.class('ghead') }).children(it.head),
                              ...it.items.map(option),
                            )
                        : option(it),
                    ),
                  ),
              ),
            );
        return h.div.attr('style', 'display:contents').children(
          part
            .trigger(h.button.class(kind))
            .attrs({ 'data-testid': testid, style: disabled ? `${BUTTON};opacity:.7` : BUTTON, 'aria-label': label })
            .children(part.value(h.span.attr('style', WORDS)), part.icon(h.span).children(sign(h, 'chevD', 10))),
          open && layer(),
        );
      },
    });
  },
});
