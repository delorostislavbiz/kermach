// Unit tests of the pure core (plan 7.1): hook parsers and secret masking in commands.
// The same cases run on two providers: legacy — the functions cut out of daemon/daemon.js as text (the reference),
// next — daemon/next/core/hook-talk.ts. The expected values are what legacy returns: each case is asserted on legacy
// first, so a wrong expectation fails there, not on the port.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as next from '../../../daemon/next/core/hook-talk.ts';
import { liveTabFiles } from '../../../daemon/next/infra/TabFiles.ts';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
type Api = Pick<typeof next, 'permOf' | 'askOf' | 'cmdSecretValues' | 'hideCmdSecrets'> & {
  talkOf: (event: string, e: any, known?: Set<string> | null) => ReturnType<typeof next.talkOf>;
  /** The last reply in the transcript file. */
  lastReply: (file: unknown) => string;
};

// In legacy `lastReply` reads the file itself and `talkOf` calls it. In next the tail of the file is read by
// infra/TabFiles.ts and the rules take it as text (plan 03 S7.8): the two halves are put together here the way
// domain/hooks.ts does it.
const tail = liveTabFiles().transcriptTail;
const N: Api = {
  ...next,
  lastReply: (file) => next.lastReply(tail(file)),
  talkOf: (event, e, known = null) =>
    next.talkOf(
      event,
      e,
      known,
      event === 'Stop' && !e.last_assistant_message ? next.lastReply(tail(e.transcript_path)) : undefined,
    ),
};

const legacy = (): Api => {
  const src = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'), 'utf8');
  const fn = (name: string): string => {
    const a = src.indexOf(`function ${name}(`);
    if (a < 0) throw new Error(`no function ${name} in daemon/daemon.js`);
    return src.slice(a, src.indexOf('\n}\n', a) + 2);
  };
  const names = ['permOf', 'talkOf', 'askOf', 'lastReply', 'cmdSecretValues', 'hideCmdSecrets'];
  const { hideSecrets, hideKnown } = require(
    path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'secrets.js'),
  );
  return new Function(
    'fs',
    'hideSecrets',
    'hideKnown',
    `const TALK_MAX = 300; const TRANSCRIPT_TAIL = 64 * 1024;\n${names.map(fn).join('\n')}\nreturn { ${names.join(', ')} };`,
  )(fs, hideSecrets, hideKnown);
};
const L = legacy();

const transcript = path.join(os.tmpdir(), `kermach-hook-talk-${process.pid}.jsonl`);
fs.writeFileSync(
  transcript,
  [
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'старый ответ' }] } }),
    JSON.stringify({ type: 'user', message: { content: 'вопрос человека' } }),
    JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use' }, { type: 'text', text: 'ответ из журнала' }] },
    }),
    '{ битая строка',
  ].join('\n'),
);

// The last turn has no reply yet: the reply of the turn before must not be taken.
const asked = path.join(os.tmpdir(), `kermach-hook-talk-asked-${process.pid}.jsonl`);
fs.writeFileSync(
  asked,
  [
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'старый ответ' }] } }),
    JSON.stringify({ type: 'user', message: { content: 'вопрос человека' } }),
  ].join('\n'),
);

const cmds = [
  'curl -H "Authorization: Bearer abc123def" https://x.y/v1',
  'curl -u admin:hunter2 https://x.y',
  'docker run -u 1000:1000 image',
  'tool --token none --password через',
  'MY_TOKEN=s3cr3tvalue node app.js',
  'curl "https://x.y/v1?key=zzz999&page=2"',
  '{"api-key": "k-12345 with space"}',
  'mysql --password=p4ss -h host',
  'echo secret: string',
  'обычная команда без секретов',
];
const replies = [
  'Готово. Так оставить или взять другой вариант?',
  'Первый абзац.\n\nВторой абзац: всё сделано. Продолжать?',
  'Вопросов нет.',
  'Что дальше? Ничего.',
  'Сделал **так**. Подходит?**',
];

