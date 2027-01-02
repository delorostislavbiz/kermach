// Which tabs of the project page have a pane and which one is shown (docs/renderer-inventory.md P25, P37, P38), after
// renderer/project-page.js `sync` and `show`.
import { describe, expect, it } from 'vite-plus/test';
import type { Tab } from '../../renderer/next/src/adapter/terminals.ts';
import {
  closed,
  closing,
  exited,
  hidden,
  kept,
  inStrip,
  listed,
  lost,
  NO_TABS,
  refused,
  sameBackground,
  shown,
  type Tabs,
  updated,
} from '../../renderer/next/src/project/tabs.ts';
import { paneNeed } from '../../renderer/next/src/project/tabrow.ts';

const tab = (sid: string, more: Partial<Tab> = {}): Tab => ({
  sid,
  kind: 'shell',
  title: sid,
  color: '',
  runs: '',
  icon: '',
  bypass: false,
  warm: false,
  warmLast: null,
  state: '',
  alive: true,
  hidden: false,
  connecting: false,
  failed: false,
  notice: '',
  ctxWin: '',
  ctxRun: '',
  card: false,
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
    // Its place in the strip is counted with `c`, which left the list and stays: renderer-project-list-legacy.test.mts.
    expect(last.active).toBe('c');
  });

  it('P15: the strip has the tabs in the order of the list, then those that left it (project-page.js:2275)', () => {
    const tabs = after([tab('a'), tab('b'), tab('c')], [tab('c'), tab('a')]);
    expect(inStrip(tabs).map((p) => p.sid)).toEqual(['c', 'a', 'b']);
    expect(inStrip(NO_TABS)).toEqual([]);
  });

  it('what the rule "who needs the person" reads goes with each list, on a pane and in the background', () => {
    const asks = { state: 'done', unseen: true, asks: true };
    const tabs = after([tab('a', asks), tab('b', { ...asks, hidden: true })]);
    expect(tabs.panes[0]).toMatchObject(asks);
    expect(tabs.background[0]).toMatchObject(asks);
    expect(paneNeed(tabs.panes[0]!)).toBe('you');
    // It was opened: the keys go away, so the background is not the same and its row is drawn anew.
    const seen = listed(tabs, [tab('a', { state: 'done' }), tab('b', { state: 'done', hidden: true })]);
    expect(seen.panes[0]).not.toHaveProperty('unseen');
    expect(seen.panes[0]).not.toHaveProperty('asks');
    expect(sameBackground(tabs.background, seen.background)).toBe(false);
    expect(paneNeed(seen.panes[0]!)).toBe('quiet');
  });

  it('P38: any other tab that left the list stays, with its text', () => {
    const tabs = after([tab('a'), tab('b')], [tab('b')]);
    expect(sids(tabs)).toEqual(['a', 'b']);
    expect(tabs.active).toBe('a');
  });

  it('P25: a new tab without a terminal has the notice of main, a known one only when it did not start (t778)', () => {
    const waits = tab('a', { alive: false, connecting: true, notice: 'waits' });
    expect(after([waits]).panes[0]).toEqual({
      sid: 'a',
      kind: 'shell',
      title: 'a',
      color: '',
      runs: '',
      icon: '',
      bypass: false,
      warm: false,
      warmLast: null,
      ctxWin: '',
      ctxRun: '',
      card: false,
      state: '',
      alive: false,
      connecting: true,
      failed: false,
      notice: 'waits',
      lost: false,
      link: 0,
    });
    const failed = tab('a', { alive: false, failed: true, notice: 'no such file' });
    expect(after([waits], [failed]).panes[0]).toMatchObject({ connecting: false, notice: 'no such file' });
    const ended = tab('a', { alive: false, notice: 'ended' });
    expect(after([tab('a')], [ended]).panes[0]).toMatchObject({ alive: false, notice: '' });
    expect(after([tab('a', { notice: 'of a live one' })]).panes[0]).toMatchObject({ notice: '' });
  });

  it('P38: a tab to show that is not here yet is shown when it comes; a later choice does not forget it (t253)', () => {
    const waiting = shown(after([tab('a'), tab('b')]), 'c');
    expect(waiting).toMatchObject({ active: 'a', wanted: 'c' });
    expect(listed(waiting, [tab('a'), tab('b')])).toMatchObject({ active: 'a', wanted: 'c' });
    expect(listed(waiting, [tab('a'), tab('b'), tab('c')])).toMatchObject({ active: 'c', wanted: '' });
    expect(shown(waiting, 'b')).toMatchObject({ active: 'b', wanted: 'c' });
  });

  it('P22: after a lost link a tab of the new list is attached again, one that is not there has ended (t150)', () => {
    const dead = tab('d', { alive: false, notice: 'ended' });
    const away = lost(after([tab('a'), tab('b'), dead]), 'no link');
    expect(away.panes.map((p) => [p.alive, p.lost, p.notice])).toEqual([
      [true, true, 'no link'],
      [true, true, 'no link'],
      [false, false, 'ended'],
    ]);
    const back = listed(away, [tab('a'), dead]);
    expect(back.panes.map((p) => [p.sid, p.alive, p.lost, p.link, p.notice])).toEqual([
      ['a', true, false, 1, ''],
      ['b', false, false, 0, 'no link'],
      ['d', false, false, 0, 'ended'],
    ]);
    // Any other list attaches nothing.
    expect(listed(back, [tab('a'), dead]).panes[0]).toMatchObject({ link: 1 });
  });

  it('P22: a tab whose attach was refused because the link broke is attached after it too', () => {
    const tabs = refused(lost(after([tab('a')]), 'no link'), 'a', 'the pipe is closed');
    expect(listed(tabs, [tab('a')]).panes[0]).toMatchObject({ alive: true, link: 1, notice: '' });
  });

  it('a short reason of main goes to the row, the longer one to the terminal, in the first list and in a later one', () => {
    const dead = tab('a', { alive: false, failed: true, notice: 'press the button above', why: 'not trusted' });
    for (const tabs of [after([dead]), listed(after([tab('a')]), [dead])])
      expect(tabs.panes[0]).toMatchObject({ failed: true, notice: 'press the button above', why: 'not trusted' });
  });

  it('P38: the end of a program: its tab stays, with the last words', () => {
    const tabs = exited(after([tab('a'), tab('b')]), 'b', 'ended, code 0', 'exited');
    expect(tabs.panes.map((p) => [p.alive, p.notice])).toEqual([
      [true, ''],
      [false, 'ended, code 0'],
    ]);
    expect(listed(tabs, [tab('a'), tab('b', { alive: false, state: 'exited', notice: 'not running' })])).toEqual(tabs);
  });

  it('P23: the tab that goes to the background gives its place to the one open before it, else to its neighbour (t76)', () => {
    const three = after([tab('a'), tab('b'), tab('c')]);
    expect(hidden(three, 'a')).toMatchObject({ active: 'b' });
    expect(hidden(hidden(shown(three, 'c'), 'a'), 'c')).toMatchObject({ active: 'b' });
    expect(hidden(shown(shown(three, 'c'), 'b'), 'b')).toMatchObject({ active: 'c' });
    expect(hidden(three, 'c')).toMatchObject({ active: 'a' });
    expect(hidden(after([tab('a')]), 'a')).toMatchObject({ active: '', panes: [] });
    expect(hidden(three, 'x')).toBe(three);
  });

  it('P23: a hidden tab stays away until main says it is hidden, or asks to show it (d307)', () => {
    const all = [tab('a'), tab('b')];
    const away = hidden(after(all), 'b');
    expect(sids(listed(away, all))).toEqual(['a']);
    expect(sids(listed(listed(away, [tab('a'), tab('b', { hidden: true })]), all))).toEqual(['a', 'b']);
    const asked = listed(shown(away, 'b'), all);
    expect(sids(asked)).toEqual(['a', 'b']);
    expect(asked.active).toBe('b');
  });

  it('P38: a refused attach: the tab has no terminal any more, and says why', () => {
    const tabs = refused(after([tab('a'), tab('b')]), 'b', 'no link');
    expect(tabs.panes.map((p) => [p.alive, p.notice])).toEqual([
      [true, ''],
      [false, 'no link'],
    ]);
  });
  it('P18: from the close until its answer a list does not bring the tab back, nor its end write "exited" (project-page.js:1113)', () => {
    const two = after([tab('a'), tab('b')]);
    const asked = closing(two, 'a');
    // A list on its way still has it, alive, and its program ends meanwhile.
    const meanwhile = exited(listed(asked, [tab('a', { title: 'new' }), tab('b')]), 'a', 'a exited, code 0', '');
    expect(meanwhile.panes.find((p) => p.sid === 'a')).toMatchObject({ title: 'a', alive: true, notice: '' });
    // Main closed it: it leaves, and a late list does not bring it back.
    const gone = listed(closed(meanwhile, 'a'), [tab('a'), tab('b')]);
    expect(sids(gone)).toEqual(['b']);
    expect(gone.active).toBe('b');
  });

  it('P18: a close main refused: the tab stays, with its words, and the lists have it again (project-page.js:1115)', () => {
    const stays = kept(closing(after([tab('a'), tab('b')]), 'a'), 'a', 'no link');
    expect(stays.panes.find((p) => p.sid === 'a')).toMatchObject({ alive: true, notice: 'no link' });
    expect(listed(stays, [tab('a', { title: 'new' }), tab('b')]).panes[0]).toMatchObject({ sid: 'a', title: 'new' });
    expect(exited(stays, 'a', 'gone', '').panes[0]).toMatchObject({ alive: false, notice: 'gone' });
  });

  it('P17: what main took of a new name, colour, icon, warm-up, window and restart goes on the tab at once (project-page.js:1087)', () => {
    const one = after([tab('a', { kind: 'claude', color: '#111111', icon: 'bot' })]);
    expect(updated(one, 'a', { title: 'Name' }).panes[0]).toMatchObject({
      title: 'Name',
      color: '#111111',
      icon: 'bot',
    });
    expect(updated(one, 'a', { color: '#222222', icon: 'pen' }).panes[0]).toMatchObject({
      title: 'a',
      color: '#222222',
      icon: 'pen',
    });
    expect(updated(one, 'a', { warm: true, ctxWin: '400000', connecting: true }).panes[0]).toMatchObject({
      warm: true,
      ctxWin: '400000',
      connecting: true,
    });
    expect(updated(one, 'x', { title: 'Name' })).toEqual(one);
  });
});
