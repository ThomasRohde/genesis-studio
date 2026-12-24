import type { LabBrowser } from '../lab.ts';
import { report, type Report } from './report.ts';

/** Compares rendered light with values worked out by hand. A stored picture cannot tell whether it was ever right. */
export async function checkPhysics(lab: LabBrowser): Promise<Report> {
  const r = report('physics'), all = await lab.run('physics');
  for (const c of all) {
    const ok = c.atMost ? c.got <= c.want + c.tolerance : Math.abs(c.got - c.want) <= c.tolerance;
    const line = `${c.name}: ${c.got.toFixed(4)}, expected ${c.atMost ? 'at most ' : ''}${c.want.toFixed(4)} ± ${c.tolerance}`;
    (ok ? r.notes : r.failures).push(line);
  }
  return { ...r, data: all };
}
