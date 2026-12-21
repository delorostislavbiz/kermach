// Which page each window of a smoke run is on, from the value of the app's switch --pages and the channel, for the runner
// (run.cjs) and the window checks T4 and T5 (app-smoke.cjs, listeners.cjs). It says what main/pages.ts says (parseSwitch
// and pick, without a setting: a run has its own data dir); test/unit/smoke-pages-of-run.test.mts holds the two equal. It
// is written here, not taken from the build, so that a check does not ask the program what to expect of it.
'use strict';

/** main/pages.ts DEFAULTS: whether the window is on its new page without the switch. */
const DEFAULTS = {
  next: { projects: true, project: false },
  stable: { projects: false, project: false },
};

/** The kinds the switch names, or null when it is not a switch. @param {string} value */
function named(value) {
  if (value === 'legacy' || value === 'next') return { projects: value, project: value };
  /** @type {Record<string, string>} */
  const kinds = {};
  for (const part of value.split(',')) {
    const m = /^(projects|project):(legacy|next)$/.exec(part);
    if (!m) return null;
    kinds[m[1]] = m[2];
  }
  return kinds;
}

/**
 * Whether each window of the run is on its new page.
 * @param {string} value of --pages; '' without the switch @param {string | undefined} channel KERMACH_CHANNEL of the run
 * @returns {{ projects: boolean, project: boolean }}
 */
function nextPages(value, channel) {
  const def = DEFAULTS[channel === 'next' ? 'next' : 'stable'];
  const kinds = (value && named(value)) || {};
  const of = (w) => (kinds[w] ? kinds[w] === 'next' : def[w]);
  return { projects: of('projects'), project: of('project') };
}

/**
 * A runner's argument: `legacy`, `next`, or both windows named once each. Anything else throws: it must not pass as a run
 * on the default pages of the channel. @param {string} value
 */
function checkPages(value) {
  const kinds = named(value);
  const parts = value === 'legacy' || value === 'next' ? 2 : value.split(',').length;
  if (!kinds || parts !== 2 || !kinds.projects || !kinds.project)
    throw new Error(`--pages=${value}: not understood; name both windows, or say legacy or next`);
}

module.exports = { nextPages, checkPages };
