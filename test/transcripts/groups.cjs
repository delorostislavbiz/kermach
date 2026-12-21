// kermach-transcript: the sessions of one CI group (the matrix of the job `transcripts` in .github/workflows/ci.yml).
//
//   TRANSCRIPT_GROUPS="a,b;c" TRANSCRIPT_GROUP=0 node test/transcripts/groups.cjs
//       checks that the groups together are exactly SESSIONS of replay.cjs, each once, and that every twin of
//       test/transcripts/next/ is of a session of some group; exit 1 otherwise, in every group: a session or a twin that
//       no group runs is never skipped silently. Writes `sessions=` of the group to GITHUB_OUTPUT, and its twins by the pages
//       they drive: `twins=` with the legacy project page, `twins-project=` with the new one.
'use strict';
const fs = require('fs');
const { SESSIONS } = require('./replay.cjs');
const { twinNames, twinPages } = require('./next-pages.cjs');

/**
 * @param {string} spec the groups: sessions by commas, groups by semicolons @param {number} index the group asked for
 * @param {string[]} sessions @param {string[]} twins
 * @returns {{ mine: string[], twins: string[], problems: string[] }}
 */
function groupOf(spec, index, sessions, twins) {
  const groups = spec.split(';').map((g) => g.split(',').filter(Boolean));
  const flat = groups.flat();
  const mine = groups[index] || [];
  const problems = [];
  const bad = (what, list) => {
    if (list.length) problems.push(`${what}: ${list.join(', ')}`);
  };
  if (!sessions.length) problems.push('replay.cjs has no sessions');
  if (!mine.length) problems.push(`the group ${index} is empty`);
  bad(
    'not in a group',
    sessions.filter((s) => !flat.includes(s)),
  );
  bad(
    'twice',
    flat.filter((s, i) => flat.indexOf(s) !== i),
  );
  bad(
    'not a session',
    flat.filter((s) => !sessions.includes(s)),
  );
  bad(
    'a twin of no session of the groups',
    twins.filter((t) => !flat.includes(t) || !sessions.includes(t)),
  );
  return { mine, twins: mine.filter((s) => twins.includes(s)), problems };
}

/** The outputs of the job for the twins, and the pages the step of each one runs with (.github/workflows/ci.yml). */
const STEPS = { twins: 'projects:next,project:legacy', 'twins-project': 'projects:next,project:next' };

/**
 * The twins of a group for the step of their pages. A twin with other pages would run in no step: refused.
 * @param {string[]} twins @param {(name: string) => string} pages @returns {Record<string, string>}
 */
function outputsOf(twins, pages) {
  const lost = twins.find((t) => !Object.values(STEPS).includes(pages(t)));
  if (lost) throw new Error(`no step of CI for the twin ${lost}, --pages=${pages(lost)}`);
  return Object.fromEntries(
    Object.entries(STEPS).map(([out, value]) => [out, twins.filter((t) => pages(t) === value).join(',')]),
  );
}

module.exports = { groupOf, outputsOf };

if (require.main === module) {
  const index = Number(process.env.TRANSCRIPT_GROUP);
  const g = groupOf(String(process.env.TRANSCRIPT_GROUPS || ''), index, SESSIONS, twinNames());
  console.log(`SESSIONS of replay.cjs: ${SESSIONS.join(', ')}`);
  console.log(`group ${index}: ${g.mine.join(', ') || '-'}; on the new pages: ${g.twins.join(', ') || 'no twin yet'}`);
  if (g.problems.length) {
    console.log(`the groups do not match: ${g.problems.join('; ')}`);
    process.exit(1);
  }
  const outputs = { sessions: g.mine.join(','), ...outputsOf(g.twins, twinPages) };
  for (const [name, value] of Object.entries(outputs)) {
    console.log(`${name}=${value}`);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
}
