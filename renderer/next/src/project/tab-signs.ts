// The sign of a tab and the words of its state, as the list of the tabs (tab-list.ts) and the line over the terminal
// (tabrow.ts) draw them: one drawing, so the two never say different things (plan 1.5.0 §4.3, points 3, 4 and 10).
import type { Html } from 'effect/ui/html';
import { iconView, lucide, type Own } from '../shared/icons.ts';
import type { LookValue } from '../shared/look.ts';
import { connectingSign, stateColor, stateSign } from '../shared/states.ts';
import type { RowWords } from './tab-words.ts';
import type { Pane } from './tabs.ts';

/** The states whose words stand out; in Light they take the colour of the text, the sheet does it by `data-tone`. */
const LOUD = new Set<string>(['waiting', 'error', 'failed', 'lost', 'working']);

/** The sign of a tab; a plain terminal has the one of its kind. */
export const signOf = <M>(h: Html.H<M>, look: LookValue, sign: RowWords['sign']) =>
  sign === ''
    ? lucide(h, 'terminal', 'sg')
    : sign === 'connecting'
      ? connectingSign(h, look)
      : stateSign(h, look, sign);

/** The sign of a page: the globe of a site, the sheet of a document, else the icon its plugin gave it. */
export const pageSign = <M>(h: Html.H<M>, own: Own, p: Pane) =>
  p.page?.look || p.icon === 'file'
    ? lucide(h, 'file-text', 'sg')
    : p.icon === 'globe'
      ? lucide(h, 'globe', 'sg')
      : iconView(h, own, p.icon, { size: 20, width: 2 });

/** The words of the state. */
export const wordsOf = <M>(h: Html.H<M>, look: LookValue, { sign, words }: RowWords) => {
  const line = h.div.class('st');
  if (!sign) return line;
  return line
    .attrs({
      'data-state': sign,
      ...(LOUD.has(sign) && { 'data-tone': 'loud' }),
      style: `--c:${stateColor(look, sign === 'connecting' ? 'done' : sign)}`,
    })
    .children(words);
};
