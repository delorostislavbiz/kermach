'use strict';
// t1219: a task attachment opens by the same rules as a terminal link (main.js link:open): a program is not launched, and a script is read as text.
const osRules = require('../../dist/main/os-rules');

/**
 * What to do with an attachment file.
 * @param {string} f the path
 * @param {{ isFile: () => boolean, mode: number }} st the file's stat
 * @param {boolean} mac macOS
 * @returns {'program' | 'text' | 'open'}
 */
function how(f, st, mac) {
  const isProgram = (mac ? osRules.MAC_LINK_PROGRAMS : osRules.LINK_PROGRAMS).test(f);
  if (isProgram) return osRules.LINK_TEXT.test(f) && st.isFile() ? 'text' : 'program';
  if (mac && st.isFile() && osRules.executable(st.mode)) return 'program';
  return 'open';
}

module.exports = { how };
