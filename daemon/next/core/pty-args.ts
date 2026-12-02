// Pure core (plan 7.1). Ported from `quotedSpace`, `winArg`, `ptyArgs` of daemon/daemon.js, verbatim; the platform is a parameter.

/** Аргумент целиком в кавычках и с пробелом: node-pty (argsToCommandLine) его не закавычит, и он распадётся на два (t1216, d137). */
const quotedSpace = (a: string): boolean => a.length > 1 && a.startsWith('"') && a.endsWith('"') && /\s/.test(a);
/** Аргумент для командной строки Windows по правилам CommandLineToArgvW: в кавычках, " → \", обратные черты перед " и в конце удваиваются. */
const winArg = (a: string): string =>
  a && !/[\s"]/.test(a) ? a : `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;

/**
 * Аргументы для pty.spawn. На Windows с аргументом вида "a b" — готовая командная строка (node-pty берёт строку как есть):
 * программа получит его одним аргументом без изменений. Остальные случаи — массив, как раньше.
 */
export function ptyArgs(args: string[], platform: string): string[] | string {
  return platform === 'win32' && args.some(quotedSpace) ? args.map(winArg).join(' ') : args;
}
