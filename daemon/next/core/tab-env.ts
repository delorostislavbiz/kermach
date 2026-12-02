// Pure core (plan 7.1, contract "Tab environment" of plan 2): the environment of a terminal.
// Ported from `terminalEnv()` of daemon/daemon.js: rules verbatim, Russian comments kept. The only change: the process
// environment, the platform, the hook token and the hook port are parameters.

// Переменные запускающей сессии (Claude Code, Орка, сам Electron) в терминалы не попадают:
// иначе claude внутри подключится к чужой сессии или сработают чужие хуки (журнал 17:09).
// Исключение — CLAUDE_CONFIG_DIR (t1193): своя папка настроек человека.
const FOREIGN_ENV = /^(?!CLAUDE_CONFIG_DIR$)(CLAUDE|ANTHROPIC_|MCP_|ORCA_|ELECTRON_|CCD_)/i;

export interface TabEnvInput {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly extra?: Readonly<Record<string, string>> | undefined;
  readonly platform: string;
  readonly hookToken: string;
  /** Ключ вкладки (номер терминала у демона): хук шлёт его заголовком. */
  readonly tabKey: string;
  /** Порт приёмника хуков, '' — приёмника нет. */
  readonly hookPort: string;
}

export function tabEnv(o: TabEnvInput): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(o.env)) {
    if (!FOREIGN_ENV.test(k) && v !== undefined) env[k] = v;
  }
  env.COLORTERM = 'truecolor';
  // cmd.exe не ищет программу в текущей папке (t799): node.bat или git.bat, подложенные в папку проекта, не запустятся вместо настоящих.
  if (o.platform === 'win32') env.NoDefaultCurrentDirectoryInExePath = '1';
  // Windows не различает регистр имён (t1211): переменная плагина заменяет одноимённую в любом регистре.
  if (o.platform === 'win32' && o.extra) {
    const over = new Set(Object.keys(o.extra).map((k) => k.toUpperCase()));
    for (const k of Object.keys(env)) if (over.has(k.toUpperCase())) delete env[k];
  }
  // Старые TERMINALUS_* из окружения окна (проверки, вкладка внутри вкладки) не нужны: хук и kermach читают KERMACH_* первым.
  for (const k of Object.keys(env)) if (/^TERMINALUS_(HOOK_TOKEN|TAB_KEY|HOOK_PORT)$/i.test(k)) delete env[k];
  return {
    ...env,
    ...(o.extra || {}),
    KERMACH_HOOK_TOKEN: o.hookToken,
    KERMACH_TAB_KEY: o.tabKey,
    KERMACH_HOOK_PORT: o.hookPort,
  };
}
