// The first picture of a new page (D-065, D-068): what main/first-look.ts writes on <html> before the page's code runs is
// what the page itself writes after its first read (renderer/next/src/shared/look.ts), on every look of main.
import vm from 'node:vm';
import { describe, expect, it } from 'vite-plus/test';
import { script } from '../../main/first-look.ts';
import { lookWriter } from '../../renderer/next/src/shared/look.ts';
import { LOOKS, fakeRoot } from './legacy-page.mts';

/** Runs the script on a page of nothing whose address has `search`. */
const run = (look: unknown, o: { mac: boolean; sideOff: string[] }, search = '?id=p1') => {
  const root = fakeRoot();
  const context = { document: { documentElement: root.el }, location: { search }, URLSearchParams };
  vm.runInNewContext(script(look as Parameters<typeof script>[0], o), context);
  return root;
};
const none = { mac: false, sideOff: [] };

describe('main/first-look: the look before the first read', () => {
  it('is the look the page writes itself, on every look', () => {
    expect(LOOKS.length).toBeGreaterThan(10);
    for (const [name, look] of [...LOOKS, ['no look', null]] as const) {
      const own = fakeRoot();
      lookWriter(own.el as unknown as HTMLElement)(look as never);
      expect(run(look, none).shown(), name).toEqual(own.shown());
    }
  });

  it('hides the left panel of the project in the address when it is hidden, and of no other', () => {
    const o = { mac: false, sideOff: ['p1', 'p2'] };
    expect(run(null, o, '?id=p1').has('side-off')).toBe(true);
    expect(run(null, o, '?id=p3').has('side-off')).toBe(false);
    expect(run(null, o, '').has('side-off')).toBe(false);
  });

  it('has the class of macOS there only', () => {
    expect(run(null, { mac: true, sideOff: [] }).has('mac')).toBe(true);
    expect(run(null, none).has('mac')).toBe(false);
  });

  it('a text of a theme stays a text', () => {
    const look = { id: "'</script>", kind: 'dark', window: { bg: "'); throw 1; ('" }, terminal: null };
    expect(run(look, none).shown().vars['--bg']).toBe(look.window.bg);
  });
});
