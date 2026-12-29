// What the check «shell tab answers» of the app smoke test says when it fails (issue #172): the text it read and the time it
// waited, so that a log of CI tells a slow cmd.exe from input that was lost. The condition of the check is pinned here too.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const { shellAnswer, pageSize, prompted } = createRequire(import.meta.url)('../smoke/shell-answer.cjs');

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
  it('is green when the terminal has cut the typed marker at its right edge: the rows are read as one line', async () => {
    // A tab of 72 columns, as CI had it: the prompt takes 66 of them.
    const place = String.raw`C:\Users\RUNNER~1\AppData\Local\Temp\kermach-smoke-iOMmKb\project>`;
    const typed = `Microsoft Windows [Version 10.0.26100.34034]\n\n${place}echo s\nmoke-marker`;
    expect(await run([`${typed}\nsmoke-marker\n\n${place}`])).toMatchObject({ ok: true, extra: '' });
    expect(await run([typed])).toMatchObject({ ok: false });
    // An answer written over the rest of a cut line (#172) is still a failure.
    expect(await run([`${place}echo s\nsmoke-marker`])).toMatchObject({ ok: false });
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

describe('smoke: the prompt of PowerShell on the screen', () => {
  const place = String.raw`PS C:\Users\RUNNER~1\AppData\Local\Temp\kermach-smoke-pages-iOMmKb\temp-agent\project>`;
  it('is seen on one row, and when the terminal has cut it at its right edge', () => {
    expect(prompted(`Windows PowerShell\n\n${place} `)).toBe(true);
    for (const at of [2, 20, 72, place.length - 1])
      expect(prompted(`Windows PowerShell\n\n${place.slice(0, at)}\n${place.slice(at)}\n`), `cut at ${at}`).toBe(true);
  });
  it('is not seen while there is none, or while a command is typed after it', () => {
    for (const text of ['', 'Windows PowerShell\n', `${place} dir`, `${place} dir\n one\n two`])
      expect(prompted(text), text).toBe(false);
  });
});

// #172: the page attaches to the new tab with its own size about 0.1 s after `create`. A command typed before that
// is echoed by ConPTY with cursor moves for the old width, after the daemon's copy of the screen is already narrower:
// the typed line is cut and the answer is written over its rest. So the check types only after the page gave the size.
type Info = { cols: number; rows: number; attached: number } | undefined;
async function sized(infos: Info[]) {
  let now = 0;
  let reads = 0;
  const sleep = async (ms: number) => void (now += ms);
  const info = async () => infos[Math.min(reads++, infos.length - 1)];
  const r: { ok: boolean; extra: string } = await pageSize(info, sleep, () => now);
  return { ...r, reads, now };
}
const TAB = { cols: 100, rows: 30, attached: 0 };

describe('app smoke: the shell tab is typed into after the page gave its size', () => {
  it('waits for the page to attach, then says the size it gave', async () => {
    expect(await sized([TAB, TAB, { cols: 123, rows: 27, attached: 1 }])).toEqual({
      ok: true,
      extra: 'the page gave 123x27',
      reads: 3,
      now: 200,
    });
  });
  it('the sign is the attach, not a size other than the one of `create`: the same size is also a size given', async () => {
    expect(await sized([{ ...TAB, attached: 1 }])).toMatchObject({ ok: true, extra: 'the page gave 100x30', reads: 1 });
  });
  it('no size from the page in 10 s is a refusal of its own, which says what the daemon has', async () => {
    expect(await sized([TAB])).toEqual({
      ok: false,
      extra:
        'the page did not attach to the tab in 10.0 s, 100 reads: the daemon has 100x30, attached 0; nothing was typed',
      reads: 100,
      now: 10_000,
    });
    expect((await sized([undefined])).extra).toBe(
      'the page did not attach to the tab in 10.0 s, 100 reads: the daemon has no such tab; nothing was typed',
    );
  });
  it('app-smoke.cjs waits for the size before it types the marker, and does not type when there is none', async () => {
    const src = readFileSync(new URL('../smoke/app-smoke.cjs', import.meta.url), 'utf8');
    const wait = src.indexOf('await pageSize(');
    const typed = src.indexOf(String.raw`data: 'echo smoke-marker\r'`);
    expect(wait).toBeGreaterThan(0);
    expect(typed).toBeGreaterThan(wait);
    expect(src.slice(wait, typed)).toMatch(/if \(size\.ok\)/);
  });
});
