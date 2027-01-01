// The wire of the question about a folder (main/trust-ask.ts): the state of a folder for the window, and the answer of the person.
// No path comes from a window: folderOf tells the folder by the sender, for the Projects window by the id of a project of its list.
import * as i18n from '../i18n.ts';
import * as sender from '../sender.ts';
import { answer, look } from '../trust-ask.ts';
import { part } from './adapter.ts';

const serveTrust = part('projects');

export function register(folderOf: (wc: Electron.WebContents, id: unknown) => string): void {
  serveTrust('trust:look', async (e, id) => {
    if (!sender.allowed(e, 'trust:look')) return sender.refused();
    const dir = folderOf(e.sender, id);
    return dir ? look(e.sender, dir) : { error: i18n.t('trust.noProject', 'there is no such project') };
  });
  serveTrust('trust:answer', async (e, ask, yes) => {
    if (!sender.allowed(e, 'trust:answer')) return sender.refused();
    return answer(e.sender, ask, yes);
  });
}
