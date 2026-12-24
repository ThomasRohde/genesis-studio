import type { LabBrowser } from '../lab.ts';
import { report, type Report } from './report.ts';

/** Compares rendered light with values worked out by hand. A stored picture cannot tell whether it was ever right. */
export async function checkPhysics(lab: LabBrowser): Promise<Report> {
  const r = report('physics'), all = await lab.run('physics');
  const show = (x: number): string => (x !== 0 && Math.abs(x) < 1e-3 ? x.toExponential(1) : x.toFixed(4));
  for (const c of all.cases) {
    const ok = c.atMost ? c.got <= c.want + c.tolerance : Math.abs(c.got - c.want) <= c.tolerance;
    const line = `${c.name}: ${show(c.got)}, expected ${c.atMost ? 'at most ' : ''}${show(c.want)} ± ${Number(c.tolerance.toPrecision(2))}`;
    (ok ? r.notes : r.failures).push(line);
  }
  for (const s of all.skipped) r.notes.push(`SKIPPED: ${s}`);
  return { ...r, data: all };
}
