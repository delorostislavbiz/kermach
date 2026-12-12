// Pure core (plan 7.1, contract "Tab environment" of plan 2): the environment of a terminal.
// Ported from `terminalEnv()` of daemon/daemon.js: rules verbatim. The only change: the process
// environment, the platform, the hook token and the hook port are parameters.

// The variables of the launching session (Claude Code, Orca, Electron itself) do not reach the terminals:
// otherwise a claude inside would join a foreign session or foreign hooks would fire (journal 17:09).
// The exception is CLAUDE_CONFIG_DIR (t1193): the settings folder of the person.
const FOREIGN_ENV = /^(?!CLAUDE_CONFIG_DIR$)(CLAUDE|ANTHROPIC_|MCP_|ORCA_|ELECTRON_|CCD_)/i;

export interface TabEnvInput {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly extra?: Readonly<Record<string, string>> | undefined;
  readonly platform: string;
  readonly hookToken: string;
  /** The key of the tab (the terminal number in the daemon): the hook sends it as a header. */
  readonly tabKey: string;
  /** The port of the hook receiver, '' — there is no receiver. */
  readonly hookPort: string;
}

export function tabEnv(o: TabEnvInput): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(o.env)) {
    if (!FOREIGN_ENV.test(k) && v !== undefined) env[k] = v;
  }
  env.COLORTERM = 'truecolor';
  // cmd.exe does not look for a program in the current folder (t799): a node.bat or git.bat planted in the project folder will not run instead of the real ones.
  if (o.platform === 'win32') env.NoDefaultCurrentDirectoryInExePath = '1';
  // Windows ignores the case of names (t1211): a plugin variable replaces the variable of the same name in any case.
  if (o.platform === 'win32' && o.extra) {
    const over = new Set(Object.keys(o.extra).map((k) => k.toUpperCase()));
    for (const k of Object.keys(env)) if (over.has(k.toUpperCase())) delete env[k];
  }
  // The old TERMINALUS_* variables from the environment of the window (checks, a tab inside a tab) are not needed: the hook and kermach read KERMACH_* first.
  for (const k of Object.keys(env)) if (/^TERMINALUS_(HOOK_TOKEN|TAB_KEY|HOOK_PORT)$/i.test(k)) delete env[k];
  return {
    ...env,
    ...o.extra,
    KERMACH_HOOK_TOKEN: o.hookToken,
    KERMACH_TAB_KEY: o.tabKey,
    KERMACH_HOOK_PORT: o.hookPort,
  };
}
