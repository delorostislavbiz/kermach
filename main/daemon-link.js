// @ts-check
// The link of the main process to the terminal daemon: the first connection and the reconnection after a break (t125).
// There is one client per process. The onClient subscribers receive it: the first one and every next one after a break.
// After a break it does not start the daemon itself: it polls the channel until the daemon appears (probes kill the daemon on purpose and wait for silence, step3-12).
// It starts the daemon again only at a window's request, ensure(): a window was opened from the icon, or a project window asks for the tab list.

const { connect, ensureDaemon } = require('../daemon/client');

/** @typedef {import('../daemon/client').DaemonClient} DaemonClient */

/** Channel polling after a break: for the first 30 s once a second, then every 5 s. */
const POLL_FAST_MS = 1000;
const POLL_SLOW_MS = 5000;
const POLL_FAST_FOR_MS = 30000;
/** Other polling errors (not a contract version) go to the journal no more often than once a minute (t209). */
const POLL_ERROR_LOG_MS = 60000;

/**
 * @param {{ log: (m: string) => void, name: string }} o
 */
function create({ log, name }) {
  const hello = { role: 'window', name };
  /** @type {DaemonClient | null} */
  let client = null;
  /** @type {((c: DaemonClient) => void)[]} */
  const listeners = [];
  /** @type {Promise<DaemonClient> | null} */
  let pending = null;
  /** @type {NodeJS.Timeout | null} */
  let pollTimer = null;
  let lostAt = 0;
  let stopped = false;
  let versionSaid = false;
  let errorSaidAt = 0;

  /** @param {DaemonClient} c */
  function take(c) {
    // The connection arrived after stop() (t1583): the program is exiting, so close the client and do not hand it to subscribers.
    if (stopped) { c.close(); return c; }
    client = c;
    c.setMaxListeners(0);
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    log(`подключился к демону, pid ${c.daemonPid}${c.spawnedVia ? `; запустил его сам (${c.spawnedVia})` : ''}; хуки Claude: ${c.hooksSettings || 'нет, демон старый'}`);
    c.on('close', () => {
      if (client !== c) return;
      client = null;
      if (stopped) return;
      log('связь с демоном потеряна');
      lostAt = Date.now();
      poll();
    });
    for (const fn of listeners) {
      try { fn(c); } catch (e) { log(`подписчик связи с демоном упал: ${/** @type {any} */ (e).stack || e}`); }
    }
    return c;
  }

  /** Channel polling without starting the daemon. */
  function poll() {
    if (stopped || client || pollTimer) return;
    const wait = Date.now() - lostAt < POLL_FAST_FOR_MS ? POLL_FAST_MS : POLL_SLOW_MS;
    pollTimer = setTimeout(async () => {
      pollTimer = null;
      if (stopped || client) return;
      // A window is just starting the daemon (ensure): the polling keeps waiting, since the start may fail.
      if (pending) { poll(); return; }
      try {
        const c = await connect(hello);
        if (c && (stopped || client)) { c.close(); return; }
        if (c) { take(c); return; }
      } catch (e) {
        // The daemon has another contract version: say so once, but keep polling, since it may be restarted.
        if (/** @type {any} */ (e).code === 'version') {
          if (!versionSaid) { versionSaid = true; log(`демон не подходит: ${e}`); }
        } else if (Date.now() - errorSaidAt >= POLL_ERROR_LOG_MS) {
          // For example the channel to the daemon is closed: the daemon is just exiting. The polling goes on.
          errorSaidAt = Date.now();
          log(`опрос демона: ${e}`);
        }
      }
      poll();
    }, wait);
  }

  /**
   * The current client; if none, find a live daemon or start a new one. Two calls in a row wait for one connection.
   * @returns {Promise<DaemonClient>}
   */
  function ensure() {
    if (client) return Promise.resolve(client);
    // The program is exiting (a full stop, t147): do not start the daemon while windows are still alive.
    if (stopped) return Promise.reject(new Error('программа выходит, демон не поднимается'));
    if (!pending) {
      pending = ensureDaemon(hello).then((c) => {
        if (client) { c.close(); return client; }
        if (stopped) { c.close(); throw new Error('программа выходит, демон не поднимается'); }
        return take(c);
      }).finally(() => { pending = null; });
    }
    return pending;
  }

  /** The first connection becomes the promise ctx.daemon. */
  const ready = ensure();

  return {
    ready,
    ensure,
    /** The client if connected now, otherwise null. */
    current: () => client,
    /** Subscribe to every new client; if already connected, the call comes at once. @param {(c: DaemonClient) => void} fn */
    onClient(fn) {
      listeners.push(fn);
      if (client) fn(client);
    },
    /** The program exits: stop the polling and close the client, without the journal line that the link was lost. */
    stop() {
      stopped = true;
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      if (client) client.close();
    },
  };
}

module.exports = { create };
