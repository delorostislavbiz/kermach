// The state of a tab through a whole turn of an agent that has no hooks: the title of its window is the only sign. The
// titles are recorded from the real agents (test/fixtures/agent-scenes/scenes.json); the person answers with Enter.
// What one title means to the rules is in the unit tests of agent-state; here is the sequence a person sees in the tab.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { startDaemon, tab, type World } from './harness.ts';

const FILE = path.join(import.meta.dirname, '..', 'fixtures', 'agent-scenes', 'scenes.json');
const SCENES: Record<string, string[]> = JSON.parse(fs.readFileSync(FILE, 'utf8'));
/** The mark of a pause in a scene: here the person answers. */
const ANSWER = '<ОТВЕТ>';

let w: World;
afterEach(async () => {
  await w?.dispose();
});

const ASKED = ['working', 'waiting', 'done', 'working', 'done'];
const PLAIN = ['working', 'done'];

describe('a tab shows what the agent does by the titles of its window', () => {
  it.each([
    ['grok', 'agent:grok', ASKED],
    // A topic with the word "waiting" is not a question.
    ['grok-topic', 'agent:grok', PLAIN],
    ['gemini', 'agent:gemini', ASKED],
    ['pi', 'agent:pi', ASKED],
    ['omp', 'agent:omp', ASKED],
    ['cursor', 'agent:cursor', ASKED],
    ['droid', 'agent:droid', PLAIN],
    ['hermes', 'agent:hermes', PLAIN],
    ['opencode', 'agent:opencode', PLAIN],
    // Its titles do not show the end of a turn, so the tab has no state; neither has a plain terminal.
    ['amp', 'agent:amp', []],
    ['grok', '', []],
  ] as [string, string, string[]][])('the scene %s in a tab of the kind "%s": %j', async (scene, kind, want) => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const { sid } = (await c.ask(tab({ meta: kind ? { kind } : {} }))).session;
    const now = async (): Promise<string> =>
      (await c.ask({ cmd: 'list' })).sessions.find((s: any) => s.sid === sid).state || '';
    expect(SCENES[scene]!.length).toBeGreaterThan(2);
    for (const title of SCENES[scene]!) {
      if (title === ANSWER) {
        if (want.length) expect(await now()).toBe('waiting');
        await c.ask({ cmd: 'write', sid, data: '\r' });
      } else w.ptys[0]!.emit(`\x1b]0;${title}\x07`);
      for (let i = 0; i < 2; i++) {
        await w.settle();
        await w.screensSettled();
      }
    }
    expect(c.frames.filter((f) => f.ev === 'state').map((f) => f.state)).toEqual(want);
    expect(await now()).toBe(want.at(-1) ?? '');
  });
});
