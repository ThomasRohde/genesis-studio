import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describeLoad, gpuLoad, ROOT, type LabBrowser } from '../lab.ts';
import { median, medianInterval, report, type Report } from './report.ts';

interface Limits { readonly sampleCost: number; readonly postCost: number; readonly triangles: number; readonly instances: number; readonly megabytes: number; readonly cookMs: number; readonly compileMs: number }
interface Budget { readonly scene: string; readonly shot?: string; readonly time: number; readonly width: number; readonly height: number; readonly limits: Limits }
interface Block { readonly measured: Limits; readonly msPerSample: number }

const read = (): Budget[] => (JSON.parse(readFileSync(join(ROOT, 'tools/budgets.json'), 'utf8')) as { budgets: Budget[] }).budgets;
const nameOf = (b: Budget): string => `${b.scene}${b.shot ? `/${b.shot}` : ''}`;

/**
 * Milliseconds say little on a laptop GPU that other programs share and that slows down when it is hot. So GPU costs
 * are ratios to a fixed kernel that runs just before and just after. Counts and bytes are exact.
 */
async function block(lab: LabBrowser, { limits: _, ...view }: Budget, rounds: number): Promise<Block> {
  const p = await lab.run('profile', { ...view, rounds });
  return {
    msPerSample: median(p.rounds.map((x) => x.sample)),
    measured: {
      sampleCost: median(p.rounds.map((x) => x.sample / x.reference)), postCost: median(p.post.map((x) => Object.values(x.passes).reduce((s, v) => s + v, 0) / x.reference)),
      triangles: p.triangles, instances: p.instances, megabytes: p.bytes / 1e6, cookMs: p.cookMs, compileMs: p.compileMs,
    },
  };
}

/** Compares with fixed limits. Another program can double a time but hardly ever halves it, so the best of a few blocks counts. */
export async function checkBudgets(lab: LabBrowser): Promise<Report> {
  const r = report('budgets'), data: object[] = [];
  for (const b of read()) {
    const load = gpuLoad(), blocks: Block[] = [], name = nameOf(b), keys = Object.keys(b.limits) as (keyof Limits)[];
    const best = (k: keyof Limits): number => Math.min(...blocks.map((x) => x.measured[k]));
    // Shaders are compiled once per browser, so only the first block says what that costs.
    const value = (k: keyof Limits): number => (k === 'compileMs' ? blocks[0].measured.compileMs : best(k));
    do blocks.push(await block(lab, b, 12)); while (blocks.length < 3 || (blocks.length < 6 && keys.some((k) => value(k) > b.limits[k])));
    for (const k of keys) if (value(k) > b.limits[k]) r.failures.push(`${name}: ${k} is ${value(k).toPrecision(3)}, budget ${b.limits[k]}`);
    const show = (k: keyof Limits, digits = 1): string => `${value(k).toFixed(digits)} of ${b.limits[k]}`;
    const costs = blocks.map((x) => x.measured.sampleCost), ms = Math.min(...blocks.map((x) => x.msPerSample));
    r.notes.push(`${name}: one sample costs ${show('sampleCost')} references (blocks from ${Math.min(...costs).toFixed(1)} to ${Math.max(...costs).toFixed(1)}), denoise and grade ${show('postCost')}`,
      `  ${show('triangles', 0)} triangles, ${show('instances', 0)} instances, ${show('megabytes')} MB, ${show('cookMs', 0)} ms to cook, ${show('compileMs', 0)} ms to compile`,
      `  now ${ms.toFixed(1)} ms per sample at ${b.width}×${b.height}, so about ${((ms * 128 * 1920 * 1080) / (b.width * b.height) / 1000).toFixed(0)} s for 1080p at 128 samples. GPU ${describeLoad(load)}`);
    data.push({ name, blocks, load });
  }
  return { ...r, data };
}

/** Compares two revisions in turns, so that other programs and heat hit both alike. Finds much smaller changes than the fixed limits. */
export async function compareCosts(lab: LabBrowser, other: LabBrowser): Promise<Report> {
  const r = report('budgets'), data: object[] = [], pairs = 6;
  for (const b of read()) {
    const ratios: Record<'sampleCost' | 'postCost', number[]> = { sampleCost: [], postCost: [] };
    for (let i = 0; i < pairs; i++) {
      const order = i % 2 ? [other, lab] : [lab, other], got = new Map<LabBrowser, Block>();
      for (const l of order) got.set(l, await block(l, b, 8));
      for (const k of ['sampleCost', 'postCost'] as const) ratios[k].push(got.get(lab)!.measured[k] / got.get(other)!.measured[k]);
    }
    for (const k of ['sampleCost', 'postCost'] as const) {
      const [low, high] = medianInterval(ratios[k]), text = `${nameOf(b)}: ${k} is ${median(ratios[k]).toFixed(2)} × that of ${other.source} (95%: ${low.toFixed(2)} to ${high.toFixed(2)})`;
      (low > 1.05 ? r.failures : r.notes).push(text);
    }
    data.push({ name: nameOf(b), ratios });
  }
  return { ...r, data };
}
