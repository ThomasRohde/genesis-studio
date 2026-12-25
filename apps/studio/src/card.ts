import { measureSpeed, SPEED_VERSION, type GpuInfo } from '@genesis/gpu';
import type { LiveQuality } from '@genesis/runtime';
import type { Session } from './ui/session.ts';

/** What this browser remembers about its graphics card, and whether a person has chosen the quality. */
export interface CardNote {
  /** Card and version of the measurement. With another one of them the note is worth nothing. */ readonly of: string;
  /** What the measurement chose, or null while it is not sure. */ readonly picks: LiveQuality | null;
  /** Results in a row that were slow, and when the last one came. */ readonly slow: number; readonly at: number;
  /** A person chose, so the measurement changes nothing. */ readonly hand: boolean;
}
export const cardOf = (g: Pick<GpuInfo, 'vendor' | 'architecture' | 'fallback'>): string => [g.vendor, g.architecture, g.fallback ? 'software' : 'card', `v${SPEED_VERSION}`].join(' ');
/** Reads the note. A quality that was stored without one can only come from a person. */
export function readNote(text: string | null, quality: string | null, of: string): CardNote {
  let n: Partial<CardNote> | null = null; try { n = JSON.parse(text ?? 'null') as Partial<CardNote> | null; } catch { /* It is measured again. */ }
  const hand = typeof n?.hand === 'boolean' ? n.hand : n === null && quality !== null;
  if (!n || n.of !== of) return { of, picks: null, slow: 0, at: 0, hand };
  return { of, picks: n.picks === 'light' || n.picks === 'balanced' || n.picks === 'full' ? n.picks : null, slow: Number(n.slow) || 0, at: Number(n.at) || 0, hand };
}

/**
 * Walks in a millisecond, see `measureSpeed`. A laptop RTX 4060 did 72,000 to 75,000, and `balanced` was made on it. Hot, it
 * does half of that, which must still count as the same card.
 */
export const REFERENCE = 73_000, SLOW = 0.29 * REFERENCE, FAST = 1.9 * REFERENCE;
/** With beams of light, a picture 1920 across needs 159 MB in one piece. */
const ROOM = 192 * 2 ** 20;
/** Two slow results count only this far apart: a hot laptop, a game or a film in another window passes. */
export const APART_MS = 10 * 60_000;

/** Limits decide at once, because they never change. */
export const byLimits = (g: Pick<GpuInfo, 'fallback' | 'limits'>): LiveQuality | null => (g.fallback || g.limits.maxStorageBufferBindingSize < ROOM ? 'light' : null);
/** A card can measure too slow when it is hot or busy, and never too fast. So one fast result is enough, and one slow one is not. */
export function withResult(n: CardNote, speed: number, now: number): CardNote {
  if (speed >= SLOW) return { ...n, picks: speed >= FAST ? 'full' : 'balanced', slow: 0, at: now };
  return { ...n, picks: n.slow > 0 ? 'light' : null, slow: n.slow + 1, at: now };
}
/** How long to wait for the next measurement, or null when there is nothing left to find out. */
export const nextIn = (n: CardNote, now: number): number | null => (n.hand || n.picks ? null : n.slow ? Math.max(0, n.at + APART_MS - now) : 0);

/** The part of a studio window that the choice needs. */
export type CardWindow = Pick<Session, 'engine' | 'playing' | 'waiting' | 'stripping' | 'quality' | 'set'>;
const KEY = 'genesis.card';
const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
export const noteOf = (s: CardWindow): CardNote => readNote(read(KEY), read('genesis.quality'), cardOf(s.engine.gpu.info));
const keep = (n: CardNote): void => { try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* It is found out again next time. */ } };
/** Takes over what suits the card, unless a person chose. */
const apply = (s: CardWindow, n: CardNote): void => { keep(n); const quality = n.picks ?? 'balanced'; if (!n.hand && s.quality !== quality) s.set({ quality }); };

let timer: ReturnType<typeof setTimeout> | undefined;
/** Finds out once how fast the card is, while the window rests. */
export function watchCard(s: CardWindow, wait = 8000): void {
  clearTimeout(timer);
  const { gpu } = s.engine, limited = byLimits(gpu.info), n = noteOf(s);
  if (limited) { apply(s, { ...n, picks: limited }); return; }
  if (n.picks || n.hand) { apply(s, n); return; }
  const look = async (): Promise<void> => {
    if (s.playing || s.waiting || s.stripping || document.hidden) { timer = setTimeout(() => void look(), 1000); return; }
    try { const speed = await s.engine.exclusive(() => measureSpeed(gpu)), now = Date.now(); apply(s, withResult(noteOf(s), speed, now)); } catch (e) { console.warn('the speed of the graphics card was not measured', e); return; }
    const again = nextIn(noteOf(s), Date.now()); if (again !== null) timer = setTimeout(() => void look(), again);
  };
  timer = setTimeout(() => void look(), Math.max(wait, nextIn(n, Date.now()) ?? 0));
}
/** A person chooses. `null` leaves it to the measurement again. */
export function choose(s: CardWindow, quality: LiveQuality | null): void {
  const n = noteOf(s);
  if (quality) { keep({ ...n, hand: true }); s.set({ quality }); } else { apply(s, { ...n, hand: false }); watchCard(s, 1000); }
}
