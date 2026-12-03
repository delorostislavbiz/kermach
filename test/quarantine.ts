// Flake policy (plan 03 §4) for the tests run by Vite+: a scenario listed in test/quarantine.json gets one retry.
// Use: it('name', quarantine('file.test.mts > name'), async () => { ... }). A test that is not listed gets no retry,
// so the options are empty and the test fails on its first failure. Ported checks read the same file in ported.cjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Quarantined {
  /** Ported check: "name/entry". Scenario: "file.test.mts > test name". */
  readonly id: string;
  readonly reason: string;
  /** Who looks at it and what would remove the entry. */
  readonly note: string;
  readonly since: string;
}

export const QUARANTINE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'quarantine.json');

export function readQuarantine(file = QUARANTINE_FILE): { ported: Quarantined[]; scenarios: Quarantined[] } {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { ported: j.ported ?? [], scenarios: j.scenarios ?? [] };
}

/** What is wrong with the list: an entry without a reason, a note or a date, or listed twice. Empty — the list is fine. */
export function quarantineProblems(q: { ported: Quarantined[]; scenarios: Quarantined[] }): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const e of [...q.ported, ...q.scenarios]) {
    const id = String(e?.id ?? '');
    if (!id) out.push('an entry without id');
    for (const k of ['reason', 'note', 'since'] as const)
      if (!String(e?.[k] ?? '').trim()) out.push(`${id || '?'}: no ${k}`);
    if (seen.has(id)) out.push(`${id}: listed twice`);
    seen.add(id);
  }
  return out;
}

const listed = new Set(readQuarantine().scenarios.map((e) => e.id));

/** Test options for a scenario: one retry when it is quarantined, nothing otherwise. */
export const quarantine = (id: string): { retry?: number } => (listed.has(id) ? { retry: 1 } : {});
