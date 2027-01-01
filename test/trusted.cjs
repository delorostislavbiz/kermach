// "This folder is trusted", for the tests and for the recorded sessions: the answer a person would have given in the window
// (main/folder-trust.ts), written before anything is started there. The mark of the carried list is not set by it: the first
// start of the program does that, as for a new person.
'use strict';
const path = require('path');

/** @param {string} dataDir the data folder of the program under test @param {...string} dirs folders that are there */
function trustFolders(dataDir, ...dirs) {
  /** @type {typeof import('../main/folder-trust.ts')} */
  const trust = require(path.join(__dirname, '..', 'dist', 'main', 'folder-trust.js'));
  for (const dir of dirs) trust.sayTrust(dataDir, trust.lookAt(dir), 'yes');
}

module.exports = { trustFolders };
