import { dot, sub, type CameraPose, type Vec3 } from '@genesis/sdk';
import { rigOf, SENSOR, type Rig } from './rig.ts';

/** What a viewer feels of a camera, in numbers. Speeds are in frame widths, so they hold for every resolution. */
export interface CameraReport {
  /** Fastest movement across the picture, of the point in focus and of the far background, in widths per second. */
  readonly subjectSpeed: { readonly peak: number; readonly at: number };
  readonly backgroundSpeed: { readonly peak: number; readonly at: number };
  /** Moments at which the movement in the picture changes so suddenly that it reads as a jolt. */
  readonly jolts: readonly { readonly at: number; readonly change: number }[];
  readonly focalLength: readonly [number, number];
  readonly focus: readonly [number, number];
  /** Nearest and furthest depth that is sharp to one pixel at 1920, at the start, the middle and the end. Null is infinity. */
  readonly sharp: readonly { readonly at: number; readonly near: number; readonly far: number | null }[];
  readonly notes: readonly string[];
}

/** Slower than one frame width in seven seconds is the old rule for pans at 24 frames per second. */
const SEVEN_SECONDS = 1 / 7;
const JOLT = 0.0012;

/** Right, up, growth and turning of the picture. The last two are what a point at the edge moves by. */
type Shift = readonly [number, number, number, number];
/** Movement from rig a to rig b of a world point that lies at the centre of a, in frame widths. */
function shift(a: Rig, b: Rig, far: boolean): Shift {
  const q: Vec3 = far ? a.forward : sub([a.position[0] + a.forward[0] * a.focus, a.position[1] + a.forward[1] * a.focus, a.position[2] + a.forward[2] * a.focus], b.position);
  const depth = Math.max(1e-9, dot(q, b.forward)), k = b.focalLength / SENSOR;
  const size = far ? b.focalLength / a.focalLength : (b.focalLength / a.focalLength) * (a.focus / depth);
  return [(dot(q, b.right) / depth) * k, (dot(q, b.up) / depth) * k, (size - 1) / 2, dot(a.right, b.up) / 2];
}

/** With `loop` the shot runs on into its own start, so a seam that jolts is found too. */
export function inspectCamera(sample: (t: number) => CameraPose, start: number, end: number, fps: number, metresPerUnit: number, loop = false): CameraReport {
  const count = Math.max(2, Math.round((end - start) * fps)), time = (i: number): number => start + (loop ? i % count : i) / fps, rigs = Array.from({ length: count + (loop ? 3 : 0) }, (_, i) => rigOf(sample(time(i))));
  const near = rigs.slice(1).map((b, i) => shift(rigs[i], b, false)), far = rigs.slice(1).map((b, i) => shift(rigs[i], b, true));
  const speed = (v: Shift): number => Math.hypot(...v);
  const peak = (all: readonly Shift[]): { peak: number; at: number } => { let best = 0, at = 0; all.forEach((v, i) => { if (speed(v) > best) { best = speed(v); at = i; } }); return { peak: +(best * fps).toFixed(4), at: +time(at).toFixed(3) }; };
  const jolts: { at: number; change: number }[] = [];
  // The background counts too: an arc that starts at once leaves its subject in place and still jolts.
  const turn = (all: readonly Shift[]): number[] => all.slice(1).map((v, i) => Math.hypot(...v.map((x, a) => x - all[i][a]))), behind = turn(far), change = turn(near).map((c, i) => Math.max(c, behind[i]));
  change.forEach((c, i) => {
    // Sudden means large on its own and far larger than what comes a little earlier and later.
    const around = Math.max(change[i - 2] ?? 0, change[i + 2] ?? 0);
    if (c > JOLT && c > 4 * around && c >= (change[i - 1] ?? 0) && c > (change[i + 1] ?? 0)) jolts.push({ at: +time(i + 1).toFixed(3), change: +c.toFixed(4) });
  });
  const range = (f: (r: Rig) => number): [number, number] => [Math.min(...rigs.map(f)), Math.max(...rigs.map(f))].map((x) => +x.toPrecision(5)) as [number, number];
  const sharp = [0, count >> 1, count - 1].map((i) => {
    const r = rigs[i], f = r.focalLength / 1000, d = r.focus * metresPerUnit, h = (f * f) / (Math.max(r.fStop, 1e-6) * (SENSOR / 1000 / 1920)) + f;
    const back = h - (d - f);
    return { at: +time(i).toFixed(3), near: +((d * (h - f)) / (h + d - 2 * f) / metresPerUnit).toPrecision(4), far: Number.isFinite(back) && back > 0 ? +((d * (h - f)) / back / metresPerUnit).toPrecision(4) : null };
  });
  // The step over the seam of a loop is a jolt or nothing, so it does not count as speed.
  const s = peak(near.slice(0, count - 1)), b = peak(far.slice(0, count - 1)), atSeam = (t: number): boolean => loop && (t === +time(count - 1).toFixed(3) || t === +start.toFixed(3)), inside = jolts.filter((j) => !atSeam(j.at)), notes: string[] = [];
  if (s.peak > SEVEN_SECONDS) notes.push(`the point in focus moves ${s.peak.toFixed(2)} frame widths per second at ${s.at} s. Above ${SEVEN_SECONDS.toFixed(2)} it can judder at 24 fps`);
  if (inside.length < jolts.length) notes.push('the loop jolts where the end meets the start. Let the move return, or use whole turns');
  if (inside.length) notes.push(`${inside.length === 1 ? 'a jolt' : `${inside.length} jolts`} at ${inside.map((j) => `${j.at} s`).join(', ')}. Give the move a longer ramp, or put the cut there`);
  return { subjectSpeed: s, backgroundSpeed: b, jolts, focalLength: range((r) => r.focalLength), focus: range((r) => r.focus), sharp, notes };
}
