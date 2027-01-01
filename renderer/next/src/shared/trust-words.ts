// Why nothing is started in a folder, in one line: above the terminals (project/trust-bar.ts) and in the question
// (trust-dialog.ts).
import type { TrustState } from '../adapter/trust.ts';
import type { Translator } from './i18n.ts';

export const trustReason = (t: Translator['t'], { why }: TrustState): string =>
  why === 'offline'
    ? t('trust.barOffline', 'The server of this folder does not answer: agents and git are not started in it')
    : why === 'list'
      ? t(
          'trust.barList',
          'Kermach cannot read or write the list of trusted folders: agents and git are not started. Check that the disk is not full and restart Kermach',
        )
      : t('trust.bar', 'This folder is not trusted: agents and git are not started in it');
