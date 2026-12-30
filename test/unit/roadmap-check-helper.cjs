// The helper of check-run.js is C# that PowerShell compiles anew for every check: half a second each time. Here the same C#
// is compiled once and started as a program. The command, the job it is put into and the way they end stay real.
// Loaded by the tests and, through NODE_OPTIONS, by every kermach they start with KERMACH_TEST_HELPER in its environment.
'use strict';
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/** What the script does after its C#. If it is anything else, the program below would not be the same, and PowerShell is started as always. */
const STEPS =
  /^\s*\[KermachCheck\]::Take\(\[int\]\$env:KERMACH_CHECK_ROOT\)\s*\$asked = \[Console\]::In\.ReadLine\(\)\s*\[KermachCheck\]::End\(\)\s*if \(\$asked\) \{ exit (\d+) \}\s*$/;
const MAIN = `
public static class Program {
  public static int Main() {
    Console.Out.WriteLine(KermachCheck.Take(int.Parse(Environment.GetEnvironmentVariable("KERMACH_CHECK_ROOT"))));
    Console.Out.Flush();
    string asked = Console.In.ReadLine();
    KermachCheck.End();
    return string.IsNullOrEmpty(asked) ? 0 : CODE;
  }
}
`;

/** The program of this script; '' if there is none. @param {string} script @param {string} dir */
function build(script, dir) {
  const [, code = '', steps = ''] = /Add-Type -TypeDefinition @"\r?\n([\s\S]*?)\r?\n"@([\s\S]*)$/.exec(script) || [];
  const held = STEPS.exec(steps);
  if (!held) return '';
  const exe = path.join(dir, `helper-${crypto.createHash('sha256').update(script).digest('hex').slice(0, 16)}.exe`);
  if (fs.existsSync(exe)) return exe;
  const csc = path.join(process.env.SystemRoot || 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  if (!fs.existsSync(csc)) return '';
  // Under another name until it is whole: a kermach started meanwhile must not take a half of it.
  const half = `${exe}.${process.pid}`;
  const source = `${half}.cs`;
  try {
    fs.writeFileSync(source, code + MAIN.replace('CODE', held[1]));
    cp.execFileSync(csc, ['/nologo', '/optimize+', `/out:${half}`, source], { windowsHide: true, stdio: 'pipe' });
    fs.renameSync(half, exe);
  } catch {
    // Another kermach has made it meanwhile, or it cannot be compiled: then PowerShell says what is wrong with it.
    return fs.existsSync(exe) ? exe : '';
  }
  return exe;
}

/** off: PowerShell is started as always. */
const state = { off: false };

/** From here on this process starts the program instead of PowerShell; the answer takes it all back. @param {string} dir */
function install(dir) {
  const real = cp.spawn;
  /** @param {string} file @param {string[]} args @param {any} opt */
  const spawn = (file, args, opt) => {
    const at = !state.off && Array.isArray(args) && opt?.env?.KERMACH_CHECK_ROOT ? args.indexOf('-EncodedCommand') : -1;
    // A helper that is not PowerShell is of the test.
    const mine = at >= 0 && /powershell\.exe$/i.test(file);
    const exe = mine ? build(Buffer.from(args[at + 1], 'base64').toString('utf16le'), dir) : '';
    return exe ? real(exe, [], opt) : real(file, args, opt);
  };
  cp.spawn = /** @type {any} */ (spawn);
  return () => {
    cp.spawn = real;
  };
}

if (process.env.KERMACH_TEST_HELPER) install(process.env.KERMACH_TEST_HELPER);

module.exports = { build, install, state };
