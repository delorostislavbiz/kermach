// Pure core (plan 7.1). Ported from `mergeMeta` of daemon/daemon.js, verbatim.

/**
 * meta из update — по полям (t83): у окна может быть старая копия. Поле со значением null удаляется.
 * Номера разговоров ставит демон по хукам; окно их не меняет, пока вид вкладки тот же (сменился вид — в вкладке другая программа).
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
