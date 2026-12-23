// The order of the bottom line of the project window (P12), one rule for the legacy page and the new one. The own items of
// the line (the cache label, the counter) come at the first list of terminals; the plugins Git and Limits put in theirs when
// they start. The page gives them 500 ms from the ask for its plugins (t277): so the order depends on who was first.
// Used by project-next.cjs and plugin-parts.cjs; the rule itself: test/unit/smoke-bottom-order.test.mts.
'use strict';

/** Git and Limits came before the first list. */
const USUAL = 'cacheLeft plugin-git plugin-limits plugin-limits-continue tabCount';
/** The page waited its time, asked for the list, and Git and Limits came after it. */
const AROUND = 'plugin-git cacheLeft tabCount plugin-limits plugin-limits-continue';
/** The pages promise 500 ms; 10 ms are for the rounding of the timer. */
const WAITED_MS = 490;

/** What each window told main in its last load, by the id of its web contents: the time of the first of each message. */
const told = new Map();

const messageOf = (ch, args) => {
  if (ch === 'plugins:list') return 'plugins';
  if (ch === 'term:list') return 'list';
  return (ch === 'term:log' && /плагин (git|limits): включён/.exec(String(args[0]))?.[1]) || null;
};

/** To be called before main registers its handlers. */
const record = (ipcMain) => {
  for (const how of ['handle', 'on']) {
    const own = ipcMain[how].bind(ipcMain);
    ipcMain[how] = (ch, fn) =>
      own(ch, (e, ...args) => {
        const what = messageOf(ch, args);
        if (what) {
          const { id } = e.sender;
          if (!told.has(id)) {
            told.set(id, {});
            // A new load of the same window starts anew.
            e.sender.on('did-navigate', () => told.set(id, {}));
          }
          told.get(id)[what] ??= Math.round(performance.now());
        }
        return fn(e, ...args);
      });
  }
};

/** `ids`: the children of #bottom in the page. `t`: the times of the messages. */
const judge = (t, ids) => {
  const order = ids.join(' ');
  const inTime = t.git < t.list && t.limits < t.list;
  const late = t.list <= t.git && t.list <= t.limits;
  const waited = t.list - t.plugins;
  return { ok: order === USUAL || (order === AROUND && late && waited >= WAITED_MS), inTime, waited, order };
};

const orderOf = (id, ids) => judge(told.get(id) ?? {}, ids);

module.exports = { record, judge, orderOf, USUAL, AROUND };
