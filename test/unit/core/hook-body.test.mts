// The edge of hook events (daemon/next/core/hook-body.ts, plan 03 S8): what the Schema takes of a body.
import { describe, expect, it } from 'vite-plus/test';
import { isHookBodyError, readHookBody } from '../../../daemon/next/core/hook-body.ts';

describe('readHookBody', () => {
  it('an object: the fields the daemon reads, with their values as they came; nothing else of it', () => {
    const input = { command: 'ls' };
    const body = readHookBody({
      hook_event_name: 'PermissionRequest',
      session_id: 7,
      source: null,
      startedAt: '12',
      agent_id: { a: 1 },
      transcript_path: 5,
      prompt: ['x'],
      last_assistant_message: false,
      tool_name: 'Bash',
      tool_input: input,
      notification_type: 0,
      cwd: 'C:/somewhere',
      extra: { deep: [1, 2] },
    });
    expect(body).toEqual({
      hook_event_name: 'PermissionRequest',
      session_id: 7,
      source: null,
      startedAt: '12',
      agent_id: { a: 1 },
      transcript_path: 5,
      prompt: ['x'],
      last_assistant_message: false,
      tool_name: 'Bash',
      tool_input: input,
      notification_type: 0,
    });
    expect(isHookBodyError(body)).toBe(false);
  });

  it('a field that is not there is not there: no default is put in', () => {
    expect(readHookBody({ hook_event_name: 'Stop' })).toEqual({ hook_event_name: 'Stop' });
    expect(Object.keys(readHookBody({}) as object)).toEqual([]);
  });

  // divergence: D-008
  it('null is refused', () => {
    const body = readHookBody(null);
    expect(body).toEqual({ _tag: 'HookBodyNull' });
    expect(isHookBodyError(body)).toBe(true);
  });

  it.each([
    ['a number', 42],
    ['zero', 0],
    ['a string', 'Stop'],
    ['an empty string', ''],
    ['true', true],
    ['false', false],
    ['an array', [{ hook_event_name: 'Stop' }]],
    ['undefined', undefined],
  ] as [string, unknown][])('%s is an event without a name and without fields, as legacy read it', (_name, raw) => {
    expect(readHookBody(raw)).toEqual({});
  });
});
