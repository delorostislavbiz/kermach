// @ts-check
// Main-process rules for macOS (t222-B): PATH from the login shell, a process snapshot through ps, and the files macOS runs.
// Pure functions: command output and the system are passed as parameters, so spikes\t222-mac\unit\check.js tests them on Windows.
// On Windows nothing here is called.

const path = require('path');

/** Where else to look for programs if the login shell's PATH was not read: the native Claude Code build, Homebrew on Apple Silicon and Intel. */
const UNIX_EXTRA = ['/opt/homebrew/bin', '/usr/local/bin'];
/** How long to wait for the login shell. Longer, and the program starts with PATH as it is plus UNIX_EXTRA. */
const SHELL_PATH_MS = 3000;
/** A marker around PATH in the shell output: .zshrc may print its own text (a greeting, warnings). */
const MARK = '__KERMACH_PATH__';

/**
 * PATH from the shell output: the text between two markers. No markers, or nothing between them, gives ''.
 * @param {string} out @param {string} [mark]
 */
function parseShellPath(out, mark = MARK) {
  const a = String(out || '').indexOf(mark);
  if (a < 0) return '';
  const b = out.indexOf(mark, a + mark.length);
  if (b < 0) return '';
  return out.slice(a + mark.length, b).trim();
}

/**
 * The final PATH. If the shell answered, its PATH. If not, PATH as it is plus ~/.local/bin and the UNIX_EXTRA entries not yet in it.
 * @param {string} shellPath @param {string | undefined} envPath @param {string} home
 */
function mergePath(shellPath, envPath, home) {
  if (shellPath) return shellPath;
  const dirs = (envPath || '').split(':').filter(Boolean);
  for (const d of [path.posix.join(home, '.local', 'bin'), ...UNIX_EXTRA]) if (!dirs.includes(d)) dirs.push(d);
  return dirs.join(':');
}

/**
 * PATH as in Terminal. A program started from the Dock or Finder gets a short PATH from launchd (/usr/bin:/bin:/usr/sbin:/sbin),
 * without Homebrew, nvm and ~/.local/bin, so claude is not found. A shell with -i -l reads both .zprofile and .zshrc (nvm is usually there).
 * @param {{ shell: string, env: NodeJS.ProcessEnv, home: string, run: (file: string, args: string[], ms: number) => string }} o
 *   run - runs a command and returns its output; throws on a failure or a timeout
 * @returns {{ path: string, from: 'shell' | 'fallback' }}
 */
function loginPath({ shell, env, home, run }) {
  let out = '';
  // ${PATH} in braces: without them the shell would read the variable name PATH__KERMACH_PATH__, since an underscore continues a name.
  try { out = run(shell, ['-ilc', `printf '%s' "${MARK}\${PATH}${MARK}"`], SHELL_PATH_MS); } catch {}
  const got = parseShellPath(out);
  return { path: mergePath(got, env.PATH, home), from: got ? 'shell' : 'fallback' };
}

/** The process snapshot command: pid, parent, start time, command line. LC_ALL=C gives the start date in English, which Date.parse reads. */
const PS_ARGS = ['-A', '-o', 'pid=,ppid=,lstart=,command='];

/**
 * The ps output turned into processes in the same shape as the PowerShell table in proc-table.js (t1189). It is not called from src: the Mac-branch probe t222-unit keeps it (d397). lstart is five words, "Mon Oct  5 17:39:00 2026", with one-second precision.
 * @param {string} out
 * @returns {{ pid: number, ppid: number, started: number, cmd: string }[]}
 */
function parsePs(out) {
  const list = [];
  for (const line of String(out || '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s+\d{4})\s*(.*)$/.exec(line);
    if (!m) continue;
    const started = Date.parse(m[3].replace(/\s+/g, ' '));
    if (Number.isNaN(started)) continue;
    list.push({ pid: Number(m[1]), ppid: Number(m[2]), started, cmd: m[4] });
  }
  return list;
}

/**
 * Files that Windows runs instead of opening: the program does not open a link to them from a terminal (t58), and the Files plugin shows them in Explorer instead of running them (t327).
 * One list for both places (t503): before, main.js and plugins\files\main.js each kept a copy.
 */
// t2096 (Antigravity review, M7): .chm and .hlp help files run an embedded script; .wsc and .sct are scriptlets; .jnlp is Java Web Start;
// .library-ms, .search-ms, .searchconnector-ms are links that lead Explorer to a foreign address; .iso, .img, .vhd, .vhdx are disk images:
// Windows mounts them, and the files inside lose the "from the internet" mark; .xll is an Excel add-in, and .xbap, .gadget, .ws, .vb, .wsb, .msh*, .mde, .ade, .adp also run code.
const LINK_PROGRAMS = /\.(exe|com|bat|cmd|ps1|psm1|ps1xml|psd1|vbs|vbe|vb|js|jse|wsf|wsh|ws|wsc|sct|msc|msi|msp|msix|msixbundle|appx|appxbundle|appinstaller|scr|pif|lnk|url|reg|hta|cpl|jar|jnlp|appref-ms|application|scf|inf|diagcab|settingcontent-ms|py|pyw|sh|chm|hlp|library-ms|search-ms|searchconnector-ms|iso|img|vhd|vhdx|xll|xbap|gadget|wsb|msh|msh1|msh2|mshxml|msh1xml|msh2xml|mde|ade|adp)$/i;

/**
 * Of LINK_PROGRAMS and MAC_LINK_PROGRAMS, the scripts: plain text, so a link to them (src\main\main.js:120) opens for reading in Notepad or TextEdit,
 * not in the default program, which would run them (t1209, d127). Exe files, installers, shortcuts and link files are not included: they are still refused.
 */
const LINK_TEXT = /\.(js|jse|ps1|psm1|psd1|cmd|bat|vbs|wsf|py|pyw|sh|zsh|bash|rb|pl|command)$/i;

/**
 * Files that macOS runs instead of opening: the program does not open a link to them from a terminal (t58, t222-B).
 * Programs and installers, scripts (Finder opens them in Terminal and runs them), system extensions, and link files to an address or a file.
 */
const MAC_LINK_PROGRAMS = /\.(app|command|tool|sh|zsh|bash|csh|ksh|pkg|mpkg|dmg|terminal|workflow|action|scpt|scptd|applescript|osax|prefpane|kext|webloc|inetloc|fileloc|jar|py|rb|pl|js)$/i;

/**
 * A file with the execute permission (also one without an extension): Finder opens it in Terminal and runs it.
 * @param {number} mode stat.mode
 */
const executable = (mode) => (mode & 0o111) !== 0;

module.exports = { parseShellPath, mergePath, loginPath, PS_ARGS, parsePs, LINK_PROGRAMS, MAC_LINK_PROGRAMS, LINK_TEXT, executable, UNIX_EXTRA, SHELL_PATH_MS, MARK };
