// A project in the view "Tiles" (docs/renderer-inventory.md W3): the tile with a path (t2171) in the looks Kermach and
// Termius Dark, the older one with a colour stripe in the other themes (t27). The states are icons with a number.
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { ProjectArt, safeColor } from '../shared/icons.ts';
import { isNewLook } from '../shared/look.ts';
import { TESTID } from '../shared/testids.ts';
import { failedOf, needOf, type Project } from './feed.ts';
import { agents, pathParts, states, tileBackground, waitBadge, type Draw } from './parts.ts';

/** `open`: what a click on the tile says (W9). */
export const tile = <M>(h: Html.H<M>, d: Draw, p: Project, open: View.Handler<M, any>) => {
  const now = isNewLook(d.look);
  const color = safeColor(p.color);
  const art = ProjectArt(h, {
    key: p.id,
    props: { icon: p.icon, image: p.image, color: p.color, size: now ? 16 : 20 },
  });
  const name = h.div.class('n').children(p.name);
  const badge = waitBadge(h, d, p.id);
  const who = h.div.class('sub').children(agents(h, d, p.id));
  const what = h.div.class('bot').children(...states(h, d, p.id, true), tileBackground(h, d, p.id));
  return h.div
    .key(p.id)
    .class(
      'tile',
      now && 'ktile',
      needOf(d.list, p.id) > 0 && 'need',
      now && failedOf(d.list, p.id) && 'err',
      p.id === d.kb && 'kb',
    )
    .on('click', open)
    .style({ '--c': color })
    .attrs({ 'data-testid': TESTID.projectsRow, 'data-id': p.id, title: p.path })
    .children(
      now
        ? [
            h.div
              .class('top')
              .children(
                h.div.class('tpic').children(h.div.class('strip').style({ background: color }), art),
                name,
                badge,
              ),
            h.div.class('tpath').children(...pathParts(h, p.path)),
            h.div.class('tline').children(who, what),
          ]
        : [h.div.class('top').children(art, name, badge), who, what],
    );
};
