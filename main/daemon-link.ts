// The link of the main process to the terminal daemon (t125), since Migration 04 S7 on Effect: the facade of
// main/daemon-link-facade.ts with the live wire and starter of main/daemon-wire.ts. The export is the old one of
// main/daemon-link.js, `create({ log, name })`, with two additions: `runtime` (MainRuntime of main.js) and `start()`.
import { Layer } from 'effect';
import type { DaemonStarter, DaemonWire } from './daemon-link-core.ts';
import { makeLink, type Link } from './daemon-link-facade.ts';
import { liveStarter, liveWire } from './daemon-wire.ts';
import type { MainRuntime } from './runtime.ts';

export type { Link } from './daemon-link-facade.ts';
export type { DaemonClient } from './daemon-wire.ts';

export function create(o: {
  readonly log: (msg: string) => void;
  readonly name: string;
  readonly runtime?: MainRuntime;
  readonly layer?: Layer.Layer<DaemonWire | DaemonStarter>;
  /** The test-only defect of the start fiber (main/main-clock.ts testDefect). */
  readonly defectAtStart?: boolean;
}): Link {
  return makeLink({ ...o, layer: o.layer ?? Layer.merge(liveWire, liveStarter) });
}
