// @ts-check
// The project window's own scheme (t1404): kermach-app://app/… instead of file://. The project window opens from it, and its CSP 'self' means only
// the files this scheme serves. A plugin's own worker (blob:, renderer\project-page.js loadOwn) lives under the same CSP:
// import(file://…) from anywhere on disk is refused (spikes\t1404-scheme\result.txt), and so is import() over the network, as after t1400.
// Only the folders below are served: the page and its code, fonts, xterm, the code of built-in plugins and the folders of own plugins. The rest of the disk gives 404.
const { protocol, net } = require('electron');
const fs = require('fs');
const path = require('path');
const { TARGETS } = require('./paths');
const { pathToFileURL } = require('url');

const SCHEME = 'kermach-app';
/** The start of the address: the whole project window is one origin, otherwise 'self' in the CSP would not let plugin code in. */
const ORIGIN = `${SCHEME}://app`;
const SRC = TARGETS.appRoot;
/** The name of an own plugin's folder, as PLUGIN_ID in plugins.js. */
const ID_RE = /^[\w.-]{1,64}$/;

/** The scheme with privileges, registered before the app is ready (main.js, at the start): standard gives the address an origin; without it 'self' and relative paths do not work. */
function privileged() {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }]);
}

/** An address path to a root on disk and the path inside it. @param {string} dataDir @returns {Record<string, string>} */
const roots = (dataDir) => ({
  renderer: path.join(SRC, 'renderer'),
  // Fonts of the window and the terminal: url('../fonts/…') in theme.css and index.html.
  fonts: path.join(SRC, 'fonts'),
  'node_modules/@xterm': path.join(SRC, 'node_modules', '@xterm'),
  plugins: path.join(SRC, 'plugins'),
  // No data folder (sender.js) means no own plugins: a root relative to the working folder is not served.
  ...(dataDir ? { own: path.join(dataDir, 'plugins') } : {}),
});

/**
 * The file on disk for a scheme address; '' means we do not serve it.
 * @param {string} url @param {string} dataDir
 */
function fileOf(url, dataDir) {
  let u;
  try { u = new URL(url); } catch { return ''; }
  if (u.protocol !== `${SCHEME}:` || u.host !== 'app') return '';
  let rel;
  try { rel = decodeURIComponent(u.pathname).replace(/^\/+/, ''); } catch { return ''; }
  for (const [prefix, root] of Object.entries(roots(dataDir))) {
    if (!rel.startsWith(prefix + '/')) continue;
    const rest = rel.slice(prefix.length + 1);
    // An own plugin is served only from its own folder with a permitted name.
    if (prefix === 'own' && !ID_RE.test(rest.split('/')[0])) return '';
    const file = path.join(root, rest);
    const r = path.relative(root, file);
    if (!r || r.startsWith('..') || path.isAbsolute(r)) return '';
    return file;
  }
  return '';
}

/** The address of plugin code: built-in is /plugins/<name>/…, own is /own/<name>/…. @param {string} id @param {string} rel the path inside the plugin folder @param {boolean} own */
const pluginUrl = (id, rel, own) => `${ORIGIN}/${own ? 'own' : 'plugins'}/${[id, ...rel.split(path.sep)].map(encodeURIComponent).join('/')}`;

/** The address of the window page (index.html) in the scheme. @param {string} page */
const pageUrl = (page) => `${ORIGIN}/renderer/${page}`;

/** The scheme handler, once, after the app is ready. @param {{ dataDir: string, log: (m: string) => void }} c */
function register(c) {
  protocol.handle(SCHEME, (req) => {
    const file = fileOf(req.url, c.dataDir);
    let ok = false;
    try { ok = !!file && fs.statSync(file).isFile(); } catch {}
    if (!ok) {
      c.log(`схема: не отдан ${String(req.url).slice(0, 300)}`);
      return new Response('', { status: 404 });
    }
    return net.fetch(pathToFileURL(file).href);
  });
}

module.exports = { SCHEME, ORIGIN, privileged, fileOf, pluginUrl, pageUrl, register };
