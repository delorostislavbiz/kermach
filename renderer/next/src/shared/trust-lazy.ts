// The question about a folder (trust-dialog.ts), loaded when the first one comes: most windows never show it.
import { Component } from 'effect/ui';

export const TrustDialog = Component.lazy('TrustDialog', () =>
  import('./trust-dialog.ts').then((module) => module.TrustDialog),
);
