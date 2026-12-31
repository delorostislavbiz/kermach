// The tab strip of the right panel (docs/renderer-inventory.md P9), from renderer/project-page.js `paintR`:
// the tabs "Roadmap / Files / History / Git" of the rows of the plugins, "...", the spacer, "Expand" and "Close".
// The step of the squeeze (right.ts `fit`) is only drawn here: the classes of #rtabs and the padding of the tabs;
// the captions of an ellipsis get their title. The icons are never squeezed.
import { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';
import { sign } from '../shared/sign.ts';
import { type Badge, type Rows, type Squeeze } from './right.ts';

/** "...": the root measures it, for the place of its menu. */
export const RightMore = Html.ref('ProjectRightMore', 'div');

/** The caption of a tab: the text of its row; Git is named by the page, and a row without text has the page's word. */
export const captionOf = ({ t }: Translator, op: string, text: string): string => {
  switch (op) {
    case 'plugin-roadmap':
      return text || t('page.rtRoadmap', 'Roadmap');
    case 'plugin-files':
      return text || t('page.rtFiles', 'Files');
    case 'plugin-history':
      return text || t('page.rtHistory', 'History');
    case 'plugin-git':
      return t('page.rtGit', 'Git');
    default:
      return text;
  }
};

/** What the strip draws, as one text: the key of its markup for the measure of the mount (the language and the captions). */
export const stripSig = (tr: Translator, rows: Rows, wide: boolean): string =>
  JSON.stringify([
    rows.tabs.map((x) => [x.op, captionOf(tr, x.op, x.text), x.on]),
    rows.badge,
    wide,
    tr.t('page.more', 'More'),
  ]);

export type StripProps<M> = {
  readonly tr: Translator;
  readonly rows: Rows;
  readonly wide: boolean;
  readonly step: Squeeze;
  readonly tab: (op: string) => M;
  readonly more: M;
  readonly toggle: M;
  readonly close: M;
  readonly badge: M;
};

/** The look of "N waiting" on the tab "History" and on the button "Panel". */
export const waitBadge = {
  marginLeft: '6px',
  minWidth: '1.125rem',
  height: '1.125rem',
  padding: '0 5px',
  boxSizing: 'border-box',
  borderRadius: '0.5625rem',
  background: 'var(--wait-badge)',
  color: '#111',
  fontSize: '0.8125rem',
  fontWeight: '600',
  lineHeight: '1.125rem',
  textAlign: 'center',
  cursor: 'pointer',
};

const badgeOf = <M>(h: Html.H<M>, badge: Badge, press: M) =>
  h.span.class('wn').attr('title', badge.title).style(waitBadge).on('click', press).children(badge.text);

export const rightStrip = <M>(h: Html.H<M>, p: StripProps<M>) => {
  const { t } = p.tr;
  return [
    ...p.rows.tabs.map((x) => {
      const caption = captionOf(p.tr, x.op, x.text);
      return h.div
        .key(x.op)
        .attr('data-op', x.op)
        .class(x.on && 'on')
        .attr('title', p.step.ellipsis ? caption : undefined)
        .on('click', p.tab(x.op))
        .children(
          h.span.class('cap').children(caption),
          x.op === 'plugin-history' && p.rows.badge ? badgeOf(h, p.rows.badge, p.badge) : null,
        );
    }),
    h.div
      .key('more')
      .class('ic')
      .attr('data-act', 'more')
      .attr('title', t('page.more', 'More'))
      .ref(RightMore)
      .on('click', p.more)
      .children(sign(h, 'more', 16)),
    h.div.key('sp').class('sp'),
    h.div
      .key('wide')
      .class('ic')
      .attr('data-act', 'wide')
      .attr('title', p.wide ? t('page.rtNarrow', 'Collapse the panel') : t('common.maximize', 'Expand'))
      .on('click', p.toggle)
      .children(sign(h, p.wide ? 'narrow' : 'wide', 16)),
    h.div
      .key('close')
      .class('ic')
      .attr('data-act', 'close')
      .attr('title', t('common.close', 'Close'))
      .on('click', p.close)
      .children(sign(h, 'x', 16)),
  ];
};
