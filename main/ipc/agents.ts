// The window channels of the agents (group terminals, contract/ipc/terminals.ts): agents:list, the catalogue with
// whether each one is found now, and agents:named, the named Claude agents of the window's project (t251). An IPC
// adapter (docs/main-design.md §2.1): the sender check, the project from the sender's window, one call into
// main/agents.ts. Moved out of agents.js in Migration 04 S8, line for line.
import { part } from './adapter.ts';
import * as sender from '../sender.ts';
import type { list } from '../agents.ts';

/** What the channels call in main/agents.ts. */
export interface AgentsApp {
  listAsync(): Promise<ReturnType<typeof list>>;
  named(projectPath: string): unknown[];
}

export function serveAgents(c: { log: (m: string) => void }, app: AgentsApp): void {
  const serveTerminals = part('terminals');
  serveTerminals('agents:list', (e) => {
    if (!sender.allowed(e, 'agents:list')) return sender.refused();
    return app.listAsync().catch((err) => {
      c.log(`агенты: список не собран: ${err}`);
      return [];
    });
  });
  // Named Claude agents of this window's project (t251): [{ name, description, mode, source }].
  serveTerminals('agents:named', (e) => {
    if (!sender.allowed(e, 'agents:named')) return sender.refused();
    const p = require('../project-window').projectOf(e.sender);
    if (!p) return [];
    try {
      return app.named(p.path);
    } catch (err) {
      c.log(`агенты Claude: список не собран: ${err}`);
      return [];
    }
  });
}
