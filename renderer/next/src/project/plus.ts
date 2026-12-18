// The menu "+" and the empty window (docs/renderer-inventory.md P27, P28), as far as the frame of the project window
// needs them: the markup of renderer/index.html #adds and #empty. The menu is hidden by its style sheet until it is open,
// the empty window by `hidden`. What they do, and the icons of the items, are request 9 of S7.
import type { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';

/** The items of the menu "+": their ids and the icon and colour each is drawn with. */
export const adds = <M>(h: Html.H<M>, { t }: Translator) => {
  const item = (id: string, icon: string, color: string | null, label: string) =>
    h.div
      .class('item')
      .id(id)
      .attrs({ 'data-icon': icon, ...(color && { 'data-color': color }) })
      .children(label);
  return h.div
    .id('adds')
    .children(
      item('addClaude', 'bot', '#2091F6', 'Claude'),
      item('addCodex', 'cpu', '#9B7BEA', 'Codex'),
      item('addShell', 'terminal', '#8D91A5', t('page.terminal', 'Terminal')),
      h.div.class('sep').id('addsSep').attr('hidden', ''),
      item('addAgents', 'bot', '#2091F6', t('page.agenty', 'Agents')).attr('hidden', ''),
      h.div.id('addsAgents').attr('hidden', ''),
      h.div.class('sep').id('addsDlgSep'),
      item('addAgentsDlg', 'gear', null, t('page.agentsDlg', 'Agents…')),
    );
};

/** The empty window (t360): the question and the buttons, which are the items of the menu "+". */
export const empty = <M>(h: Html.H<M>, { t }: Translator) =>
  h.div
    .id('empty')
    .attr('hidden', '')
    .children(
      h.div.class('ask').children(t('page.chtoZapustit', 'What to start?')),
      h.div.class('btns').id('emptyBtns'),
    );
