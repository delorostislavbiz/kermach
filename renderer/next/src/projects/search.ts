// The search of the projects window (docs/renderer-inventory.md W4): the field in the bar, the hint of its key, and the page of
// a search that found nothing. What a search finds is `found` of feed.ts; the counts say how many (counts.ts).
import type { Renderer, View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';
import { isNewLook, type LookValue } from '../shared/look.ts';
import { TESTID } from '../shared/testids.ts';
import { tinted } from './parts.ts';

/** The field is not narrower than this many pixels with the hint "Ctrl K" (the style sheet gives it 160 at least). */
export const HINT_ROOM = 240;

/**
 * The label with the magnifier, the field and the hint of its key. The field takes the text of the model, it says it with every
 * change; `Esc` in it clears it. The focus is given from code (frame.ts), not by `autofocus`: a window that has the focus
 * already would warn in the console (t897).
 */
export const searchBar = <M>(
  h: Html.H<M>,
  c: {
    readonly tr: Translator;
    readonly look: LookValue;
    readonly mac: boolean;
    readonly text: string;
    readonly box: Renderer.Ref<any>;
    readonly label: Renderer.Ref<any>;
    readonly typed: (value: string) => M;
    readonly escaped: M;
  },
) =>
  h.label
    .id('search')
    .ref(c.label)
    .children(
      h.span.id('searchIcon').children(tinted(h, c, 'search', 'muted', '#8D91A5', 15)),
      h.input
        .id('q')
        .ref(c.box)
        .attrs({
          'data-testid': TESTID.projectsSearch,
          placeholder: isNewLook(c.look)
            ? c.tr.t('projects.findHint', 'Find a project or path…')
            : c.tr.t('projects.poiskPoImeniIli', 'Search by name or path'),
          spellcheck: 'false',
        })
        .value(c.text)
        .on('input', ({ value }) => c.typed(value))
        .on('keydown', ({ key }) => (key === 'Escape' ? c.escaped : undefined)),
      h.span
        .id('qKbd')
        .class('kbd')
        .attr('data-testid', TESTID.projectsSearchKbd)
        .children(c.mac ? '⌘K' : 'Ctrl K'),
    );

/** A search with no result: in the new looks a phrase and "Clear search", in the others the phrase only (t2171). */
export const nothing = <M>(h: Html.H<M>, tr: Translator, look: LookValue, clear: View.Handler<M, any>) => {
  const text = h.div
    .id('empty')
    .attr('data-testid', TESTID.projectsNothing)
    .children(tr.t('projects.nichegoNeNaydeno', 'Nothing found'));
  return isNewLook(look)
    ? h.div
        .class('emptyBox')
        .children(
          h.div.class('epic'),
          text,
          h.button
            .id('emptyClear')
            .class('bbtn')
            .attr('data-testid', TESTID.projectsNothingClear)
            .on('click', clear)
            .children(tr.t('projects.emptyClear', 'Clear search')),
        )
    : text;
};
