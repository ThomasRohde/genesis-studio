import type { LabBrowser } from '../lab.ts';
import { report, type Report } from './report.ts';

/** Compiles every kernel of every scene and generator with the browser's own compiler. Warnings fail too. */
export async function checkShaders(lab: LabBrowser): Promise<Report> {
  const r = report('shaders'), s = await lab.run('shaders');
  for (const k of s.results) if (!k.ok) r.failures.push(`${k.name}\n    ${k.problems.join('\n    ')}`);
  for (const id of s.uncovered) r.failures.push(`generator ${id} is never compiled: give it defaults that cook alone, or use it in a scene`);
  const built = s.results.filter((k) => k.compileMs > 0), slow = built.reduce((a, b) => (a.compileMs > b.compileMs ? a : b));
  r.notes.push(`${s.results.length} compilations, ${s.surfaces.length} finishes and ${s.implicits.length} implicit shapes alone and together`, `slowest build ${(slow.compileMs / 1000).toFixed(1)} s (${slow.name})`);
  return { ...r, data: s };
}
