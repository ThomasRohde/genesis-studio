import type { LabBrowser } from '../lab.ts';
import { report, type Report } from './report.ts';

/** Transparent pictures against geometry, and laid over a background against the same scene rendered in front of it. */
export async function checkAlpha(lab: LabBrowser): Promise<Report> {
  const r = report('alpha'), cases = await lab.run('alpha');
  for (const c of cases) (c.atMost ? c.got <= c.want + c.tolerance : Math.abs(c.got - c.want) <= c.tolerance) ? r.notes.push(line(c)) : r.failures.push(line(c));
  return { ...r, data: cases };
}
const line = (c: { name: string; got: number; want: number; tolerance: number; atMost?: boolean }): string => `${c.name}: ${c.got.toFixed(4)}, ${c.atMost ? `at most ${c.want + c.tolerance}` : `expected ${c.want.toFixed(4)} ± ${c.tolerance}`}`;
