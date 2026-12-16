// The bar with an error above the list (docs/renderer-inventory.md W15, t2171): the text of main's answer, and a cross that
// closes it. The sign and the place of the cross are in the style sheets of the new looks; the older themes hide the cross.
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { isNewLook } from '../shared/look.ts';
import { TESTID } from '../shared/testids.ts';
import { tinted, type Draw } from './parts.ts';

export { errorText } from '../shared/error-text.ts';

export const notice = <M>(h: Html.H<M>, d: Pick<Draw, 'tr' | 'look'>, text: string, close: View.Handler<M, any>) => {
  const label = d.tr.t('common.close', 'Close');
  return h.div
    .id('error')
    .attr('data-testid', TESTID.projectsError)
    .style({ display: !!text && (isNewLook(d.look) ? 'flex' : 'block') })
    .children(
      ...(text
        ? [
            text,
            h.button
              .id('errorX')
              .attrs({ 'data-testid': TESTID.projectsErrorClose, title: label })
              .on('click', close)
              .children(tinted(h, d, 'close', 'muted', '#8D91A5', 12)),
          ]
        : []),
    );
};
