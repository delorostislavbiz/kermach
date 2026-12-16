// The one-time copy of the localStorage keys `terminalus.*` to `kermach.*` (docs/renderer-inventory.md S2; t1307): the
// same as the block of renderer/theme.js. The old keys stay: a rollback to the previous version finds them. The mark
// `kermach.moved` guards it (t1315): without it a key the program removed would come back from the old one.
// One function without imports: test/smoke/theme-moved.cjs (T7) runs its text in a real Chromium storage, where the
// order of the keys changes with every insert (D-001).

/** Runs at the start of each new page, before the preferences are imported. A storage that cannot be used is left. */
export function moveOldKeys(storage?: Storage): void {
  try {
    const s = storage ?? localStorage;
    if (s.getItem('kermach.moved') === null) {
      // D-001: the old keys are collected first, then copied.
      const old: string[] = [];
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i) ?? '';
        if (k.startsWith('terminalus.')) old.push(k);
      }
      for (const k of old) {
        const to = `kermach.${k.slice(11)}`;
        const v = s.getItem(k);
        if (v !== null && s.getItem(to) === null) s.setItem(to, v);
      }
    }
    s.setItem('kermach.moved', '1');
  } catch {
    // no storage, or it is full: the page works without it, as the legacy one
  }
}
