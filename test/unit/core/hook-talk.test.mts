// Unit tests of the pure core (plan 7.1): hook parsers and secret masking in commands.
// daemon/next/core/hook-talk.ts is held to what the same functions of the legacy daemon answered
// (test/fixtures/legacy-daemon-answers/hook-talk.json).
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as next from '../../../daemon/next/core/hook-talk.ts';
import { liveTabFiles } from '../../../daemon/next/infra/TabFiles.ts';
import { recorded } from '../legacy-record.mts';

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

describe('secrets, questions and replies', () => {
  it('hides the values it should and keeps the words it should', () => {
    expect(N.hideCmdSecrets(cmds[0] ?? '')).toContain('[REDACTED:заголовок]');
    expect(N.hideCmdSecrets(cmds[0] ?? '')).not.toContain('abc123def');
    expect(N.hideCmdSecrets(cmds[1] ?? '')).not.toContain('hunter2');
    expect(N.hideCmdSecrets(cmds[2] ?? '')).toBe(cmds[2]);
    expect(N.hideCmdSecrets(cmds[3] ?? '')).toBe(cmds[3]);
    expect(N.cmdSecretValues(cmds[5] ?? '')).toEqual(['zzz999']);
    // The whole paragraph: the pattern matches from the start of the line first (measured on the legacy daemon).
    expect(N.askOf(replies[0] ?? '')).toBe('Готово. Так оставить или взять другой вариант?');
    expect(N.askOf(replies[1] ?? '')).toBe('Второй абзац: всё сделано. Продолжать?');
    expect(N.askOf(replies[2] ?? '')).toBe('');
    expect(N.lastReply(transcript)).toBe('ответ из журнала');
    expect(N.lastReply(asked)).toBe('');
    expect((N.talkOf('UserPromptSubmit', { prompt: 'я'.repeat(500) }) as any).text.length).toBe(300);
  });
});

describe('the answers are those of the legacy daemon', () => {
  const held = recorded('hook-talk', 'legacy-daemon-answers');
  it.each(calls)('%s', (name, call) => {
    const now = call(N);
    // A record cannot tell `undefined` from `null`: no answer is `undefined`.
    expect(now).toBeDefined();
    held.same(name, now);
  });
  it(`covers ${calls.length} calls`, () => {
    expect(calls.length).toBe(48);
    expect(calls.map(([name]) => name)).toEqual(held.keys());
  });
});
