// The left panel of the project window (docs/renderer-inventory.md P5), from renderer/index.html #side: "+ New tab" and
// "Hide sidebar" at the top, the list of the terminals, the buttons "+ Claude", "+ Codex", "+ Shell", the place of the
// plugins' rows (#sideFoot) and "Settings" last.
// It is seen only in the looks Kermach and Termius Dark (renderer/ui-kermach-project.css). The ids and classes are those of
// the legacy page: its style sheets and the plugins know the panel by them.
// Here so far: the markup, the list of the tabs (tab-list.ts) with the number of the live terminals over it, "Settings",
// which opens the dialog of the window, "+ New tab", which opens the menu "+", and the buttons, which do what its items do
// (request 9). Hiding the panel is side-prefs.ts, the section "Projects" (#sideProj, before "Settings" as the legacy
// `insertBefore`) rail.ts. The place of the plugins' rows, #sideFoot, is theirs since request 16 (plugins/places.ts).
import type { Mount } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';
import { TESTID } from '../shared/testids.ts';
import { sign } from '../shared/sign.ts';
import type { railView } from './rail.ts';
import { liveCount, tabList, type TabListProps } from './tab-list.ts';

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
/** The plus of "+ Claude" and of the "+" of the strip. */
export const plusIcon = <M>(h: Html.H<M>, size: number) =>
  h
    .el('svg')
    .attrs({
      width: String(size),
      height: String(size),
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
    })
    .children(h.el('path').attrs({ d: 'M12 5v14M5 12h14' }));

export type SideProps<M> = {
  readonly tr: Translator;
  /** "Settings" was pressed. */
  readonly settings: M;
  /** "+ New tab" was pressed; the menu "+" is open from it. */
  readonly newTab: M;
  readonly newTabOpen: boolean;
  /** "+ Claude", "+ Codex", "+ Shell": the item of the menu with this id (t677). */
  readonly add: (id: string) => M;
  /** "Hide sidebar" was pressed (P3). */
  readonly hide: M;
  /** The tabs of #list. */
  readonly tabs: TabListProps<M>;
  /** The mount of #sideFoot, the place of the plugins' rows (nav.ts `SideRows`). */
  readonly foot: Mount.Issued<M, never, HTMLElement, any>;
  /** The section "Projects" (rail.ts). */
  readonly projects: ReturnType<typeof railView<M>>;
};

export const side = <M>(
  h: Html.H<M>,
  { tr, settings, newTab, newTabOpen, add: choose, hide, tabs, foot, projects }: SideProps<M>,
) => {
  const { t } = tr;
  const add = (forId: string, label: string) =>
    h.div.attr('data-for', forId).on('click', choose(forId)).children(plusIcon(h, 13), label);
  return h.div.id('side').children(
    h.div.id('sideTop').children(
      h.div
        .id('newTab')
        .class(newTabOpen && 'open')
        .on('click', newTab)
        .attrs({ title: t('page.novayaVkladka', 'New tab'), 'data-testid': TESTID.projectNewTab })
        .children(
          h.span.id('newTabTx').children(t('page.newTabBtn', '+ New tab')),
          h.span.class('dd').children(sign(h, 'chevD', 9)),
        ),
      h.div.id('sideHide').attr('title', t('page.skrytPanel', 'Hide sidebar')).on('click', hide).children(panelIcon(h)),
    ),
    h.div
      .class('cap')
      .children(t('page.terminaly', 'Terminals'), h.span.id('termCount').children(liveCount(tabs.panes, tabs.listed))),
    tabList(h, tabs),
    h.div
      .id('sideAdds')
      .children(add('addClaude', 'Claude'), add('addCodex', 'Codex'), add('addShell', t('page.shell', 'Shell'))),
    // The rows of the plugins are put at its end; "Settings" is after it, last as in the layout (t660).
    h.div.id('sideFoot').onMount(foot),
    projects,
    h.div
      .id('sideSet')
      .attr('data-testid', TESTID.projectSettings)
      .on('click', settings)
      .children(
        lineIcon(h, 16, '1.8').children(
          h.el('circle').attrs({ cx: '12', cy: '12', r: '3' }),
          h.el('path').attrs({
            d: 'M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
          }),
        ),
        t('dialogs.nastroyki', 'Settings'),
      ),
  );
};
