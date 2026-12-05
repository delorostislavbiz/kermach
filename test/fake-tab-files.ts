// The files of a tab for the tests (daemon/next/infra/TabFiles.ts): nothing on the disk, nothing from the home folder
// of the user. A test puts in what the tab would find and reads back what the tab wrote.
import type { RolloutMeta } from '../daemon/next/core/codex-rollout.ts';
import type { TabFilesApi } from '../daemon/next/infra/TabFiles.ts';

export interface FakeTabFiles extends TabFilesApi {
  /** The version of Claude by the path of the transcript. */
  readonly versions: Map<string, string>;
  /** The tail of a transcript by its path. */
  readonly tails: Map<string, string>;
  /** Every path whose tail was asked for, in order. */
  readonly tailLooks: unknown[];
  /** The Codex journals: the first line of each and the time the file was changed. */
  readonly journals: { meta: RolloutMeta; changed: number }[];
  /** The `from` of every look into the journals, in order. */
  readonly looks: number[];
  /** The screens written, by the path of the log file. */
  readonly written: Map<string, readonly string[]>;
  /** Not empty — writing fails with this message. */
  failWrite: string;
}

export function fakeTabFiles(): FakeTabFiles {
  const f: FakeTabFiles = {
    versions: new Map(),
    tails: new Map(),
    tailLooks: [],
    journals: [],
    looks: [],
    written: new Map(),
    failWrite: '',
    transcriptVersion: (file) => f.versions.get(file) ?? '',
    transcriptTail: (file) => {
      f.tailLooks.push(file);
      return typeof file === 'string' ? (f.tails.get(file) ?? '') : '';
    },
    rollouts: (from) => {
      f.looks.push(from);
      return f.journals.filter((j) => j.changed >= from).map((j) => j.meta);
    },
    writeScreen: (file, lines) => {
      if (f.failWrite) throw new Error(f.failWrite);
      f.written.set(file, [...lines]);
    },
  };
  return f;
}
