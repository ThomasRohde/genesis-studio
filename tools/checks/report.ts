import { browserCrashed, describeLoad, gpuLoad, type LabBrowser } from '../lab.ts';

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

/** Runs a check. When the browser crashes, the check runs once more in a new browser, and the report says so. */
export async function runCheck(name: string, lab: LabBrowser, check: (lab: LabBrowser) => Promise<Report>, reopen: () => Promise<LabBrowser>): Promise<{ lab: LabBrowser; report: Report }> {
  const broken = (e: unknown): Report => ({ check: name, notes: [], failures: [`the check itself broke: ${e instanceof Error ? e.message : String(e)}`] });
  try { return { lab, report: await check(lab) }; } catch (e) {
    if (!browserCrashed(e)) return { lab, report: broken(e) };
    const load = describeLoad(gpuLoad()), next = await reopen();
    await lab.close().catch(() => undefined);
    const result = await check(next).catch(broken);
    result.notes.unshift(`RETRIED: the browser crashed the first time, so this is the second attempt (GPU ${load})`);
    return { lab: next, report: result };
  }
}
