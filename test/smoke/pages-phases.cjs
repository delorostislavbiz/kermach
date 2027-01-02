// The phases of run-pages.cjs in their order. `after` is the phase whose data folder or file a phase takes: the two go in
// one start of the runner. run-pages.cjs starts no phase that is not here, and legs.cjs holds the legs of CI against this list.
'use strict';

/** @type {{ name: string, after?: string }[]} */
const PHASES = [
  { name: 'next' },
  { name: 'look' },
  { name: 'dialogs' },
  { name: 'settings' },
  { name: 'list' },
  { name: 'side' },
  { name: 'menu' },
  { name: 'term' },
  { name: 'project' },
  { name: 'live-site' },
  { name: 'live-refused' },
  { name: 'own' },
  { name: 'browser' },
  { name: 'agent' },
  { name: 'views' },
  { name: 'restart' },
  { name: 'step-kermach' },
  { name: 'step-none' },
  { name: 'empty' },
  { name: 'hide' },
  { name: 'rename' },
  { name: 'ends' },
  { name: 'more' },
  { name: 'error' },
  { name: 'order' },
  { name: 'marks' },
  { name: 'parts' },
  { name: 'seed' },
  { name: 'upgrade', after: 'seed' },
  { name: 'windows' },
  { name: 'plugin-pages' },
  { name: 'trust' },
  { name: 'eight' },
];

/**
 * The phases that SMOKE_ONLY asks for: beginnings of names by commas; empty is every phase.
 * @param {string} only @param {{ name: string }[]} [phases]
 * @returns {{ names: string[], unknown: string[] }} `unknown`: the beginnings that no phase has
 */
function pick(only, phases = PHASES) {
  const asked = only.split(',').filter(Boolean);
  const names = phases.map((p) => p.name);
  return {
    names: asked.length ? names.filter((n) => asked.some((a) => n.startsWith(a))) : names,
    unknown: asked.filter((a) => !names.some((n) => n.startsWith(a))),
  };
}

module.exports = { PHASES, pick };
