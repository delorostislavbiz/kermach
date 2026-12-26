// The marks of the agents on the new pages (renderer/next/src/shared/agents.ts) are those of renderer/agent-logos.js: the same
// agents in the same order, the same names, and every element and attribute of the drawing reaches the view.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vite-plus/test';
import { AGENT_LOGOS } from '../../renderer/next/src/shared/agent-logos-data.ts';
import { agentId, byKind, logoOf } from '../../renderer/next/src/shared/agents.ts';
import { nodesOf, type SvgNode } from '../../renderer/next/src/shared/svg.ts';
import { ROOT, plain } from './legacy-page.mts';
import { digest, LEGACY_SIDE, recorded } from './legacy-record.mts';

const context: Record<string, any> = vm.createContext({});
context.window = context;
vm.runInContext(fs.readFileSync(path.join(ROOT, 'renderer', 'agent-logos.js'), 'utf8'), context);
const legacy = plain(context.AgentLogos) as {
  order: string[];
  by: Record<string, { title: string; html: string }>;
};

describe('the marks of the agents', () => {
  it('are the legacy ones, in their order', () => {
    expect(AGENT_LOGOS.map(([id, l]) => [id, l.title, l.markup])).toEqual(
      legacy.order.map((id) => [id, legacy.by[id]?.title, legacy.by[id]?.html]),
    );
    expect(Object.keys(legacy.by).toSorted()).toEqual(legacy.order.toSorted());
  });

  // The order of the marks is the order of the agents in the program. A drawing is kept by its digest.
  const record = recorded('agent-marks');
  it(`${LEGACY_SIDE}: the recorded marks are those of renderer/agent-logos.js`, () => {
    record.legacy({ marks: legacy.order.map((id) => [id, legacy.by[id]!.title, digest(legacy.by[id]!.html)]) });
  });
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
