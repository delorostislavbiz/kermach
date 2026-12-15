// The channels Migration 05 adds to the contract (docs/renderer-design.md §2, §3; D-036): the first read of a new page
// and the four preferences. Only the new pages call them, so the baselines of 1.1.1 (the transcripts, the crooked
// sweep) cannot hold them; the tests that hold the contract to the baselines leave these out, by this one list. The
// second driver records them on the new pages (S5); the list only shrinks: test/unit/contract-baselines.test.mts fails
// on a name the baselines record or the contract does not have.
export const ADDED_IN_05 = ['settings:first', 'prefs:get', 'prefs:set', 'prefs:import'];
