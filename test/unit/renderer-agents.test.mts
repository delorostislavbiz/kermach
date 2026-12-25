// The marks of the agents on the new pages (renderer/next/src/shared/agents.ts) are the recorded ones of the legacy pages: the
// same agents in the same order, the same names, and every element and attribute of the drawing reaches the view.
import { describe, expect, it } from 'vite-plus/test';
import { AGENT_LOGOS } from '../../renderer/next/src/shared/agent-logos-data.ts';
import { agentId, byKind, logoOf } from '../../renderer/next/src/shared/agents.ts';
import { nodesOf, type SvgNode } from '../../renderer/next/src/shared/svg.ts';
import { digest, recorded } from './legacy-record.mts';

describe('the marks of the agents', () => {
  // The order of the marks is the order of the agents in the program. A drawing is kept by its digest.
  const record = recorded('agent-marks');
  it('are the recorded ones: the agents, their order, names and drawings', () => {
    record.sameAll({ marks: AGENT_LOGOS.map(([id, l]) => [id, l.title, digest(l.markup)]) });
  });

  it('lose nothing on the way to the view', () => {
    const tags = (nodes: readonly SvgNode[]): number =>
      nodes.reduce((n, x) => n + 1 + Object.keys(x.attrs).length + tags(x.children), 0);
    for (const [id, { markup }] of AGENT_LOGOS) {
      const open = markup.match(/<[a-zA-Z]+/g)?.length ?? 0;
      const attrs = markup.match(/\s[\w:-]+="/g)?.length ?? 0;
      expect(tags(nodesOf(markup)), id).toBe(open + attrs);
    }
  });

  it('the kinds of terminals: the order of the marks, then the unknown agents by name, a plain terminal last', () => {
    const kinds = ['term', 'agent:zzz', 'agent:grok', 'codex', 'agent:aaa', 'claude'];
    expect(kinds.toSorted(byKind)).toEqual(['claude', 'codex', 'agent:grok', 'agent:aaa', 'agent:zzz', 'term']);
    expect([logoOf('agent:grok')?.title, logoOf('term'), agentId('agent:aaa')]).toEqual(['Grok', undefined, 'aaa']);
  });
});
