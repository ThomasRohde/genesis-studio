import { describe, expect, it } from 'vitest';
import { GenesisError } from '@genesis/sdk';
import { cardSays, stops, whyNot } from '../src/cannot.ts';

const error = (code: string): GenesisError => new GenesisError({ severity: 'error', code, message: 'x' }), all = (c: ReturnType<typeof whyNot>): string => [c.title, c.why, ...c.help].join(' ');

describe('what the studio says when it cannot draw', () => {
  it('sends nobody in the desktop app to another browser', () => {
    for (const code of ['gpu.unavailable', 'gpu.no-adapter', 'gpu.no-device']) {
      expect(all(whyNot(error(code), { desktop: true, secure: true }))).not.toMatch(/Chrome|Edge|browser/);
      expect(whyNot(error(code), { desktop: true, secure: true }).help.length).toBeGreaterThan(0);
    }
    expect(all(whyNot(error('gpu.unavailable'), { desktop: false, secure: true }))).toContain('Chrome');
  });
  it('knows that WebGPU is missing on an address that is not secure', () => { expect(all(whyNot(error('gpu.unavailable'), { desktop: false, secure: false }))).toContain('localhost'); });
  it('passes on what it does not know', () => { expect(whyNot(new GenesisError({ severity: 'error', code: 'other', message: 'the host is away' }), { desktop: false, secure: true })).toMatchObject({ title: 'The studio did not start', why: 'the host is away' }); });
  it('gives up when the card stops three times in two minutes, and not for old or odd notes', () => {
    const a = stops(null, 1000), b = stops(a.kept, 50_000), c = stops(b.kept, 100_000);
    expect([a.enough, b.enough, c.enough]).toEqual([false, false, true]);
    expect(stops(b.kept, 500_000).enough).toBe(false);
    for (const odd of ['{', '{"a":1}', '["x",null,9e99]']) expect(stops(odd, 1000)).toEqual({ kept: '[1000]', enough: false });
  });
  it('tells missing memory from other refusals', () => { expect(cardSays('Out of memory')).toContain('no memory left'); expect(cardSays('Binding 3 is wrong\nmore')).toContain('It says: Binding 3 is wrong'); });
});
