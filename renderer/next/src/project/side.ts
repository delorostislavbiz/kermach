// The left panel of the project window (docs/renderer-inventory.md P5), from renderer/index.html #side: "+ New tab", which
// opens the menu "+", and "Hide sidebar" (side-prefs.ts) at the top, the list of the tabs (tab-list.ts), the place of the
// plugins' rows (#sideFoot, plugins/places.ts), which nobody sees and the header reads, and the section "Projects" (rail.ts).
// The head "Terminals", "+ Claude", "+ Codex", "+ Shell" and the second "Settings" went with 1.5.0: no theme showed them.
// The ids and classes are those of the legacy page: its style sheets and the plugins know the panel by them.
import type { Mount } from 'effect/ui';
import { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';
import { lucide } from '../shared/icons.ts';
import { TESTID } from '../shared/testids.ts';
import type { railView } from './rail.ts';
import { tabList, type TabListProps } from './tab-list.ts';

/** An icon of the legacy markup: a 24 by 24 drawing in the colour of the text. */
export const lineIcon = <M>(h: Html.H<M>, size: number, width: string) =>
  h.el('svg').attrs({
    width: String(size),
    height: String(size),
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': width,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });
/** The drawing of "Hide sidebar" and "Show sidebar". */
export const panelIcon = <M>(h: Html.H<M>) =>
  lineIcon(h, 16, '1.8').children(
    h.el('rect').attrs({ x: '3.5', y: '4.5', width: '17', height: '15', rx: '3' }),
    h.el('path').attrs({ d: 'M9.5 4.5v15' }),
  );
/** "+ New tab": the root measures it, for the place of the menu of a companion's agent (P30). */
export const NewTabRef = Html.ref('ProjectNewTab', 'button');

export type SideProps<M> = {
  readonly tr: Translator;
  /** "+ New tab" was pressed, by a key or not; its menu is open. */
  readonly newTab: (keys: boolean) => M;
  readonly newTabOpen: boolean;
  /** "Hide sidebar" was pressed (P3). */
  readonly hide: M;
  /** The tabs of #list. */
  readonly tabs: TabListProps<M>;
  /** The mount of #sideFoot, the place of the plugins' rows (nav.ts `SideRows`). */
  readonly foot: Mount.Issued<M, never, HTMLElement, any>;
  /** The section "Projects" (rail.ts). */
  readonly projects: ReturnType<typeof railView<M>>;
};

export const side = <M>(h: Html.H<M>, { tr, newTab, newTabOpen, hide, tabs, foot, projects }: SideProps<M>) => {
  const { t } = tr;
  return h.div.id('side').children(
    h.div.id('sideTop').children(
      h.button
        .id('newTab')
        .ref(NewTabRef)
        .class(newTabOpen && 'open')
        .on('click', ({ clickCount }) => newTab(clickCount === 0))
        .on('keydown', ({ key }) => (key === 'ArrowDown' ? newTab(true) : undefined), { preventDefault: true })
        .attrs({
          type: 'button',
          title: t('page.novayaVkladka', 'New tab'),
          'aria-haspopup': 'menu',
          'aria-expanded': newTabOpen ? 'true' : 'false',
          'data-testid': TESTID.projectNewTab,
        })
        .children(lucide(h, 'plus'), h.span.id('newTabTx').children(t('page.novayaVkladka', 'New tab'))),
      h.div.id('sideHide').attr('title', t('page.skrytPanel', 'Hide sidebar')).on('click', hide).children(panelIcon(h)),
    ),
    tabList(h, tabs),
    h.div.id('sideFoot').onMount(foot),
    projects,
  );
};
