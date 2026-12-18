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

/** The update of the program (main/update.js), S24. The answers carry more than the contract says (the version, whether the file is there), so the window reads them as they come. */
export class UpdateCheck extends UiRpc.CommandService<UpdateCheck>()('kermach/UpdateCheck', {
  group: AppUi,
  client: AppClient,
  tag: 'update:check',
}) {}
/** The download of the file; its progress is the event `update:progress`. `{ ok: true }`, or `{ error: 'cancel' | 'busy' | 'digest' | … }`. */
export class UpdateDownload extends UiRpc.CommandService<UpdateDownload>()('kermach/UpdateDownload', {
  group: AppUi,
  client: AppClient,
  tag: 'update:download',
}) {}
/** Cancels the download that runs; main does not touch one that another window asked for, nor an install that runs (t1648). */
export class UpdateCancel extends UiRpc.CommandService<UpdateCancel>()('kermach/UpdateCancel', {
  group: AppUi,
  client: AppClient,
  tag: 'update:cancel',
}) {}
export class UpdateInstall extends UiRpc.CommandService<UpdateInstall>()('kermach/UpdateInstall', {
  group: AppUi,
  client: AppClient,
  tag: 'update:install',
}) {}
/** The release page in the browser of the system. */
export class UpdateOpen extends UiRpc.CommandService<UpdateOpen>()('kermach/UpdateOpen', {
  group: AppUi,
  client: AppClient,
  tag: 'update:open',
}) {}

/** '' or the kind an empty project window starts by itself (KERMACH_AUTOSTART). Asked once, when the window has no tab. */
export class AppAutostart extends UiRpc.CommandService<AppAutostart>()('kermach/AppAutostart', {
  group: AppUi,
  client: AppClient,
  tag: 'app:autostart',
}) {}
