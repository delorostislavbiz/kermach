// What a terminal asks of the system (renderer/next/src/adapter/system.ts; docs/renderer-inventory.md X5–X7, X9), on the fake
// bridge: each call goes to its own channel with its arguments as they are, and the answer comes back as it is.
import { Effect, Layer } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { System } from '../../renderer/next/src/adapter/system.ts';

const systemOn = (handlers: Parameters<typeof makeFake>[0]) => {
  const fake = makeFake(handlers);
  const system = Effect.runSync(System.pipe(Effect.provide(System.layer.pipe(Layer.provide(fake.layer)))));
  return { fake, system };
};

describe('the system calls of a terminal', () => {
  it('each goes to its channel, and the answer comes back as main gave it', async () => {
    const answers = {
      'clip:read': { text: 'ab' },
      'link:open': { error: 'no program' },
      'link:has': { has: true, dir: true },
      'link:project': { ok: true },
      'link:terminal': { ok: true },
      'term:image': { url: 'data:image/png;base64,AAAA' },
    };
    const { fake, system } = systemOn(
      Object.fromEntries(Object.entries(answers).map(([channel, answer]) => [channel, () => answer])),
    );
    expect(await system.clipRead()).toEqual(answers['clip:read']);
    expect(await system.openLink('https://example.com')).toEqual(answers['link:open']);
    expect(await system.linkHas('src/main')).toEqual(answers['link:has']);
    expect(await system.linkProject('C:/a')).toEqual(answers['link:project']);
    expect(await system.linkTerminal('C:/b')).toEqual(answers['link:terminal']);
    expect(await system.image('s1', 2)).toEqual(answers['term:image']);
    system.clipWrite('copied');
    system.log('a line');
    expect(fake.calls.map(({ ch, args }) => [ch, ...args])).toEqual([
      ['clip:read'],
      ['link:open', 'https://example.com'],
      ['link:has', 'src/main'],
      ['link:project', 'C:/a'],
      ['link:terminal', 'C:/b'],
      ['term:image', 's1', 2],
      ['clip:write', 'copied'],
      ['term:log', 'a line'],
    ]);
  });

  it('a failed call stays failed', async () => {
    const { system } = systemOn({});
    await expect(system.clipRead()).rejects.toThrow('clip:read');
    await expect(system.linkHas('src/main')).rejects.toThrow('link:has');
  });

  it('the path of a dropped file is the one of the bridge', () => {
    const { fake, system } = systemOn({});
    expect(system.filePath).toBe(fake.bridge.filePath);
  });
});
