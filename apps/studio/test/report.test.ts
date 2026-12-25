import { afterEach, expect, test, vi } from 'vitest';
import { slowPart, verdictOf } from '../src/measure.ts';
import { bringView, RateWatch, WindowLog } from '../src/ui/report.ts';
import type { Session } from '../src/ui/session.ts';

const problem = (message: string) => ({ severity: 'warning' as const, code: 'x', message });

test('each agent hears once what was said after it came', () => {
  const log = new WindowLog(), old = [problem('old')];
  log.say('before'); log.meet('a', old); log.say('one'); log.meet('b', old); log.say('two');
  expect(log.since('a', old)).toEqual({ said: ['one', 'two'], problems: [] });
  expect(log.since('b', [problem('new')])).toEqual({ said: ['two'], problems: [problem('new')] });
  expect(log.since('a', old)).toEqual({ said: [], problems: [] });
  for (let i = 0; i < 200; i++) log.say(`line ${i}`);
  expect(log.since('a', old).said).toHaveLength(8);
});

test('a slower scene is reported once, after the rate has settled', () => {
  const w = new RateWatch(), a = {}, b = {}, said: (string | null)[] = [];
  let t = 0; const run = (of: object, rate: number, share: number, ms: number, playing = true): void => { for (const end = t + ms; t < end; t += 100) said.push(w.tick(t, of, playing, rate, share, 60)); };
  run(a, 60, 1, 3000); run(b, 25, 1, 6000);
  expect(said.filter(Boolean)).toEqual(['The preview became slower with the last change: from 60 to 25 pictures per second. The scene is made for 60.']);
  said.length = 0; run(a, 58, 1, 6000); expect(said.filter(Boolean)).toEqual([]);
  run(b, 58, 0.5, 6000); expect(said.filter(Boolean)).toHaveLength(1); expect(said.find(Boolean)).toContain('from 100% to 50%');
  said.length = 0; run(a, 0, 1, 3000, false); run(b, 60, 1, 500); run(a, 20, 1, 5000); expect(said.filter(Boolean)).toEqual([]); // it had only just begun to play
});

const turns = (...ms: number[]) => ms.map((m, i) => ({ from: i, to: i + 0.9, ms: m }));
test('two versions differ only when the difference is larger than the noise', () => {
  expect(verdictOf(turns(10, 10.1, 9.9, 10), turns(14, 14.2, 13.9, 14))).toMatch(/40% slower/);
  expect(verdictOf(turns(10, 10.1, 9.9, 10), turns(6, 6.1, 6, 5.9))).toMatch(/40% faster/);
  expect(verdictOf(turns(10, 100, 10, 100), turns(12, 120, 12, 120))).toMatch(/20% slower/); // a film with a heavy part
  expect(verdictOf(turns(10, 11, 9.5, 10.4), turns(10.6, 9.7, 11.2, 10.1))).toMatch(/no clear difference/);
  expect(verdictOf(turns(10, 60, 12, 90), turns(80, 11, 70, 12))).toMatch(/too uneven/);
  expect(verdictOf(turns(10, 10), turns(20, 20))).toMatch(/too few/);
});
test('names the slow part of a film', () => {
  expect(slowPart(turns(20, 21, 150, 140, 22, 20, 21))).toEqual({ from: 2, to: 3.9, msPerFrame: 145 });
  expect(slowPart(turns(20, 21, 150, 22, 20))).toBeNull(); // one hiccup
});

afterEach(() => vi.unstubAllGlobals());
test('an agent opens a view only when that disturbs nobody', () => {
  const told: string[] = [], focus = { typing: false };
  vi.stubGlobal('document', { get activeElement() { return { matches: () => focus.typing }; } });
  const s = { views: { shown: new Set(['picture']), bring: (v: string) => (v === 'curves' ? 'large' : v === 'code' ? 'closed' : 'shown') }, presenting: false, busyHand: false, notice: null, tell: (n: { text: string }) => told.push(n.text) };
  const bring = (v: string, change: object = {}): boolean => bringView({ ...s, ...change } as unknown as Session, v).shown;
  expect([bring('performance'), bring('picture'), bring('curves'), bring('code'), bring('renders', { presenting: true }), bring('renders', { busyHand: true })]).toEqual([true, true, false, false, false, false]);
  focus.typing = true; expect(bring('renders')).toBe(false); focus.typing = false;
  expect(told).toEqual(['The agent opened Performance.']);
  expect(bring('renders', { notice: { text: 'Load it?', action: {} } })).toBe(true); expect(told).toHaveLength(1);
  expect(() => bring('toString')).toThrow(/no view/);
});
