// kermach-transcript: the sessions of one CI group (the matrix of the job `transcripts` in .github/workflows/ci.yml).
//
//   TRANSCRIPT_GROUPS="a,b;c" TRANSCRIPT_GROUP=0 node test/transcripts/groups.cjs
//       checks that the groups together are exactly SESSIONS of replay.cjs, each once, and that every twin of
//       test/transcripts/next/ is of a session of some group, and that every session has its twin; exit 1 otherwise, in
//       every group: a session or a twin that no group runs is never skipped silently. Writes `sessions=` of the group to
//       GITHUB_OUTPUT.
'use strict';
const fs = require('fs');
const { SESSIONS } = require('./replay.cjs');
const { twinNames } = require('./next-pages.cjs');

/**
 * @param {string} spec the groups: sessions by commas, groups by semicolons @param {number} index the group asked for
 * @param {string[]} sessions @param {string[]} twins
 * @returns {{ mine: string[], problems: string[] }}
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
  // The sessions run only through their twins (S10): one without a twin would be compared by nothing.
  bad(
    'no twin',
    sessions.filter((s) => !twins.includes(s)),
  );
  return { mine, problems };
}

module.exports = { groupOf };

if (require.main === module) {
  const index = Number(process.env.TRANSCRIPT_GROUP);
  const g = groupOf(String(process.env.TRANSCRIPT_GROUPS || ''), index, SESSIONS, twinNames());
  console.log(`SESSIONS of replay.cjs: ${SESSIONS.join(', ')}`);
  console.log(`group ${index}: ${g.mine.join(', ') || '-'}`);
  if (g.problems.length) {
    console.log(`the groups do not match: ${g.problems.join('; ')}`);
    process.exit(1);
  }
  const line = `sessions=${g.mine.join(',')}`;
  console.log(line);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
}
