// Unit tests of the reading of a client command (plan 7.1). The rules are those of the legacy daemon; the answers of a
// real daemon to the same messages are recorded in test/golden/transcripts/crooked.json.
import { describe, expect, it } from 'vite-plus/test';
import { readCommand } from '../../../daemon/next/core/command.ts';

describe('readCommand: soft, as the legacy daemon', () => {
  it('commands with no fields of their own; extra fields are ignored', () => {
    for (const cmd of ['list', 'detach', 'seen', 'kill', 'shutdown'])
      expect(readCommand({ cmd, sid: 'x', junk: [1] })).toEqual({ cmd });
  });
  it('an unknown command keeps its name as it came', () => {
    expect(readCommand({ cmd: 'nope' })).toEqual({ cmd: 'unknown', name: 'nope' });
    expect(readCommand({ cmd: 7 })).toEqual({ cmd: 'unknown', name: 7 });
    expect(readCommand({})).toEqual({ cmd: 'unknown', name: undefined });
    // hello after the handshake is not a command any more
    expect(readCommand({ cmd: 'hello' })).toEqual({ cmd: 'unknown', name: 'hello' });
  });
  it('write: data becomes text, whatever it is', () => {
    expect(readCommand({ cmd: 'write', data: 'ls\r' })).toEqual({ cmd: 'write', data: 'ls\r' });
    expect(readCommand({ cmd: 'write', data: 5 })).toEqual({ cmd: 'write', data: '5' });
    expect(readCommand({ cmd: 'write' })).toEqual({ cmd: 'write', data: 'undefined' });
  });
  it('attach: a size only when both numbers are given and are not zero; the values go on as they came', () => {
    expect(readCommand({ cmd: 'attach', cols: '91', rows: '26' })).toEqual({
      cmd: 'attach',
      size: { cols: '91', rows: '26' },
    });
    expect(readCommand({ cmd: 'attach', cols: 95 })).toEqual({ cmd: 'attach', size: null });
    expect(readCommand({ cmd: 'attach', cols: 0, rows: 0 })).toEqual({ cmd: 'attach', size: null });
    expect(readCommand({ cmd: 'attach' })).toEqual({ cmd: 'attach', size: null });
  });
  it('resize and read pass their fields on untouched', () => {
    expect(readCommand({ cmd: 'resize', cols: '90', rows: -3 })).toEqual({ cmd: 'resize', cols: '90', rows: -3 });
    expect(readCommand({ cmd: 'resize' })).toEqual({ cmd: 'resize', cols: undefined, rows: undefined });
    expect(readCommand({ cmd: 'read', format: 'html' })).toEqual({ cmd: 'read', format: 'html' });
  });
  it('update: a field counts when its key is present; the value is kept as it came', () => {
    expect(readCommand({ cmd: 'update', title: 12, color: '', nonsense: 1 })).toEqual({
      cmd: 'update',
      fields: [
        ['title', 12],
        ['color', ''],
      ],
      meta: null,
      titleGiven: true,
    });
    expect(readCommand({ cmd: 'update', title: null })).toMatchObject({ fields: [['title', null]], titleGiven: true });
    expect(readCommand({ cmd: 'update', icon: 'x' })).toMatchObject({ fields: [['icon', 'x']], titleGiven: false });
    expect(readCommand({ cmd: 'update' })).toEqual({ cmd: 'update', fields: [], meta: null, titleGiven: false });
  });
  it('update: meta only when it is an object (an array is one, a text is not)', () => {
    expect(readCommand({ cmd: 'update', meta: { n: 1 } })).toMatchObject({ meta: { n: 1 } });
    expect(readCommand({ cmd: 'update', meta: [1] })).toMatchObject({ meta: [1] });
    expect(readCommand({ cmd: 'update', meta: 'text' })).toMatchObject({ meta: null });
    expect(readCommand({ cmd: 'update', meta: null })).toMatchObject({ meta: null });
  });
  it('sleep: minutes from 0 to 1440, a text number is a number; the error names what came', () => {
    expect(readCommand({ cmd: 'sleep', min: '15' })).toEqual({ cmd: 'sleep', min: 15 });
    expect(readCommand({ cmd: 'sleep', min: 0 })).toEqual({ cmd: 'sleep', min: 0 });
    expect(readCommand({ cmd: 'sleep', min: 1440 })).toEqual({ cmd: 'sleep', min: 1440 });
    for (const min of ['abc', -1, 1441, undefined])
      expect(readCommand({ cmd: 'sleep', min })).toEqual({
        cmd: 'error',
        error: `порог сна — минуты от 0 до 1440, пришло ${min}`,
      });
  });
  it('codexHook: pre only as an array (items become text), file and cwd only as text, again only as true', () => {
    expect(readCommand({ cmd: 'codexHook', pre: ['a', 5], file: 'codex.exe', cwd: 'C:/x', again: true })).toEqual({
      cmd: 'codexHook',
      pre: ['a', '5'],
      file: 'codex.exe',
      cwd: 'C:/x',
      again: true,
    });
    expect(readCommand({ cmd: 'codexHook', pre: 'x', file: 5, cwd: 7, again: 1 })).toEqual({
      cmd: 'codexHook',
      pre: [],
      file: '',
      cwd: '',
      again: false,
    });
  });
  it('create and runs pass on what came', () => {
    expect(readCommand({ cmd: 'create', cwd: 'C:/x', file: 5 })).toEqual({ cmd: 'create', cwd: 'C:/x' });
    expect(readCommand({ cmd: 'runs', runs: 5 })).toEqual({ cmd: 'runs', runs: 5 });
    expect(readCommand({ cmd: 'runs' })).toEqual({ cmd: 'runs', runs: undefined });
  });
});
