// The agents as the pages name and draw them (docs/renderer-inventory.md t325, t330), by the kind of a terminal: 'claude',
// 'codex', 'agent:<id>' for an agent of the system, 'term' for a plain terminal.
import type { Html } from 'effect/ui/html';
import { AGENT_LOGOS, type AgentLogo } from './agent-logos-data.ts';
import { drawing } from './svg.ts';

const BY = new Map(AGENT_LOGOS);
const PLACE = new Map(AGENT_LOGOS.map(([id], i) => [id, i]));
/** The agent of a terminal's kind. */
export const agentId = (kind: string): string => kind.replace(/^agent:/, '');
/** The name and the mark of an agent; undefined for one without a mark. */
export const logoOf = (kind: string): AgentLogo | undefined => BY.get(agentId(kind));
const placeOf = (kind: string): number => (kind === 'term' ? 2e6 : (PLACE.get(agentId(kind)) ?? 1e6));
/** The order kinds are shown in: the marks' own, then the agents without one by name, a plain terminal last. */
export const byKind = (a: string, b: string): number => placeOf(a) - placeOf(b) || a.localeCompare(b);
/** The mark of an agent as elements of a view. */
export const logoView = <M>(h: Html.H<M>, logo: AgentLogo) => drawing(h, logo.markup);
