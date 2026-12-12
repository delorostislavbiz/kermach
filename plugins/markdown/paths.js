// @ts-check
// The "Markdown" plugin (t230): parsing a link target is a pure function with a platform parameter, so the Mac branch can be checked on Windows
// (spikes\t230-mdmac\unit). Windows: a full path with a drive, as before. Mac: a full path starts from the root "/".

/**
 * The :line[:column] tail is dropped. full means the path is full, bad means refusal (a ":" beyond the drive, a trailing dot or space,
 * a leading \ or ~ in a path from the project folder; on Windows a leading / too).
 * @param {string} target @param {NodeJS.Platform} [platform]
 * @returns {{ t: string, full: boolean, bad: boolean }}
 */
function parseTarget(target, platform = process.platform) {
  const t = target.replace(/(?::\d+){1,2}$/, '');
  const win = platform === 'win32';
  const full = win ? /^[a-zA-Z]:[\\/]/.test(t) : t.startsWith('/');
  const bad = /[.\s]$/.test(t) || t.includes(':', full && win ? 2 : 0) || (!full && (win ? /^[\\/~]/ : /^[\\~]/).test(t));
  return { t, full, bad };
}

module.exports = { parseTarget };
