// t1013 (issue #157): the planted child of the daemon (race-hook.js, T1013_PLANT=1). It outlives the daemon, so the
// final sweep of race.js must find it. race.js kills it; if that fails, it ends by itself.
setTimeout(() => {}, 30000);
