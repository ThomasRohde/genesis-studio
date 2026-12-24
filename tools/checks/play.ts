import { describeLoad, gpuLoad, type LabBrowser } from '../lab.ts';
import { median, report, type Report } from './report.ts';

const FRAMES = 60, WIDTH = 1920, HEIGHT = 1080;

/**
 * How fast the studio plays. Milliseconds depend on the GPU, its heat and other programs, so this check has no limits
 * and never fails. The load before and after says how far to trust the numbers.
 */
export async function checkPlay(lab: LabBrowser): Promise<Report> {
  const r = report('play'), data: object[] = [], before = gpuLoad();
  for (const name of (await lab.run('info')).scenes) {
    const p = await lab.run('play', { scene: name, width: WIDTH, height: HEIGHT, frames: FRAMES }), load = gpuLoad();
    r.notes.push(`${name}, made for ${p.fps} frames per second. GPU afterwards ${describeLoad(load)}`);
    for (const s of p.shots) {
      const sorted = [...s.total].sort((a, b) => a - b), mid = median(s.total), late = sorted[Math.ceil(sorted.length * 0.95) - 1], over = (ms: number): number => s.total.filter((t) => t > ms).length;
      r.notes.push(`  ${s.shot}: ${mid.toFixed(1)} ms per frame, ${(1000 / mid).toFixed(0)} per second, 95% within ${late.toFixed(1)} ms. ${over(1000 / 60)} of ${s.total.length} miss 60 per second, ${over(1000 / p.fps)} miss ${p.fps}. ${s.traced ? 'One traced sample' : 'Preview'} at ${s.width}×${s.height}, build ${median(s.cook).toFixed(1)} ms, simulation ${median(s.steps).toFixed(1)} ms${s.missing.length ? `. The preview leaves out ${s.missing.join(', ')}` : ''}`);
    }
    data.push({ name, load, ...p });
  }
  r.notes.unshift(`GPU before ${describeLoad(before)}`);
  return { ...r, data };
}
