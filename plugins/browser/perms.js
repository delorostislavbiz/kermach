// @ts-check
// The agent's permission per project (t1953, option A of Rostislav, 15.11): "the agent may open tabs itself" (open).
// A single switch since t2036 (Rostislav, 17.11): a tab the agent opens itself is at once marked "for the agent" and "all sites".
// The second switch "the agent may use all sites" (field any) is gone: an old file's any field is read and ignored.
// Off by default: a missing or corrupt file means off. The file is tabs\<project>.agent.json in the app data folder,
// separate from .browser.json: the window rewrites that one whole after every tab change and would wipe the permissions.
// Not in the project's .kermach: the agent writes into the project folder itself and could grant itself the permission.
// Only the project window changes it (main.js, browser:perms-set, the "⋯" menu on the tab panel). The kermach command channel (cli.js) only reads.

const fs = require('fs');
const path = require('path');

/**
 * @typedef {{ open: boolean }} Perms
 * @typedef {{ dataDir: string, log: (m: string) => void }} Ctx
 */

/** @type {Ctx | null} */
let ctx = null;
/** Files already read: project id to permissions. @type {Map<string, Perms>} */
const cache = new Map();

/** @param {Ctx} c */
function init(c) { if (!ctx) ctx = c; }

/** @param {string} id */
const fileOf = (id) => path.join(/** @type {Ctx} */ (ctx).dataDir, 'tabs', `${id}.agent.json`);

/** Only true turns it on; anything else is off. Other fields (any, before t2036) are ignored. @param {any} raw @returns {Perms} */
const clean = (raw) => ({ open: !!raw && raw.open === true });

/** The project's permission. No file means off; a corrupt file is moved aside. @param {string} id @returns {Perms} */
function get(id) {
  const had = cache.get(id);
  if (had) return had;
  const c = /** @type {Ctx} */ (ctx);
  const file = fileOf(id);
  let perms = clean(null);
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || raw.v !== 1) throw new SyntaxError('не тот формат');
    perms = clean(raw);
  } catch (e) {
    if (e instanceof SyntaxError) {
      const aside = `${file}.broken-${Date.now()}`;
      try { fs.renameSync(file, aside); } catch {}
      c.log(`${path.basename(file)} не читается (${e.message}) — отложил в ${aside}, разрешения агенту выключены`);
    } else if (/** @type {any} */ (e).code !== 'ENOENT') c.log(`${file} не прочитан: ${e}`);
  }
  cache.set(id, perms);
  return perms;
}

/** { open? } becomes the permission, written whole through a temporary file; other fields are ignored. @param {string} id @param {any} patch @returns {Perms} */
function set(id, patch) {
  const c = /** @type {Ctx} */ (ctx);
  const was = get(id);
  const p = patch && typeof patch === 'object' ? patch : {};
  const perms = { open: typeof p.open === 'boolean' ? p.open : was.open };
  cache.set(id, perms);
  const file = fileOf(id);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, ...perms }, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) { c.log(`разрешения агенту не сохранены в ${file}: ${e}`); }
  if (was.open !== perms.open) c.log(`браузер: разрешения агенту в проекте ${id} — сам открывает вкладки: ${perms.open ? 'да' : 'нет'}`);
  return perms;
}

module.exports = { init, get, set, clean };
