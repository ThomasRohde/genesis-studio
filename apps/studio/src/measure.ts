import { GenesisError, type SceneDocument } from '@genesis/sdk';
import { needsTracing, notInPreview } from '@genesis/render';
import type { Cooker, Engine } from '@genesis/runtime';
import type { Measured, Speed } from '@genesis/agent';
import { nameOf, Profiler, type FrameCost } from './ui/profiler.ts';

export interface HowToMeasure { readonly shot?: string; readonly time?: number; readonly width: number; readonly height: number; readonly seconds: number }
/** The first pictures of a turn load and compile things, so they do not count. */
const FIRST = 8, WARM = 2, TURN = 8, MOST_FRAMES = 2000;

const middle = (x: readonly number[]): number => { const s = [...x].sort((a, b) => a - b), h = s.length >> 1; return s.length === 0 ? 0 : s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
/** Median time of the pictures of one turn, and where in the film it played. */
export interface Turn { readonly from: number; readonly to: number; readonly ms: number }
/**
 * Compares two versions that played the same moments of the film in turns. A difference counts only when it is larger than what the
 * pairs differ among themselves, because heat and other programs change the speed all the time.
 */
export function verdictOf(now: readonly Turn[], then: readonly Turn[]): string {
  const n = Math.min(now.length, then.length);
  if (n < 3) return 'too few turns to compare. Measure for more seconds';
  const ratios = Array.from({ length: n }, (_, i) => then[i].ms / now[i].ms), ratio = middle(ratios), noise = Math.max(0.03, 2 * middle(ratios.map((r) => Math.abs(r - ratio)))), change = ratio - 1;
  const percent = (x: number): string => `${Math.abs(x * 100).toFixed(0)}%`;
  if (noise > 0.5) return 'too uneven to compare. Something else uses the graphics card or the processor, so measure again later';
  return Math.abs(change) <= noise ? `no clear difference: ${percent(change)}, and the measurement itself varies by about ${percent(noise)}` : `the edits make each picture ${percent(change)} ${change < 0 ? 'faster' : 'slower'}`;
}
/** The part of the film that is much slower than the rest, which a median alone would hide. */
export function slowPart(turns: readonly Turn[]): { from: number; to: number; msPerFrame: number } | null {
  const slow = turns.filter((t) => t.ms > 1.6 * middle(turns.map((x) => x.ms)));
  return slow.length < 2 ? null : { from: +Math.min(...slow.map((t) => t.from)).toFixed(2), to: +Math.max(...slow.map((t) => t.to)).toFixed(2), msPerFrame: +middle(slow.map((t) => t.ms)).toFixed(1) };
}

interface Version { readonly doc: SceneDocument; readonly cooker: Cooker; at: number; readonly total: number[]; readonly build: number[]; readonly simulate: number[]; readonly gpu: FrameCost[]; readonly turns: Turn[]; readonly passes: Map<string, { sum: number; n: number }>; slow: { node: string; ms: number }[] }

/** Plays a scene as the window would, without a window, and measures it. With a second version the two take turns. */
export function measure(engine: Engine, now: SceneDocument, then: SceneDocument | null, how: HowToMeasure): Promise<Measured> {
  return engine.exclusive(async () => {
    const shot = how.shot ? now.shots.find((s) => s.id === how.shot) : now.shots.find((s) => (how.time ?? 0) >= s.start && (how.time ?? 0) < s.end) ?? now.shots[0];
    if (!shot) throw new GenesisError({ severity: 'error', code: 'shot.unknown', message: `there is no shot "${how.shot}"`, hint: `shots: ${now.shots.map((s) => s.id).join(', ')}` });
    const start = Math.min(how.time ?? shot.start, now.duration - 1 / now.fps), length = Math.max(1, Math.round((Math.min(now.duration, Math.max(shot.end, start + 1)) - start) * now.fps));
    const { device } = engine.gpu, profiler = new Profiler(device), versions = (then ? [now, then] : [now]).map((doc): Version => ({ doc, cooker: engine.newCooker(), at: 0, total: [], build: [], simulate: [], gpu: [], turns: [], passes: new Map(), slow: [] }));
    try {
      // Built once before the clock starts. Both versions are drawn the same way, or their times could not be compared.
      const first = [];
      for (const v of versions) { const c = await v.cooker.cook(v.doc, start); v.slow = c.nodes.filter((n) => n.ms >= 1).sort((a, b) => b.ms - a.ms).slice(0, 5).map((n) => ({ node: n.id, ms: +n.ms.toFixed(1) })); await v.cooker.advance(start); first.push(c); }
      const traced = first.some((c) => needsTracing(c.scene)), part = traced ? 0.4 : 1, size = (n: number): number => Math.max(64, Math.round((n * part) / 8) * 8), width = size(how.width), height = size(how.height);
      const picture = async (v: Version, count: boolean): Promise<number> => {
        const time = start + (v.at++ % length) / now.fps, t0 = performance.now();
        profiler.begin();
        const cooked = await v.cooker.cook(v.doc, time), t1 = performance.now();
        await v.cooker.advance(time);
        const t2 = performance.now(), view = engine.view(cooked, { time, width, height, ...(v.doc.shots.some((s) => s.id === shot.id) ? { shot: shot.id } : {}) });
        if (traced) {
          const { tracer, post } = engine;
          await engine.check(cooked); tracer.reset(width, height);
          await tracer.sample(view, { seed: 1 });
          await post.resolve(width, height, tracer.accum!, tracer.guide!, 1, 2.5, false, tracer.lens); await post.finish(v.doc.grade, 1);
        } else await engine.preview(view);
        await device.queue.onSubmittedWorkDone();
        const ms = performance.now() - t0;
        profiler.end({ kind: traced ? 'trace' : 'preview', cook: t1 - t0, simulate: t2 - t1, draw: ms - (t2 - t0) });
        if (count) { v.total.push(ms); v.build.push(t1 - t0); v.simulate.push(t2 - t1); const f = profiler.frames.at(-1); if (f) v.gpu.push(f); }
        return ms;
      };
      // Shaders are compiled with the first pictures, which can take longer than the whole test.
      for (const v of versions) for (let i = 0; i < FIRST; i++) await picture(v, false);
      profiler.start();
      const until = performance.now() + how.seconds * 1000 * versions.length;
      // A B B A, so that a card that slowly gets warmer favours nobody.
      for (let turn = 0; performance.now() < until && versions[0].total.length < MOST_FRAMES; turn++) {
        const v = versions[versions.length === 1 ? 0 : [0, 1, 1, 0][turn % 4]], times: number[] = [];
        const place = (at: number): number => start + (at % length) / now.fps;
        for (let i = 0; i < WARM; i++) await picture(v, false);
        profiler.passes.clear();
        const from = place(v.at);
        for (let i = 0; i < TURN && (i < 3 || performance.now() < until); i++) times.push(await picture(v, true));
        await device.queue.onSubmittedWorkDone(); await new Promise((r) => setTimeout(r, 0)); // the last times come back
        for (const p of profiler.ranking) { const name = nameOf(p.name), x = v.passes.get(name) ?? { sum: 0, n: 0 }; x.sum += p.ms; v.passes.set(name, x); }
        for (const x of v.passes.values()) x.n++;
        // A turn that the clock cut short saw other moments than its partner.
        if (times.length === TURN) v.turns.push({ from, to: place(v.at - 1), ms: middle(times) });
      }
      if (then) {
        // Only turns that both have played, so that the numbers of the two are about the same moments.
        const n = Math.min(...versions.map((v) => v.turns.length));
        if (n > 0) for (const v of versions) { v.turns.length = n; for (const x of [v.total, v.build, v.simulate, v.gpu]) x.length = Math.min(x.length, n * TURN); }
      }
      const result = (v: Version): Speed => {
        const slow = slowPart(v.turns);
        const ms = middle(v.total), late = [...v.total].sort((a, b) => a - b)[Math.max(0, Math.ceil(v.total.length * 0.95) - 1)] ?? 0, gpu = v.gpu.flatMap((f) => (f.gpu === null ? [] : [f.gpu]));
        return {
          msPerFrame: +ms.toFixed(2), slowest5Percent: +late.toFixed(2), rate: ms ? +(1000 / ms).toFixed(1) : 0, frames: v.total.length, build: +middle(v.build).toFixed(2), simulate: +middle(v.simulate).toFixed(2), gpu: gpu.length ? +middle(gpu).toFixed(2) : null,
          passes: [...v.passes].map(([name, x]) => ({ name, ms: +(x.sum / x.n).toFixed(2) })).sort((a, b) => b.ms - a.ms).slice(0, 8), slowNodes: v.slow, ...(slow ? { slowPart: slow } : {}),
        };
      };
      const [a, b] = versions, played = Math.min(versions[0].at, length) / now.fps, without = traced ? '' : notInPreview(first[0].scene), one = result(a);
      return {
        shot: shot.id, played: { from: +start.toFixed(2), to: +(start + played).toFixed(2) }, drawn: traced ? 'traced' : 'preview', width, height, wanted: now.fps, now: one, ...(b ? { withEdits: result(b) } : {}),
        verdict: b ? verdictOf(a.turns, b.turns) : one.slowPart && 1000 / one.slowPart.msPerFrame < now.fps ? `too slow in one part: ${(1000 / one.slowPart.msPerFrame).toFixed(1)} pictures per second between second ${one.slowPart.from} and ${one.slowPart.to}, and ${one.rate} in most of the rest. The scene is made for ${now.fps}` : one.rate >= now.fps ? `fast enough: ${one.rate} pictures per second, and the scene is made for ${now.fps}` : `too slow for ${now.fps} pictures per second: it reaches ${one.rate}`,
        traceMemory: engine.gpu.memory.bytes,
        notes: [
          'These are the times of the picture in the window, not of a film.',
          ...(traced ? ['This scene is traced also while it plays, with one path per pixel at 40% of the size, as in the window.'] : []), ...(without ? [`The quick preview leaves out ${without}.`] : []),
          'traceMemory counts the buffers for tracing and finishing in bytes. The quick preview keeps more that nobody counts.', ...(profiler.supported ? [] : ['This graphics driver gives no times for single passes.']),
        ],
      };
    } finally { profiler.stop(); for (const v of versions) v.cooker.dispose(); engine.tracerOwner = null; }
  });
}
