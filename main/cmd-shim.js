// @ts-check
// Own arguments and the first message of a tab (t253), bypassing cmd.exe.
// A program found as a .cmd (an npm install) is started through cmd.exe /d /c (find-program.js). cmd parses the line itself:
// a line break cuts it off, %VAR% is substituted, & and | split it into commands, and %* in the wrapper is parsed a second time.
// So for an npm wrapper (cmd-shim) we take what it launches: a .js file through node, an .exe directly. This way the text arrives as it is.
// For a .cmd that is not from npm (a hand-made wrapper) the text is accepted only if it holds no characters that cmd parses.
const fs = require('fs');
const path = require('path');
const { findProgram } = require('./find-program');

/** The last line of an npm wrapper: "<...>"  "%dp0%\<path>" %* or directly "%dp0%\<path>" %*. */
const TARGET = /"%dp0%\\([^"%\r\n]+)"\s+%\*\s*$/im;

/** Text that cmd passes unchanged: letters, digits, space and characters with no special meaning for cmd. */
const SAFE = /^[\p{L}\p{N} _.:=/\\@+,-]*$/u;

/**
 * What an npm wrapper launches: { file, pre } without cmd. Null if it is not an npm wrapper, the target is not on disk, or node is not found.
 * @param {string} cmdFile the path to the .cmd
 * @returns {{ file: string, pre: string[] } | null}
 */
function unwrap(cmdFile) {
  let text;
  try {
    if (fs.statSync(cmdFile).size > 64 * 1024) return null;
    text = fs.readFileSync(cmdFile, 'utf8');
  } catch { return null; }
  const m = TARGET.exec(text);
  if (!m) return null;
  const dir = path.dirname(cmdFile);
  const target = path.join(dir, m[1]);
  if (!fs.existsSync(target)) return null;
  if (/\.exe$/i.test(target)) return { file: target, pre: [] };
  if (!/\.[cm]?js$/i.test(target)) return null;
  // As the wrapper itself does: node.exe next to it, otherwise node from PATH.
  const local = path.join(dir, 'node.exe');
  if (fs.existsSync(local)) return { file: local, pre: [target] };
  const node = findProgram('node');
  return node && !node.pre.length ? { file: node.file, pre: [target] } : null;
}

/**
 * Append own arguments and the first message to a launch. For a program run through cmd.exe /d /c <file>.cmd, the launch is switched to bypass cmd.
 * With neither arguments nor a message, the launch is unchanged: ordinary tabs go as before.
 * @param {{ file: string, args: string[] }} how @param {string[]} extra @param {string} [prompt]
 * @returns {{ file: string, args: string[] } | { error: string, code?: string }}
 */
function withExtra(how, extra, prompt) {
  const tail = prompt ? [...extra, prompt] : [...extra];
  if (!tail.length) return how;
  const a = how.args;
  if (a[0] === '/d' && a[1] === '/c' && /\.cmd$/i.test(a[2] || '')) {
    const u = unwrap(a[2]);
    if (u) return { file: u.file, args: [...u.pre, ...a.slice(3), ...tail] };
    if (tail.every((x) => SAFE.test(x))) return { file: how.file, args: [...a, ...tail] };
    // code is a marker for the plugin (t572): the same text would pass as a file and a short reference.
    return { error: `${path.basename(a[2])} запускается через cmd.exe и не похож на установку npm — текст со знаками " & | % ^ < > и переводом строки ему не передать`, code: 'cmd-unsafe' };
  }
  return { file: how.file, args: [...a, ...tail] };
}

module.exports = { unwrap, withExtra, SAFE };
