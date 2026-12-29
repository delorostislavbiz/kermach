/**
 * Whether a project folder is alive, without freezing windows (t1300). A network path \\server\folder on a powered-off computer
 * holds existsSync/statSync for ~21 s (measured in t1288), and there is one main process for all windows. Windows remembers a refusal
 * for under 3 minutes, then it is 21 s again. So a network path is checked only through a promise with a timeout (like setDir, t1287),
 * and the answer is cached; synchronous places ask ok(): the answer comes from the cache, and the check runs in the background.
 * A local path works as before, with existsSync: it answers at once. Outside Electron (the kermach command) it is existsSync too: there are no windows.
 */
import fs from 'node:fs';

/** How long to wait for a folder's answer, ms. */
export const WAIT = 3000;
/** How long to trust a "alive" answer, ms: after that ok() answers with the old one and rechecks in the background. */
const LIVE_MS = 30000;
/** How long to trust a "dead" answer, ms: checking more often is pointless, since each check holds a libuv thread for 21 s. */
const DEAD_MS = 60000;

export type State = 'dir' | 'file' | 'missing' | 'slow';
const cache = new Map<string, { state: State; at: number }>();
const pending = new Map<string, Promise<State>>();
const listeners: Array<(p: string, s: State) => void> = [];

/** A network path: \\server\folder or //server/folder. */
export const isNet = (p: string): boolean => /^(\\\\|\/\/)/.test(String(p || ''));
const key = (p: string): string =>
  String(p)
    .replace(/[\\/]+$/, '')
    .toLowerCase();

/**
 * Check a folder through a promise; a network path that did not answer within wait gives 'slow'. A repeated call during a check waits for the same one.
 */
export function check(p: string, wait: number = WAIT): Promise<State> {
  const k = key(p);
  const was = pending.get(k);
  if (was) return was;
  let timer: NodeJS.Timeout | undefined;
  const slow = new Promise<State>((res) => {
    timer = setTimeout(() => res('slow'), wait);
  });
  const stat = fs.promises.stat(p).then(
    (st): State => (st.isDirectory() ? 'dir' : 'file'),
    (): State => 'missing',
  );
  const run = Promise.race([stat, slow]).then((s) => {
    clearTimeout(timer);
    const st = s;
    const old = cache.get(k);
    cache.set(k, { state: st, at: Date.now() });
    pending.delete(k);
    if (!old || old.state !== st)
      for (const fn of listeners) {
        try {
          fn(p, st);
        } catch {}
      }
    return st;
  });
  pending.set(k, run);
  return run;
}

/**
 * Whether the folder exists, synchronously and without waiting for the network. A network path: the answer from the cache (no answer gives false); if it is stale, a recheck runs in the background;
 * when the answer changes, the onChange subscribers are called.
 */
export function ok(p: string): boolean {
  if (!p) return false;
  if (!isNet(p) || !process.versions.electron) return fs.existsSync(p);
  const c = cache.get(key(p));
  if (!c || Date.now() - c.at > (c.state === 'dir' || c.state === 'file' ? LIVE_MS : DEAD_MS)) check(p).catch(() => {});
  return !!c && (c.state === 'dir' || c.state === 'file');
}

/** Whether the folder exists, as a promise: a local one at once, a network one from a fresh cache or a check with a timeout. */
export async function state(p: string): Promise<State> {
  if (!p) return 'missing';
  if (!isNet(p)) {
    try {
      return fs.statSync(p).isDirectory() ? 'dir' : 'file';
    } catch {
      return 'missing';
    }
  }
  const c = cache.get(key(p));
  if (c && Date.now() - c.at <= (c.state === 'dir' || c.state === 'file' ? LIVE_MS : DEAD_MS)) return c.state;
  return check(p);
}

/**
 * Ask the network folders that answered last time, or were never asked, and wait for them, each with the limit of check(). Right after it
 * ok() is fresh, and a synchronous read does not come to a server that went off since the last question. A folder known as dead is not
 * waited for: ok() asks about it in the background. Outside Electron it does nothing: there ok() is existsSync.
 */
export async function refresh(paths: Iterable<string>): Promise<void> {
  if (!process.versions.electron) return;
  const asked = new Map<string, Promise<State>>();
  for (const p of paths) {
    const was = isNet(p) && !asked.has(key(p)) ? (cache.get(key(p))?.state ?? 'dir') : 'missing';
    if (was === 'dir' || was === 'file') asked.set(key(p), check(p));
  }
  await Promise.all(asked.values());
}

/** Subscribe to a change of a network folder's answer. */
export const onChange = (fn: (p: string, s: State) => void): void => {
  listeners.push(fn);
};

/**
 * Warm-up: check the network folders in the background, so that ok() for a live network project says "exists" right after launch
 * and after a project is added, instead of false until the first background answer. Outside Electron it does nothing: there ok() is existsSync.
 */
export function warm(paths: Iterable<string>): void {
  if (!process.versions.electron) return;
  for (const p of paths) if (isNet(p) && !cache.has(key(p))) check(p).catch(() => {});
}
