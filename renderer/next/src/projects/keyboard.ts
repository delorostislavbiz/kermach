// The keys of the list of the projects window (docs/renderer-inventory.md W9, W19 and §7.1): the arrows, Enter, Ctrl K and
// the zoom, ported from renderer/projects-page.js. What is decided by the keys alone is here as pure functions; what needs the
// page (where the tiles stand, the scroll) is two commands, so a test gives the first its own answer.
import { Effect, Schema } from 'effect';
import { Command } from 'effect/ui';

export type Arrow = 'ArrowDown' | 'ArrowUp' | 'ArrowLeft' | 'ArrowRight';
export const ARROWS: readonly string[] = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'];
export const isArrow = (key: string): key is Arrow => ARROWS.includes(key);

/** Where a project stands on the page. */
export const Box = Schema.Struct({
  id: Schema.String,
  left: Schema.Finite,
  right: Schema.Finite,
  top: Schema.Finite,
  bottom: Schema.Finite,
});
export type Box = typeof Box.Type;

/**
 * The project an arrow goes to, from `cur` (the one now chosen, or ''); `null` is back to the search field. The order
 * of `ids` is the order of the page. Left and right are for tiles. Up and down go to the nearest row of the page and, in it,
 * to the one whose middle is the nearest; without `boxes` the page is one column, and the neighbour is the one next in `ids`.
 */
export const nextOf = (
  ids: readonly string[],
  cur: string,
  key: Arrow,
  boxes: readonly Box[] | null = null,
): string | null => {
  const i = ids.indexOf(cur);
  if (!ids.length) return null;
  if (i < 0) return key === 'ArrowDown' ? (ids[0] ?? null) : null;
  const down = key === 'ArrowDown';
  if (key === 'ArrowLeft') return ids[i - 1] ?? cur;
  if (key === 'ArrowRight') return ids[i + 1] ?? cur;
  const at = boxes?.find((b) => b.id === cur);
  if (!boxes || !at) return down ? (ids[i + 1] ?? cur) : (ids[i - 1] ?? null);
  const mid = (b: Box): number => (b.left + b.right) / 2;
  // Boxes are in the order of the page, the old code looked at them in that order too.
  const order = new Map(ids.map((id, n) => [id, n]));
  const sorted = boxes
    .filter((b) => order.has(b.id))
    .toSorted((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const rows = sorted.filter((b) => (down ? b.top >= at.bottom - 1 : b.bottom <= at.top + 1));
  if (!rows.length) return down ? cur : null;
  const edge = down ? Math.min(...rows.map((b) => b.top)) : Math.max(...rows.map((b) => b.top));
  const line = rows.filter((b) => Math.abs(b.top - edge) < 2);
  const best = line.reduce((a, b) => (Math.abs(mid(b) - mid(at)) < Math.abs(mid(a) - mid(at)) ? b : a));
  return best.id;
};

const rowsOf = (): readonly HTMLElement[] =>
  globalThis.document?.querySelectorAll
    ? [...globalThis.document.querySelectorAll<HTMLElement>('#list .row, #list .tile')]
    : [];

/** The places of the rows and tiles on the page, in its order: the one thing the arrows in the tiles need the page for. */
export class ReadBoxes extends Command.Service<ReadBoxes>()('kermach/ProjectsReadBoxes', {
  success: Schema.Array(Box),
  // Nothing here fails; the type is for Command.match, which asks for both ways.
  error: Schema.String,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(() =>
      Effect.sync(() =>
        rowsOf().map((el) => {
          const r = el.getBoundingClientRect();
          return { id: el.dataset['id'] ?? '', left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        }),
      ),
    ),
  );
}

/** Brings the chosen project into view and gives the focus back to the search field, so the query can still be typed. */
export class Reveal extends Command.Service<Reveal>()('kermach/ProjectsReveal', {
  args: { id: Schema.String },
  success: Schema.Void,
  // Nothing here fails; the type is for Command.match, which asks for both ways.
  error: Schema.String,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ id }) =>
      Effect.sync(() => {
        rowsOf()
          .find((el) => el.dataset['id'] === id)
          ?.scrollIntoView({ block: 'nearest' });
        globalThis.document?.getElementById?.('q')?.focus();
      }),
    ),
  );
}

/** A dialog or a menu is open: the keys belong to it. */
export const inDialog = (): boolean => !!globalThis.document?.querySelector?.('.dlg');
export const dialogOpen = (): boolean => !!globalThis.document?.querySelector?.('.dlg, .dlg-menu');
/** The keys go to the list when the focus is on the page, in the search field or in the list (not on a button of the bar). */
export const focusOnList = (): boolean => {
  const doc = globalThis.document;
  const at = doc?.activeElement;
  if (!at || at === doc.body) return true;
  return at.id === 'q' || !!doc.getElementById?.('list')?.contains(at);
};
