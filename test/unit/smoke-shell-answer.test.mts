// What the check «shell tab answers» of the app smoke test says when it fails (issue #172): the text it read and the time it
// waited, so that a log of CI tells a slow cmd.exe from input that was lost. The condition of the check is pinned here too.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const { shellAnswer } = createRequire(import.meta.url)('../smoke/shell-answer.cjs');

/** The check over a screen that shows `screens` one after another and then stays at the last; the clock is made up. */
async function run(screens: string[], readMs = 0) {
  let now = 0;
  let reads = 0;
  const sleep = async (ms: number) => void (now += ms);
  const read = async () => {
    now += readMs;
    return screens[Math.min(reads++, screens.length - 1)];
  };
  const r: { ok: boolean; extra: string } = await shellAnswer(read, sleep, () => now);
  return { ...r, reads, now };
}
const PROMPT = 'Microsoft Windows\r\n\r\nD:\\project>';

describe('app smoke: «shell tab answers»', () => {
  it('is green when the marker is there twice, at once, and says nothing more', async () => {
    const r = await run([PROMPT, `${PROMPT}echo smoke-marker`, `${PROMPT}echo smoke-marker\r\nsmoke-marker\r\n`]);
    expect(r).toEqual({ ok: true, extra: '', reads: 3, now: 1500 });
  });
  it('is red after 20 reads, 0.5 s apart, also when the marker is there once', async () => {
    for (const screen of ['', PROMPT, `${PROMPT}echo smoke-marker`])
      expect(await run([screen])).toMatchObject({ ok: false, reads: 20, now: 10_000 });
  });
  it('a failure says how long it waited and what it read, on one line', async () => {
    const screen = `${PROMPT}echo smoke-marker`;
    const r = await run([screen], 30);
    expect(r.extra).toBe(
      `waited 10.6 s, 20 reads; the marker is there 1 time, not 2; the screen, ${screen.length} characters: ` +
        String.raw`"Microsoft Windows\r\n\r\nD:\\project>echo smoke-marker"`,
    );
    expect(r.extra).not.toMatch(/[\r\n]/);
  });
  it('an empty screen is said to be empty', async () => {
    expect((await run([''])).extra).toBe(
      'waited 10.0 s, 20 reads; the marker is there 0 times, not 2; the screen, 0 characters: ""',
    );
  });
  it('a long screen is cut to its end, and its whole length is said', async () => {
    const { extra } = await run([`first ${'x'.repeat(5000)} last`]);
    expect(extra).toContain('the screen, 5011 characters, its last 2000: "xxx');
    expect(extra).toMatch(/x last"$/);
    expect(extra.length).toBeLessThan(2200);
  });
});
