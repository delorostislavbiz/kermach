// The journal lines a page sends by term:log (window.kermach.log), with a limit (D-022, Migration 04 S6;
// docs/answers-04-s3.md §2). In 1.1.1 any page that reached the channel wrote what it sent, 100 kB a line, as often as
// it sent it (the crooked-ipc sweep). Now:
// - a line is cut at LINE_MAX characters, with the length it had;
// - each window may write BURST lines at once and then one a second (a bucket: it refills by one a second). The pages
//   of the program send up to 28 lines when a window opens (the baselines of test/transcripts/main/), so they are not
//   cut; a page that floods gets its lines dropped, and one line says how many when it may write again.
// Like the sender check's one line a second (main/sender.js), but per window and with room for a window's start.

export const LINE_MAX = 2000;
export const BURST = 60;
const REFILL_MS = 1000;
const WINDOWS_MAX = 200;

interface Bucket {
  tokens: number;
  at: number;
  dropped: number;
}
const buckets = new Map<number, Bucket>();

/** For the unit test. */
export function _reset(): void {
  buckets.clear();
}

/**
 * The lines to write for one term:log call of the window `id` at `now` (ms): none (dropped), the page's line, or a
 * line of how many were dropped before it and the page's line. Each without the «[окно] » prefix.
 */
export function take(id: number, msg: unknown, now: number): string[] {
  let b = buckets.get(id);
  if (!b) {
    if (buckets.size >= WINDOWS_MAX) buckets.clear();
    b = { tokens: BURST, at: now, dropped: 0 };
    buckets.set(id, b);
  }
  b.tokens = Math.min(BURST, b.tokens + Math.max(0, now - b.at) / REFILL_MS);
  b.at = now;
  if (b.tokens < 1) {
    b.dropped++;
    return [];
  }
  b.tokens--;
  const text = String(msg);
  const line =
    text.length > LINE_MAX ? `${text.slice(0, LINE_MAX)}… (обрезано, в строке было ${text.length} знаков)` : text;
  const out: string[] = [];
  if (b.dropped) {
    out.push(`журнал окна: пропущено строк — ${b.dropped} (больше ${BURST} подряд, дальше не чаще одной в секунду)`);
    b.dropped = 0;
  }
  out.push(line);
  return out;
}
