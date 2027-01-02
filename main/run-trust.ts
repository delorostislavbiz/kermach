// Whether a program that works for a person may start in a folder: the check command of a card, the checker agent, the agent of a
// job on credits. The answer is that of folder-trust.ts; here is the refusal in the words for the person, one for all three.
// It says nothing of the work: whoever gets it waits for the answer and writes nothing into a card or a job.
import path from 'node:path';
import { DATA_DIR } from '../daemon/protocol.js';
import type { Untrusted } from './find-program.ts';
import { automationTrust, scriptTrust, scriptTrustSoon, trustOf, trustSoon, type Trust } from './folder-trust.ts';
import * as i18n from './i18n.ts';
import { shownPath } from './shown-path.ts';

type Say = (key: string, en: string, vars?: Record<string, unknown>) => string;

let say: Say | null = null;
/** Outside of the window (a command, the process of a job) the settings are not at hand: Russian, as all these commands speak. */
function words(): Say {
  if (process.type === 'browser') return i18n.t;
  say ||= i18n.make({
    lang: () => '',
    plugins: () => [],
    pluginOn: () => false,
    log: () => {},
    ruFile: () => path.join(__dirname, '..', '..', 'plugins', 'translate', 'ru.json'),
  }).t;
  return say;
}

function refusal(dir: string, trust: Trust): Untrusted | null {
  if (trust.st === 'yes') return null;
  const t = words();
  const about = { dir: shownPath(trust.project || dir) };
  const text =
    trust.why === 'offline'
      ? t('run.trustOffline', 'nothing was started: the server of the folder {dir} does not answer', about)
      : trust.why === 'list'
        ? t(
            'run.trustList',
            'nothing was started in {dir}: Kermach cannot read or write the list of trusted folders in its data folder. Check that the disk is not full and restart Kermach',
            about,
          )
        : trust.why === 'damaged'
          ? t(
              'run.trustDamaged',
              'nothing was started: the answer about the folder {dir} cannot be read. Try again, and if that does not help, open the folder in Kermach and answer the question about it',
              about,
            )
          : t(
              'run.untrusted',
              'nothing was started: the folder {dir} is not trusted. Open it in Kermach and answer the question about it',
              about,
            );
  return Object.assign(new Error(text), { code: 'UNTRUSTED' as const, trust });
}

/** Right before the start: null if it may start. It never waits, so a server that has not been asked yet gives a refusal. */
export const refusedNow = (dir: string): Untrusted | null => refusal(dir, trustOf(DATA_DIR, dir));

/** The same for a caller that can wait: the server of a network folder is asked first, with the limit of dir-alive.ts. */
export const refused = async (dir: string): Promise<Untrusted | null> => refusal(dir, await trustSoon(DATA_DIR, dir));

/**
 * The refusal for a folder whose server is known to be silent. A folder with a "yes" of its own is trusted without asking the server,
 * but what lies in it cannot be read then.
 */
export const noServer = (dir: string): Untrusted | null =>
  refusal(dir, { st: 'broken', project: dir, top: '', why: 'offline' });

/** refusedNow for the script and the agent of an automation in the folder of its own runs; for nothing else in that folder. */
export const automationRefusedNow = (dir: string): Untrusted | null => refusal(dir, automationTrust(DATA_DIR, dir));

/** refusedNow and refused for the start of the script of an automation, dir being the folder it lies in; for nothing else in that folder. */
export const scriptRefusedNow = (id: string, dir: string): Untrusted | null =>
  refusal(dir, scriptTrust(DATA_DIR, id, dir));
export const scriptRefused = async (id: string, dir: string): Promise<Untrusted | null> =>
  refusal(dir, await scriptTrustSoon(DATA_DIR, id, dir));

/** Throws the refusal (isUntrusted of find-program.ts). */
export async function need(dir: string): Promise<void> {
  const no = await refused(dir);
  if (no) throw no;
}
