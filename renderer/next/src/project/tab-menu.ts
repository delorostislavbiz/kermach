// The menu of a tab (docs/renderer-inventory.md P17, §7.2 N1), from renderer/project-page.js `tabMenu`, `kbdClose`,
// `ctxShort` and `HAND_KINDS`: the items for a tab, in the legacy order, with the ids `menu.item[data-id]` has. What an
// item does is in tab-act.ts.
// - A page tab (request 16) has "Colour and icon" when its plugin gives `look`, and "Close tab". An "Error" tab (its sid
//   begins with "-") has neither the look nor the name.
// - "Main tab" needs the plugin "Roadmap" and "Hand over" the plugin "History" (requests 16 and 18): `where` says whether
//   they are on. Until then the page gives false, and the items are not drawn.
import { ctxShort } from '../shared/ctx-win.ts';
import type { Translator } from '../shared/i18n.ts';
import type { MenuEntry } from '../shared/menu.ts';

/** What the items of a tab depend on. */
export type MenuTab = {
  readonly sid: string;
  readonly kind: string;
  readonly runs: string;
  readonly alive: boolean;
  readonly warm: boolean;
  readonly ctxWin: string;
  readonly card: boolean;
  /** A page tab, and whether its plugin gives it a look. */
  readonly page?: { readonly look: boolean };
};
/** What the window has around the tab: the plugins on, the main tab, the keys of a Mac. */
export type MenuWhere = {
  readonly roadmap: boolean;
  readonly history: boolean;
  readonly main: string;
  readonly mac: boolean;
};
export { ctxShort };
export const NO_PLUGINS = { roadmap: false, history: false, main: '' } as const;

/** The kinds of tab whose conversation the plugin "History" reads (t1475, plugins/history/handoff.js OF_KIND). */
export const HAND_KINDS: readonly string[] = ['claude', 'codex', 'agent:grok', 'agent:antigravity'];

/** The key of "Close" (t739): Ctrl is Strg in German, from the dictionary; a Mac has its signs. */
export const kbdClose = (t: Translator['t'], mac: boolean): string =>
  mac ? '⇧⌘W' : t('page.kbdClose', 'Ctrl+Shift+W');

/** The items of the menu of `tab`. */
export const tabMenuItems = (t: Translator['t'], tab: MenuTab, where: MenuWhere): MenuEntry[] => {
  const close = kbdClose(t, where.mac);
  if (tab.page) {
    return [
      ...(tab.page.look ? [{ id: 'look', label: t('page.cvetIZnachok', 'Color and icon'), icon: 'palette' }] : []),
      { id: 'close', label: t('page.zakrytVkladku', 'Close tab'), icon: 'trash', danger: true, kbd: close },
    ];
  }
  const onlyPage = tab.sid.startsWith('-');
  // t1485: for a live agent tab; the mark is held by "Roadmap".
  const canMain = !onlyPage && tab.alive && tab.kind !== 'shell' && where.roadmap;
  // t1475: for a tab whose conversation "History" reads.
  const canHand = !onlyPage && HAND_KINDS.includes(tab.runs || tab.kind) && where.history;
  const claude = tab.kind === 'claude';
  return [
    ...(onlyPage
      ? []
      : [
          { id: 'look', label: t('page.cvetIZnachok', 'Color and icon'), icon: 'palette' },
          { id: 'rename', label: t('common.rename', 'Rename'), icon: 'pen', kbd: 'F2' },
          '-' as const,
        ]),
    ...(canMain
      ? [
          tab.sid === where.main
            ? { id: 'unmain', label: t('page.unmainTab', 'Remove the “Main” mark'), icon: 'close' }
            : { id: 'main', label: t('page.setMainTab', 'Main tab: card messages go here'), icon: 'check' },
        ]
      : []),
    // d307: a live tab goes to the background: it works on and is not in the way on the strip.
    ...(onlyPage || !tab.alive ? [] : [{ id: 'hide', label: t('page.hideTab', 'Hide to background'), icon: 'down' }]),
    // t1795, t2029: a live Claude, or a terminal where claude was started by hand; one that is on can be turned off.
    ...(!onlyPage && tab.alive && (claude || tab.runs === 'claude' || tab.warm)
      ? [
          {
            id: 'warm',
            label: tab.warm ? t('page.warmOff', 'Cache warm-up: turn off') : t('page.warmOn', 'Cache warm-up: turn on'),
            icon: tab.warm ? 'check' : 'sun',
          },
        ]
      : []),
    ...(canHand ? [{ id: 'handoff', label: t('page.handoffTab', 'Hand off to another agent…'), icon: 'bot' }] : []),
    // t2081: a live Claude; grey for the tab of a card, whose window "Roadmap" sets.
    ...(!onlyPage && tab.alive && claude
      ? [
          tab.card
            ? {
                id: 'ctx',
                label: t('page.ctxCardItem', 'Context window: fixed for card tabs'),
                icon: 'layers',
                disabled: true,
              }
            : {
                id: 'ctx',
                label: tab.ctxWin
                  ? t('page.ctxItemN', 'Context window: {n}…', { n: ctxShort(t, tab.ctxWin) })
                  : t('page.ctxItem', 'Context window…'),
                icon: 'layers',
              },
        ]
      : []),
    { id: 'close', label: t('page.zakrytTerminal', 'Close terminal'), icon: 'trash', danger: true, kbd: close },
  ];
};
