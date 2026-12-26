// The phases of run-pages.cjs in their order. `after` is the phase whose data folder or file a phase takes: the two go in
// one start of the runner. run-pages.cjs starts no phase that is not here, and legs.cjs holds the legs of CI against this list.
'use strict';

/** @type {{ name: string, after?: string }[]} */
const PHASES = [
  { name: 'next' },
  { name: 'mixed' },
  { name: 'after', after: 'mixed' },
  { name: 'look' },
  { name: 'dialogs' },
  { name: 'settings' },
  { name: 'list-old' },
  { name: 'list-new', after: 'list-old' },
  { name: 'side-old' },
  { name: 'side-new', after: 'side-old' },
  { name: 'menu-old' },
  { name: 'menu-new', after: 'menu-old' },
  { name: 'term' },
  { name: 'project' },
  { name: 'live-site' },
  { name: 'live-refused' },
  { name: 'own-old' },
  { name: 'own-new', after: 'own-old' },
  { name: 'browser-old' },
  { name: 'browser-new' },
  { name: 'agent-old' },
  { name: 'agent-new' },
  { name: 'views-old' },
  { name: 'views-new' },
  { name: 'restart-old' },
  { name: 'restart-new' },
  { name: 'step-kermach-old' },
  { name: 'step-kermach-new' },
  { name: 'step-none-old' },
  { name: 'step-none-new' },
  { name: 'empty-old' },
  { name: 'empty-new' },
  { name: 'hide-old' },
  { name: 'hide-new' },
  { name: 'rename-old' },
  { name: 'rename-new' },
  { name: 'ends-old' },
  { name: 'ends-new' },
  { name: 'more-old' },
  { name: 'more-new' },
  { name: 'error-old' },
  { name: 'error-new' },
  { name: 'order-old' },
  { name: 'order-new' },
  { name: 'marks-old' },
  { name: 'marks-new' },
  { name: 'parts-old' },
  { name: 'parts-new' },
  { name: 'seed' },
  { name: 'upgrade', after: 'seed' },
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
