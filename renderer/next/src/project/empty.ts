// The empty window (docs/renderer-inventory.md P27, t360), from renderer/index.html #empty and renderer/project-page.js
// `paintEmpty`: "What to start?" and the buttons Claude, Codex, Terminal, which are items of the menu "New tab", and
// "More ›", which opens that menu under itself without those three.
// - It is seen when the first list has come (and KERMACH_AUTOSTART has opened its tab) and the window has no tab: a
//   needless Claude does not spend the limit when the project was opened only to look at its files.
// - "More ›" is always there: "Claude without permission prompts" and "Add an agent…" are items of the menu that never hide.
import type { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';
import { itemFace, MAIN_ITEMS, mainLabel } from './plus.ts';

export type EmptyProps<M> = {
  readonly tr: Translator;
  readonly shown: boolean;
  /** A button: the item with this id. */
  readonly choose: (id: string) => M;
  /** "More ›" was pressed, by a key or not; `open`: its menu is open. */
  readonly more: (keys: boolean) => M;
  readonly open: boolean;
};

export const empty = <M>(h: Html.H<M>, { tr, shown, choose, more, open }: EmptyProps<M>) => {
  const { t } = tr;
  return h.div
    .id('empty')
    .attrs(shown ? {} : { hidden: '' })
    .children(
      h.div.class('ask').children(t('page.chtoZapustit', 'What to start?')),
      h.div
        .class('btns')
        .id('emptyBtns')
        .children(
          ...(shown
            ? [
                ...MAIN_ITEMS.map(({ id, icon, color }) =>
                  h
                    .el('button')
                    .attr('data-for', id)
                    .on('click', choose(id))
                    .children(...itemFace(h, icon, color, mainLabel(t, id))),
                ),
                h.button
                  .id('emptyMore')
                  .attrs({ 'data-for': 'more', 'aria-haspopup': 'menu', 'aria-expanded': open ? 'true' : 'false' })
                  .on('click', ({ clickCount }) => more(clickCount === 0))
                  .on('keydown', ({ key }) => (key === 'ArrowDown' ? more(true) : undefined), { preventDefault: true })
                  .children(`${t('page.drugie', 'More')} ›`),
              ]
            : []),
        ),
    );
};
