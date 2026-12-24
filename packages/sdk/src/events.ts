import type { Contact, ContactStream } from './values.ts';

/**
 * Every moment in [0, duration) at which a smooth function of time passes a whole number, such as a count of teeth.
 * A function that turns round is followed too, as long as it does not turn twice within one step.
 */
export function crossings(f: (t: number) => number, duration: number, steps = 4096): number[] {
  const out: number[] = [], h = duration / steps, edge = 1e-7;
  let a = f(0);
  // A count that starts on a whole number starts with an event. Its twin at the end belongs to the next round.
  if (Math.abs(a - Math.round(a)) < edge) out.push(0);
  for (let i = 0; i < steps; i++) {
    const t0 = i * h, b = f(t0 + h), up = b > a, first = up ? Math.floor(a + edge) + 1 : Math.ceil(a - edge) - 1, last = up ? Math.floor(b + edge) : Math.ceil(b - edge);
    for (let n = first; up ? n <= last : n >= last; n += up ? 1 : -1) {
      let lo = t0, hi = t0 + h;
      for (let k = 0; k < 48; k++) { const mid = (lo + hi) / 2; if (up ? f(mid) < n : f(mid) > n) lo = mid; else hi = mid; }
      if (hi < duration - 1e-6) out.push(hi);
    }
    a = b;
  }
  return out;
}

/** A stream that is found the first time somebody asks for it. */
export function contacts(title: string, says: string, find: () => readonly Contact[]): ContactStream {
  let found: readonly Contact[] | null = null;
  return { kind: 'contacts', title, says, events: () => (found ??= [...find()].sort((a, b) => a.t - b.t || a.part - b.part)) };
}
