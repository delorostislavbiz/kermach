// What the plugins "Browser" and "Markdown" put on the window for the links of a terminal (docs/renderer-design.md §6.3,
// docs/renderer-inventory.md X8, X9). Read where the legacy terminal reads them, at each click. The project page loads the
// built-in plugins since request 16 of S7; the browser's window part comes with request 16b, so until then an address goes
// to the system browser, as with "Browser" off.
import type { Openers } from './open-link.ts';

type OfPlugins = {
  readonly KermachBrowserOpen?: Openers['tab'];
  readonly KermachMarkdownOpen?: Openers['doc'];
  /** The choice of the plugin that is off. */
  readonly KermachMarkdownOff?: Openers['doc'];
  readonly KermachMarkdownHas?: Openers['hasDoc'];
};

export const pluginOpeners = (): Openers => {
  const w: OfPlugins = window as Window & OfPlugins;
  return {
    tab: w.KermachBrowserOpen,
    doc: w.KermachMarkdownOpen ?? w.KermachMarkdownOff,
    hasDoc: w.KermachMarkdownHas,
  };
};
