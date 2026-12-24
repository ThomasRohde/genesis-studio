import type { LabBrowser } from '../lab.ts';
import { report, type Report } from './report.ts';

/** GPU memory must return to where it was, and a lost device must be reported and replaced. */
export async function checkLifecycle(lab: LabBrowser): Promise<Report> {
  const r = report('lifecycle'), l = await lab.run('lifecycle', { cycles: 3 });
  if (new Set(l.after).size > 1 || new Set(l.bytes).size > 1) r.failures.push(`GPU objects grow from cycle to cycle: ${l.after.join(', ')} objects, ${l.bytes.join(', ')} bytes`);
  if (new Set(l.previews).size > 1) r.failures.push(`the raster preview keeps objects of scenes that it dropped: ${l.previews.join(', ')} after each cycle`);
  r.notes.push(`${l.previews.at(-1)} objects of the raster preview after ${l.drawn.length} scenes in each cycle`);
  if (l.left !== 0) r.failures.push(`${l.left} GPU objects survive Engine.dispose(): ${l.leftLabels.join(', ')}`);
  r.notes.push(`${l.after.at(-1)} GPU objects and ${(l.bytes.at(-1)! / 1e6).toFixed(1)} MB after each of ${l.after.length} cycles, 0 after dispose${l.untrackedObjects ? `, ${l.untrackedObjects} made outside the Gpu class` : ''}`);
  await lab.crashGpu();
  const c = await lab.run('recover');
  if (c.reported.length === 0) r.failures.push('the GPU process died and nobody was told');
  if (!c.rendered) r.failures.push('no picture after the GPU process came back');
  if (r.failures.length === 0) r.notes.push(`the engine survived the death of its GPU process ("${c.reported[0].slice(0, 60)}")`);
  return { ...r, data: { ...l, recovery: c } };
}
