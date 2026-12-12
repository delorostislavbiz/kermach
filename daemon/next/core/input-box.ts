// Pure core (plan 7.1): is the empty Claude input field at the bottom of the screen, and if not — why.
// Ported from the Session methods `inputBox()` and `boxWhy()` of daemon/daemon.js: the rules are verbatim, the Russian
// comments and ticket numbers are kept. The only change: the screen comes as an array of rows (one string per buffer
// line with its trailing blanks cut — `lines()` of infra/Screen.ts) instead of the buffer of the terminal.
// Unit tests: test/unit/core/input-box.test.mts runs the recorded screens of t2152 on this module and on the legacy text.

export type BoxWhy = 'search' | 'history' | 'menu' | 'none';

/**
 * The empty input box of Claude at the bottom of the screen (t2029): a "❯" line between two "────" rules among the last non-empty lines
 * (spikes\t1483-ask\screen-visible-2.txt). In a question and in a choice menu "❯ 1. …" stands without rules around it (screen-default.txt); a shell has no such box.
 * A history search with Ctrl+R (t2031) does not change the frame: "❯" between the same rules, but below them a line "search prompts:"
 * or "no matching prompt:" (.kermach\proofs\t2030\screen-4c-search-start.txt:33, :37) — this is not an empty box, Enter would send what was found.
 * The top rule may carry a label at the end (t2032): the agent name of --agent, the conversation name of -n or /rename — "──── seo-agent:seo-lead ─"
 * (.kermach\proofs\t2032\look-result.txt). Claude puts the label "History 100/100" at the start of the rule ("─── History …────") when a past command was
 * put into the box with the up arrow — this is not an empty box, and the rule does not accept such a line: at least 10 "─" are needed before a label.
 * The mark of the box is "❯" or ">" (t2152): Claude 2.1.332 without the TERM variable draws ">". ">" occurs in quotes of a reply, so the decision goes to the lowest row with the mark
 * and no indent: Claude draws the text of a reply and menu items with an indent (spikes\t2152-field-mark\screens-gt).
 */
export function inputBox(rows: readonly string[]): boolean {
  const lines: string[] = [];
  const raw: string[] = [];
  for (let i = Math.max(0, rows.length - 40); i < rows.length; i++) {
    const s = (rows[i] ?? '').trimEnd();
    if (s) {
      raw.push(s);
      lines.push(s.trim());
    }
  }
  const rule = (s: string | undefined): boolean => !!s && /^─{10,}$/.test(s);
  const top = (s: string | undefined): boolean => !!s && /^─{10,}(?: [^─]+ ─+)?$/.test(s);
  for (let i = lines.length - 2; i >= Math.max(1, lines.length - 10); i--) {
    // A grey hint of Claude may follow "❯" — the box is still empty (typed text is caught by draft). "❯ 1." is a choice item, not the box.
    if (!/^[❯>](\s|$)/.test(raw[i] ?? '')) continue;
    return (
      !/^[❯>]\s*\d+\./.test(lines[i] ?? '') &&
      top(lines[i - 1]) &&
      rule(lines[i + 1]) &&
      !lines.slice(i + 2).some((l) => /^(search prompts|no matching prompt):/.test(l))
    );
  }
  return false;
}

/**
 * Why inputBox did not find an empty box (t2046) — only for the hint at the ♨ icon; the decision "warm up or not" belongs to inputBox.
 * The screens of a real claude 2.1.326 are in .kermach\proofs\t2039\real-new\screen-*-start.txt.
 * 'search' — the Ctrl+R search is open (the line "search prompts:" under the box); 'history' — a past command is in the box: the label "History" at the start of the top rule;
 * 'menu' — a choice or a command window (/model, /rewind, /add-dir, an "allow?" question): the item "❯ 1." or "Esc to cancel" at the bottom;
 * 'none' — no box is seen: Claude is closed or another version draws the box differently.
 */
export function boxWhy(rows: readonly string[]): BoxWhy {
  const lines: string[] = [];
  for (let i = Math.max(0, rows.length - 40); i < rows.length; i++) {
    const s = (rows[i] ?? '').trim();
    if (s) lines.push(s);
  }
  const low = lines.slice(-12);
  if (low.some((l) => /^(search prompts|no matching prompt):/.test(l))) return 'search';
  const top = (s: string): boolean => /^─{10,}(?: [^─]+ ─+)?$/.test(s);
  for (let i = Math.max(1, lines.length - 10); i < lines.length - 1; i++) {
    const l = lines[i] ?? '';
    const above = lines[i - 1] ?? '';
    if (
      /^[❯>](\s|$)/.test(l) &&
      !/^[❯>]\s*\d+\./.test(l) &&
      /^─+ \S/.test(above) &&
      !top(above) &&
      /^─{10,}$/.test(lines[i + 1] ?? '')
    )
      return 'history';
  }
  if (low.some((l) => /^[❯>]\s*\d+\./.test(l) || /\bEsc to (cancel|exit|close|go back)\b/i.test(l))) return 'menu';
  return 'none';
}
