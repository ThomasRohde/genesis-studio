import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveQuality } from '@genesis/runtime';
import { APART_MS, byLimits, cardOf, choose, FAST, nextIn, noteOf, readNote, SLOW, watchCard, withResult, type CardWindow } from '../src/card.ts';

const MB = 2 ** 20, of = cardOf({ vendor: 'x', architecture: 'y', fallback: false }), fresh = readNote(null, null, of);
const limits = (mb: number) => ({ maxBufferSize: mb * MB, maxStorageBufferBindingSize: mb * MB, maxStorageBuffersPerShaderStage: 10 });

describe('the quality that suits a graphics card', () => {
  it('goes down only after two slow results that are far apart', () => {
    const one = withResult(fresh, SLOW / 2, 1000);
    expect(one.picks).toBeNull(); expect(nextIn(one, 1000)).toBe(APART_MS); expect(nextIn(one, 1000 + APART_MS)).toBe(0);
    expect(withResult(one, SLOW / 2, 1000 + APART_MS).picks).toBe('light');
    expect(withResult(one, SLOW * 1.1, 1000 + APART_MS)).toMatchObject({ picks: 'balanced', slow: 0 }); // it was only hot
  });
  it('goes up after one fast result, and then rests', () => { const n = withResult(fresh, FAST, 5); expect(n.picks).toBe('full'); expect(nextIn(n, 6)).toBeNull(); });
  it('is light at once on a card with little room or without a card', () => {
    expect(byLimits({ fallback: false, limits: limits(128) })).toBe('light'); expect(byLimits({ fallback: true, limits: limits(2048) })).toBe('light'); expect(byLimits({ fallback: false, limits: limits(2048) })).toBeNull();
  });
  it('never touches what a person chose, also not with a new card', () => {
    const chosen = { ...withResult(fresh, SLOW * 2, 1), hand: true };
    expect(readNote(JSON.stringify(chosen), 'full', of)).toEqual(chosen); expect(nextIn(chosen, 9e12)).toBeNull();
    expect(readNote(JSON.stringify(chosen), 'full', 'another card')).toMatchObject({ hand: true, picks: null });
    expect(readNote(null, 'full', of).hand).toBe(true); expect(fresh.hand).toBe(false);
  });
  it('measures again with another card, and after a note that cannot be read', () => {
    const n = withResult(fresh, SLOW * 2, 1);
    expect(nextIn(readNote(JSON.stringify(n), 'balanced', of), 2)).toBeNull(); expect(nextIn(readNote(JSON.stringify(n), 'balanced', 'another card'), 2)).toBe(0);
    expect(nextIn(readNote('{', 'balanced', of), 2)).toBeNull(); expect(readNote(JSON.stringify({ of, picks: 'huge' }), null, of).picks).toBeNull();
  });
});

describe('the choice in a window', () => {
  const store = new Map<string, string>(), seen: string[] = [];
  const open = (mb = 2048): CardWindow => { const w = { quality: (store.get('genesis.quality') ?? 'balanced') as LiveQuality, playing: false, waiting: false, stripping: false, engine: { gpu: { info: { vendor: 'x', architecture: 'y', fallback: false, limits: limits(mb) } } }, set: ({ quality }: { quality: LiveQuality }) => { w.quality = quality; store.set('genesis.quality', quality); seen.push(quality); } }; return w as unknown as CardWindow; };
  beforeEach(() => { store.clear(); seen.length = 0; vi.useFakeTimers(); vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('follows a small card, then the person, and then the card again', () => {
    const w = open(128); watchCard(w); expect(w.quality).toBe('light'); expect(noteOf(w)).toMatchObject({ hand: false, picks: 'light' });
    choose(w, 'full'); expect(noteOf(w).hand).toBe(true);
    const next = open(128); watchCard(next); expect(next.quality).toBe('full'); // also in the next window
    choose(next, null); expect(next.quality).toBe('light'); expect(noteOf(next).hand).toBe(false);
  });
  it('leaves a new window alone until something is known', () => { const w = open(); watchCard(w); expect(seen).toEqual([]); expect(noteOf(w)).toMatchObject({ picks: null, hand: false }); });
});
