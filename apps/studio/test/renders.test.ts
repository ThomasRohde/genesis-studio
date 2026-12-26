import { expect, test } from 'vitest';
import { ago, clock, frameAt, left, size, timeOf } from '../src/ui/renders-text.ts';

test('ages and waiting times read like a person says them', () => {
  const now = Date.parse('2026-12-25T12:00:00Z'), before = (s: number): string => ago(now - s * 1000, now);
  expect([before(5), before(60), before(3 * 60), before(3600), before(5 * 3600), before(86_400), before(3 * 86_400)]).toEqual(['just now', '1 minute ago', '3 minutes ago', '1 hour ago', '5 hours ago', '1 day ago', '3 days ago']);
  expect(before(30 * 86_400)).toBe('on 25 November 2026');
  expect([left(20), left(300), left(3600), left(3600 + 1500), left(2 * 3600 - 60)]).toEqual(['less than a minute left', 'about 5 min left', 'about 1 h left', 'about 1 h 25 min left', 'about 2 h left']);
  expect(size(0)).toBe('0 B');
  expect([size(10), size(1.5e6), size(4.2e9), timeOf(8.208), timeOf(125), clock(68.5)]).toEqual(['1 kB', '1.5 MB', '4.2 GB', '8.21 s', '2 min 5 s', '01:08.50']);
});
test('the player names the frame that is on the screen', () => {
  for (const fps of [24, 23.976, 30, 60]) for (let f = 0; f < 400; f++) {
    expect(frameAt((f + 0.5) / fps, fps, 400)).toBe(f);
    expect(frameAt(Math.floor((f / fps) * 1e6) / 1e6, fps, 400)).toBe(f);
  }
  expect(frameAt(99, 24, 48)).toBe(47);
});
