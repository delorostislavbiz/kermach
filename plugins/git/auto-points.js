// @ts-check
// The "Git" plugin, a snapshot when an agent finishes work (t1169, the Russian-named git design .md, section (b), stage 5). It listens to the daemon event
// { ev: 'state', sid, state }, like sound.js. done triggers a snapshot (points.js) after PAUSE_MS of silence; a new working within the pause cancels the snapshot.
// done arrives several times (title, screen, the Stop hook): each restarts the pause, and an identical tree gives no point (points.snapshot).
// The main part of the app makes the snapshot, not the window: the point appears even when the project window is closed.
// Only in projects where history is on: the repository already has a point (the first one, "History enabled", is set by stage 7).
// In a project with its own git we write no points without the user's word (answer 1a, 20.10).
// git runs from the launch thread (main\exec-worker.js), so the main process does not freeze.
const fs = require('fs');
const alive = require('../../dist/main/dir-alive');
const path = require('path');
const points = require('./points');
const { isUntrusted } = require('../../dist/main/find-program');

const PAUSE_MS = 5000;

/** Clients already attached: a repeated attach of the same client does not double the snapshots. @type {WeakSet<object>} */
const attached = new WeakSet();

/**
 * The point label from a daemon terminal: the title is the tab topic, and for a Roadmap card ("t214 · report" in Russian) it is "t214: report"; for an agent it is the tab kind name.
 * A pure function except for look.
 * @param {any} s a terminal from the daemon list @param {Date} now
 * @param {{ shownTitle: (s: any) => string, agentTitle: (s: any) => string }} look
 */
function labelOf(s, now, look) {
  const shown = String(look.shownTitle(s) || '').trim();
  const m = /^(t\d+)\s*·\s*(.*)$/.exec(String(s.title || '').trim());
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const agent = look.agentTitle(s);
  if (m) return { label: m[2] ? `${m[1]}: ${m[2]}` : m[1], agent, card: m[1] };
  return { label: shown || `${agent}, ${hm}`, agent, card: '' };
}

/**
 * History is on: the folder has its own .git (a folder or a worktree file) and it already has a point. Throws in a folder that is not trusted: that is not "no history".
 * @param {string} dir @param {import('./points').Run} run
 */
async function enabled(dir, run) {
  if (!dir || (await alive.state(dir)) !== 'dir' || !fs.existsSync(path.join(dir, '.git'))) return false;
  const r = await run('git', ['--no-optional-locks', '-C', dir, 'for-each-ref', '--count=1', '--format=%(refname)', points.PREFIX],
    { timeout: 30000, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } });
  if (isUntrusted(r.err)) throw points.failed('for-each-ref', r);
  return !r.err && String(r.stdout).trim() !== '';
}

/**
 * Attach snapshots to daemon events. It may be called for every new client (a reconnect, t125).
 * @param {{ on: (ev: string, cb: (m: any) => void) => void, request: (cmd: string, a?: any) => Promise<any> }} client
 * @param {{ log: (m: string) => void, run?: import('./points').Run, pauseMs?: number, now?: () => Date,
 *   look?: { shownTitle: (s: any) => string, agentTitle: (s: any) => string }, onPoint?: (r: any) => void }} c
 *   run, pauseMs, now, look, onPoint are for probes; without them: the launch thread, 5 s, the clock, tab names as on the label
 */
function attach(client, c) {
  if (attached.has(client)) return;
  attached.add(client);
  const pause = c.pauseMs || PAUSE_MS;
  /** @type {import('./points').Run} */
  const run = c.run || require('../../dist/main/exec-worker').execWorker(c.log).run;
  const look = c.look || (() => {
    const tl = require('../../dist/main/tab-look');
    return { shownTitle: tl.shownTitle, agentTitle: (/** @type {any} */ s) => tl.lookOf(tl.kindOf(s)).title };
  })();
  /** Pending snapshots per terminal. @type {Map<string, ReturnType<typeof setTimeout>>} */
  const timers = new Map();
  const cancel = (/** @type {string} */ sid) => { const t = timers.get(sid); if (t) { clearTimeout(t); timers.delete(sid); } };

  /** @param {string} sid */
  const fire = async (sid) => {
    timers.delete(sid);
    try {
      const r = await client.request('list');
      const s = (r.sessions || []).find((/** @type {any} */ x) => x.sid === sid);
      if (!s || !s.project) return;
      if (!(await enabled(s.project, run))) return;
      const l = labelOf(s, c.now ? c.now() : new Date(), look);
      const p = await points.snapshot(s.project, { ...l, run });
      if (p.made) {
        c.log(`точки: ${sid} закончил — точка ${p.n} в ${s.project}: «${l.label}», файлов ${p.files}`);
        const pr = await points.prune(s.project, { run });
        if (pr.dropped) c.log(`точки: ${s.project} — удалено старых ${pr.dropped}, осталось ${pr.left}`);
      }
      if (c.onPoint) c.onPoint({ sid, ...p });
    } catch (e) {
      // Without a word when the folder is not trusted: the window asks the person, and this comes after every answer of an agent.
      if (!isUntrusted(e)) c.log(`точки: ${sid} — снимок не сделан: ${e instanceof Error ? e.message : e}`);
      if (c.onPoint) c.onPoint({ sid, made: false, failed: true });
    }
  };

  client.on('state', (/** @type {any} */ m) => {
    if (!m || !m.sid) return;
    if (m.state === 'working') { cancel(m.sid); return; }
    if (m.state !== 'done') return;
    cancel(m.sid);
    timers.set(m.sid, setTimeout(() => { fire(m.sid); }, pause));
  });
  // If the terminal exited after done, the timer snapshot stays: the work is done.
}

module.exports = { attach, labelOf, enabled, PAUSE_MS };
