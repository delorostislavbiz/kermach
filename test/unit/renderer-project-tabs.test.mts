// Which tabs of the project page have a pane and which one is shown (docs/renderer-inventory.md P25, P37, P38), after
// renderer/project-page.js `sync` and `show`.
import { describe, expect, it } from 'vite-plus/test';
import type { Tab } from '../../renderer/next/src/adapter/terminals.ts';
import { listed, NO_TABS, refused, shown, type Tabs } from '../../renderer/next/src/project/tabs.ts';

const tab = (sid: string, more: Partial<Tab> = {}): Tab => ({
  sid,
  alive: true,
  hidden: false,
  connecting: false,
  failed: false,
  notice: '',
  ...more,
});
const after = (...lists: readonly Tab[][]): Tabs => lists.reduce<Tabs>(listed, NO_TABS);
const sids = (tabs: Tabs) => tabs.panes.map((p) => p.sid);

describe('the tabs of the project page', () => {
  it('P37: the first tab is shown; a new order of the list moves no pane', () => {
    const tabs = after([tab('a'), tab('b')], [tab('b'), tab('c'), tab('a')]);
    expect(sids(tabs)).toEqual(['a', 'b', 'c']);
    expect(tabs).toMatchObject({ order: ['b', 'c', 'a'], active: 'a' });
    expect(after([])).toEqual(NO_TABS);
  });

  it('P25: a tab in the background gets a pane when it is shown, and keeps it', () => {
    const away = [tab('a'), tab('b', { hidden: true })];
    expect(sids(after(away))).toEqual(['a']);
    expect(sids(after(away, [tab('a'), tab('b')], away))).toEqual(['a', 'b']);
  });

  it('P25: the started tab takes the place of the one that waited, also on the screen (t192)', () => {
    const waits = [tab('a'), tab('b', { alive: false, connecting: true, notice: 'waits' }), tab('c')];
    const tabs = listed(shown(after(waits), 'b'), [tab('a'), tab('b2'), tab('c')]);
    expect(sids(tabs)).toEqual(['a', 'c', 'b2']);
    expect(tabs.active).toBe('b2');
    const last = listed(shown(after(waits), 'b'), [tab('a')]);
    expect(last.active).toBe('a');
  });

  it('P38: any other tab that left the list stays, with its text', () => {
    const tabs = after([tab('a'), tab('b')], [tab('b')]);
    expect(sids(tabs)).toEqual(['a', 'b']);
    expect(tabs.active).toBe('a');
  });

  it('P25: a new tab without a terminal has the notice of main, a known one only when it did not start (t778)', () => {
    const waits = tab('a', { alive: false, connecting: true, notice: 'waits' });
    expect(after([waits]).panes[0]).toEqual({ sid: 'a', alive: false, connecting: true, notice: 'waits' });
    const failed = tab('a', { alive: false, failed: true, notice: 'no such file' });
    expect(after([waits], [failed]).panes[0]).toMatchObject({ connecting: false, notice: 'no such file' });
    const ended = tab('a', { alive: false, notice: 'ended' });
    expect(after([tab('a')], [ended]).panes[0]).toMatchObject({ alive: false, notice: '' });
    expect(after([tab('a', { notice: 'of a live one' })]).panes[0]).toMatchObject({ notice: '' });
  });

  it('P38: a tab to show that is not here yet is shown when it comes; a later choice forgets it (t253)', () => {
    const waiting = shown(after([tab('a'), tab('b')]), 'c');
    expect(waiting).toMatchObject({ active: 'a', wanted: 'c' });
    expect(listed(waiting, [tab('a'), tab('b')])).toMatchObject({ active: 'a', wanted: 'c' });
    expect(listed(waiting, [tab('a'), tab('b'), tab('c')])).toMatchObject({ active: 'c', wanted: '' });
    expect(shown(waiting, 'b')).toMatchObject({ active: 'b', wanted: '' });
  });

  it('P38: a refused attach: the tab has no terminal any more, and says why', () => {
    const tabs = refused(after([tab('a'), tab('b')]), 'b', 'no link');
    expect(tabs.panes.map((p) => [p.alive, p.notice])).toEqual([
      [true, ''],
      [false, 'no link'],
    ]);
  });
});
