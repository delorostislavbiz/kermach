import { expect, it } from 'vite-plus/test';
import { movedTo, remember } from '../../main/terminals/moved.ts';

it('a tab that came back twice is found by each of its earlier ids', () => {
  remember('p', 'a', 'b');
  remember('p', 'b', 'c');
  expect(movedTo('p', new Set(['c']))).toEqual({ a: 'c', b: 'c' });
});

it('a tab that is closed, and a tab of another project, are not named', () => {
  remember('q', 'a', 'b');
  remember('q', 'x', 'y');
  expect(movedTo('q', new Set(['b']))).toEqual({ a: 'b' });
  expect(movedTo('r', new Set(['b']))).toEqual({});
});
