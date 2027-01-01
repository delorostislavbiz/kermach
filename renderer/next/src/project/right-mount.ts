// The work of the right panel on the page (docs/renderer-inventory.md P9, P10), from renderer/project-page.js:2021-2160 and
// renderer/right-resize.js. The model is right.ts; here is what touches the page's DOM, as the other places of the plugins do
// (nav.ts, bottom.ts): #right and #sideFoot belong to the plugins, so the page reads their rows and presses them.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { PANEL_ROWS, RightAct, resizeSurface, rtabsChanged, type RightTold, unsqueezed } from './right.ts';
import './right.css';

/** Rows of #sideFoot that are sections of the header, not panels (nav.ts). */
const NAV_ROWS = new Set(['plugin-tasks', 'plugin-automations']);

/** The longest label of the menu "...": a line of a person's plugin has up to 500 characters (plugins/own.ts). */
const LABEL_MAX = 80;

type El = HTMLElement;
const text = (e: Element | null) => (e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : '');
/** The caption of a panel row: its text without the counters; Git is named by the page. */
const captionOf = (op: string, row: Element | null) =>
  op === 'plugin-git' ? '' : (text(row).split(' · ')[0] ?? '').replace(/[\s●\d]+$/, '');

/**
 * #rightGrip: the edge of the panel and the work behind it. It reads the rows of the plugins (#right, #sideFoot) and tells
 * the page what they are, drags the edge by the pointer, puts the width on #right and the class `rwide` on <html>, places
 * #rtabs over the panel and measures its strip not squeezed. What the person chose and the squeeze are the page's.
 */
