// The commands of the program itself (the group `app` of the contract).
import { UiRpc } from 'effect/ui';
import { AppClient, AppUi } from './clients.ts';

/**
 * "Stop all" (t147): the daemon with every tab, then the program. If an agent works or waits, main asks the person first.
 * true: it is stopping, the window closes soon; false: the person said no.
 */
export class AppStopAll extends UiRpc.CommandService<AppStopAll>()('kermach/AppStopAll', {
  group: AppUi,
  client: AppClient,
  tag: 'app:stop-all',
}) {}
