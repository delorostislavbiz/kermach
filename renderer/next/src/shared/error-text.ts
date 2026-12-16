// What the person reads of a failed call.
import type { UiRpc } from 'effect/ui';
import type { AdapterError } from '../adapter/errors.ts';
import { REFUSED } from '../adapter/lift.ts';

/** The text main answered. '' for a call that never reached main: 1.3.0 shows nothing then. */
export const errorText = (e: AdapterError | UiRpc.UiRpcError): string =>
  e._tag === 'Denied' ? REFUSED : e._tag === 'IpcError' && e.reason === 'answer' ? e.message : '';
