/** The size and the samples of a picture. */
export interface Extent { readonly width: number; readonly height: number; readonly samples: number }

/** With fewer samples than this a smaller picture says more, because the filter smears away what is left of the detail. */
const ENOUGH = 16;
/** A picture gets as many samples as this, whatever its time says. */
export const FEWEST = 8;
/** The long side does not become shorter than this. Below it, small things cannot be told apart. */
const SMALLEST = 480;

/** The size at which a picture gets enough samples in the time it has. `pace` is the time of one sample at the size that was asked for, in the unit of `within`. */
export function sizeWithin(asked: Extent, pace: number, within: number): { readonly width: number; readonly height: number } {
  const { width, height } = asked, need = pace * Math.min(ENOUGH, asked.samples);
  if (need <= within) return { width, height };
  const share = Math.max(Math.sqrt(within / need), Math.min(1, SMALLEST / Math.max(width, height))), side = (n: number): number => Math.min(n, Math.max(16, 2 * Math.round((n * share) / 2)));
  return { width: side(width), height: side(height) };
}
