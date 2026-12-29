// The row above the terminals (docs/renderer-inventory.md P11), from renderer/index.html #tabrow and
// renderer/project-page.js `paintFrame`: "Show sidebar", the line of the open tab (a colour dot, the name, "· state"),
// the strip of the tabs, "+", "Layout: single ▾", the place of the right panel's button, "…" and "Browser".
// The strip is strip.ts; "+" opens the menu "+" (plus.ts), "Layout" the menu of the layouts (layout-view.ts).
// "…" opens the menu of the tab on the screen under it, as a right click (P17); it stays pressed while the menu or its
// dialog is open. "in background: N" stands after "Layout" (P23, background.ts).
import { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';
import { isState, stateWord, type StateName } from '../shared/states.ts';
import { sign } from '../shared/sign.ts';
import { bgButton } from './background.ts';
import { lineIcon, panelIcon, plusIcon } from './side.ts';
import { strip, type StripProps } from './strip.ts';
import { type Need, needOf } from '../../../../main/tab-need.ts';
import type { Bg, Pane } from './tabs.ts';

/** The state of a tab as its words say it (project-page.js `stateOf`); '' none. */
export const stateOf = (p: Pane): StateName | '' =>
  p.failed
    ? 'failed'
    : p.lost
      ? 'lost'
      : p.connecting
        ? ''
        : !p.alive
          ? p.state === 'error'
            ? 'error'
            : 'exited'
          : isState(p.state)
            ? p.state
            : '';

/**
 * Whether a tab needs the person, by the one rule of the program (main/tab-need.ts). A lost link changes nothing: the
 * state is the last one known. A page needs nobody.
 */
export const paneNeed = (p: Pane): Need =>
  p.page || p.connecting ? 'quiet' : needOf(p.alive || p.failed || p.state === 'error' ? p : { ...p, state: 'exited' });

/** The colour of a tab: Codex keeps its own colour when it has the one of Claude's kind (project-page.js `tabColor`). */
export const tabColor = (p: Pane): string =>
  (p.kind === 'codex' || p.runs === 'codex') && p.color.toUpperCase() === '#ECA855' ? '#9B7BEA' : p.color;

/** "…": the root measures it, for the place of the menu. */
export const TabMore = Html.ref('ProjectTabMore', 'div');
/** "+": the root measures it, for the place of the menu of a companion's agent (P30). */
export const PlusRef = Html.ref('ProjectPlusRef', 'div');

/** The names of the layouts (project-page.js `LAYOUT_NAMES`). */
export const layoutName = ({ t }: Translator, kind: string): string =>
  ({
    one: t('layout.one', 'Single'),
    cols2: t('layout.cols2', '2 columns'),
    cols3: t('layout.cols3', '3 columns'),
    one2: t('layout.one2', '1 + 2'),
    grid4: t('layout.grid4', '2×2'),
  })[kind] ?? '';

export type TabRowProps<M> = {
  readonly tr: Translator;
  /** The tab on the screen. */
  readonly open: Pane | undefined;
  /** The kind of the layout; `one` until the layouts are here. */
  readonly layout: string;
  /** "+" was pressed; the menu "+" is open from it. */
  readonly plus: M;
  readonly plusOpen: boolean;
  /** "…" was pressed; the menu of the tab is open from it. */
  readonly more: M;
  readonly moreOpen: boolean;
  /** The button "Layout" is pressed, and whether its menu is open. */
  readonly onLayout: M;
  readonly layoutOpen: boolean;
  /** A press of the button "Browser" (B12); absent: the plugin has no item in "+", and the button is hidden. */
  readonly browser?: M | undefined;
  /** "Show sidebar" was pressed (P3). */
  readonly showSide: M;
  /** The button "Panel" (P9): shown while the panel is closed and has tabs; the copy of the "N waiting" icon on it; their presses. */
  readonly rightShow: boolean;
  readonly rightBadge: { readonly text: string; readonly title: string } | null;
  readonly onRightShow: M;
  readonly onBadge: M;
  /** The tabs of #tabs. */
  readonly tabs: StripProps<M>;
  /** "in background: N" (background.ts), after "Layout"; absent: none. */
  readonly bg?: { readonly rows: readonly Bg[]; readonly open: boolean; readonly press: M };
};

export const tabrow = <M>(
  h: Html.H<M>,
  {
    tr,
    open,
    layout,
    plus,
    plusOpen,
    onLayout,
    layoutOpen,
    more,
    moreOpen,
    showSide,
    browser: button,
    rightShow,
    rightBadge,
    onRightShow,
    onBadge,
    tabs,
    bg,
  }: TabRowProps<M>,
) => {
  const { t } = tr;
  const state = open ? stateOf(open) : '';
  const tb = h.div
    .id('tbBrowser')
    .attr('title', t('browser.brauzer', 'Browser'))
    .attr('hidden', button === undefined ? '' : undefined)
    .children(
      lineIcon(h, 17, '1.8').children(
        h.el('circle').attrs({ cx: '12', cy: '12', r: '9' }),
        h.el('path').attrs({ d: 'M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18' }),
      ),
    );
  return h.div.id('tabrow').children(
    h.div
      .id('sideShow')
      .attr('title', t('page.pokazatPanel', 'Show sidebar'))
      .on('click', showSide)
      .children(panelIcon(h)),
    h.div
      .id('curTab')
      .children(
        ...(open
          ? [
              h.i.style({ background: tabColor(open) }),
              h.b.children(open.title),
              ...(state ? [h.span.children(`· ${stateWord(tr, state)}`)] : []),
            ]
          : []),
      ),
    strip(h, tabs),
    h.div
      .id('plus')
      .ref(PlusRef)
      .class(plusOpen && 'open')
      .attr('title', t('page.novayaVkladka', 'New tab'))
      .on('click', plus)
      .children(plusIcon(h, 14)),
    h.div
      .id('layoutBtn')
      .class(layoutOpen && 'open')
      .attr('title', t('layout.title', 'Layout'))
      .on('click', onLayout)
      .children(
        h
          .el('svg')
          .attrs({
            width: '15',
            height: '15',
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': '2',
            'stroke-linejoin': 'round',
          })
          .children(
            h.el('rect').attrs({ x: '3', y: '4', width: '18', height: '16', rx: '2' }),
            h.el('path').attrs({ d: 'M12 4v16' }),
          ),
        h.span
          .class('lt')
          .children(
            `${t('layout.title', 'Layout')}: ${layoutName(tr, layout).toLowerCase()}`,
            sign(h, 'chevD', 9, ' margin-left: 5px;'),
          ),
      ),
    ...(bg ? [bgButton(h, { tr, ...bg })] : []),
    h.div
      .id('rightShow')
      .attr('hidden', rightShow ? undefined : '')
      .attr('title', t('page.rightShowTitle', 'Open the right panel: Roadmap, Files, History, Git'))
      .on('click', onRightShow)
      .children(
        t('page.rightShow', 'Panel'),
        rightBadge
          ? h.span
              .class('wn')
              .attr('title', rightBadge.title)
              .style({
                marginLeft: '6px',
                minWidth: '16px',
                height: '16px',
                padding: '0 5px',
                boxSizing: 'border-box',
                borderRadius: '8px',
                background: 'var(--wait-badge)',
                color: '#111',
                fontSize: '10.5px',
                fontWeight: '600',
                lineHeight: '16px',
                textAlign: 'center',
                cursor: 'pointer',
              })
              .on('click', onBadge)
              .children(rightBadge.text)
          : null,
      ),
    h.div
      .id('tabMore')
      .class(moreOpen && 'open')
      .ref(TabMore)
      .attr('title', t('page.more', 'More'))
      .on('click', more)
      .children(sign(h, 'more', 16)),
    button === undefined ? tb : tb.on('click', button),
  );
};
