// The channels Migration 05 adds to the contract (docs/renderer-design.md §2, §3; D-036): the first read of a new page
// and the four preferences. Only the new pages call them, so the baselines of 1.1.1 (the transcripts, the crooked
// sweep) cannot hold them; the tests that hold the contract to the baselines leave these out, by this one list. The
// second driver records them on the new pages (S5); the list only shrinks: test/unit/contract-baselines.test.mts fails
// on a name the baselines record or the contract does not have.
// The last two are the question about a folder (D-106).
export const ADDED_IN_05 = ['settings:first', 'prefs:get', 'prefs:set', 'prefs:import', 'trust:look', 'trust:answer'];
/**
 * The channels Migration 05 took out of the contract (S10, D-070): the synchronous reads that only the legacy pages called.
 * The baselines of 1.1.1 have their calls; the tests that hold the contract to the baselines take them as gone, by this one
 * list, and fail on a name of it that the contract still has.
 */
export const GONE_IN_05 = ['settings:look', 'settings:dict', 'settings:schemes', 'settings:version', 'tabIcons:list'];
