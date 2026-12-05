// Pure core (plan 7.1): the `hello` gate of protocol v1. Same decisions and wire strings as `handle()` in daemon/daemon.js.
import crypto from 'node:crypto';
import { Data, Effect } from 'effect';

export class HelloFirst extends Data.TaggedError('HelloFirst')<{}> {}
export class VersionMismatch extends Data.TaggedError('VersionMismatch')<{
  readonly got: unknown;
  readonly own: number;
}> {}
export class BadKey extends Data.TaggedError('BadKey')<{
  readonly given: boolean;
  readonly role: string;
  readonly name: string;
}> {}
export type HelloError = HelloFirst | VersionMismatch | BadKey;

export interface Hello {
  readonly role: string;
  readonly name: string;
}

/** Ключ канала из hello совпал (t275). Сверка как у приёмника хуков. */
export function keyOk(key: unknown, want: string): boolean {
  const got = Buffer.from(String(key || ''));
  const own = Buffer.from(want);
  return got.length === own.length && crypto.timingSafeEqual(got, own);
}

/** The first request of a connection: who is it, or why it is refused. */
export function readHello(msg: any, version: number, key: string): Hello | HelloError {
  if (!msg || msg.cmd !== 'hello') return new HelloFirst();
  if (msg.v !== version) return new VersionMismatch({ got: msg.v, own: version });
  const role = String(msg.role || '');
  const name = String(msg.name || '');
  if (!keyOk(msg.key, key)) return new BadKey({ given: !!msg.key, role, name });
  return { role: role || 'client', name };
}

/** The same as an Effect: the refusal is its failure. */
export function checkHello(msg: any, version: number, key: string): Effect.Effect<Hello, HelloError> {
  const who = readHello(msg, version, key);
  return '_tag' in who ? Effect.fail(who) : Effect.succeed(who);
}
