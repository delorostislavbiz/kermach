// Pure core (plan 7.1). Ported from `quotedSpace`, `winArg`, `ptyArgs` of daemon/daemon.js, verbatim; the platform is a parameter.

/** An argument that is wholly in quotes and has a space: node-pty (argsToCommandLine) would not quote it, and it would fall apart into two (t1216, d137). */
const quotedSpace = (a: string): boolean => a.length > 1 && a.startsWith('"') && a.endsWith('"') && /\s/.test(a);
/** An argument for the Windows command line by the rules of CommandLineToArgvW: in quotes, " → \", backslashes before " and at the end are doubled. */
const winArg = (a: string): string =>
  a && !/[\s"]/.test(a) ? a : `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;

/**
 * The arguments for pty.spawn. On Windows, with an argument of the form "a b", a ready command line is passed (node-pty takes the string as it is):
 * the program gets it as one argument, unchanged. In all other cases an array is passed, as before.
 */
export function ptyArgs(args: string[], platform: string): string[] | string {
  return platform === 'win32' && args.some(quotedSpace) ? args.map(winArg).join(' ') : args;
}
