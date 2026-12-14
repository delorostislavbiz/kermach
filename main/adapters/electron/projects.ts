// The Electron edge of the project list (main/projects.ts, Migration 04 part B, item 14): Orca's project picture read
// and shrunk by nativeImage. Electron is taken at the call: under Node (the probes) the call throws, and projects.ts
// takes the picture as is, as before.
import type { Pictures } from '../../projects.ts';

/** nativeImage.createFromDataURL. */
export const pictures: Pictures = {
  fromDataURL: (src) => (require('electron') as typeof import('electron')).nativeImage.createFromDataURL(src),
};
