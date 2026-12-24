/** What a check found. `failures` decides the exit code. `notes` are for people. */
export interface Report { readonly check: string; readonly failures: string[]; readonly notes: string[]; readonly data?: unknown }
export const report = (check: string): Report & { data?: unknown } => ({ check, failures: [], notes: [] });

/** Runs jobs side by side, but never more than `width` at once. */
export async function pool<T, R>(items: readonly T[], width: number, job: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await job(items[i]); } }));
  return out;
}
export const median = (v: readonly number[]): number => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Distribution-free 95% interval of the median, from the order statistics. */
export function medianInterval(v: readonly number[]): [number, number] {
  const s = [...v].sort((a, b) => a - b), n = s.length, k = Math.max(0, Math.floor(n / 2 - 0.98 * Math.sqrt(n)));
  return [s[k], s[n - 1 - k]];
}
