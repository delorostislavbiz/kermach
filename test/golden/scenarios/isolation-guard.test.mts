// The stand refuses to start a daemon or to connect when its own folder and pipe are not the ones in the environment.
// On 06.12.2026 an edit of harness.ts lost the two lines that set them, and two runs stopped the daemon the
// developer was working in four times (report §30.5). Nothing is started here: the guard throws before the spawn and
// before the connect.
import { afterAll, afterEach, describe, expect, it } from 'vite-plus/test';
import { connect, DATA, PIPE, startDaemon, teardown } from '../harness.ts';

describe('the stand is isolated', { timeout: 20000 }, () => {
  afterEach(() => {
    process.env.KERMACH_DATA = DATA;
    process.env.KERMACH_PIPE = PIPE;
  });
  afterAll(async () => {
    await teardown();
  });

  it('has its own folder and pipe in the environment', () => {
    expect(process.env.KERMACH_DATA).toBe(DATA);
    expect(process.env.KERMACH_PIPE).toBe(PIPE);
    expect(PIPE).toMatch(/kermach-golden-/);
  });

  it('does not start a daemon without its pipe', () => {
    delete process.env.KERMACH_PIPE;
    expect(() => startDaemon()).toThrow(/not isolated/);
  });

  it('does not start a daemon in another data folder', () => {
    process.env.KERMACH_DATA = `${DATA}-other`;
    expect(() => startDaemon()).toThrow(/not isolated/);
  });

  it('does not start a daemon whose environment drops the pipe', () => {
    expect(() => startDaemon({ env: { KERMACH_PIPE: '' } })).toThrow(/not isolated/);
  });

  it('does not leave the data folder to the daemon under the real APPDATA', () => {
    expect(() => startDaemon({ env: { KERMACH_DATA: '' } })).toThrow(/not isolated/);
  });

  it('does not connect without its pipe', async () => {
    delete process.env.KERMACH_PIPE;
    await expect(connect({}, 500)).rejects.toThrow(/not isolated/);
  });
});
