// @ts-check
// Shared site login for marked projects (t1995, option 1 of Rostislav, 18.11): log in once in one marked project and you are logged in in all of them.
// There is one store, not a copy: the site sees a single login, and the site rotating its login key does not break it (probe spikes/t1995-cookies, probe-result.txt:14).
// Two shared stores, as a project has: the normal one and "only for me" (t885). A login from "only for me" tabs never reaches normal tabs.
// The mark is the file tabs\<project>.shared.json in the app data folder, like the agent permissions (perms.js): not in the project's .kermach,
// where the agent writes itself. Only the project window changes it (main.js, browser:shared-set, the "⋯" menu on the tab panel); the kermach browser command
// (cli.js) can neither read nor write the mark or the cookies.
// When turned on, the cookies of the project's own store are copied once into the shared one (carry), so a login the project already had does not disappear.
// A site already in the shared store is not copied: two logins would mix (probe-result.txt:16-17).
// When turned off, the project is back on its own store; logins made in the shared one do not appear in it.

const fs = require('fs');
const path = require('path');

/** A project id is 12 sha1 characters (projects.js, projectId), so a project's store can never equal the word "shared". */
const SHARED = 'persist:browser-shared';
/** The window builds the "only for me" store with the suffix -human (window.js, attach); the shared one uses the same suffix. */
const SHARED_HUMAN = `${SHARED}-human`;

/**
 * @typedef {{ dataDir: string, log: (m: string) => void }} Ctx
 */

/** @type {Ctx | null} */
let ctx = null;
/** Files already read: project id to marked. @type {Map<string, boolean>} */
const cache = new Map();

/** @param {Ctx} c */
function init(c) { if (!ctx) ctx = c; }

/** @param {string} id */
const fileOf = (id) => path.join(/** @type {Ctx} */ (ctx).dataDir, 'tabs', `${id}.shared.json`);

/** Whether the project is marked. A missing or corrupt file means no; a corrupt file is moved aside. @param {string} id @returns {boolean} */
function on(id) {
  const had = cache.get(id);
  if (had !== undefined) return had;
  const c = /** @type {Ctx} */ (ctx);
  const file = fileOf(id);
  let v = false;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || raw.v !== 1) throw new SyntaxError('не тот формат');
    v = raw.on === true;
  } catch (e) {
    if (e instanceof SyntaxError) {
      const aside = `${file}.broken-${Date.now()}`;
      try { fs.renameSync(file, aside); } catch {}
      c.log(`${path.basename(file)} не читается (${e.message}) — отложил в ${aside}, общий вход выключен`);
    } else if (/** @type {any} */ (e).code !== 'ENOENT') c.log(`${file} не прочитан: ${e}`);
  }
  cache.set(id, v);
  return v;
}

/** Write the mark whole through a temporary file. @param {string} id @param {boolean} v @returns {boolean} */
function set(id, v) {
  const c = /** @type {Ctx} */ (ctx);
  const was = on(id);
  cache.set(id, v);
  const file = fileOf(id);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, on: v }, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) { c.log(`общий вход не сохранён в ${file}: ${e}`); }
  if (was !== v) c.log(`браузер: общий вход с другими проектами в проекте ${id}: ${v ? 'да' : 'нет'}`);
  return v;
}

/** The project's normal store: the shared one if the project is marked. @param {string} id */
const partitionOf = (id) => (on(id) ? SHARED : `persist:browser-${id}`);
/** Store of the "only for me" tabs (t885): the shared "only for me" store if the project is marked. @param {string} id */
const humanPartitionOf = (id) => (on(id) ? SHARED_HUMAN : `persist:browser-${id}-human`);
/** The project's own stores: where the login is copied from when the mark is turned on. @param {string} id */
const ownOf = (id) => ({ part: `persist:browser-${id}`, human: `persist:browser-${id}-human` });

/**
 * The site of a cookie, for the check "is this site already in the shared store": the last two labels of the domain (accounts.google.com and .google.com give google.com);
 * an IP address and a name of one or two labels are kept whole. For domains like example.co.uk this gives co.uk, so such sites are not copied if the shared store
 * already has any site under co.uk: an extra skip, not a mix of logins.
 * @param {string} domain
 */
function siteOf(domain) {
  const h = String(domain).replace(/^\./, '').toLowerCase();
  const p = h.split('.');
  return p.length <= 2 || /^\d+$/.test(p[p.length - 1]) || h.includes(':') ? h : p.slice(-2).join('.');
}

/**
 * Copy cookies once from one store to another (t1995). Selection by site is done in our own code: cookies.get({ domain }) misses the cookies of subdomains
 * that are "host only" (probe-result.txt:18). Host-only cookies are set without domain, otherwise they would become cookies of the whole domain (probe.js:59).
 * @param {import('electron').Session} from @param {import('electron').Session} to
 * @returns {Promise<{ cookies: number, sites: number, skipped: number, failed: number }>}
 */
async function carry(from, to) {
  const list = await from.cookies.get({});
  const have = new Set((await to.cookies.get({})).map((c) => siteOf(c.domain)));
  const sites = new Set();
  const skipped = new Set();
  let cookies = 0, failed = 0;
  for (const c of list) {
    const site = siteOf(c.domain);
    if (have.has(site)) { skipped.add(site); continue; }
    const host = c.domain.replace(/^\./, '');
    /** @type {import('electron').CookiesSetDetails} */
    const d = { url: `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite };
    if (!c.hostOnly) d.domain = c.domain;
    if (!c.session && c.expirationDate) d.expirationDate = c.expirationDate;
    try { await to.cookies.set(d); cookies++; sites.add(site); } catch { failed++; }
  }
  await to.cookies.flushStore();
  return { cookies, sites: sites.size, skipped: skipped.size, failed };
}

module.exports = { init, on, set, partitionOf, humanPartitionOf, ownOf, carry, siteOf, SHARED, SHARED_HUMAN };
