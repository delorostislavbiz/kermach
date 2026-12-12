// Pure core (plan 7.1). Ported from `mergeMeta` of daemon/daemon.js, verbatim.

/**
 * The meta from update is merged field by field (t83): the window may hold an old copy. A field with the value null is deleted.
 * The conversation numbers are set by the daemon from hooks; the window does not change them while the kind of the tab is the same (a changed kind means another program in the tab).
 */
export function mergeMeta(had: Record<string, any>, patch: Record<string, any>): Record<string, any> {
  const out = { ...had };
  const same = !('kind' in patch) || patch.kind === had.kind;
  for (const [k, v] of Object.entries(patch)) {
    if (same && (k === 'claudeSessionId' || k === 'codexSessionId') && had[k]) continue;
    if (v === null) delete out[k];
    else out[k] = v;
  }
  if (!same) for (const k of ['claudeSessionId', 'codexSessionId']) if (!(k in patch)) delete out[k];
  return out;
}
