import { it, expect } from 'vitest';
import { gainAt, frameSample, levelAt, Meter, loudness, RATE } from '../src/index.ts';

it('maps boundaries once without drift and applies the envelope between frame keys', () => {
  expect(frameSample(29 * 800, 29)).toBe(RATE * 800);
  expect(levelAt([{ frame: 15, db: -6 }, { frame: 25, db: 0 }], 20)).toBe(-3);
  const lane = { gain: -6, points: [], fadeIn: 6, fadeOut: 3, frames: 24 };
  expect(gainAt(lane, 0)).toBe(0);
  expect(gainAt(lane, 3)).toBeCloseTo(0.25059, 4);
  expect(gainAt(lane, 21)).toBeCloseTo(0.50119, 4);
  expect(gainAt(lane, 23)).toBeCloseTo(0.16706, 4);
  expect(gainAt(lane, 24)).toBe(0);
});
it('matches the independent full score meter with arbitrary block sizes', () => {
  const samples = Float32Array.from({ length: 68499 }, (_, i) => Math.sin(440 * i / RATE * 2 * Math.PI) * (i < 19000 ? 0.0001 : 0.45));
  const meter = new Meter();
  for (let i = 0; i < samples.length; i += 2345) {
    const part = samples.subarray(i, i + 2345);
    meter.push({ left: part, right: part });
  }
  expect(meter.value()).toBeCloseTo(loudness({ left: samples, right: samples }), 1);
});
