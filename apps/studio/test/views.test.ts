import { expect, test } from 'vitest';
import { Views, type Dock, type ViewName } from '../src/ui/views.ts';

const dock = (seen: string[]): Dock => ({ show: (v) => seen.push(`show ${v}`), close: (v) => seen.push(`close ${v}`), use: (l) => seen.push(`use ${l}`), reset: () => seen.push('reset'), count: () => undefined });

test('a view that is asked for before the panels exist opens when they do', () => {
  const v = new Views(() => undefined), seen: string[] = [];
  v.show('code');
  const leave = v.attach(dock(seen));
  expect(seen).toEqual(['show code']);
  leave(); v.close('code'); v.attach(dock(seen));
  expect(seen).toEqual(['show code']);
});

test('the studio hears about a change of the layout once', () => {
  let n = 0; const v = new Views(() => { n++; }), set = (...x: ViewName[]): ReadonlySet<ViewName> => new Set(x);
  v.report('picture', set('picture', 'film'), set('picture')); v.report('picture', set('film', 'picture'), set('picture'));
  expect(n).toBe(1);
  v.report('picture', set('picture', 'film'), set('film')); v.report('code', set('picture', 'film'), set('film'));
  expect(n).toBe(3); expect(v.shown.has('film')).toBe(true);
});
test('opening a film on the start page remembers the layout as well as the tab', () => {
  const v = new Views(() => undefined), seen: string[] = [];
  v.use('cut'); v.show('production');
  const leave = v.attach(dock(seen)); leave(); v.attach(dock(seen));
  expect(seen).toEqual(['use cut', 'show production']);
});
test('a saved mixer yields to the cut after the layout has been restored', () => {
  const v = new Views(() => undefined), seen: string[] = [];
  v.use('cut'); v.cover('mixer'); v.show('monitor'); v.show('sequence');
  const leave = v.attach({ ...dock(seen), cover: (p) => seen.push(`cover ${p}`) }); leave(); v.attach(dock(seen));
  expect(seen).toEqual(['use cut', 'cover mixer', 'show monitor', 'show sequence']);
});
