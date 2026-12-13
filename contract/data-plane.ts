// The raw data plane (docs/main-design.md §1.5): plain types, no schema check per chunk and no RPC framing. They are on
// the path of every key press (echo 21.5 ms, §10).

/** The event of a terminal's output (main/terminals.js:1863-1866). */
export interface TermData {
  readonly sid: string;
  readonly data: string;
}
/** The send of a key press or a paste of the page. */
export interface TermWrite {
  readonly sid: string;
  readonly data: string;
}
/** The send of a new size. */
export interface TermResize {
  readonly sid: string;
  readonly cols: number;
  readonly rows: number;
}
