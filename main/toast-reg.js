// @ts-check
// Registration of the notification ID in Windows (t712): the key HKCU\Software\Classes\AppUserModelId\<ID> with the program's name and icon.
// Without it Windows accepts the notification (it lies in the notification database, and no failed event arrives) but does not show it:
// neither a banner nor an entry in the notification centre, since the shell has nothing to match the ID with and there is no Start menu shortcut with this ID.
// This is how Microsoft registers a program without an installer (CommunityToolkit, ToastNotificationManagerCompat), and Firefox.
// Windows only: it is not called on macOS. It writes through reg.exe with no console window; to remove it, use remove() or "reg delete <key> /f".
// Plain node, no Electron: a probe calls the same functions with a key of its own.

const { execFile } = require('child_process');
const path = require('path');

// The system utility by its full path (t1191): a reg.exe from the current folder or PATH must not replace the real one.
const REG = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe') : 'reg.exe';

const ROOT = 'HKCU\\Software\\Classes\\AppUserModelId\\';

/** @param {string} id */
const keyOf = (id) => ROOT + id;

/** @param {string[]} args @returns {Promise<{ code: number, out: string }>} */
function reg(args) {
  return new Promise((resolve) => {
    execFile(REG, args, { windowsHide: true, timeout: 10000, encoding: 'utf8' }, (e, stdout, stderr) => {
      const code = e ? (typeof e.code === 'number' ? e.code : 1) : 0;
      resolve({ code, out: String(stdout || '') + String(stderr || '') });
    });
  });
}

/**
 * Write the key. It writes on every launch: the icon path and the name may have changed (a folder move, a rename).
 * @param {string} id @param {{ DisplayName: string, IconUri?: string, CustomActivator?: string }} values
 * @returns {Promise<string>} empty means written; otherwise the reason
 */
async function add(id, values) {
  for (const [name, value] of Object.entries(values)) {
    if (!value) continue;
    const r = await reg(['add', keyOf(id), '/v', name, '/t', 'REG_SZ', '/d', value, '/f']);
    if (r.code !== 0) return `${name}: reg.exe ${r.code} ${r.out.trim()}`;
  }
  return '';
}

/** Remove the whole key. @param {string} id @returns {Promise<string>} empty means removed or it did not exist */
async function remove(id) {
  if (!(await query(id))) return '';
  const r = await reg(['delete', keyOf(id), '/f']);
  return r.code === 0 ? '' : `reg.exe ${r.code} ${r.out.trim()}`;
}

/** The key's text as reg query prints it; no key gives empty. @param {string} id */
async function query(id) {
  const r = await reg(['query', keyOf(id)]);
  return r.code === 0 ? r.out.trim() : '';
}

module.exports = { add, remove, query, keyOf };
