// The strip of the tabs above the terminals (docs/renderer-inventory.md P14, P15, P16, P22, P38), from
// renderer/project-page.js `render` and `revealActive`, `tabFades` and the wheel of #tabs: a tab for each tab of the
// window, in the order of the list. A tab has the tile of its colour, the name, its signs, the drawing of its state (the
// word is in its tooltip, "no link" too), the cross, and the line of its colour at the bottom.
// - Every tab has `data-sid`: main looks for it before `term:show` (P38).
// - Many tabs (t1072): the wheel scrolls the strip sideways, the edges with tabs behind them fade (`fade-s`, `fade-e`), and
//   the chosen tab is scrolled into view when it or the number of tabs changes. The page scrolls it itself: scrollIntoView
//   would move the window too. Both are done within the redraw, as the legacy `render` does them.
// Not here yet: the site tabs at their places and the sign of an agent at work in one (request 16), the star of the main
// tab and the diamond of a companion (18), dragging (8), the tabs seen in a layout (11). A right click opens the menu of
// the tab (P17).
import { Effect, Schema, Stream } from 'effect';
import { Component, Mount } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { iconView, safeColor } from '../shared/icons.ts';
import { TESTID } from '../shared/testids.ts';
import {
  closeX,
  colorOfTab,
  glyph,
  marks,
  reveal,
  stateHint,
  type TabActs,
  tabClasses,
  type TabLook,
} from './tab-list.ts';
import { markClasses } from './drag.ts';
import { stateOf } from './tabrow.ts';
import type { Pane } from './tabs.ts';

/** The edges fade where tabs are behind them. */
const fades = (box: HTMLElement): void => {
  const max = box.scrollWidth - box.clientWidth;
  box.classList.toggle('fade-s', max > 1 && box.scrollLeft > 1);
  box.classList.toggle('fade-e', max > 1 && box.scrollLeft < max - 1);
};

/** The wheel, the fading edges and the chosen tab in view; `key` changes with the chosen tab and the number of tabs. */
export const StripScroll = Mount.make(
  'StripScroll',
  { args: { key: Schema.String } },
  (box: HTMLElement, first, changes) =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;
      box.addEventListener(
        'wheel',
        (ev) => {
          if (box.scrollWidth <= box.clientWidth || ev.ctrlKey) return;
          const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
          if (!d) return;
          ev.preventDefault();
          box.scrollLeft += ev.deltaMode === 1 ? d * 40 : d;
        },
        { passive: false, signal },
      );
      box.addEventListener('scroll', () => fades(box), { passive: true, signal });
      window.addEventListener('resize', () => fades(box), { signal });
      let key = first.key;
      const shown = (): void => {
        reveal(box, true);
        fades(box);
      };
      shown();
      yield* changes.pipe(
        Stream.runForEach((next) =>
          Effect.sync(() => {
            // Other redraws do not touch the person's scroll; the edges follow the tabs.
            if (next.key !== key) {
              key = next.key;
              shown();
            } else fades(box);
          }),
        ),
      );
      return Component.noop;
    }),
);

/** A tab of the strip. */
const tab = <M>(h: Html.H<M>, look: TabLook, p: Pane, active: string, acts: TabActs<M>) => {
  const k = stateOf(p);
  const c = colorOfTab(p);
  return h.div
    .key(p.sid)
    .class('tab', ...tabClasses(p, k, active), ...markClasses(look.marks, p.sid))
    .attrs({
      'data-sid': p.sid,
      'data-testid': TESTID.projectTab,
      style: `--c:${c}`,
      ...(k && { 'data-state': k, title: stateHint(look.tr, p, k) }),
    })
    .on('click', () => acts.pick(p.sid))
    .on('contextmenu', ({ x, y }) => acts.menu(p.sid, x, y), { preventDefault: 'always' })
    .children(
      h.div
        .class('tt')
        .children(h.b.attr('style', `background:${c}`), iconView(h, look.own, p.icon, { color: c, size: 14 })),
      h.span.children(p.title),
      ...marks(h, look, p),
      ...(k ? [glyph(h, look.look, k)] : []),
      closeX(h, look, p, acts),
      h.i.attr('style', `background:${safeColor(p.color)}`),
    );
};

export type StripProps<M> = TabLook & {
  readonly panes: readonly Pane[];
  readonly active: string;
  readonly acts: TabActs<M>;
};

/** #tabs: the tabs in the order of the list. */
export const strip = <M>(h: Html.H<M>, { panes, active, acts, ...look }: StripProps<M>) =>
  h.div
    .id('tabs')
    .onMount(StripScroll({ key: `${active}|${panes.length}` }))
    .children(...panes.map((p) => tab(h, look, p, active, acts)));
