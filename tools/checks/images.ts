import type { LabBrowser } from '../lab.ts';
import { report, type Report } from './report.ts';

/** Images on imported models: the same place, colour, bumps and holes in the final picture and in the preview, and nothing stays on the card. */
export async function checkImages(lab: LabBrowser): Promise<Report> {
  const r = report('images'), { cases, cycles, errors } = await lab.run('images');
  let good = 0;
  for (const c of cases) if (c.atMost ? c.got <= c.want + c.tolerance : Math.abs(c.got - c.want) <= c.tolerance) good++; else r.failures.push(`${c.name}: ${c.got.toFixed(3)}, expected ${c.want.toFixed(3)} ± ${c.tolerance}`);
  r.notes.push(`${good} of ${cases.length} measured values are right`);
  if (new Set(cycles.map((c) => `${c.objects} ${c.bytes}`)).size > 1) r.failures.push(`scenes with images leave something behind: ${cycles.map((c) => `${c.objects} objects with ${c.bytes} bytes`).join(', ')}`);
  else r.notes.push(`${cycles[0].objects} GPU objects and ${(cycles[0].bytes / 1e6).toFixed(1)} MB after every round of opening, swapping and closing`);
  for (const e of errors) r.failures.push(`the graphics card objects: ${e.slice(0, 300)}`);
  return { ...r, data: { cases, cycles } };
}