const calls: Array<[string, (a: Api) => unknown]> = [
  ...cmds.map((c): [string, (a: Api) => unknown] => [`hideCmdSecrets: ${c}`, (a) => a.hideCmdSecrets(c)]),
  ...cmds.map((c): [string, (a: Api) => unknown] => [`cmdSecretValues: ${c}`, (a) => a.cmdSecretValues(c)]),
  ...replies.map((r): [string, (a: Api) => unknown] => [`askOf: ${r.slice(0, 30)}`, (a) => a.askOf(r)]),
  ...replies.map((r): [string, (a: Api) => unknown] => [
    `talkOf Stop: ${r.slice(0, 30)}`,
    (a) => a.talkOf('Stop', { last_assistant_message: r }),
  ]),
  ['talkOf prompt', (a) => a.talkOf('UserPromptSubmit', { prompt: '  привет\n\tмир  ' })],
  ['talkOf prompt with a secret', (a) => a.talkOf('UserPromptSubmit', { prompt: cmds[0] })],
  ['talkOf prompt longer than 300', (a) => a.talkOf('UserPromptSubmit', { prompt: 'я'.repeat(500) })],
  ['talkOf empty prompt', (a) => a.talkOf('UserPromptSubmit', { prompt: '   ' })],
  ['talkOf not a string', (a) => a.talkOf('UserPromptSubmit', { prompt: 42 })],
  ['talkOf another event', (a) => a.talkOf('Notification', { prompt: 'x' })],
  ['talkOf Stop from the transcript', (a) => a.talkOf('Stop', { transcript_path: transcript })],
  [
    'talkOf with a known value',
    (a) => a.talkOf('Stop', { last_assistant_message: 'ключ zzz999 принят' }, new Set(['zzz999'])),
  ],
  ['lastReply', (a) => a.lastReply(transcript)],
  ['lastReply: not jsonl', (a) => a.lastReply('C:/nowhere/file.txt')],
  ['lastReply: missing file', (a) => a.lastReply('C:/nowhere/file.jsonl')],
  ['lastReply: the last turn has no reply yet', (a) => a.lastReply(asked)],
  ['permOf command', (a) => a.permOf('PermissionRequest', { tool_name: 'Bash', tool_input: { command: cmds[1] } })],
  [
    'permOf question',
    (a) =>
      a.permOf('PermissionRequest', {
        tool_name: 'AskUserQuestion',
        tool_input: { questions: [{ question: 'Какой вариант?' }] },
      }),
  ],
  [
    'permOf path',
    (a) => a.permOf('PermissionRequest', { tool_name: 'Read', tool_input: { file_path: 'C:\\x\\y.txt' } }),
  ],
  [
    'permOf long',
    (a) => a.permOf('PermissionRequest', { tool_name: 'T'.repeat(100), tool_input: { command: 'a '.repeat(200) } }),
  ],
  [
    'permOf known',
    (a) => a.permOf('PermissionRequest', { tool_input: { command: 'echo zzz999' } }, new Set(['zzz999'])),
  ],
  ['permOf another event', (a) => a.permOf('Stop', { tool_name: 'Bash' })],
];

describe('the reference: what legacy returns', () => {
  it('hides the values it should and keeps the words it should', () => {
    expect(L.hideCmdSecrets(cmds[0] ?? '')).toContain('[REDACTED:заголовок]');
    expect(L.hideCmdSecrets(cmds[0] ?? '')).not.toContain('abc123def');
    expect(L.hideCmdSecrets(cmds[1] ?? '')).not.toContain('hunter2');
    expect(L.hideCmdSecrets(cmds[2] ?? '')).toBe(cmds[2]);
    expect(L.hideCmdSecrets(cmds[3] ?? '')).toBe(cmds[3]);
    expect(L.cmdSecretValues(cmds[5] ?? '')).toEqual(['zzz999']);
    // The whole paragraph: the pattern matches from the start of the line first (measured on legacy).
    expect(L.askOf(replies[0] ?? '')).toBe('Готово. Так оставить или взять другой вариант?');
    expect(L.askOf(replies[1] ?? '')).toBe('Второй абзац: всё сделано. Продолжать?');
    expect(L.askOf(replies[2] ?? '')).toBe('');
    expect(L.lastReply(transcript)).toBe('ответ из журнала');
    expect(L.lastReply(asked)).toBe('');
    expect((L.talkOf('UserPromptSubmit', { prompt: 'я'.repeat(500) }) as any).text.length).toBe(300);
  });
});

describe('next returns the same as legacy', () => {
  it.each(calls)('%s', (_name, call) => {
    expect(call(N)).toEqual(call(L));
  });
  it(`covers ${calls.length} calls`, () => {
    expect(calls.length).toBe(48);
  });
});