export const RightPanel = Mount.makeStream(
  'RightPanel',
  {
    args: {
      width: Schema.Finite,
      /** The width asked for, which `RightResize.get` tells. */
      wanted: Schema.Finite,
      wide: Schema.Boolean,
      sig: Schema.String,
      act: RightAct,
    },
  },
  (grip: El, first, changes) =>
    Stream.callback<RightTold>((queue: Queue.Queue<RightTold, Cause.Done>) =>
      Effect.gen(function* () {
        const doc = grip.ownerDocument;
        const win = doc.defaultView as Window & typeof globalThis;
        const $ = (id: string) => doc.getElementById(id) as El | null;
        const tell = (t: RightTold) => void Queue.offerUnsafe(queue, t);
        let now = first;
        let lastOp = 'plugin-roadmap';
        const cleanup: Array<() => void> = [];

        const openPanels = () =>
          [...($('right')?.children ?? [])].filter((c) => !(c as El).hidden && c.id.endsWith('-panel')) as El[];
        // The rows of #sideFoot, which no theme has on the screen. A line of a person's plugin (plugins/own.ts `show`, place
        // `side`) has no id: it gets a name here, by which the menu "..." knows it for as long as it is on the page.
        const lineNames = new WeakMap<El, string>();
        let lines = 0;
        const footRows = () =>
          ([...($('sideFoot')?.children ?? [])] as El[]).flatMap((row) => {
            let id = row.id || lineNames.get(row);
            if (!id && row.dataset['plugin']) lineNames.set(row, (id = `line:${++lines}`));
            return id ? [{ id, row }] : [];
          });
        const clickRow = (id: string) => ($(id) ?? footRows().find((r) => r.id === id)?.row)?.click();
        const showPanel = (op: string) => {
          lastOp = op;
          for (const pn of openPanels()) if (pn.id !== `${op}-panel`) clickRow(pn.id.slice(0, -6));
          const pn = $(`${op}-panel`);
          if (!pn || pn.hidden || !pn.parentElement || pn.parentElement.id !== 'right') clickRow(op);
        };
        /**
         * The panel of the button "Panel": the last one, else the first. Roadmap and History may stand in a tab of the middle:
         * their row shows that tab then and opens nothing here, so such a panel is taken only when there is no other.
         */
        const panelHere = (): string => {
          const there = PANEL_ROWS.filter((op) => $(op));
          const here = there.filter((op) => ($(`${op}-panel`)?.parentElement?.id ?? 'right') === 'right');
          const from: readonly string[] = here.length ? here : there;
          return from.includes(lastOp) ? lastOp : (from[0] ?? PANEL_ROWS[0]);
        };
        const closePanels = () => {
          doc.documentElement.classList.remove('rwide');
          for (const pn of openPanels()) clickRow(pn.id.slice(0, -6));
        };

        // The rows: told when they change, on a timer and not on a frame (a hidden window has no frames, t2113).
        let toldRows = '';
        const readRows = () => {
          const right = $('right');
          const open = new Set(openPanels().map((x) => x.id));
          const tabs = PANEL_ROWS.filter((op) => $(op)).map((op) => ({
            op,
            text: captionOf(op, $(op)),
            on: open.has(`${op}-panel`),
          }));
          const more = footRows()
            .filter(
              ({ id, row }) => !row.hidden && !NAV_ROWS.has(id) && !(PANEL_ROWS as readonly string[]).includes(id),
            )
            .map(({ id, row }) => {
              const label = text(row);
              return { id, label: label.length > LABEL_MAX ? `${label.slice(0, LABEL_MAX - 1)}…` : label };
            });
          const hb = doc.querySelector('#plugin-history .wn') as El | null;
          const badge = hb && !hb.hidden && hb.textContent ? { text: hb.textContent, title: hb.title } : null;
          const rows = { shown: !!right && !right.hidden, tabs, more, badge };
          const key = JSON.stringify(rows);
          if (key === toldRows) return;
          toldRows = key;
          tell({ what: 'rows', rows });
        };
        let rowsTimer: ReturnType<typeof setTimeout> | 0 = 0;
        const rowsSoon = () => {
          if (!rowsTimer)
            rowsTimer = setTimeout(() => {
              rowsTimer = 0;
              readRows();
            }, 0);
        };
        const watch = (el: Element | null, o: MutationObserverInit, f: () => void) => {
          if (!el || typeof MutationObserver !== 'function') return;
          const m = new MutationObserver(f);
          m.observe(el, o);
          cleanup.push(() => m.disconnect());
        };
        watch($('right'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }, rowsSoon);
        watch(
          $('sideFoot'),
          { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] },
          rowsSoon,
        );

        // The room of the window.
        let toldSize = '';
        const readSize = () => {
          const main = $('main');
          const side = $('side');
          const margins = (el: Element | null) => {
            const cs = el && win.getComputedStyle(el);
            return cs ? (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0) : 0;
          };
          const sideW = side && side.offsetWidth ? side.offsetWidth + margins(side) : 0;
          const ui = doc.documentElement.dataset.ui || '';
          // The gaps around the middle and the right panel are room of neither, and the border of the middle is not of the tab.
          const center = $('center');
          const edge = center && win.getComputedStyle(center);
          const border = edge ? (parseFloat(edge.borderLeftWidth) || 0) + (parseFloat(edge.borderRightWidth) || 0) : 0;
          const mainW = main ? Math.max(0, main.clientWidth - margins(center) - border - margins($('right'))) : 0;
          const key = `${mainW},${sideW},${ui}`;
          if (key === toldSize) return;
          toldSize = key;
          tell({ what: 'sized', mainW, sideW, ui });
        };

        // The strip: placed over the panel, measured not squeezed.
        let need = 0;
        let relooks = 0;
        const place = () => {
          const rtabs = $('rtabs');
          const right = $('right');
          if (!rtabs || !right || rtabs.hidden) {
            // A closed panel starts again: the strip is measured when it opens (project-page.js `rtNeed`).
            need = 0;
            return;
          }
          const r = right.getBoundingClientRect();
          // Inside the border of the panel: over it the strip would hide the line and the corners.
          rtabs.style.left = `${Math.round(r.left) + right.clientLeft}px`;
          rtabs.style.top = `${Math.round(r.top) + right.clientTop}px`;
          rtabs.style.width = `${Math.max(0, right.clientWidth)}px`;
          const ui = doc.documentElement.dataset.ui || '';
          const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${ui},${win.devicePixelRatio}|${now.sig}|${toldRows}|${relooks}`;
          const strip = unsqueezed(rtabs, () => {
            const tabs = [...rtabs.querySelectorAll(':scope > [data-op]')] as El[];
            const kids = ([...rtabs.children] as El[]).filter((k) => !k.classList.contains('sp'));
            const cs = win.getComputedStyle(rtabs);
            const widths = tabs.map((t) => t.getBoundingClientRect().width);
            const all = kids.reduce((s, k) => s + k.getBoundingClientRect().width, 0);
            const rest =
              all -
              widths.reduce((s, w) => s + w, 0) +
              (parseFloat(cs.columnGap) || 0) * rtabs.children.length +
              (parseFloat(cs.paddingLeft) || 0) +
              (parseFloat(cs.paddingRight) || 0);
            return { widths, rest };
          });
          // The plugins hear that the strip needs another width: Git changes the panel on it at once (t2136).
          const needs = Math.ceil(strip.widths.reduce((s, w) => s + w, 0) + strip.rest);
          if (rtabsChanged(need, needs)) {
            need = needs;
            win.dispatchEvent(new Event('kermach:rtabs'));
          }
          tell({ what: 'placed', room: rtabs.clientWidth, widths: strip.widths, rest: strip.rest, key });
        };
        let placeTimer: ReturnType<typeof setTimeout> | 0 = 0;
        const placeSoon = () => {
          if (!placeTimer)
            placeTimer = setTimeout(() => {
              placeTimer = 0;
              place();
            }, 0);
        };
        watch($('rtabs'), { childList: true, attributes: true, attributeFilter: ['hidden'] }, placeSoon);
        if (typeof ResizeObserver === 'function') {
          const sizes = new ResizeObserver(() => {
            readSize();
            place();
          });
          for (const id of ['main', 'right']) {
            const el = $(id);
            if (el) sizes.observe(el);
          }
          cleanup.push(() => sizes.disconnect());
        }
        // The left panel hidden or shown (class side-off) or a new look: #main keeps its width, so its observer stays silent.
        watch(doc.documentElement, { attributes: true, attributeFilter: ['class', 'data-ui'] }, () => {
          readSize();
          placeSoon();
        });
        const onResize = () => {
          readSize();
          place();
        };
        win.addEventListener('resize', onResize);
        cleanup.push(() => win.removeEventListener('resize', onResize));
        // The font finished loading (t2130), or another theme came, maybe with another font: the captions are another
        // width at the same place. The key has the count of these, else `placed` would take the new widths for the old
        // measurement.
        const relook = () => {
          relooks += 1;
          placeSoon();
        };
        const fonts = (doc as Document & { fonts?: EventTarget }).fonts;
        fonts?.addEventListener('loadingdone', relook);
        cleanup.push(() => fonts?.removeEventListener('loadingdone', relook));
        const unthemed = (win as Window & { Theme?: { onChange: (cb: () => void) => () => void } }).Theme?.onChange(
          relook,
        );
        if (unthemed) cleanup.push(unthemed);

        // window.RightResize of the plugins (renderer/right-resize.js): the page keeps the width, they ask it.
        const surface = resizeSurface(tell, () => now.wanted);
        const holder = win as Window & { RightResize?: typeof surface };
        holder.RightResize = surface;
        cleanup.push(() => {
          if (holder.RightResize === surface) delete holder.RightResize;
        });

        // The edge: the pointer drags it; the page keeps the width.
        const onDown = (ev: PointerEvent) => {
          // A second finger on the edge does not start a second drag (t430).
          if (ev.button !== 0 || grip.classList.contains('drag')) return;
          ev.preventDefault();
          const right = $('right');
          tell({ what: 'dragStart', x0: ev.clientX, w0: right ? right.getBoundingClientRect().width : 0 });
          grip.setPointerCapture(ev.pointerId);
          grip.classList.add('drag');
          doc.body.classList.add('rdrag');
          const move = (e: PointerEvent) => {
            if (e.pointerId === ev.pointerId) tell({ what: 'dragMove', x: e.clientX });
          };
          // The end: let go, lost capture, or the window lost focus (Alt+Tab with the button held, t430).
          const end = () => {
            grip.removeEventListener('pointermove', move);
            grip.removeEventListener('pointerup', up);
            grip.removeEventListener('lostpointercapture', up);
            win.removeEventListener('blur', end);
            grip.classList.remove('drag');
            try {
              grip.releasePointerCapture(ev.pointerId);
            } catch {
              // the capture is gone already
            }
            // A second finger may still be dragging a divider of a layout.
            if (!doc.querySelector('.lgrip.v.drag')) doc.body.classList.remove('rdrag');
            tell({ what: 'dragEnd' });
          };
          const up = (e: PointerEvent) => {
            if (e.pointerId === ev.pointerId) end();
          };
          grip.addEventListener('pointermove', move);
          grip.addEventListener('pointerup', up);
          grip.addEventListener('lostpointercapture', up);
          win.addEventListener('blur', end);
        };
        grip.addEventListener('pointerdown', onDown);
        cleanup.push(() => grip.removeEventListener('pointerdown', onDown));

        // What the page decided: the width and the class on the screen, and a press on a row.
        const apply = (a: typeof first) => {
          const right = $('right');
          if (right) right.style.width = `${a.width}px`;
          doc.documentElement.classList.toggle('rwide', a.wide);
        };
        apply(first);
        readSize();
        readRows();
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            for (const f of cleanup) f();
            if (rowsTimer) clearTimeout(rowsTimer);
            if (placeTimer) clearTimeout(placeTimer);
          }),
        );
        let acted = first.act.n;
        yield* changes.pipe(
          Stream.runForEach((next) =>
            Effect.sync(() => {
              now = next;
              apply(next);
              if (next.act.n !== acted) {
                acted = next.act.n;
                const { what, id } = next.act;
                if (what === 'show') showPanel(id);
                else if (what === 'close') closePanels();
                else if (what === 'row') clickRow(id);
                else if (what === 'badge') (doc.querySelector('#plugin-history .wn') as El | null)?.click();
                else if (what === 'last') showPanel(panelHere());
              }
              readSize();
              placeSoon();
            }),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);
