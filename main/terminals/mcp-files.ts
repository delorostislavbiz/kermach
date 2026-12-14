// The MCP servers files of the tabs (t1322, t1342, t1353): who holds each one, and its deletion when nobody does. The
// launch spec (launch-spec.ts) writes the file through its port; this part keeps the holders in mcpFiles (state.ts) and
// removes the file from the disk. Moved out of launch-spec.ts in Migration 04 part B, line for line, so that the spec
// is pure.
import fs from 'node:fs';
import { state, mcpFiles } from './state.ts';

/** Deletes the file if no terminal holds it. */
export function mcpDrop(file: string) {
  if (!file || [...mcpFiles.values()].includes(file)) return;
  try {
    fs.rmSync(file, { force: true });
  } catch (e) {
    if (state.ctx) state.ctx.log(`файл MCP-серверов ${file} не удалён: ${(e as any).message || e}`);
  }
}
/** A terminal exited: its MCP servers file is no longer needed. */
export function mcpRelease(sid: string) {
  const file = mcpFiles.get(sid);
  if (!file) return;
  mcpFiles.delete(sid);
  mcpDrop(file);
}
/**
 * A file holder for the launch period (t1353): checkExtra has already written the file, but there is no terminal yet. Without a holder the exit of a neighbour
 * with the same list would delete the file, and claude would start without MCP. The key does not look like a sid; mcpRelease removes it:
 * after mcpFiles.set(s.sid) the file stays, and without a terminal it is deleted. @returns the key or ''
 */
export function mcpHold(file: string): string {
  if (!file) return '';
  const key = `запуск:${++state.mcpSeq}`;
  mcpFiles.set(key, file);
  return key;
}
