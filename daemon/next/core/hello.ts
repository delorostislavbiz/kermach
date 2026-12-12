// Pure core (plan 7.1): the `hello` gate of protocol v1. Same decisions and wire strings as `handle()` in daemon/daemon.js.
import crypto from 'node:crypto';
/** Why a first request is refused. Plain records: `core/` takes nothing from Effect but `Schema`. */
export type HelloError =
  | { readonly _tag: 'HelloFirst' }
  | { readonly _tag: 'VersionMismatch'; readonly got: unknown; readonly own: number }
  | { readonly _tag: 'BadKey'; readonly given: boolean; readonly role: string; readonly name: string };

export interface Hello {
  readonly role: string;
  readonly name: string;
}

/** The channel key from hello matches (t275). The check is the same as in the hook receiver. */
export function keyOk(key: unknown, want: string): boolean {
  const got = Buffer.from(String(key || ''));
  const own = Buffer.from(want);
  return got.length === own.length && crypto.timingSafeEqual(got, own);
}

/** The first request of a connection: who is it, or why it is refused. */
export function readHello(msg: any, version: number, key: string): Hello | HelloError {
  if (!msg || msg.cmd !== 'hello') return { _tag: 'HelloFirst' };
  if (msg.v !== version) return { _tag: 'VersionMismatch', got: msg.v, own: version };
  const role = String(msg.role || '');
  const name = String(msg.name || '');
  if (!keyOk(msg.key, key)) return { _tag: 'BadKey', given: !!msg.key, role, name };
  return { role: role || 'client', name };
}
