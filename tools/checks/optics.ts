import type { LabBrowser } from '../lab.ts';
import { report, type Report } from './report.ts';

/** Beams through prisms, gratings, glass, fog and mirrors, against geometry and optics worked out by hand. */
export async function checkOptics(lab: LabBrowser): Promise<Report> {
  const r = report('optics'), cases = await lab.run('optics');
  for (const c of cases) (Math.abs(c.got - c.want) <= c.tolerance ? r.notes : r.failures).push(`${c.name}: ${c.got.toFixed(4)}, expected ${c.want.toFixed(4)} ± ${c.tolerance}`);
  return { ...r, data: cases };
}
