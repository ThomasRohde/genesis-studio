/** How the film strip fills. The component is in timeline.tsx. */

/** Moment of the film that each picture shows: its middle, on a frame that exists. */
export const momentsOf = (n: number, picture: number, width: number, d: { readonly duration: number; readonly fps: number }): number[] =>
  Array.from({ length: n }, (_, i) => Math.min(d.duration - 1 / d.fps, ((i + 0.5) * picture * d.duration) / width));
/** Seconds of film that a simulation runs in one go. The picture of the scene gets its turn in between. */
const STRIDE = 0.25;
/** Where a simulation stops on its way from one moment to the next. */
export function* stopsTo(from: number, to: number): Generator<number> { for (let t = from + STRIDE; t < to; t += STRIDE) yield t; yield to; }
/** Longest time that the simulation of one strip may work, in milliseconds. A weak card would otherwise never rest. */
export const MOST_WORK = 120_000;

/** Pictures that are finished, so that a strip which comes back is there at once. `made` is what drew them: new code makes new pictures. */
export class Strips {
  private readonly kept = new Map<string, { made: readonly unknown[]; pictures: readonly ImageData[] }>();
  private readonly most: number;
  constructor(most = 6) { this.most = most; }
  get(key: string, made: readonly unknown[]): readonly ImageData[] | null {
    const k = this.kept.get(key);
    return k && k.made.length === made.length && k.made.every((x, i) => x === made[i]) ? k.pictures : null;
  }
  put(key: string, made: readonly unknown[], pictures: readonly ImageData[]): void {
    this.kept.delete(key); this.kept.set(key, { made, pictures });
    for (const old of this.kept.keys()) { if (this.kept.size <= this.most) break; this.kept.delete(old); }
  }
}
