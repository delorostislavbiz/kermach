// Whether the folder of a project is trusted (main/trust-ask.ts), and the answer of the person. A window sends the number of
// the question main gave it, never a path; what a refusal is about it reads from the fields of the refusal, not from its text.
import { Option, Schema } from 'effect';
import { Command, UiRpc } from 'effect/ui';
import { TrustView } from '../../../../contract/shapes.ts';
import { ProjectsClient, ProjectsUi } from './clients.ts';

const projects = { group: ProjectsUi, client: ProjectsClient } as const;

/** The folder of the window's own project. Main tells every project window of an answer with `project:changed`. */
export class TrustLook extends UiRpc.QueryService<TrustLook>()('kermach/TrustLook', {
  ...projects,
  tag: 'trust:look',
  args: {},
  request: () => ({ payload: [] as const }),
  staleTime: 'Infinity',
  reactivityKeys: () => ['project'],
}) {}
/** The folder of a project of the list, by its id: the Projects window asks each time, as the other questions of a menu. */
export class TrustOf extends UiRpc.CommandService<TrustOf>()('kermach/TrustOf', { ...projects, tag: 'trust:look' }) {}
/** Asks main once more: the server of a network folder may be back. */
export class TrustAgain extends Command.Service<TrustAgain>()('kermach/TrustAgain', {}) {
  static readonly layer = this.toLayer(() => TrustLook.invalidate());
}
/** The answer to the question of this number: the state after it, or a new question when the folder is another by now. */
export class TrustAnswer extends UiRpc.CommandService<TrustAnswer>()('kermach/TrustAnswer', {
  ...projects,
  tag: 'trust:answer',
}) {}

export { TrustView };
export type TrustState = typeof TrustView.Type;
const isView = Schema.decodeUnknownOption(TrustView);
/**
 * The question in a refusal: `{ code: 'UNTRUSTED', trust }`, main's answer itself or the detail of its error. Null for any
 * other answer, and for a folder where an answer of the person changes nothing (no number).
 */
export const questionIn = (answer: unknown): TrustState | null => {
  if (typeof answer !== 'object' || answer === null || Reflect.get(answer, 'code') !== 'UNTRUSTED') return null;
  const view = Option.getOrNull(isView(Reflect.get(answer, 'trust')));
  return view?.ask ? view : null;
};
