// Unit tests of the pure core (plan 7.1, contract "Tab environment"): the environment of a terminal.
// daemon/next/core/tab-env.ts is held to what `terminalEnv` of the legacy daemon answered
// (test/fixtures/legacy-daemon-answers/tab-env.json).
import { describe, expect, it } from 'vite-plus/test';
import { tabEnv } from '../../../daemon/next/core/tab-env.ts';
import { recorded } from '../legacy-record.mts';

const TOKEN = 'token-of-this-daemon';

interface Case {
  readonly env: Record<string, string | undefined>;
  readonly extra?: Record<string, string>;
  readonly platform: string;
  readonly port: string;
}

const next = (o: Case, tabKey: string): Record<string, string> =>
  tabEnv({ env: o.env, extra: o.extra, platform: o.platform, hookToken: TOKEN, tabKey, hookPort: o.port });

const base = {
  PATH: 'C:\\bin',
  CLAUDE_CODE_ENTRYPOINT: 'cli',
  CLAUDECODE: '1',
  CLAUDE_CONFIG_DIR: 'C:\\cfg',
  ANTHROPIC_API_KEY: 'k',
  MCP_X: '1',
  ORCA_PANE_KEY: 'p',
  ELECTRON_RUN_AS_NODE: '1',
  CCD_X: '1',
  KERMACH_HOOK_TOKEN: 'inherited',
  KERMACH_TAB_KEY: 'inherited',
  KERMACH_HOOK_PORT: '1',
  TERMINALUS_HOOK_TOKEN: 'old',
  terminalus_tab_key: 'old',
  TERMINALUS_OTHER: 'kept',
  grok_config: 'lower',
  UNDEF: undefined,
};
const cases: Array<[string, Case]> = [
  ['windows, no extra', { env: base, platform: 'win32', port: '5000' }],
  [
    'windows, extra replaces a name in another case',
    { env: base, extra: { GROK_CONFIG: 'x', A: '1' }, platform: 'win32', port: '5000' },
  ],
  [
    'linux, extra does not replace another case',
    { env: base, extra: { GROK_CONFIG: 'x' }, platform: 'linux', port: '5000' },
  ],
  ['no hook receiver', { env: base, platform: 'win32', port: '' }],
  [
    'extra cannot set the hook variables',
    { env: {}, extra: { KERMACH_HOOK_TOKEN: 'mine', KERMACH_TAB_KEY: 'mine' }, platform: 'win32', port: '7' },
  ],
];

describe('the environment of a terminal', () => {
  it('drops foreign variables, keeps CLAUDE_CONFIG_DIR, sets its own hook variables', () => {
    const e = next(cases[0]![1], 'tab-1');
    expect(e).toMatchObject({
      PATH: 'C:\\bin',
      CLAUDE_CONFIG_DIR: 'C:\\cfg',
      COLORTERM: 'truecolor',
      NoDefaultCurrentDirectoryInExePath: '1',
      KERMACH_HOOK_TOKEN: TOKEN,
      KERMACH_TAB_KEY: 'tab-1',
      KERMACH_HOOK_PORT: '5000',
      TERMINALUS_OTHER: 'kept',
    });
    for (const k of [
      'CLAUDECODE',
      'ANTHROPIC_API_KEY',
      'MCP_X',
      'ORCA_PANE_KEY',
      'ELECTRON_RUN_AS_NODE',
      'CCD_X',
      'UNDEF',
    ])
      expect(e).not.toHaveProperty(k);
    expect(e).not.toHaveProperty('TERMINALUS_HOOK_TOKEN');
    expect(e).not.toHaveProperty('terminalus_tab_key');
    expect(next(cases[1]![1], 't')).not.toHaveProperty('grok_config');
    expect(next(cases[2]![1], 't')).toHaveProperty('grok_config', 'lower');
    expect(next(cases[2]![1], 't')).not.toHaveProperty('NoDefaultCurrentDirectoryInExePath');
    expect(next(cases[3]![1], 't').KERMACH_HOOK_PORT).toBe('');
    expect(next(cases[4]![1], 't').KERMACH_HOOK_TOKEN).toBe(TOKEN);
  });
});

describe('the answers are those of the legacy daemon', () => {
  const held = recorded('tab-env', 'legacy-daemon-answers');
  it.each(cases)('%s', (name, o) => {
    held.same(name, next(o, 'tab-1'));
  });
  it('every case of the record is here', () => {
    expect(cases.map(([name]) => name)).toEqual(held.keys());
  });
});
