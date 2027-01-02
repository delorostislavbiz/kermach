// Nothing of a test reaches the person at this computer or their Telegram. The run of an automation (plugins/automations/run.js)
// shows a notification of Windows through PowerShell when no program takes it, also when it is refused before its description is
// read, so `notify: false` of a test is not enough. It sends to Telegram by the settings of the data folder.
//
// Loading this file sets for this process and its children:
//   KERMACH_NOTIFY   0; a stand-in of a test (a path to a .js file) stays
//   KERMACH_TG_API   an address of this computer where nobody listens; a server of a test at 127.0.0.1 stays
//
// Loaded by test/guard.cjs, so by every runner, and by the first global setup of the tests. That one also calls inChildren():
// many tests start the command without any variable of Kermach, and there Node loads this file again by NODE_OPTIONS.
'use strict';

const SELF = require('url').pathToFileURL(__filename).href;
/** The port "discard": nothing listens there. */
const NOWHERE = 'http://127.0.0.1:9';

/** @param {NodeJS.ProcessEnv} env */
function silence(env) {
  if (!/[.]js$/.test(env.KERMACH_NOTIFY || '')) env.KERMACH_NOTIFY = '0';
  if (!/^http:[/][/]127[.]0[.]0[.]1(:[0-9]+)?([/]|$)/.test(env.KERMACH_TG_API || '')) env.KERMACH_TG_API = NOWHERE;
}

/**
 * Every Node process below this one loads this file. By --import: with --require Node looks for a package.json above the
 * working folder, and ends with an error when that folder is on a server. @param {NodeJS.ProcessEnv} env
 */
function inChildren(env) {
  const had = env.NODE_OPTIONS || '';
  if (!had.includes(SELF)) env.NODE_OPTIONS = `${had ? `${had} ` : ''}--import "${SELF}"`;
}

silence(process.env);

module.exports = { NOWHERE, silence, inChildren };
