// The refusals of `create` (daemon/next/core/create-refusal.ts, plan 03 S8): every tag gives the text legacy gives.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CreateRefused,
  createRefusalText,
  CWD_WAIT_MS,
  dirRefusal,
  refusalOf,
  spawnErrorText,
  type CreateRefusal,
} from '../../../daemon/next/core/create-refusal.ts';

const RECORDS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'golden', 'transcripts');
const LEGACY = fs.readFileSync(
  path.resolve(RECORDS, '..', '..', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'),
  'utf8',
);
const recorded = JSON.parse(fs.readFileSync(path.join(RECORDS, 'crooked.json'), 'utf8'));
const answer = (name: string): string => recorded[name][0].error;

describe('the text of a refusal of `create`', () => {
  it('the words recorded from the legacy daemon (transcripts/crooked.json)', () => {
    expect(createRefusalText({ _tag: 'NoFile' })).toBe(answer('create: no file'));
    expect(createRefusalText({ _tag: 'NoDir', cwd: 5 })).toBe(answer('create: cwd is a number'));
    expect(createRefusalText({ _tag: 'NoDir', cwd: ['C:\\'] })).toBe(answer('create: cwd is an array'));
    expect(createRefusalText({ _tag: 'SpawnFailed', message: answer('create: file is a number') })).toBe(
      answer('create: file is a number'),
    );
  });

  it('every tag, word for word', () => {
    const all: [CreateRefusal, string][] = [
      [{ _tag: 'Stopping' }, 'демон останавливается'],
      [{ _tag: 'DirSlow', cwd: '\\\\host\\share' }, 'папка \\\\host\\share не отвечает 3 с — сетевой диск недоступен?'],
      [{ _tag: 'NoDir', cwd: 'C:/nowhere' }, 'нет папки C:/nowhere'],
      [{ _tag: 'NoFile' }, 'не указана программа (file)'],
      [{ _tag: 'SpawnFailed', message: 'File not found: shell.exe' }, 'File not found: shell.exe'],
    ];
    for (const [r, text] of all) expect(createRefusalText(r)).toBe(text);
  });

  it('each of these texts is in the source of the legacy daemon, with the same limit of the folder check', () => {
    expect(CWD_WAIT_MS).toBe(3000);
    expect(LEGACY).toContain('const CWD_WAIT_MS = 3000;');
    expect(LEGACY).toContain("c.fail(id, 'демон останавливается')");
    expect(LEGACY).toContain('`папка ${cwd} не отвечает ${CWD_WAIT_MS / 1000} с — сетевой диск недоступен?`');
    expect(LEGACY).toContain('`нет папки ${cwd}`');
    expect(LEGACY).toContain("'не указана программа (file)'");
  });

  it('node-pty without conpty.dll: the text for a person, the same as legacy, with the reason in brackets', () => {
    const msg = 'Cannot find conpty.dll at C:/app';
    const text = spawnErrorText(msg);
    expect(text).not.toBe(msg);
    expect(text.endsWith(`(${msg})`)).toBe(true);
    // The whole sentence is in the source of legacy as a template with `${msg}`.
    expect(LEGACY).toContain(text.replace(msg, '${msg}'));
    expect(spawnErrorText('cannot FIND CONPTY.DLL')).not.toBe('cannot FIND CONPTY.DLL');
    expect(spawnErrorText('anything else')).toBe('anything else');
    expect(createRefusalText({ _tag: 'SpawnFailed', message: msg })).toBe(text);
  });
});

describe('the answer of the folder check', () => {
  it('in the order of legacy: the stop of the daemon, a network folder that is slow, a folder that is not there', () => {
    expect(dirRefusal(true, 'ok', 'C:/x')).toEqual({ _tag: 'Stopping' });
    expect(dirRefusal(true, 'slow', 'C:/x')).toEqual({ _tag: 'Stopping' });
    expect(dirRefusal(true, 'none', 'C:/x')).toEqual({ _tag: 'Stopping' });
    expect(dirRefusal(false, 'slow', '//h/s')).toEqual({ _tag: 'DirSlow', cwd: '//h/s' });
    expect(dirRefusal(false, 'none', 5)).toEqual({ _tag: 'NoDir', cwd: 5 });
    expect(dirRefusal(false, 'whatever', 'C:/x')).toEqual({ _tag: 'NoDir', cwd: 'C:/x' });
    expect(dirRefusal(false, 'ok', 'C:/x')).toBeNull();
  });
});

describe('what was thrown while a tab was being made', () => {
  it('a refusal of ours is itself, and its message is its text', () => {
    const e = new CreateRefused({ _tag: 'NoFile' });
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toBe('не указана программа (file)');
    expect(refusalOf(e)).toEqual({ _tag: 'NoFile' });
  });

  it('anything else is a start that failed, with its message; a thing that is not an error — as a text', () => {
    expect(refusalOf(new Error('boom'))).toEqual({ _tag: 'SpawnFailed', message: 'boom' });
    expect(refusalOf(new TypeError('arg.indexOf is not a function'))).toEqual({
      _tag: 'SpawnFailed',
      message: 'arg.indexOf is not a function',
    });
    expect(refusalOf('text')).toEqual({ _tag: 'SpawnFailed', message: 'text' });
    expect(refusalOf(new Error(''))).toEqual({ _tag: 'SpawnFailed', message: 'Error' });
  });
});
